"""Battle-screen setup: the coin-toss result must never cover the board.

Regression for the 2026-12-20 report "コイントスがじゃまで見えない":
the first/second coin result stayed as a fixed centre-screen overlay
through the opponent mulligan-reveal step, hiding the middle cards of
the revealed hand, and likewise covered the own board slots during
the bonus-draw and placement steps.

The fix keeps the result in the guide area (static layout, compact
after the toss) so the revealed hand, both boards, and the own hand
stay fully visible at every setup step while the toss outcome
(face + who goes first) remains readable until the battle starts.

Requires an HTTP server for the repository root (POKECA_TEST_URL,
default http://127.0.0.1:8765).
"""
import asyncio
import os
from pathlib import Path

from playwright.async_api import async_playwright

from test_fixed_deck_browser_images import session_ca_args

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")
OUT = ROOT / "artifacts" / "setup-coin-overlay"

SETUP = r"""async()=>{
  const {cards,plans}=await PokecaSavedDecks.loadCatalog();
  const basics=[],evolutions=[],names=new Set();
  for(const r of plans.values()){
    if(r.category!=='pokemon'||names.has(r.name))continue;
    const card=cards.get(String(r.officialCardId));
    if(!card||PokecaSavedDecks.connectionError(String(r.officialCardId),card,r))continue;
    if(r.facts?.basic===true&&basics.length<16){basics.push({id:String(r.officialCardId),name:r.name});names.add(r.name);}
    else if(r.facts?.basic!==true&&(r.facts?.stage||0)>=1&&evolutions.length<14){evolutions.push({id:String(r.officialCardId),name:r.name});names.add(r.name);}
    if(basics.length===16&&evolutions.length===14)break;
  }
  if(basics.length!==16||evolutions.length!==14)throw Error('INSUFFICIENT_VERIFIED_PRINTS:'+basics.length+'/'+evolutions.length);
  const make=(id,name,parts)=>({id,name,cards:Object.fromEntries(parts.map(x=>[x.id,4])),blocked:[]});
  // The player deck is all Basics (never mulligans); the AI deck holds
  // only four Basics, so the AI usually declares a mulligan and the
  // player is offered the bonus draw.
  const you=make('coin-overlay-you','自分の60枚デッキ',basics.slice(0,15));
  const ai=make('coin-overlay-ai','相手の60枚デッキ',[basics[15],...evolutions]);
  localStorage.setItem(PokecaSavedDecks.key,JSON.stringify({decks:[you,ai]}));
  return {youId:you.id,aiId:ai.id};
}"""

OVERLAP_JS = r"""(selectors)=>{
  const overlay=document.querySelector('#setup-coin .coin-result-overlay');
  if(!overlay)return {overlay:false};
  const o=overlay.getBoundingClientRect();
  const overlaps=[];
  for(const selector of selectors){
    for(const el of document.querySelectorAll(selector)){
      const r=el.getBoundingClientRect();
      const w=Math.min(o.right,r.right)-Math.max(o.left,r.left);
      const h=Math.min(o.bottom,r.bottom)-Math.max(o.top,r.top);
      if(w>1&&h>1)overlaps.push({selector,width:Math.round(w),height:Math.round(h)});
    }
  }
  const face=overlay.querySelector('.coin-result-face');
  return {
    overlay:true,
    position:getComputedStyle(overlay).position,
    compact:overlay.classList.contains('coin-result-compact'),
    results:overlay.getAttribute('data-coin-results'),
    text:overlay.textContent,
    faceHeight:face?Math.round(face.getBoundingClientRect().height):null,
    overlaps,
  };
}"""


async def assert_coin_clear(page, step, selectors):
    proof = await page.evaluate(OVERLAP_JS, selectors)
    assert proof["overlay"], (step, proof)
    assert proof["position"] == "static", (step, proof)
    assert proof["compact"], (step, proof)
    assert proof["results"] == "tails", (step, proof)
    assert "相手が先攻" in proof["text"], (step, proof)
    assert proof["faceHeight"] is not None and proof["faceHeight"] <= 32, (step, proof)
    assert proof["overlaps"] == [], (step, proof)
    return proof


