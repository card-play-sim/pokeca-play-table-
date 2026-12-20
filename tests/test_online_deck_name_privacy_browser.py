"""Opponent deck-name privacy in real Chromium (string-exchange flow).

Deck names often reveal the deck's contents, so during the battle
each device may only ever show its own deck name. The string-exchange
creation entry is hidden, so this test seeds an in-progress
string-exchange battle at the accepted stage on both devices
(package-level invitation privacy is covered by
tests/online-battle-deck-name-privacy.test.cjs), completes the
battle-screen setup through the UI, and asserts:
- the continuation data file carries neither deck name;
- each device's menus, setup screens, and battle screen show its
  own deck name and never the opponent's.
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


BUILD_PACKAGE_JS = r"""
const fs=require('fs'),vm=require('vm');
const sandbox={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
const OB=sandbox.window.Pokeca.onlineBattle;
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const print=(id,count)=>{const r=byId.get(id);if(!r)throw new Error('missing print '+id);return{name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
const deckHost={id:process.argv[1],name:process.argv[3],cards:[print('45770',4),print('49263',4),print('49460',26),print('49463',26)]};
const deckGuest={id:process.argv[2],name:process.argv[4],cards:[print('45202',4),print('46559',4),print('45770',4),print('49463',48)]};
// Seed 6: host mulligans 0, guest mulligans 1, so the host setup
// screen shows the guest's revealed hand and placement.
const seed=6;
const draft={decks:{host:OB.canonicalDeck(deckHost)},seed,firstPlayer:OB.HOST};
const hp=OB.previewOpening(draft,'host');
const inv=OB.createInvitation({hostDeck:deckHost,seed,firstPlayer:OB.HOST,hostMulligans:hp.attempts.length-1,matchId:'privacy-seeded-battle',now:'2026-12-20T00:00:00.000Z'});
const gp=OB.previewOpening(inv,'guest',OB.canonicalDeck(deckGuest));
const gPool=[...gp.seven,...gp.bonusCandidates.slice(0,gp.bonus.max)];
const gActive=gPool.find(c=>c.kind==='pokemon'&&c.basic===true);
const gBench=gPool.filter(c=>c.kind==='pokemon'&&c.basic===true&&c.id!==gActive.id).slice(0,2).map(c=>c.id);
const accepted=OB.acceptInvitation(inv,{guestDeck:deckGuest,guestMulligans:gp.attempts.length-1,guestBonusDraw:gp.bonus.max,guestPlacement:{active:gActive.id,bench:gBench},now:'2026-12-20T00:01:00.000Z'});
process.stdout.write(JSON.stringify(accepted));
"""


def build_accepted_package(host_id, guest_id):
    cmd = ["node", "-e", BUILD_PACKAGE_JS, host_id, guest_id, HOST_NAME, GUEST_NAME]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))


def session_script(pkg, seat):
    session = {"pkg": pkg, "seat": seat}
    return (
        "if(!localStorage.getItem('pokeca-online-session'))"
        "localStorage.setItem('pokeca-online-session', %s);"
        % json.dumps(json.dumps(session))
    )


async def new_page(browser, pw, deck, name, pkg=None, seat=None):
    device = {k: v for k, v in pw.devices["Pixel 5"].items() if k != "default_browser_type"}
    ctx = await browser.new_context(**device, service_workers="block", accept_downloads=True)
    await ctx.add_init_script(seed_script(deck, name))
    if pkg is not None:
        await ctx.add_init_script(session_script(pkg, seat))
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


async def end_turn(page):
    await page.wait_for_selector("#end-turn:not([disabled])", timeout=30000)
    await page.click("#end-turn")
    await page.wait_for_selector("#confirm-dialog[open]", timeout=10000)
    await page.click("#confirm-ok")
    await page.wait_for_selector("#online-code-out", timeout=30000)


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
    pkg = build_accepted_package(decks[0]["id"], decks[1]["id"])
    assert pkg["stage"] == "accepted", pkg["stage"]
    pkg_text = json.dumps(pkg)
    assert HOST_NAME not in pkg_text and GUEST_NAME not in pkg_text, "seeded package must not carry deck names"
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        # Host device: menu shows its own deck name only.
        _, host, herr = await new_page(browser, pw, decks[0], HOST_NAME, pkg, "host")
        await open_online_menu(host)
        menu = await sheet_text(host)
        assert HOST_NAME in menu, f"host menu shows its own deck name: {menu}"
        assert GUEST_NAME not in menu, f"host menu must not show the guest deck name: {menu}"
        # Host resumes into the battle-screen setup: the guest's
        # revealed hand and placement are shown, never its deck name.
        # The continuation data carries neither deck name and the
        # battle screen stays clean.
        await click(host, "#online-resume")
        await host.wait_for_selector("#battle-setup-screen", timeout=30000)
        body = await body_text(host)
        assert GUEST_NAME not in body, "host setup screen must not show the guest deck name"
        await setup_steps(host)
        await host.wait_for_function(
            "() => (document.querySelector('#turn-label')?.textContent || '').includes('通信対戦')",
            timeout=30000,
        )
        body = await body_text(host)
        assert GUEST_NAME not in body, "host battle screen must not show the guest deck name"
        start_code = await host.input_value("#online-code-out")
        await host.evaluate("(()=>{const s=document.querySelector('#sheet');if(s&&s.open)s.close();})()")
        await host.wait_for_timeout(200)
        await end_turn(host)
        cont = await download_via(host, "#online-download", "continuation.json")
        cont_text = Path(cont).read_text()
        assert HOST_NAME not in cont_text and GUEST_NAME not in cont_text, "continuation data must not carry deck names"

        # Guest device: menu shows its own deck name only.
        _, guest, gerr = await new_page(browser, pw, decks[1], GUEST_NAME, pkg, "guest")
        await open_online_menu(guest)
        menu = await sheet_text(guest)
        assert GUEST_NAME in menu, f"guest menu shows its own deck name: {menu}"
        assert HOST_NAME not in menu, f"guest menu must not show the host deck name: {menu}"
        # Guest imports the start string: the placement-reveal setup
        # screen, the battle screen, and the menu still never reveal
        # the host deck name.
        await click(guest, "#online-import")
        await guest.fill("#online-code-in", start_code)
        await click(guest, "#online-code-import")
        await guest.wait_for_selector("#battle-setup-screen", timeout=30000)
        body = await body_text(guest)
        assert HOST_NAME not in body, "guest setup screen must not show the host deck name"
        await setup_steps(guest, place=False)
        await guest.wait_for_function(
            "() => (document.querySelector('#turn-label')?.textContent || '').includes('通信対戦')",
            timeout=30000,
        )
        # Guest also imports the host's continuation file.
        await open_online_menu(guest)
        await click(guest, "#online-import")
        await guest.evaluate(
            "()=>{const d=document.querySelector('#sheet-content details.rtc-raw');if(d)d.open=true;}"
        )
        await guest.set_input_files("#online-import-file", cont)
        await guest.wait_for_function(
            "() => (document.querySelector('#turn-label')?.textContent || '').includes('通信対戦')",
            timeout=30000,
        )
        body = await body_text(guest)
        assert HOST_NAME not in body, "guest battle screen must not show the host deck name"
        await open_online_menu(guest)
        menu = await sheet_text(guest)
        assert GUEST_NAME in menu, f"guest menu shows its own deck name: {menu}"
        assert HOST_NAME not in menu, f"guest menu must not show the host deck name: {menu}"
        assert not herr, herr
        assert not gerr, gerr
        await browser.close()
    print("PASS online deck-name privacy in Chromium")


if __name__ == "__main__":
    asyncio.run(main())
