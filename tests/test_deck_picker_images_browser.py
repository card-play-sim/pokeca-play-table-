"""Deck picker representative-card images in real Chromium.

The realtime host deck picker must show each saved deck with its
representative card image plus the deck name and count, tapping a deck
must advance to the first/second choice, and the picker must stay fully
usable (name visible, tap works) when card images cannot load.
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


def load_decks():
    cmd = ["node", "-e", "require('./research/teacher-ai/teacher-real-match-smoke.cjs').loadTournamentDecks().then(d=>process.stdout.write(JSON.stringify(d))).catch(e=>{console.error(e);process.exitCode=1})"]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))


def seed_script(decks):
    saved = {"decks": []}
    for d in decks:
        cards, cats = {}, {}
        for e in d["cards"]:
            rid = str(e["referenceOfficialCardId"])
            cards[rid] = cards.get(rid, 0) + e["count"]
            cats[rid] = e["category"]
        saved["decks"].append({"id": d["id"], "name": d["name"], "cards": cards, "categories": cats, "blocked": []})
    return "localStorage.setItem('pokeca.deck-builder.v1', %s);" % json.dumps(json.dumps(saved))


TINY_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c6360000000020001e221bc330000000049454e44ae426082")


async def new_page(browser, pw, decks, block_images=False):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block")
    await ctx.add_init_script(seed_script(decks))
    if block_images:
        await ctx.route("**/*.jpg", lambda route: route.abort())
    else:
        # Serve a tiny image for official card art so the test verifies the
        # resolved URLs and rendering without depending on external network.
        await ctx.route("https://www.pokemon-card.com/**",
                        lambda route: route.fulfill(status=200, content_type="image/png", body=TINY_PNG))
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL + "/index.html", wait_until="load")
    await page.wait_for_selector("#online-battle-open", timeout=30000)
    return ctx, page, errors


async def warm_catalog(page):
    # The deck home loads the same catalog at startup; wait for it so the
    # picker's representative fill runs against ready data, as in real use.
    await page.wait_for_function(
        """async () => {
          try { await window.PokecaSavedDecks.loadCatalog(); return true; }
          catch { return false; }
        }""", timeout=120000)


async def open_picker(page):
    await warm_catalog(page)
    await page.click("#online-battle-open")
    await page.wait_for_selector("#online-realtime", timeout=30000)
    await page.click("#online-realtime")
    await page.wait_for_selector("#rtc-create", timeout=30000)
    await page.click("#rtc-create")
    await page.wait_for_selector("#online-deck-list .deck-pick", timeout=30000)


async def picker_state(page):
    return await page.evaluate("""() => [...document.querySelectorAll('#online-deck-list .deck-pick')].map(b => ({
      name: b.querySelector('.deck-pick-text strong')?.textContent || '',
      meta: b.querySelector('.deck-pick-meta')?.textContent || '',
      imgSrc: b.querySelector('.deck-pick-art img')?.getAttribute('src') || '',
      imgAlt: b.querySelector('.deck-pick-art img')?.getAttribute('alt') || '',
      visible: !!(b.offsetWidth || b.offsetHeight || b.getClientRects().length),
    }))""")


async def main():
    decks = load_decks()
    assert len(decks) >= 2, "tournament decks available"
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=["--disable-dev-shm-usage", "--no-sandbox"])

        # Images available: every deck shows representative art, name, count.
        ctx, page, errors = await new_page(browser, pw, decks)
        await open_picker(page)
        await page.wait_for_function(
            "[...document.querySelectorAll('#online-deck-list .deck-pick')].every(b => b.querySelector('.deck-pick-art img'))",
            timeout=60000)
        state = await picker_state(page)
        assert len(state) == len(decks), state
        for row in state:
            assert row["visible"], row
            assert row["name"], row
            assert row["imgSrc"].startswith("https://www.pokemon-card.com/"), row
            assert row["imgAlt"], row
            assert "/60枚" in row["meta"] and "代表：" in row["meta"], row
            assert row["imgAlt"] in row["meta"], row
        # Tapping a deck moves to the battle-screen setup, whose first
        # step decides the first/second player.
        await page.click("#online-deck-list .deck-pick >> nth=0")
        await page.wait_for_selector("#setup-first-coin", timeout=30000)
        step = await page.text_content("#setup-step")
        assert "先攻・後攻" in step, step
        assert not errors, errors
        await ctx.close()

        # Images blocked: name and count stay visible and tapping still works.
        ctx, page, errors = await new_page(browser, pw, decks, block_images=True)
        await open_picker(page)
        await page.wait_for_function(
            "[...document.querySelectorAll('#online-deck-list .deck-pick')].every(b => b.querySelector('.deck-pick-meta').textContent.includes('代表：'))",
            timeout=60000)
        state = await picker_state(page)
        for row in state:
            assert row["visible"], row
            assert row["name"], row
            assert "/60枚" in row["meta"], row
        await page.click("#online-deck-list .deck-pick >> nth=1")
        await page.wait_for_selector("#setup-first-coin", timeout=30000)
        assert not errors, errors
        await ctx.close()
        await browser.close()
    print("DECK_PICKER_IMAGES_BROWSER_PASS")


if __name__ == "__main__":
    asyncio.run(main())
