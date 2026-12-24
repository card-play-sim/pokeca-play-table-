"""Online realtime disconnect recovery regressions in real Chromium.

Runs the full realtime flow against a fake RTCPeerConnection bridged
over BroadcastChannel (tests/fake-rtc.js), so the disconnect paths are
exercised deterministically even where real ICE cannot complete.

Covered:
- an ICE flap (disconnected -> checking -> disconnected) must still
  surface the recovery dialog: the disconnect grace timer used to keep
  a stale handle after its callback no-oped during 'checking', so the
  second disconnect never armed a timer and the phase stayed parked at
  'disconnected' forever — a frozen battle screen with no way forward;
- the recovery dialog always offers a way out: discarding the match
  from the dialog clears the saved session;
- reloading the page mid-battle (the OS killed the app) restores the
  board together with the recovery dialog instead of a silently
  unconnected battle screen.

Requires an HTTP server for the repository root (POKECA_TEST_URL).
"""
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_online_realtime_browser as T  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")
FAKE_RTC = (Path(__file__).resolve().parent / "fake-rtc.js").read_text()


PAGES = []


async def _bridge(source, payload):
    # Forward one fake-RTC message to every other page in the test.
    for page in list(PAGES):
        if page is source["page"]:
            continue
        try:
            await page.evaluate(
                "(m) => window.__fakeBridgeReceive && window.__fakeBridgeReceive(m)", payload)
        except Exception:
            pass


async def new_page(browser, pw, decks):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block")
    await ctx.expose_binding("fakeRtcBridge", _bridge)
    await ctx.add_init_script(T.seed_script(decks))
    await ctx.add_init_script(FAKE_RTC)
    await ctx.add_init_script(
        "window.__POKECA_RTC_DISCONNECT_GRACE_MS__ = 600;"
        "window.__POKECA_RTC_TIMEOUT_MS__ = 60000;")
    page = await ctx.new_page()
    PAGES.append(page)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(URL + "/index.html", wait_until="load")
    await page.wait_for_selector("#online-battle-open", timeout=30000)
    return ctx, page, errors


async def setup_match(browser, pw, decks):
    hctx, host, herr = await new_page(browser, pw, decks)
    gctx, guest, gerr = await new_page(browser, pw, decks)
    await T.click(host, "#online-battle-open")
    await T.click(host, "#online-realtime")
    await T.click(host, "#rtc-create")
    await host.wait_for_selector("#online-deck-list button", timeout=30000)
    await host.locator("#online-deck-list button").first.click()
    await host.wait_for_selector("#setup-first-you", timeout=30000)
    await host.click("#setup-first-you")
    await T.setup_steps(host, place=False)
    await host.wait_for_selector("#rtc-next", timeout=30000)
    await host.locator(".rtc-raw summary").click()
    await host.wait_for_selector("#rtc-out", timeout=30000)
    offer = await host.input_value("#rtc-out")
    await T.click(host, "#rtc-next")
    await T.click(guest, "#online-battle-open")
    await T.click(guest, "#online-realtime")
    await T.click(guest, "#rtc-join")
    await guest.fill("#rtc-join-in", offer)
    await T.click(guest, "#rtc-join-go")
    await guest.wait_for_selector("#rtc-next", timeout=30000)
    await guest.locator(".rtc-raw summary").click()
    await guest.wait_for_selector("#rtc-out", timeout=30000)
    answer = await guest.input_value("#rtc-out")
    await host.fill("#rtc-in", answer)
    await T.click(host, "#rtc-apply")
    await T.wait_connected(host)
    await T.wait_connected(guest)
    await T.click(guest, "#rtc-accept")
    await guest.wait_for_selector("#online-deck-list button", timeout=30000)
    await guest.locator("#online-deck-list button").nth(1).click()
    await T.setup_steps(guest)
    await T.setup_steps(host)
    await T.setup_steps(guest, place=False)
    host_pkg = await T.package(host)
    assert host_pkg["stage"] == "playing", host_pkg["stage"]
    await T.wait_online_board(host, host_pkg["headHash"], 1)
    await T.end_turn(host)
    host_pkg = await T.package(host)
    await T.wait_online_board(guest, host_pkg["headHash"], 2)
    return (hctx, host, herr), (gctx, guest, gerr)


async def flap_ice(page):
    """disconnected -> checking (longer than the grace window) ->
    disconnected, with the channel left open: the classic flaky-mobile
    pattern that used to strand the phase at 'disconnected'."""
    await page.evaluate("""() => {
      const pc = window.__fakePc;
      pc.iceConnectionState = 'disconnected';
      pc.oniceconnectionstatechange();
    }""")
    await page.wait_for_function(
        "window.PokecaMobile.onlineRealtime.debug().phase === 'disconnected'", timeout=10000)
    await page.wait_for_timeout(250)
    await page.evaluate("""() => {
      const pc = window.__fakePc;
      pc.iceConnectionState = 'checking';
      pc.oniceconnectionstatechange();
    }""")
    # Let the first grace timer fire while the phase is 'connecting'.
    await page.wait_for_timeout(900)
    await page.evaluate("""() => {
      const pc = window.__fakePc;
      pc.iceConnectionState = 'disconnected';
      pc.oniceconnectionstatechange();
    }""")


async def scenario_flap_and_discard(browser, pw, decks):
    (hctx, host, herr), (gctx, guest, gerr) = await setup_match(browser, pw, decks)
    await flap_ice(host)
    # The recovery dialog must appear even though the first grace timer
    # was consumed by the flap.
    await host.wait_for_selector("#rtc-recovery[open]", timeout=20000)
    assert await host.inner_text("#resume-title") == "接続が切れました"
    # The dialog always offers a way out: discard the match from here.
    await T.click(host, "#resume-discard")
    await host.wait_for_selector("#confirm-dialog[open]", timeout=10000)
    await T.click(host, "#confirm-ok")
    await host.wait_for_selector("#rtc-recovery", state="detached", timeout=15000)
    await host.wait_for_function(
        "localStorage.getItem('pokeca-online-session') === null", timeout=15000)
    assert await host.evaluate("window.PokecaMobile.onlineRealtime.package()") is None
    assert not herr, herr
    await hctx.close()
    await gctx.close()
    print("PASS flap -> recovery dialog -> discard exit", flush=True)


async def scenario_reload(browser, pw, decks):
    (hctx, host, herr), (gctx, guest, gerr) = await setup_match(browser, pw, decks)
    await host.reload(wait_until="load")
    # The restored battle must come back with the recovery dialog, not
    # as a silently unconnected board.
    await host.wait_for_selector("#rtc-recovery[open]", timeout=30000)
    assert await host.inner_text("#resume-title") == "接続が切れました"
    assert await host.locator("#resume-discard").count() == 1
    assert not herr, herr
    await hctx.close()
    await gctx.close()
    print("PASS reload mid-battle -> recovery dialog", flush=True)


async def main():
    decks = T.load_decks()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),
            args=["--disable-features=WebRtcHideLocalIpsWithMdns"])
        await scenario_flap_and_discard(browser, pw, decks)
        await scenario_reload(browser, pw, decks)
        await browser.close()
    print("PASS online realtime disconnect recovery in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
