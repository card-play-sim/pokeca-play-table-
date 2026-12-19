"""Online async battle (file-exchange lockstep) in real Chromium.

Two browser contexts act as host and guest devices: host creates an
invitation, guest accepts it, both exchange the continuation mainly as
copy-paste strings through the actual UI (send sheet -> paste import),
with the save-as-data fallback covered once, play turns, and the guest
reloads mid-match to verify session reattach. Broken strings must be
rejected without advancing the battle. Requires an HTTP server for the
repository root (POKECA_TEST_URL, default http://127.0.0.1:8765).
"""
import asyncio
import base64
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


async def resolve_mulligan_choice(page, ready_js, timeout=30000):
    """Resolve the initial mulligan bonus-draw choice when present.

    The player whose opponent mulliganed more often must choose how many
    extra cards to draw before the first turn can proceed. Depending on the
    random seed this choice belongs to the guest (before exporting the
    accepted package) or to the host (after importing it). Returns True
    when a choice was resolved.
    """
    try:
        await page.wait_for_function(
            f"(()=>{{const m=[...document.querySelectorAll('#reference-choice button')]"
            f".some(b=>b.textContent.includes('引き直しにより追加で'));return m||({ready_js});}})()",
            timeout=timeout,
        )
    except Exception as error:
        raise AssertionError(f"Timed out waiting for mulligan choice or readiness; page state: {await diagnostics(page)}") from error
    buttons = page.locator("#reference-choice button", has_text="引き直しにより追加で")
    if await buttons.count():
        await buttons.last.click()  # options ascend 0..n; take the full bonus draw
        return True
    return False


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


def decode_code(code):
    assert code.startswith("POKECA-BATTLE-1:"), code[:60]
    body = code.split(":", 1)[1]
    return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))


async def read_code(page):
    """Read the copy-paste continuation string from the send sheet."""
    await page.wait_for_selector("#online-code-out", timeout=30000)
    text = await page.locator("#sheet-content").inner_text()
    assert "相手に送る文字列" in text, text[:400]
    assert "文字列をコピーする" in text, text[:400]
    code = await page.input_value("#online-code-out")
    decode_code(code)  # must round-trip to a package
    await click(page, "#online-code-copy")
    note = await page.locator("#online-code-note").inner_text()
    assert "コピー" in note, note
    return code


async def paste_import(page, code):
    await open_online_import(page)
    await page.fill("#online-code-in", code)
    await click(page, "#online-code-import")


async def download_data(page, name):
    """Use the fallback save-as-data route inside the collapsed section."""
    await page.evaluate(
        "()=>{const d=document.querySelector('#sheet-content details.rtc-raw');if(d)d.open=true;}"
    )
    return await download_via(page, "#online-download", name)


async def set_import_file(page, path):
    await page.evaluate(
        "()=>{const d=document.querySelector('#sheet-content details.rtc-raw');if(d)d.open=true;}"
    )
    await page.set_input_files("#online-import-file", path)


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
    await page.wait_for_selector("#online-code-out", timeout=30000)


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
        inv_code = await read_code(host)
        # Guest accepts the invitation by pasting the string.
        _, guest, gerr = await new_page(browser, pw, decks)
        await click(guest, "#online-battle-open")
        await click(guest, "#online-import")
        # Broken or unrelated strings are rejected with a plain reason and
        # do not advance the battle.
        await guest.fill("#online-code-in", "これは対戦の文字列ではない")
        await click(guest, "#online-code-import")
        await guest.wait_for_function(
            "()=>document.querySelector('#online-import-status')?.textContent.includes('取り込めません')",
            timeout=10000,
        )
        await guest.fill("#online-code-in", inv_code[: len(inv_code) // 2])
        await click(guest, "#online-code-import")
        await guest.wait_for_function(
            "()=>document.querySelector('#online-import-status')?.textContent.includes('取り込めません')",
            timeout=10000,
        )
        assert await guest.locator("#online-accept").count() == 0
        await guest.fill("#online-code-in", inv_code)
        await click(guest, "#online-code-import")
        await click(guest, "#online-accept")
        await guest.wait_for_selector("#online-deck-list button", timeout=30000)
        await guest.locator("#online-deck-list button").nth(1).click()
        await placement(guest)
        # If the host mulliganed more often, the guest first resolves the
        # bonus-draw choice; recording it opens the send sheet directly.
        if await resolve_mulligan_choice(guest, "!!document.querySelector('#online-wait-export')"):
            await guest.wait_for_selector("#online-code-out", timeout=30000)
        else:
            # The waiting sheet must make both next actions obvious.
            wait_text = await guest.locator("#sheet-content").inner_text()
            assert "対戦の続きを送る" in wait_text, wait_text[:400]
            assert "対戦の続きを取り込む" in wait_text, wait_text[:400]
            await click(guest, "#online-wait-export")
        acc_code = await read_code(guest)
        # Host imports the pasted string and ends its turn.
        await paste_import(host, acc_code)
        await wait_online_turn(host, decode_code(acc_code)["headHash"], 1)
        # If the guest mulliganed more often, the host resolves the
        # bonus-draw choice before the first turn can be played.
        await resolve_mulligan_choice(host, "!!document.querySelector('#end-turn') && !document.querySelector('#end-turn').disabled")
        await end_turn(host)
        f2_code = await read_code(host)
        # Guest imports the pasted string and ends its turn.
        await paste_import(guest, f2_code)
        await wait_online_turn(guest, decode_code(f2_code)["headHash"], 2)
        await end_turn(guest)
        f3_code = await read_code(guest)
        # The save-as-data fallback produces the same package.
        f3 = await download_data(guest, "after-guest.json")
        pkg = json.loads(Path(f3).read_text())
        assert pkg["headHash"] == decode_code(f3_code)["headHash"]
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
        await set_import_file(host, f3)
        await wait_online_turn(host, json.loads(Path(f3).read_text())["headHash"], 3)
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online battle two-device file exchange in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
