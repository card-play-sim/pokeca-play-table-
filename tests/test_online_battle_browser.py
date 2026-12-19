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


async def diagnostics(page):
    return await page.evaluate("""() => {
      const q = s => document.querySelector(s);
      const el = q('#online-wait-export');
      const stored = (() => { try { return JSON.parse(localStorage.getItem('pokeca-online-session') || 'null'); } catch { return null; } })();
      return {
        sheetOpen: !!q('#sheet')?.open,
        sheetTitle: q('#sheet-title')?.textContent || '',
        sheetText: (q('#sheet-content')?.innerText || '').slice(0, 800),
        referenceButtons: [...document.querySelectorAll('#reference-choice button')].map(b => b.textContent.trim()),
        waitExport: el ? { visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length), disabled: el.disabled } : null,
        openingStart: q('#opening-start') ? { disabled: q('#opening-start').disabled, text: q('#opening-start').textContent } : null,
        toast: q('#toast')?.textContent || '',
        turn: q('#turn-label')?.textContent || '',
        storedStage: stored?.pkg?.stage || null,
        storedActions: stored?.pkg?.actions?.length ?? null,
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
      const stored = (() => { try { return JSON.parse(localStorage.getItem('pokeca-online-session') || 'null'); } catch { return null; } })();
      const snap = window.PokecaMobile?.port?.getSnapshot?.();
      if (!stored?.pkg || !snap) return {ready: false, stored: !!stored?.pkg, snap: !!snap};
      const actor = snap.pendingPrizeSelection?.playerId || snap.pendingReferenceChoice?.playerId || snap.turnPlayer;
      return {
        ready: true,
        seat: stored.seat,
        storedHead: stored.pkg.headHash,
        storedActions: stored.pkg.actions.length,
        boardHead: window.Pokeca.onlineBattle.canonicalHashOfLocal(snap, stored.seat),
        turnNumber: snap.turnNumber,
        turnPlayer: snap.turnPlayer,
        actor,
        pendingChoice: snap.pendingReferenceChoice?.kind || null,
        label: document.querySelector('#turn-label')?.textContent || '',
      };
    }""")


async def wait_online_turn(page, head_hash, turn_number, actor="you", timeout=30000):
    """Wait until an imported package is actually applied to the board.

    The turn label alone is not a reliable signal: after the file input
    fires it can still show the pre-import board (for example the guest's
    "TURN 1 · 相手の番" while the guest holds the initial mulligan
    choice), so a label-only wait can read a stale turn. Require the
    stored package head, the live board hash, and the engine actor
    (pending-choice owner or turn player) to agree instead.
    """
    try:
        await page.wait_for_function(
            """(expected) => {
              const stored = (() => { try { return JSON.parse(localStorage.getItem('pokeca-online-session') || 'null'); } catch { return null; } })();
              const snap = window.PokecaMobile?.port?.getSnapshot?.();
              if (!stored?.pkg || !snap) return false;
              if (stored.pkg.headHash !== expected.head) return false;
              if (window.Pokeca.onlineBattle.canonicalHashOfLocal(snap, stored.seat) !== expected.head) return false;
              const actor = snap.pendingPrizeSelection?.playerId || snap.pendingReferenceChoice?.playerId || snap.turnPlayer;
              return snap.turnNumber === expected.turn && actor === expected.actor;
            }""",
            arg={"head": head_hash, "turn": turn_number, "actor": actor},
            timeout=timeout,
        )
    except Exception as error:
        raise AssertionError(
            f"Online package not applied (head={head_hash}, turn={turn_number}, actor={actor}); "
            f"engine state: {await online_engine_state(page)}; page state: {await diagnostics(page)}"
        ) from error
    state = await online_engine_state(page)
    assert state["actor"] == actor and state["turnNumber"] == turn_number, state
    assert state["boardHead"] == head_hash, state
    assert "通信対戦" in state["label"], state
    assert ("自分の番" in state["label"]) == (state["turnPlayer"] == "you"), state
    return state


