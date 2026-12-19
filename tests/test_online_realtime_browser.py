"""Online realtime battle (WebRTC P2P) in real Chromium.

Two browser contexts act as host and guest devices on loopback: they
exchange manual signaling payloads through the actual UI textareas,
connect a WebRTC data channel, accept the invitation, play turns that
propagate in realtime (no file exchange), then disconnect and
reconnect to verify resync of an action recorded while offline.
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
    ctx = await browser.new_context(**device, service_workers="block")
    await ctx.add_init_script(seed_script(decks))
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL + "/index.html", wait_until="load")
    await page.wait_for_selector("#online-battle-open", timeout=30000)
    return ctx, page, errors


async def diagnostics(page):
    return await page.evaluate("""() => {
      const q = s => document.querySelector(s);
      return {
        sheetOpen: !!q('#sheet')?.open,
        sheetTitle: q('#sheet-title')?.textContent || '',
        sheetText: (q('#sheet-content')?.innerText || '').slice(0, 800),
        referenceButtons: [...document.querySelectorAll('#reference-choice button')].map(b => b.textContent.trim()),
        endTurnDisabled: q('#end-turn') ? q('#end-turn').disabled : null,
        toast: q('#toast')?.textContent || '',
        turn: q('#turn-label')?.textContent || '',
        realtime: window.PokecaMobile?.onlineRealtime?.debug?.() || null,
      };
    }""")


async def click(page, sel, timeout=30000):
    try:
        await page.wait_for_selector(sel, timeout=timeout)
    except Exception as error:
        raise AssertionError(f"Timed out waiting for {sel}; page state: {await diagnostics(page)}") from error
    await page.click(sel)


async def resolve_initial_mulligan(host, guest, timeout_ms=30000):
    """Resolve the initial mulligan bonus-draw choice on whichever side holds it.

    The player whose opponent mulliganed more often must choose the bonus
    draw before the first turn can proceed; with a random seed that can be
    either the guest or the host.
    """
    waited = 0
    while waited <= timeout_ms:
        resolved = False
        for page in (guest, host):
            buttons = page.locator("#reference-choice button", has_text="引き直しにより追加で")
            if await buttons.count():
                await buttons.last.click()  # options ascend 0..n; take the full bonus draw
                resolved = True
                break
        if resolved:
            break
        if await host.evaluate("!!document.querySelector('#end-turn') && !document.querySelector('#end-turn').disabled"):
            return
        await host.wait_for_timeout(100)
        waited += 100
    try:
        await host.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
    except Exception as error:
        raise AssertionError(
            f"Host could not start the first turn; host: {await diagnostics(host)}; guest: {await diagnostics(guest)}"
        ) from error


async def placement(page):
    await page.wait_for_selector("#opening-choices .opening-compact-card:not([disabled])", timeout=30000)
    await page.click("#opening-choices .opening-compact-card:not([disabled])")
    await page.wait_for_selector("#opening-start:not([disabled])", timeout=10000)
    await page.click("#opening-start")


async def wait_connected(page):
    try:
        await page.wait_for_function("window.PokecaMobile.onlineRealtime.connected()", timeout=60000)
    except Exception:
        debug = await page.evaluate("window.PokecaMobile.onlineRealtime.debug()")
        raise AssertionError(f"WebRTC data channel did not open; peer state: {debug}")


async def end_turn(page):
    await page.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
    await page.click("#end-turn")
    await page.wait_for_selector("#confirm-dialog[open]", timeout=10000)
    await page.click("#confirm-ok")


async def package(page):
    return await page.evaluate("window.PokecaMobile.onlineRealtime.package()")


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    decks = load_decks()
    async with async_playwright() as pw:
        # Headless Chromium hides host candidates behind mDNS names that do
        # not resolve inside CI containers; expose raw IPs for loopback.
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),
            args=["--disable-features=WebRtcHideLocalIpsWithMdns"])
        _, host, herr = await new_page(browser, pw, decks)
        _, guest, gerr = await new_page(browser, pw, decks)

        # Host creates a realtime match and shows the offer payload.
        await click(host, "#online-battle-open")
        await click(host, "#online-realtime")
        await click(host, "#rtc-create")
        await host.wait_for_selector("#online-deck-list button", timeout=30000)
        await host.locator("#online-deck-list button").first.click()
        await click(host, "#rtc-first-host")
        await placement(host)
        await host.wait_for_selector("#rtc-out", timeout=30000)
        offer = await host.input_value("#rtc-out")
        assert len(offer) > 100, offer[:80]

        # Guest pastes the offer and produces the answer payload.
        await click(guest, "#online-battle-open")
        await click(guest, "#online-realtime")
        await click(guest, "#rtc-join")
        await guest.fill("#rtc-join-in", offer)
        await click(guest, "#rtc-join-go")
        await guest.wait_for_selector("#rtc-out", timeout=30000)
        answer = await guest.input_value("#rtc-out")
        assert len(answer) > 100, answer[:80]

        # Host applies the answer; the data channel opens on both sides.
        await host.fill("#rtc-in", answer)
        await click(host, "#rtc-apply")
        await wait_connected(host)
        await wait_connected(guest)

        # Guest receives the invitation over the channel and accepts.
        await click(guest, "#rtc-accept")
        await guest.wait_for_selector("#online-deck-list button", timeout=30000)
        await guest.locator("#online-deck-list button").nth(1).click()
        await placement(guest)
        await host.wait_for_function("document.querySelector('#turn-label').textContent.includes('通信対戦')", timeout=30000)
        label = await host.text_content("#turn-label")
        assert "自分の番" in label, label
        await resolve_initial_mulligan(host, guest)

        # Host ends its turn; the action reaches the guest in realtime.
        await end_turn(host)
        await guest.wait_for_function("document.querySelector('#turn-label').textContent.includes('自分の番')", timeout=30000)
        host_pkg = await package(host)
        guest_pkg = await package(guest)
        assert guest_pkg["headHash"] == host_pkg["headHash"], (guest_pkg["headHash"], host_pkg["headHash"])
        assert len(guest_pkg["actions"]) >= 1

        # Guest ends its turn; the host advances to turn 3.
        await end_turn(guest)
        await host.wait_for_function("document.querySelector('#turn-label').textContent.includes('TURN 3')", timeout=30000)

        # Disconnect, host records a turn offline, then reconnect resyncs.
        await host.evaluate("window.PokecaMobile.onlineRealtime.disconnect()")
        await host.wait_for_function("!window.PokecaMobile.onlineRealtime.connected()", timeout=30000)
        await end_turn(host)
        host_pkg = await package(host)
        guest_pkg = await package(guest)
        assert len(host_pkg["actions"]) == len(guest_pkg["actions"]) + 1, (len(host_pkg["actions"]), len(guest_pkg["actions"]))
        offer2 = await host.evaluate("window.PokecaMobile.onlineRealtime.reconnectHost()")
        answer2 = await guest.evaluate("(offer) => window.PokecaMobile.onlineRealtime.guestAnswer(offer)", offer2)
        await host.evaluate("(answer) => window.PokecaMobile.onlineRealtime.hostApplyAnswer(answer)", answer2)
        await wait_connected(host)
        await wait_connected(guest)
        await guest.wait_for_function(
            "(hash) => window.PokecaMobile.onlineRealtime.package().headHash === hash",
            arg=host_pkg["headHash"], timeout=30000)
        guest_pkg = await package(guest)
        assert guest_pkg["headHash"] == host_pkg["headHash"]
        assert len(guest_pkg["actions"]) == len(host_pkg["actions"])
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online realtime two-device WebRTC battle in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
