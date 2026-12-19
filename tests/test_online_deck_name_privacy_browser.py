"""Opponent deck-name privacy in real Chromium (file-exchange flow).

Deck names often reveal the deck's contents, so during the pre-battle
connection procedure and the battle itself each device may only ever show
its own deck name. Two browser contexts act as host and guest devices,
each seeded with only its own distinctly named deck. The test asserts:
- the invitation file carries neither deck name;
- the guest's invite sheet and menus never show the host deck name, while
  the guest's own deck name stays visible on the guest device;
- after acceptance, the host's menus and battle screen never show the
  guest deck name, while the host's own deck name stays visible.
Requires an HTTP server for the repository root (POKECA_TEST_URL).
"""
import asyncio
import json
import os
import subprocess
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")
OUT = ROOT / "artifacts" / "online-deck-name-privacy"
HOST_NAME = "ヒミツホストデッキ"
GUEST_NAME = "ヒミツゲストデッキ"


def load_decks():
    cmd = ["node", "-e", "require('./research/teacher-ai/teacher-real-match-smoke.cjs').loadTournamentDecks().then(d=>process.stdout.write(JSON.stringify(d))).catch(e=>{console.error(e);process.exitCode=1})"]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))


def seed_script(deck, name):
    cards, cats = {}, {}
    for e in deck["cards"]:
        rid = str(e["referenceOfficialCardId"])
        cards[rid] = cards.get(rid, 0) + e["count"]
        cats[rid] = e["category"]
    saved = {"decks": [{"id": deck["id"], "name": name, "cards": cards, "categories": cats, "blocked": []}]}
    return "localStorage.setItem('pokeca.deck-builder.v1', %s);" % json.dumps(json.dumps(saved))


async def new_page(browser, pw, deck, name):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block", accept_downloads=True)
    await ctx.add_init_script(seed_script(deck, name))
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


async def body_text(page):
    return await page.evaluate("() => document.body.innerText || ''")


async def setup_steps(page, place=True):
    """Drive the battle-screen setup: declarations, opponent reveal,
    bonus draw, placement, and the placement reveal, in official order."""
    await page.wait_for_selector("#battle-setup-screen", timeout=30000)
    for _ in range(12):
        if await page.locator("#mulligan-declare").count():
            await page.click("#mulligan-declare")
            continue
        break
    if await page.locator("#mulligan-keep").count():
        await page.click("#mulligan-keep")
    if await page.locator("#setup-reveal-ok").count():
        await page.click("#setup-reveal-ok")
    bonus = page.locator("[data-bonus-draw]")
    if await bonus.count():
        await bonus.last.click()
    if place:
        await page.wait_for_selector(".setup-card[data-setup-card]:not([disabled])", timeout=30000)
        await page.locator(".setup-card[data-setup-card]:not([disabled])").first.click()
        await page.wait_for_selector("#setup-confirm:not([disabled])", timeout=10000)
        await page.click("#setup-confirm")
    if await page.locator("#setup-start").count():
        await page.click("#setup-start")


async def download_via(page, sel, name):
    # The save-as-data fallback sits inside a collapsed details block in
    # the copy-paste-first export sheet; open it before clicking.
    await page.evaluate(
        "()=>{const d=document.querySelector('#sheet-content details.rtc-raw');if(d)d.open=true;}"
    )
    async with page.expect_download(timeout=30000) as dl:
        await page.click(sel)
    path = OUT / name
    await (await dl.value).save_as(str(path))
    return str(path)


async def open_online_menu(page):
    await page.evaluate("(()=>{const s=document.querySelector('#sheet');if(s&&s.open)s.close();})()")
    await page.wait_for_timeout(200)
    visible = await page.evaluate(
        "()=>{const e=document.querySelector('#online-battle-open');"
        "return !!(e&&(e.offsetWidth||e.offsetHeight||e.getClientRects().length));}"
    )
    if visible:
        await click(page, "#online-battle-open")
    else:
        await click(page, "#menu-open")
        await page.locator("#practice-menu button", has_text="通信対戦").click()
    await page.wait_for_selector("#sheet-content", timeout=10000)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    decks = load_decks()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        # Host creates the invitation with its own secretly named deck.
        _, host, herr = await new_page(browser, pw, decks[0], HOST_NAME)
        await click(host, "#online-battle-open")
        await click(host, "#online-create")
        await host.wait_for_selector("#online-deck-list button", timeout=30000)
        picker = await sheet_text(host)
        assert HOST_NAME in picker, "host deck picker shows its own deck name"
        await host.locator("#online-deck-list button").first.click()
        await host.wait_for_selector("#setup-first-you", timeout=30000)
        await host.click("#setup-first-you")
        await setup_steps(host, place=False)
        inv = await download_via(host, "#online-download", "invitation.json")
        inv_text = Path(inv).read_text()
        assert HOST_NAME not in inv_text and GUEST_NAME not in inv_text, "invitation file must not carry deck names"
        # Host menu: own name visible, guest name absent.
        await open_online_menu(host)
        menu = await sheet_text(host)
        assert HOST_NAME in menu, f"host menu shows its own deck name: {menu}"
        assert GUEST_NAME not in menu, f"host menu must not show the guest deck name: {menu}"

        # Guest imports the invitation: the invite sheet must not reveal
        # the host deck name during the connection procedure.
        _, guest, gerr = await new_page(browser, pw, decks[1], GUEST_NAME)
        await click(guest, "#online-battle-open")
        await click(guest, "#online-import")
        await guest.set_input_files("#online-import-file", inv)
        await guest.wait_for_selector("#online-accept", timeout=30000)
        invite = await sheet_text(guest)
        assert HOST_NAME not in invite, f"invite sheet must not show the host deck name: {invite}"
        assert "相手のデッキは対戦が始まるまで分かりません" in invite, invite
        await click(guest, "#online-accept")
        await guest.wait_for_selector("#online-deck-list button", timeout=30000)
        picker = await sheet_text(guest)
        assert GUEST_NAME in picker, "guest deck picker shows its own deck name"
        assert HOST_NAME not in picker, f"guest deck picker must not show the host deck name: {picker}"
        await guest.locator("#online-deck-list button").first.click()
        await setup_steps(guest)
        await guest.wait_for_selector("#online-download", state="attached", timeout=30000)
        acc = await download_via(guest, "#online-download", "accepted.json")
        acc_text = Path(acc).read_text()
        assert HOST_NAME not in acc_text and GUEST_NAME not in acc_text, "accepted file must not carry deck names"
        # Guest battle screen and menu: own name only.
        body = await body_text(guest)
        assert HOST_NAME not in body, "guest battle screen must not show the host deck name"
        await open_online_menu(guest)
        menu = await sheet_text(guest)
        assert GUEST_NAME in menu, f"guest menu shows its own deck name: {menu}"
        assert HOST_NAME not in menu, f"guest menu must not show the host deck name: {menu}"

        # Host imports the acceptance: battle screen and menu stay clean.
        await open_online_menu(host)
        await click(host, "#online-import")
        await host.set_input_files("#online-import-file", acc)
        await setup_steps(host)
        await host.wait_for_function(
            "() => (document.querySelector('#turn-label')?.textContent || '').includes('通信対戦')",
            timeout=30000,
        )
        body = await body_text(host)
        assert GUEST_NAME not in body, "host battle screen must not show the guest deck name"
        await open_online_menu(host)
        menu = await sheet_text(host)
        assert HOST_NAME in menu, f"host menu shows its own deck name: {menu}"
        assert GUEST_NAME not in menu, f"host menu must not show the guest deck name: {menu}"
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online deck-name privacy in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
