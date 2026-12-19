"""Online async battle (file-exchange lockstep) in real Chromium.

Two browser contexts act as host and guest devices: host creates an
invitation file, guest accepts it, both exchange turn files through the
actual UI (download -> file input), play turns, and the guest reloads
mid-match to verify session reattach. Requires an HTTP server for the
repository root (POKECA_TEST_URL, default http://127.0.0.1:8765).
"""
import asyncio
import json
import os
import subprocess
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")
OUT = ROOT / "artifacts" / "online-battle"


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


async def new_page(browser, pw, decks):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block", accept_downloads=True)
    await ctx.add_init_script(seed_script(decks))
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL + "/index.html", wait_until="load")
    await page.wait_for_selector("#online-battle-open", timeout=30000)
    return ctx, page, errors


async def click(page, sel, timeout=30000):
    await page.wait_for_selector(sel, timeout=timeout)
    await page.click(sel)


async def close_sheet(page):
    await page.evaluate("(()=>{const s=document.querySelector('#sheet');if(s&&s.open)s.close();})()")
    await page.wait_for_timeout(200)


async def download_via(page, sel, name):
    async with page.expect_download(timeout=30000) as dl:
        await page.click(sel)
    path = OUT / name
    await (await dl.value).save_as(str(path))
    return str(path)


async def placement(page):
    await page.wait_for_selector("#opening-choices .opening-compact-card:not([disabled])", timeout=30000)
    await page.click("#opening-choices .opening-compact-card:not([disabled])")
    await page.wait_for_selector("#opening-start:not([disabled])", timeout=10000)
    await page.click("#opening-start")


async def end_turn(page):
    await page.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
    await page.click("#end-turn")
    await page.wait_for_selector("#confirm-dialog[open]", timeout=10000)
    await page.click("#confirm-ok")
    await page.wait_for_selector("#online-download", timeout=30000)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    decks = load_decks()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        # Host creates the invitation.
        _, host, herr = await new_page(browser, pw, decks)
        await click(host, "#online-battle-open")
        await click(host, "#online-create")
        await host.wait_for_selector("#online-deck-list button", timeout=30000)
        await host.locator("#online-deck-list button").first.click()
        await click(host, "#online-first-host")
        await placement(host)
        inv = await download_via(host, "#online-download", "invitation.json")
        # Guest accepts and returns the started package.
        _, guest, gerr = await new_page(browser, pw, decks)
        await click(guest, "#online-battle-open")
        await click(guest, "#online-import")
        await guest.set_input_files("#online-import-file", inv)
        await click(guest, "#online-accept")
        await guest.wait_for_selector("#online-deck-list button", timeout=30000)
        await guest.locator("#online-deck-list button").nth(1).click()
        await placement(guest)
        await click(guest, "#online-wait-export")
        acc = await download_via(guest, "#online-download", "accepted.json")
        # Host imports and ends its turn.
        await close_sheet(host)
        await click(host, "#online-battle-open")
        await click(host, "#online-import")
        await host.set_input_files("#online-import-file", acc)
        await host.wait_for_function("document.querySelector('#turn-label').textContent.includes('通信対戦')", timeout=30000)
        label = await host.text_content("#turn-label")
        assert "自分の番" in label, label
        await end_turn(host)
        f2 = await download_via(host, "#online-download", "after-host.json")
        # Guest imports and ends its turn.
        await close_sheet(guest)
        await click(guest, "#online-battle-open")
        await click(guest, "#online-import")
        await guest.set_input_files("#online-import-file", f2)
        await guest.wait_for_function("document.querySelector('#turn-label').textContent.includes('通信対戦')", timeout=30000)
        label = await guest.text_content("#turn-label")
        assert "自分の番" in label, label
        await end_turn(guest)
        f3 = await download_via(guest, "#online-download", "after-guest.json")
        pkg = json.loads(Path(f3).read_text())
        assert len(pkg["actions"]) >= 2, pkg["actions"]
        assert pkg["stage"] == "playing"
        # Guest reloads: the online session must reattach.
        await guest.reload(wait_until="load")
        await guest.wait_for_function("document.querySelector('#turn-label').textContent.includes('通信対戦')", timeout=30000)
        # Host imports the guest's file from the battle menu.
        await close_sheet(host)
        await click(host, "#menu-open")
        await host.locator("#practice-menu button", has_text="通信対戦（ファイル交換）").click()
        await click(host, "#online-import")
        await host.set_input_files("#online-import-file", f3)
        await host.wait_for_function("document.querySelector('#turn-label').textContent.includes('TURN 3')", timeout=30000)
        label = await host.text_content("#turn-label")
        assert "自分の番" in label and "通信対戦" in label, label
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online battle two-device file exchange in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
