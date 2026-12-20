"""String-exchange entry hidden in real Chromium.

The string-exchange (copy-paste) battle creation entry is hidden:
realtime is the supported way to start an online battle. The
string-exchange code stays so battles already in progress can be
resumed and finished. This test asserts:

- with no stored battle, the online menu shows the realtime entry
  but no string-exchange create/import entries, and the realtime
  menu works (create/join entries visible, no string-exchange
  guidance text);
- with an in-progress string-exchange battle stored, the menu
  still offers resume and continuation import (but no create
  entry), and resuming lets the player take a turn and reach the
  send sheet.

Requires an HTTP server for the repository root (POKECA_TEST_URL,
default http://127.0.0.1:8765).
"""
import asyncio
import json
import os
import subprocess
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")

BUILD_PACKAGE_JS = r"""
const fs=require('fs'),vm=require('vm');
const sandbox={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
const OB=sandbox.window.Pokeca.onlineBattle;
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const print=(id,count)=>{const r=byId.get(id);if(!r)throw new Error('missing print '+id);return{name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
const deckHost={id:process.argv[1]||'host-deck',name:'ホストデッキ',cards:[print('45770',4),print('49263',4),print('49460',26),print('49463',26)]};
const deckGuest={id:process.argv[2]||'guest-deck',name:'ゲストデッキ',cards:[print('45202',4),print('46559',4),print('45770',4),print('49463',48)]};
const seed=2;
const draft={decks:{host:OB.canonicalDeck(deckHost)},seed,firstPlayer:OB.HOST};
const hp=OB.previewOpening(draft,'host');
const inv=OB.createInvitation({hostDeck:deckHost,seed,firstPlayer:OB.HOST,hostMulligans:hp.attempts.length-1,matchId:'seeded-string-battle',now:'2026-12-20T00:00:00.000Z'});
const gp=OB.previewOpening(inv,'guest',OB.canonicalDeck(deckGuest));
const gPool=[...gp.seven,...gp.bonusCandidates.slice(0,gp.bonus.max)];
const gActive=gPool.find(c=>c.kind==='pokemon'&&c.basic===true);
const gBench=gPool.filter(c=>c.kind==='pokemon'&&c.basic===true&&c.id!==gActive.id).slice(0,2).map(c=>c.id);
const accepted=OB.acceptInvitation(inv,{guestDeck:deckGuest,guestMulligans:gp.attempts.length-1,guestBonusDraw:gp.bonus.max,guestPlacement:{active:gActive.id,bench:gBench},now:'2026-12-20T00:01:00.000Z'});
const fp=OB.previewOpening(accepted,'host');
const hPool=[...fp.seven,...fp.bonusCandidates.slice(0,fp.bonus.max)];
const hActive=hPool.find(c=>c.kind==='pokemon'&&c.basic===true);
const hBench=hPool.filter(c=>c.kind==='pokemon'&&c.basic===true&&c.id!==hActive.id).slice(0,2).map(c=>c.id);
const started=OB.finalizeInvitation(accepted,{hostBonusDraw:fp.bonus.max,hostPlacement:{active:hActive.id,bench:hBench},now:'2026-12-20T00:02:00.000Z'});
process.stdout.write(JSON.stringify(started));
"""


def build_started_package(host_id="host-deck", guest_id="guest-deck"):
    cmd = ["node", "-e", BUILD_PACKAGE_JS, host_id, guest_id]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))


def session_script(pkg, seat):
    session = {"pkg": pkg, "seat": seat}
    return (
        "if(!localStorage.getItem('pokeca-online-session'))"
        "localStorage.setItem('pokeca-online-session', %s);"
        % json.dumps(json.dumps(session))
    )


async def new_page(browser, pw, pkg=None, seat=None):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block", accept_downloads=True)
    if pkg is not None:
        await ctx.add_init_script(session_script(pkg, seat))
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL + "/index.html", wait_until="load")
    await page.wait_for_selector("#online-battle-open", timeout=30000)
    return ctx, page, errors


async def click(page, sel, timeout=30000):
    await page.wait_for_selector(sel, timeout=timeout)
    await page.click(sel)


async def sheet_text(page):
    return await page.evaluate("() => document.querySelector('#sheet-content')?.innerText || ''")


async def main():
    pkg = build_started_package()
    assert pkg["stage"] == "playing", pkg["stage"]
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        # No stored battle: only the realtime entry is offered.
        _, page, errors = await new_page(browser, pw)
        await click(page, "#online-battle-open")
        await page.wait_for_selector("#online-realtime", timeout=30000)
        assert await page.locator("#online-create").count() == 0, "string create entry must be hidden"
        assert await page.locator("#online-import").count() == 0, "string import entry must be hidden"
        menu = await sheet_text(page)
        assert "文字列を送り合って対戦する" not in menu, menu
        assert "文字列を送り合う対戦" not in menu, menu
        # The realtime entry still works and carries no string guidance.
        await click(page, "#online-realtime")
        await page.wait_for_selector("#rtc-create", timeout=30000)
        assert await page.locator("#rtc-join").count() == 1, "realtime join entry must stay"
        rtc_menu = await sheet_text(page)
        assert "文字列を送り合う対戦" not in rtc_menu, rtc_menu
        assert not errors, errors

        # In-progress string battle: resume + continuation import stay,
        # the create entry stays hidden, and a turn can be played.
        _, host, herr = await new_page(browser, pw, pkg, "host")
        await click(host, "#online-battle-open")
        await host.wait_for_selector("#online-resume", timeout=30000)
        assert await host.locator("#online-create").count() == 0, "string create entry must stay hidden"
        assert await host.locator("#online-import").count() == 1, "continuation import must stay for existing battles"
        await click(host, "#online-resume")
        await host.wait_for_function(
            "() => (document.querySelector('#turn-label')?.textContent || '').includes('通信対戦')",
            timeout=30000,
        )
        await host.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
        await host.click("#end-turn")
        await host.wait_for_selector("#confirm-dialog[open]", timeout=10000)
        await host.click("#confirm-ok")
        await host.wait_for_selector("#online-code-out", timeout=30000)
        send_text = await sheet_text(host)
        assert "相手に送る文字列" in send_text, send_text[:400]
        assert "文字列をコピーする" in send_text, send_text[:400]
        assert not herr, herr
        await browser.close()
    print("PASS string-exchange entry hidden, existing battle resumable in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
