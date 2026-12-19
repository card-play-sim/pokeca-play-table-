"""Realtime invite-sheet UI regressions in real Chromium.

Covers host-side flows that do not need a live WebRTC connection:
- the invite sheet always offers session discard while a session exists;
- copy falls back to textarea selection when navigator.clipboard rejects
  (iOS Safari constraint);
- after a page reload, reconnect regenerates the invitation offer and a
  stale answer (previous offer generation) is rejected with Japanese
  guidance instead of a raw RTCPeerConnection state error;
- discarding clears the saved session after confirmation.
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
    ctx = await browser.new_context(**device, service_workers="block")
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


async def placement(page):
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
    if not await page.locator("#battle-setup-screen").count():
        return
    await page.wait_for_selector(".setup-card[data-setup-card]:not([disabled])", timeout=30000)
    await page.locator(".setup-card[data-setup-card]:not([disabled])").first.click()
    await page.wait_for_selector("#setup-confirm:not([disabled])", timeout=10000)
    await page.click("#setup-confirm")
    if await page.locator("#setup-start").count():
        await page.click("#setup-start")


async def main():
    decks = load_decks()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),
            args=["--disable-features=WebRtcHideLocalIpsWithMdns"])
        _, host, herr = await new_page(browser, pw, decks)
        _, guest, gerr = await new_page(browser, pw, decks)

        # Host creates a realtime invitation.
        await click(host, "#online-battle-open")
        await click(host, "#online-realtime")
        await click(host, "#rtc-create")
        await host.wait_for_selector("#online-deck-list button", timeout=30000)
        await host.locator("#online-deck-list button").first.click()
        await host.wait_for_selector("#setup-first-you", timeout=30000)
        await host.click("#setup-first-you")
        await placement(host)
        await host.wait_for_selector("#rtc-next", timeout=30000)
        await host.locator(".rtc-raw summary").click()
        await host.wait_for_selector("#rtc-out", timeout=30000)
        offer1 = await host.input_value("#rtc-out")
        assert len(offer1) > 100, offer1[:80]
        assert await host.locator("#rtc-discard").count() == 1, "discard button on invite sheet"
        assert await host.locator("#rtc-regenerate").count() == 1, "regenerate button on invite sheet"

        # Copy fallback: clipboard rejects (iOS Safari style), the textarea
        # must end up fully selected with user guidance.
        await host.evaluate(
            "Object.defineProperty(window.navigator, 'clipboard', {configurable: true, "
            "get: () => ({writeText: () => Promise.reject(new Error('denied'))})})")
        await click(host, "#rtc-copy")
        await host.wait_for_function(
            "document.querySelector('#rtc-note').textContent.length > 0", timeout=30000)
        selection = await host.evaluate(
            "() => { const t = document.querySelector('#rtc-out'); "
            "return {start: t.selectionStart, end: t.selectionEnd, len: t.value.length, "
            "note: document.querySelector('#rtc-note').textContent}; }")
        assert selection["start"] == 0 and selection["end"] == selection["len"], selection
        assert "コピー" in selection["note"], selection

        # Guest produces an answer for the first offer generation.
        await click(guest, "#online-battle-open")
        await click(guest, "#online-realtime")
        await click(guest, "#rtc-join")
        await guest.fill("#rtc-join-in", offer1)
        await click(guest, "#rtc-join-go")
        await guest.wait_for_selector("#rtc-next", timeout=30000)
        await guest.locator(".rtc-raw summary").click()
        await guest.wait_for_selector("#rtc-out", timeout=30000)
        answer1 = await guest.input_value("#rtc-out")
        assert len(answer1) > 100, answer1[:80]

        # Host reloads (app switch / OS reload): the stored session remains
        # but the PeerConnection is gone. Reconnect must regenerate the
        # offer instead of showing the stale invitation.
        await host.reload(wait_until="load")
        await host.wait_for_selector("#online-battle-open", timeout=30000)
        await click(host, "#online-battle-open")
        await click(host, "#online-realtime")
        assert await host.locator("#rtc-discard").count() == 1, "discard button on realtime menu after reload"
        await click(host, "#rtc-reconnect")
        await host.wait_for_selector("#rtc-next", timeout=30000)
        await host.locator(".rtc-raw summary").click()
        await host.wait_for_selector("#rtc-out", timeout=30000)
        offer2 = await host.input_value("#rtc-out")
        assert offer2 != offer1, "reconnect regenerated the offer"

        # Applying the stale answer yields Japanese guidance, not a raw
        # RTCPeerConnection state error.
        await click(host, "#rtc-next")
        await host.fill("#rtc-in", answer1)
        await click(host, "#rtc-apply")
        await host.wait_for_function(
            "document.querySelector('#rtc-note').textContent.includes('古い招待')", timeout=30000)
        note = await host.text_content("#rtc-note")
        assert "wrong state" not in note and "setRemoteDescription" not in note, note

        # Discard from the reconnect sheet clears the saved session.
        assert await host.locator("#rtc-discard").count() == 1, "discard button on reconnect sheet"
        await click(host, "#rtc-discard")
        await host.wait_for_selector("#confirm-dialog[open]", timeout=30000)
        await click(host, "#confirm-ok")
        await host.wait_for_function(
            "localStorage.getItem('pokeca-online-session') === null", timeout=30000)
        assert await host.evaluate("window.PokecaMobile.onlineRealtime.package()") is None
        assert await host.evaluate("window.PokecaMobile.onlineRealtime.debug()") is None
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online realtime invite-sheet UI regressions in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