async def start_setup(page, attempt):
    seed = (attempt * 2654435761) & 0xFFFFFFFF
    await page.evaluate(
        """(seed)=>{
          window.__origRandom=Math.random;
          let s=seed>>>0;
          Math.random=()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
          const original=crypto.getRandomValues.bind(crypto);
          crypto.getRandomValues=a=>{if(a instanceof Uint32Array&&a.length===1){a[0]=1;return a;}return original(a);};
          window.__restoreCoinTestRandom=()=>{Math.random=window.__origRandom;crypto.getRandomValues=original;};
        }""",
        seed,
    )
    await page.get_by_role("button", name="対戦する", exact=True).first.tap()
    modal = page.locator("#deck-home-confirm")
    await modal.wait_for(state="visible")
    row = modal.locator(".opponent-choice").filter(
        has=page.locator('input[value="saved:coin-overlay-ai"]')
    )
    await row.locator(".opponent-choice-name").tap()
    await page.locator("#deck-home-start").tap()
    await page.locator("#battle-setup-screen").wait_for(timeout=30000)
    await page.locator("#setup-first-coin").tap()
    await page.wait_for_function(
        "document.getElementById('setup-guide-text').textContent.startsWith('コイントスの結果：相手が先攻')",
        timeout=30000,
    )
    await page.evaluate("window.__restoreCoinTestRandom()")
    # The player deck is all Basics, so the first hand is always kept.
    await page.locator("#mulligan-keep").tap()
    await page.wait_for_function(
        "document.querySelector('#setup-reveal-ok,[data-bonus-draw],#setup-confirm')!==null",
        timeout=30000,
    )
    return await page.locator("#setup-reveal-ok").count() == 1


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),
            args=session_ca_args(),
        )
        device = dict(playwright.devices["Pixel 5"])
        device.pop("default_browser_type", None)
        context = await browser.new_context(**device, service_workers="allow")
        page = await context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        await page.goto(URL, wait_until="domcontentloaded")
        await page.wait_for_function(
            'window.PokecaSavedDecks&&window.PokecaMobile&&window.PokecaImageRegistryStatus?.state==="ready"',
            timeout=90000,
        )
        await page.evaluate(SETUP)
        await page.reload(wait_until="domcontentloaded")
        await page.wait_for_function(
            'window.PokecaSavedDecks&&document.querySelectorAll("#deck-home-grid .deck-home-card").length===2',
            timeout=90000,
        )

        revealed = False
        for attempt in range(1, 61):
            if await start_setup(page, attempt):
                revealed = True
                break
            await page.locator("#setup-cancel").tap()
            await page.locator("#battle-setup-screen").wait_for(state="detached")
        assert revealed, "AI never declared a mulligan in 60 seeded setups"

        # Step 3: opponent mulligan reveal. The whole declared hand and
        # the opponent board must be clear of the coin result.
        await page.evaluate(
            "document.querySelector('#setup-opponent-reveals').scrollIntoView({block:'start'})"
        )
        await page.wait_for_timeout(150)
        assert await page.locator(".setup-reveal-cards .setup-card").count() >= 7
        await assert_coin_clear(
            page,
            "reveal",
            [".setup-reveal-cards .setup-card", "#setup-opponent-board .setup-slot"],
        )
        await page.screenshot(path=str(OUT / "reveal-step.png"))
        await page.locator("#setup-reveal-ok").tap()

        # Step 4: bonus draw. Own board slots and hand stay clear.
        bonus = page.locator("[data-bonus-draw]")
        await bonus.first.wait_for(timeout=30000)
        assert await bonus.count() >= 2
        assert "回引き直したため" in await page.locator("#setup-guide-text").inner_text()
        await assert_coin_clear(
            page,
            "bonus",
            [
                "#setup-own-board .setup-slot",
                "#setup-hand-cards .setup-card",
                "#setup-opponent-board .setup-slot",
            ],
        )
        await page.screenshot(path=str(OUT / "bonus-step.png"))
        await bonus.last.tap()

        # Step 5: placement. Boards and hand stay clear, before and
        # after the Active is placed.
        await page.locator("#setup-confirm").wait_for(timeout=30000)
        await assert_coin_clear(
            page,
            "placement",
            [
                "#setup-own-board .setup-slot",
                "#setup-hand-cards .setup-card",
                "#setup-opponent-board .setup-slot",
            ],
        )
        await page.locator(".setup-card[data-setup-card]:enabled").first.tap()
        assert await page.locator('#setup-own-board [data-position="バトル場"], #setup-own-board .setup-slot.filled').count() >= 1
        await assert_coin_clear(
            page,
            "placement-active",
            [
                "#setup-own-board .setup-slot",
                "#setup-hand-cards .setup-card",
                "#setup-opponent-board .setup-slot",
            ],
        )
        await page.screenshot(path=str(OUT / "placement-step.png"))

        await page.locator("#setup-confirm").tap()
        await page.locator("#setup-start").tap()
        await page.locator("#battle-setup-screen").wait_for(state="detached", timeout=30000)
        assert not errors, errors
        await browser.close()
    print("SETUP_COIN_OVERLAY_BROWSER_PASS")


if __name__ == "__main__":
    asyncio.run(main())
