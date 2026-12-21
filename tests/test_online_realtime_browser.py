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


async def online_engine_state(page):
    return await page.evaluate("""() => {
      const pkg = window.PokecaMobile?.onlineRealtime?.package?.();
      const snap = window.PokecaMobile?.port?.getSnapshot?.();
      if (!pkg || !snap) return {ready: false, pkg: !!pkg, snap: !!snap};
      const seat = pkg && JSON.parse(localStorage.getItem('pokeca-online-session') || 'null')?.seat;
      const actor = snap.pendingPrizeSelection?.playerId || snap.pendingReferenceChoice?.playerId || snap.turnPlayer;
      return {
        ready: true,
        seat,
        storedHead: pkg.headHash,
        storedActions: pkg.actions.length,
        boardHead: seat ? window.Pokeca.onlineBattle.canonicalHashOfLocal(snap, seat) : null,
        turnNumber: snap.turnNumber,
        turnPlayer: snap.turnPlayer,
        actor,
        pendingChoice: snap.pendingReferenceChoice?.kind || null,
        label: document.querySelector('#turn-label')?.textContent || '',
      };
    }""")


async def wait_online_board(page, head_hash, turn_number, actor="you", timeout=30000):
    """Wait until a realtime package is actually applied to the board.

    The turn label alone is not a reliable signal: it can still show the
    pre-match practice board (or the previous turn) after the package
    arrives. Require the session package head, the live board hash, and
    the engine actor (pending-choice owner or turn player) to agree.
    Pass actor=None to only require the board to be applied at the given
    turn (used before the initial mulligan choice is resolved, when the
    choice may belong to either side). At that point the engine state is
    turn 1 with the first player as turnPlayer and, when the mulligan
    counts differ, a pending MULLIGAN choice owned by either side; the
    turnPlayer does not change while that choice is unresolved.

    The None case is sent to the page as the string sentinel "any":
    Playwright's wait_for_function argument serialization turns a null
    object value into undefined, so an `expected.actor === null` check
    in the page would never match and the wait would time out even
    though the board state already satisfies the condition.
    """
    try:
        await page.wait_for_function(
            """(expected) => {
              const pkg = window.PokecaMobile?.onlineRealtime?.package?.();
              const snap = window.PokecaMobile?.port?.getSnapshot?.();
              const stored = (() => { try { return JSON.parse(localStorage.getItem('pokeca-online-session') || 'null'); } catch { return null; } })();
              if (!pkg || !snap || !stored?.seat) return false;
              if (pkg.headHash !== expected.head) return false;
              if (window.Pokeca.onlineBattle.canonicalHashOfLocal(snap, stored.seat) !== expected.head) return false;
              if (snap.turnNumber !== expected.turn) return false;
              if (expected.actor === 'any') return snap.turnPlayer === 'you';
              const actor = snap.pendingPrizeSelection?.playerId || snap.pendingReferenceChoice?.playerId || snap.turnPlayer;
              return actor === expected.actor;
            }""",
            arg={"head": head_hash, "turn": turn_number, "actor": "any" if actor is None else actor},
            timeout=timeout,
        )
    except Exception as error:
        raise AssertionError(
            f"Realtime package not applied (head={head_hash}, turn={turn_number}, actor={actor}); "
            f"engine state: {await online_engine_state(page)}; page state: {await diagnostics(page)}"
        ) from error
    state = await online_engine_state(page)
    assert state["boardHead"] == head_hash and state["turnNumber"] == turn_number, state
    if actor is not None:
        assert state["actor"] == actor, state
    assert "通信対戦" in state["label"], state
    assert ("自分の番" in state["label"]) == (state["turnPlayer"] == "you"), state
    return state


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

        await host.evaluate("""() => {
          const create=RTCPeerConnection.prototype.createDataChannel;
          RTCPeerConnection.prototype.createDataChannel=function(...args){
            window.testPC=this;
            return window.testChannel=create.apply(this,args);
          };
        }""")
        # Host creates a realtime match and shows the offer payload.
        await click(host, "#online-battle-open")
        await click(host, "#online-realtime")
        await click(host, "#rtc-create")
        await host.wait_for_selector("#online-deck-list button", timeout=30000)
        await host.locator("#online-deck-list button").first.click()
        await host.wait_for_selector("#setup-first-you", timeout=30000)
        await host.click("#setup-first-you")
        await setup_steps(host, place=False)
        # Wizard step 1: only the send actions are shown; step 2 stays hidden.
        await host.wait_for_selector("#rtc-next", timeout=30000)
        assert await host.locator("#rtc-step2").is_hidden()
        await host.locator(".rtc-raw summary").click()
        await host.wait_for_selector("#rtc-out", timeout=30000)
        offer = await host.input_value("#rtc-out")
        assert len(offer) > 100, offer[:80]
        # The invite sheet must offer session discard while a session exists.
        assert await host.locator("#rtc-discard").count() == 1, "discard button on host invite sheet"
        assert await host.locator("#rtc-regenerate").count() == 1, "regenerate button on host invite sheet"
        await click(host, "#rtc-next")
        assert await host.locator("#rtc-step2").is_visible()
        assert await host.locator("#rtc-step1").is_hidden()
        # The paste field sits below its label without overlapping it.
        label_box = await host.locator("label.rtc-field", has=host.locator("#rtc-in")).bounding_box()
        field_box = await host.locator("#rtc-in").bounding_box()
        assert label_box and field_box and field_box["y"] >= label_box["y"] and field_box["width"] > 200, (label_box, field_box)

        # Guest pastes the offer and produces the answer payload.
        await click(guest, "#online-battle-open")
        await click(guest, "#online-realtime")
        await click(guest, "#rtc-join")
        await guest.fill("#rtc-join-in", offer)
        await click(guest, "#rtc-join-go")
        await guest.wait_for_selector("#rtc-next", timeout=30000)
        assert await guest.locator("#rtc-step2").is_hidden()
        await guest.locator(".rtc-raw summary").click()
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
        await setup_steps(guest)
        # The host receives the acceptance and finishes its own setup on
        # the battle screen; the start message then reveals the host
        # placement to the guest.
        await setup_steps(host)
        await setup_steps(guest, place=False)
        host_pkg = await package(host)
        assert host_pkg["stage"] == "playing", host_pkg["stage"]
        assert host_pkg["placements"]["guest"] and host_pkg["placements"]["host"]
        await wait_online_board(host, host_pkg["headHash"], 1)

        # Host ends its turn; the action reaches the guest in realtime.
        await end_turn(host)
        host_pkg = await package(host)
        await wait_online_board(guest, host_pkg["headHash"], 2)
        guest_pkg = await package(guest)
        assert guest_pkg["headHash"] == host_pkg["headHash"], (guest_pkg["headHash"], host_pkg["headHash"])
        assert len(guest_pkg["actions"]) >= 1
        receipt = guest.locator("#opponent-action-replay[data-online]")
        await receipt.wait_for(state="visible", timeout=5000)
        assert await receipt.evaluate("el => getComputedStyle(el).pointerEvents") == "none"
        assert "相手の行動" in await receipt.inner_text()

        # ICE can recover without another channel open event.
        await host.evaluate("""() => {
          const pc=window.testPC;
          Object.defineProperty(pc,'iceConnectionState',{value:'disconnected',configurable:true});
          pc.oniceconnectionstatechange();
          if(PokecaMobile.onlineRealtime.debug().phase!=='disconnected')throw Error('missing outage');
          delete pc.iceConnectionState;
          pc.oniceconnectionstatechange();
        }""")
        await host.wait_for_function("PokecaMobile.onlineRealtime.status().includes('対戦できます')", timeout=10000)
        assert (await package(host))["headHash"] == guest_pkg["headHash"]
        # Real channel shutdown with the underlying peer still connected.
        await host.evaluate("() => {window.oldChannel=window.testChannel;window.oldChannel.close()}")
        await host.wait_for_function("window.testChannel!==window.oldChannel && PokecaMobile.onlineRealtime.status().includes('対戦できます')", timeout=15000)
        await guest.wait_for_function("PokecaMobile.onlineRealtime.status().includes('対戦できます')", timeout=15000)
        assert (await package(host))["headHash"] == (await package(guest))["headHash"]

        # Guest ends its turn; the host advances to turn 3.
        await end_turn(guest)
        guest_pkg = await package(guest)
        await wait_online_board(host, guest_pkg["headHash"], 3)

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
        await wait_online_board(guest, host_pkg["headHash"], 4)
        guest_pkg = await package(guest)
        assert guest_pkg["headHash"] == host_pkg["headHash"]
        assert len(guest_pkg["actions"]) == len(host_pkg["actions"])

        # Full disconnect. Both users follow only the visible three-step flow.
        before = []
        for page in (host, guest):
            before.append(await page.evaluate("""() => {
              window.__POKECA_RTC_DISCONNECT_GRACE_MS__=500;
              Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
                writeText:async text=>{window.copied=text}
              }});
              const s=PokecaMobile.port.getSnapshot();
              return [s.players,s.history, PokecaMobile.onlineRealtime.package().actions];
            }"""))
        await host.evaluate("PokecaMobile.onlineRealtime.disconnect()")
        for page in (host, guest):
            await page.wait_for_selector('#rtc-recovery[open]', timeout=20000)
            assert await page.inner_text('#resume-title') == '接続が切れました'
            assert await page.locator('#resume-next').bounding_box() is not None
            assert (await page.locator('#resume-next').bounding_box())['height'] >= 52
            assert await page.inner_text('#resume-next') == 'つなぎ直す'
        assert 'お待ちください' in await guest.inner_text('#rtc-recovery')
        await click(host, '#resume-next')
        await host.wait_for_selector('#resume-text[readonly]', timeout=15000)
        await click(host, '#resume-next')
        offer = await host.evaluate('window.copied')
        await click(host, '#resume-next')
        await click(guest, '#resume-next')
        await guest.fill('#resume-text','invalid')
        await click(guest, '#resume-next')
        await guest.wait_for_selector('#resume-note:not(:empty)')
        await guest.fill('#resume-text',offer)
        await click(guest, '#resume-next')
        await guest.wait_for_selector('#resume-text[readonly]', timeout=15000)
        await click(guest, '#resume-next')
        answer = await guest.evaluate('window.copied')
        await click(guest, '#resume-next')
        for text in (offer,answer):
            import base64
            body=json.loads(base64.urlsafe_b64decode(text+'='*(-len(text)%4)))
            assert set(body)=={'format','version','role','sdp','matchId','offerId'}
            assert set(body['sdp'])=={'type','sdp'}
        await host.fill('#resume-text',answer2)
        await click(host, '#resume-next')
        await host.wait_for_selector('#resume-note:not(:empty)')
        await host.fill('#resume-text',answer)
        await click(host, '#resume-next')
        for i,page in enumerate((host,guest)):
            await page.wait_for_selector('#rtc-recovery',state='detached',timeout=30000)
            await wait_connected(page)
            after=await page.evaluate("""() => {
              const s=PokecaMobile.port.getSnapshot();
              return [s.players,s.history,PokecaMobile.onlineRealtime.package().actions];
            }""")
            assert before[i]==after, 'board, hands, prizes or history changed'
        await end_turn(guest)
        guest_pkg=await package(guest)
        await wait_online_board(host,guest_pkg['headHash'],5)

        # Discarding from the realtime menu clears the saved session and
        # the PeerConnection after confirmation.
        await click(host, "#battle-home")
        await host.wait_for_selector("#online-battle-open", timeout=30000)
        await click(host, "#online-battle-open")
        await click(host, "#online-realtime")
        assert await host.locator("#rtc-discard").count() == 1, "discard button on realtime menu"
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
    print("PASS online realtime two-device WebRTC battle in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