async def close_sheet(page):
    await page.evaluate("(()=>{const s=document.querySelector('#sheet');if(s&&s.open)s.close();})()")
    await page.wait_for_timeout(200)


async def open_online_import(page):
    """Open the online import sheet from the deck list or the battle menu.

    After resolving an initial mulligan choice the guest is left on the
    battle view, where the deck-list entry is hidden; the battle menu
    exposes the same import flow.
    """
    await close_sheet(page)
    deck_entry_visible = await page.evaluate(
        "()=>{const e=document.querySelector('#online-battle-open');"
        "return !!(e&&(e.offsetWidth||e.offsetHeight||e.getClientRects().length));}"
    )
    if deck_entry_visible:
        await click(page, "#online-battle-open")
    else:
        await click(page, "#menu-open")
        await page.locator("#practice-menu button", has_text="通信対戦").click()
    await click(page, "#online-import")


async def download_via(page, sel, name):
    async with page.expect_download(timeout=30000) as dl:
        await page.click(sel)
    path = OUT / name
    await (await dl.value).save_as(str(path))
    return str(path)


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
        await host.wait_for_selector("#setup-first-you", timeout=30000)
        await host.click("#setup-first-you")
        await setup_steps(host, place=False)
        inv = await download_via(host, "#online-download", "invitation.json")
        # Guest accepts and returns the started package.
        _, guest, gerr = await new_page(browser, pw, decks)
        await click(guest, "#online-battle-open")
        await click(guest, "#online-import")
        await guest.set_input_files("#online-import-file", inv)
        await click(guest, "#online-accept")
        await guest.wait_for_selector("#online-deck-list button", timeout=30000)
        await guest.locator("#online-deck-list button").nth(1).click()
        await setup_steps(guest)
        await guest.wait_for_selector("#online-download", timeout=30000)
        acc = await download_via(guest, "#online-download", "accepted.json")
        # Host imports the acceptance, finishes its own setup (bonus and
        # placement, then the placement reveal), and the battle starts.
        await open_online_import(host)
        await host.set_input_files("#online-import-file", acc)
        await setup_steps(host)
        start_pkg = json.loads(await host.evaluate("()=>localStorage.getItem('pokeca-online-session')"))["pkg"]
        assert start_pkg["stage"] == "playing", start_pkg["stage"]
        assert start_pkg["placements"]["guest"] and start_pkg["placements"]["host"]
        await wait_online_turn(host, start_pkg["headHash"], 1)
        # The start file goes to the guest; the host then plays turn 1.
        start_file = await download_via(host, "#online-download", "started.json")
        await close_sheet(host)
        await end_turn(host)
        f2 = await download_via(host, "#online-download", "after-host.json")
        # Guest imports the start file: the host placement is revealed on
        # the setup screen, then the battle board loads.
        await open_online_import(guest)
        await guest.set_input_files("#online-import-file", start_file)
        await setup_steps(guest, place=False)
        await wait_online_turn(guest, json.loads(Path(start_file).read_text())["headHash"], 1, actor="ai")
        # Guest imports the host's turn and ends its own turn.
        await open_online_import(guest)
        await guest.set_input_files("#online-import-file", f2)
        await wait_online_turn(guest, json.loads(Path(f2).read_text())["headHash"], 2)
        await end_turn(guest)
        f3 = await download_via(guest, "#online-download", "after-guest.json")
        pkg = json.loads(Path(f3).read_text())
        assert len(pkg["actions"]) >= 2, pkg["actions"]
        assert pkg["stage"] == "playing"
        # Guest reloads: the online session must reattach.
        await guest.reload(wait_until="load")
        await wait_online_turn(guest, pkg["headHash"], 3, actor="ai")
        # Host imports the guest's file from the battle menu.
        await close_sheet(host)
        await click(host, "#menu-open")
        await host.locator("#practice-menu button", has_text="通信対戦").click()
        await click(host, "#online-import")
        await host.set_input_files("#online-import-file", f3)
        await wait_online_turn(host, json.loads(Path(f3).read_text())["headHash"], 3)
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online battle two-device file exchange in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
