"""Realtime invite-sheet UI regressions in real Chromium.

Covers host-side flows that do not need a live WebRTC connection:
- the invite sheet always offers session discard while a session exists;
- copy falls back to textarea selection when navigator.clipboard rejects
  (iOS Safari constraint);
- after a page reload, reconnect regenerates the invitation offer and a
  stale answer (previous offer generation) is rejected with Japanese
  guidance instead of a raw RTCPeerConnection state error;
- discarding clears the saved session after confirmation;
- the main copy button copies the bare signal string, not the URL;
- paste fields have a one-tap clear, and messy pastes (chat text, link
  form, line breaks inside the payload) still import;
- when ICE never completes, the sheet moves through its connection
  phases to a failure state with next-step guidance (shortened timeout
  hook), the imported answer field locks, and TURN settings validate
  and persist.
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
        guest_ctx, guest, gerr = await new_page(browser, pw, decks)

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

        # The main copy button copies the bare signal string (not the
        # URL) and falls back to full textarea selection the same way.
        assert await host.locator("#rtc-copy-main").count() == 1, "string copy button on invite sheet"
        await click(host, "#rtc-copy-main")
        await host.wait_for_function(
            "document.querySelector('#rtc-note').textContent.includes('コピーしました') || "
            "document.querySelector('#rtc-note').textContent.includes('長押し')", timeout=30000)
        selection = await host.evaluate(
            "() => { const t = document.querySelector('#rtc-out'); "
            "return {start: t.selectionStart, end: t.selectionEnd, len: t.value.length}; }")
        assert selection["start"] == 0 and selection["end"] == selection["len"], selection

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

        # The paste field has a one-tap clear for long stale strings.
        await click(host, "#rtc-in-clear")
        assert await host.input_value("#rtc-in") == "", "paste field cleared"

        # Guest answers the regenerated offer. The join sheet is opened
        # through the invite link (prefilled), its clear button empties
        # the field, and a messy paste (chat text around a link whose
        # payload is split by a line break) still produces an answer.
        await guest.evaluate(
            "(offer) => { location.hash = '#rtc=' + offer; location.reload(); }", offer2)
        await guest.wait_for_selector("#rtc-join-in", timeout=30000)
        assert await guest.input_value("#rtc-join-in") == offer2, "invite link prefilled the join field"
        await click(guest, "#rtc-join-clear")
        assert await guest.input_value("#rtc-join-in") == "", "join field cleared"
        messy_offer = "招待です\nhttps://example.invalid/app/#rtc=%s\n%s\nよろしく" % (offer2[:60], offer2[60:])
        await guest.fill("#rtc-join-in", messy_offer)
        await click(guest, "#rtc-join-go")
        await guest.wait_for_selector("#rtc-next", timeout=30000)
        await guest.locator(".rtc-raw summary").click()
        await guest.wait_for_selector("#rtc-out", timeout=30000)
        answer2 = await guest.input_value("#rtc-out")
        assert len(answer2) > 100 and answer2 != answer1, answer2[:80]

        # The guest vanishes before the host applies the answer: ICE can
        # never complete. With the test timeout hook shortened, the host
        # sheet must move waiting -> connecting -> failed with guidance,
        # instead of sitting on "connecting" forever.
        await guest_ctx.close()
        await host.evaluate(
            "window.__POKECA_RTC_TIMEOUT_MS__ = 2000; "
            "window.__POKECA_RTC_DISCONNECT_GRACE_MS__ = 500")
        messy_answer = "応答です\n%s\n%s\nよろしく" % (answer2[:60], answer2[60:])
        await host.fill("#rtc-in", messy_answer)
        await click(host, "#rtc-apply")
        await host.wait_for_function(
            "document.querySelector('#rtc-status').textContent.includes('つないでいます')", timeout=10000)
        # The connecting phase can be displayed by an ICE event before
        # the import handler finishes, so wait for the lock itself
        # instead of reading it once right after the status text.
        await host.wait_for_function(
            "document.querySelector('#rtc-in').disabled && document.querySelector('#rtc-apply').disabled",
            timeout=10000)
        await host.wait_for_function(
            "!document.querySelector('#rtc-failure').hidden", timeout=20000)
        status = await host.text_content("#rtc-status")
        assert "つながりませんでした" in status, status
        reason = await host.text_content("#rtc-failure-reason")
        assert "TURN" in reason, reason
        for sel in ("#rtc-failure-retry", "#rtc-failure-turn"):
            assert await host.locator(sel).count() == 1, sel

        # TURN settings: invalid addresses are rejected in place, a valid
        # one is stored and returns to a regenerated invitation.
        await click(host, "#rtc-failure-turn")
        await host.wait_for_selector("#rtc-turn-save", timeout=30000)
        await host.fill("#rtc-turn-urls", "https://bad.example")
        await click(host, "#rtc-turn-save")
        await host.wait_for_function(
            "document.querySelector('#rtc-turn-note').textContent.includes('turn:')", timeout=10000)
        await host.fill("#rtc-turn-urls", "turn:turn.example.invalid:3478")
        await host.fill("#rtc-turn-user", "user1")
        await host.fill("#rtc-turn-pass", "pass1")
        await click(host, "#rtc-turn-save")
        await host.wait_for_selector("#rtc-next", timeout=30000)
        stored_turn = await host.evaluate("localStorage.getItem('pokeca-rtc-turn')")
        assert stored_turn and "turn.example.invalid" in stored_turn, stored_turn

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
