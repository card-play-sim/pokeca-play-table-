"""Online async battle (string-exchange lockstep) in real Chromium.

The string-exchange creation entry is hidden in the UI (realtime is
the supported way to start), so this test seeds an in-progress
string-exchange battle at the accepted stage (guest declaration,
bonus draw, and placement done) on both devices. The host resumes
and completes the official setup on the battle screen (opponent
mulligan reveal, bonus draw, placement, placement reveal), the
guest imports the start string and confirms the placement reveal,
and play continues through the actual UI: copy-paste string
exchange (send sheet -> paste import), the save-as-data fallback,
and session reattach after a reload. Broken strings must be
rejected without advancing the battle. Requires an HTTP server for
the repository root (POKECA_TEST_URL, default http://127.0.0.1:8765).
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


BUILD_PACKAGE_JS = r"""
const fs=require('fs'),vm=require('vm');
const sandbox={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
const OB=sandbox.window.Pokeca.onlineBattle;
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const print=(id,count)=>{const r=byId.get(id);if(!r)throw new Error('missing print '+id);return{name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
const deckHost={id:'host-deck',name:'ホストデッキ',cards:[print('45770',4),print('49263',4),print('49460',26),print('49463',26)]};
const deckGuest={id:'guest-deck',name:'ゲストデッキ',cards:[print('45202',4),print('46559',4),print('45770',4),print('49463',48)]};
// Seed 6: host mulligans 0, guest mulligans 1, so the host finalize
// step exercises the guest reveal and the host bonus draw.
const seed=6;
const draft={decks:{host:OB.canonicalDeck(deckHost)},seed,firstPlayer:OB.HOST};
const hp=OB.previewOpening(draft,'host');
const inv=OB.createInvitation({hostDeck:deckHost,seed,firstPlayer:OB.HOST,hostMulligans:hp.attempts.length-1,matchId:'seeded-string-battle',now:'2026-12-20T00:00:00.000Z'});
const gp=OB.previewOpening(inv,'guest',OB.canonicalDeck(deckGuest));
const gPool=[...gp.seven,...gp.bonusCandidates.slice(0,gp.bonus.max)];
const gActive=gPool.find(c=>c.kind==='pokemon'&&c.basic===true);
const gBench=gPool.filter(c=>c.kind==='pokemon'&&c.basic===true&&c.id!==gActive.id).slice(0,2).map(c=>c.id);
const accepted=OB.acceptInvitation(inv,{guestDeck:deckGuest,guestMulligans:gp.attempts.length-1,guestBonusDraw:gp.bonus.max,guestPlacement:{active:gActive.id,bench:gBench},now:'2026-12-20T00:01:00.000Z'});
process.stdout.write(JSON.stringify(accepted));
"""


def build_accepted_package():
    cmd = ["node", "-e", BUILD_PACKAGE_JS]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))


def session_script(pkg, seat):
    session = {"pkg": pkg, "seat": seat}
    return (
        "if(!localStorage.getItem('pokeca-online-session'))"
        "localStorage.setItem('pokeca-online-session', %s);"
        % json.dumps(json.dumps(session))
    )


async def new_page(browser, pw, decks, pkg=None, seat=None):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block", accept_downloads=True)
    await ctx.add_init_script(seed_script(decks))
    if pkg is not None:
        await ctx.add_init_script(session_script(pkg, seat))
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


async def end_turn(page):
    await page.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
    await page.click("#end-turn")
    await page.wait_for_selector("#confirm-dialog[open]", timeout=10000)
    await page.click("#confirm-ok")
    await page.wait_for_selector("#online-code-out", timeout=30000)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    decks = load_decks()
    pkg = build_accepted_package()
    assert pkg["stage"] == "accepted", pkg["stage"]
    assert pkg["mulligans"] == {"host": 0, "guest": 1}, pkg["mulligans"]
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        # Both devices hold the same in-progress string battle; the
        # creation entry is hidden, so play continues from resume.
        _, host, herr = await new_page(browser, pw, decks, pkg, "host")
        _, guest, gerr = await new_page(browser, pw, decks, pkg, "guest")
        await click(host, "#online-battle-open")
        await host.wait_for_selector("#online-resume", timeout=30000)
        assert await host.locator("#online-create").count() == 0, "string create entry must be hidden"
        await click(host, "#online-resume")
        # Host completes the official setup on the battle screen: the
        # guest's mulligan reveal, the bonus draw (the guest
        # mulliganed once more), placement, and the placement reveal.
        await setup_steps(host)
        start_pkg = json.loads(await host.evaluate("()=>localStorage.getItem('pokeca-online-session')"))["pkg"]
        assert start_pkg["stage"] == "playing", start_pkg["stage"]
        assert start_pkg["placements"]["guest"] and start_pkg["placements"]["host"]
        assert start_pkg["bonusDraws"]["host"] == 1, start_pkg["bonusDraws"]
        await wait_online_turn(host, start_pkg["headHash"], 1)
        start_code = await read_code(host)
        await close_sheet(host)
        await end_turn(host)
        f1_code = await read_code(host)
        # Guest imports the start string. Broken or unrelated strings
        # are rejected with a plain reason and do not advance the battle.
        await open_online_import(guest)
        await guest.fill("#online-code-in", "これは対戦の文字列ではない")
        await click(guest, "#online-code-import")
        await guest.wait_for_function(
            "()=>document.querySelector('#online-import-status')?.textContent.includes('取り込めません')",
            timeout=10000,
        )
        await guest.fill("#online-code-in", f1_code[: len(f1_code) // 2])
        await click(guest, "#online-code-import")
        await guest.wait_for_function(
            "()=>document.querySelector('#online-import-status')?.textContent.includes('取り込めません')",
            timeout=10000,
        )
        stored = await guest.evaluate(
            "() => JSON.parse(localStorage.getItem('pokeca-online-session') || 'null')"
        )
        assert stored["pkg"]["stage"] == "accepted" and stored["pkg"]["headHash"] is None, "rejected strings must not advance the battle"
        await guest.fill("#online-code-in", start_code)
        await click(guest, "#online-code-import")
        # The host placement is revealed on the setup screen, then the
        # battle board loads with the host to move.
        await setup_steps(guest, place=False)
        await wait_online_turn(guest, decode_code(start_code)["headHash"], 1, actor="ai")
        # Guest imports the host's turn and ends its own turn.
        await paste_import(guest, f1_code)
        await wait_online_turn(guest, decode_code(f1_code)["headHash"], 2)
        await end_turn(guest)
        f2_code = await read_code(guest)
        # The save-as-data fallback produces the same package.
        f2 = await download_data(guest, "after-guest.json")
        pkg2 = json.loads(Path(f2).read_text())
        assert pkg2["headHash"] == decode_code(f2_code)["headHash"]
        assert len(pkg2["actions"]) >= 2, pkg2["actions"]
        assert pkg2["stage"] == "playing"
        # Guest reloads: the online session must reattach.
        await guest.reload(wait_until="load")
        await wait_online_turn(guest, pkg2["headHash"], 3, actor="ai")
        # Host imports the guest's file from the battle menu.
        await close_sheet(host)
        await click(host, "#menu-open")
        await host.locator("#practice-menu button", has_text="通信対戦").click()
        await click(host, "#online-import")
        await set_import_file(host, f2)
        await wait_online_turn(host, pkg2["headHash"], 3)
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online battle two-device string exchange continuation in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
