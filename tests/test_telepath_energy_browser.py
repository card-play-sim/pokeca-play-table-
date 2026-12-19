"""Telepath Psychic Energy attach selection in real Chromium.

Attaching from hand must ask the player which Basic Psychic Pokemon (up to
two, zero allowed) to bench. Regression coverage for the drag/tap placement
path dispatching the auto-completed action, which benched Pokemon the
player never chose.
"""
import asyncio, json, os
from playwright.async_api import async_playwright

URL = os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765')

SETUP = r'''
async benchFull => {
  const E = Pokeca;
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  const rows = manifest.decks[0].cards;
  const at = rows.findIndex(c => c.name === '基本超エネルギー');
  rows[at] = {name:'テレパス超エネルギー', category:'energy', count: rows[at].count, referenceOfficialCardId:'49712'};
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = E.createReferenceValidationMatch(manifest, {rng, firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  g.turnNumber = 3; g.turnPlayer = 'you'; g.history = []; g.effectStates = [];
  const pools = g.players.map(p => [p.active, ...p.bench, ...p.hand, ...p.deck, ...p.prizeCards].filter(Boolean));
  const take = (i,name) => { const a = pools[i].findIndex(c => c.name === name); if (a<0) throw Error('Missing '+name); return pools[i].splice(a,1)[0]; };
  const mon = c => Object.assign(c, {cardId:c.id, damage:0, enteredTurn:0, energies:[], energyCards:[]});
  g.players.forEach((p,i) => {
    p.active = mon(take(i, i===0 ? 'マシマシラ' : 'ドラメシヤ'));
    p.bench = benchFull && i===0
      ? ['ロケット団のニューラ','シェイミ','ニャースex','ファイアローex','ラティアスex'].map(n=>mon(take(i,n)))
      : [];
    p.hand = i===0 ? [take(i,'テレパス超エネルギー')] : [];
    p.discard = []; p.prizes = 6; p.turnLimits = {supporterUsed:false, abilityUses:{}};
    p.normalEnergyAttached = false;
    p.prizeCards = pools[i].splice(0,6); p.deck = pools[i];
  });
  const basics = g.players[0].deck.filter(c => c.name === 'マシマシラ');
  const loaded = PokecaMobile.port.loadGame(g);
  if (!loaded.ok || loaded.viewError) throw Error(JSON.stringify(loaded));
  const snap = PokecaMobile.port.getSnapshot();
  return {hand: snap.players[0].hand.map(c=>({id:c.id,name:c.name})),
          deckBasics: basics.map(c=>c.id),
          activeId: snap.players[0].active.id,
          bench: snap.players[0].bench.map(c=>c.id)};
}
'''


async def snap(page):
    return await page.evaluate('PokecaMobile.port.getSnapshot()')


async def bench_ids(page):
    return [c['id'] for c in (await snap(page))['players'][0]['bench']]


async def wait_attached(page):
    await page.wait_for_function(
        'PokecaMobile.port.getSnapshot().players[0].active.energyCards.length===1')


async def attach_via_tap(page, info):
    await page.locator(f'#self-hand [data-card-id="{info["hand"][0]["id"]}"]').tap()
    await page.locator(f'#self-active [data-card-id="{info["activeId"]}"]').tap()
    await page.locator('#selection-cards').wait_for(timeout=10000)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        device = dict(p.devices['Pixel 5']); device.pop('default_browser_type', None)
        context = await browser.new_context(**device, service_workers='block')
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded')
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')

        # Choose exactly one: only that Pokemon is benched, and only after
        # the player confirms.
        info = await page.evaluate(SETUP, False)
        assert len(info['deckBasics']) >= 2, info
        await attach_via_tap(page, info)
        assert await bench_ids(page) == []
        first = info['deckBasics'][0]
        await page.locator(f'#selection-cards [data-selection-id="{first}"]').tap()
        assert await bench_ids(page) == []
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await wait_attached(page)
        assert await bench_ids(page) == [first]

        # Confirm with zero selected: energy attaches, nothing is benched.
        info = await page.evaluate(SETUP, False)
        await attach_via_tap(page, info)
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await wait_attached(page)
        assert await bench_ids(page) == []

        # Cancel: the attach itself is abandoned.
        info = await page.evaluate(SETUP, False)
        await attach_via_tap(page, info)
        await page.locator('#sheet-close').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await page.wait_for_timeout(500)
        s = await snap(page)
        assert s['players'][0]['bench'] == []
        assert s['players'][0]['active']['energyCards'] == []
        assert len(s['players'][0]['hand']) == 1

        # Choose two: both are benched.
        info = await page.evaluate(SETUP, False)
        await attach_via_tap(page, info)
        for cid in info['deckBasics'][:2]:
            await page.locator(f'#selection-cards [data-selection-id="{cid}"]').tap()
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await wait_attached(page)
        assert sorted(await bench_ids(page)) == sorted(info['deckBasics'][:2])

        # Drag placement goes through the same selection.
        info = await page.evaluate(SETUP, False)
        src = await page.locator(f'#self-hand [data-card-id="{info["hand"][0]["id"]}"]').bounding_box()
        dst = await page.locator(f'#self-active [data-card-id="{info["activeId"]}"]').bounding_box()
        await page.mouse.move(src['x'] + src['width'] / 2, src['y'] + src['height'] / 2)
        await page.mouse.down()
        await page.mouse.move(dst['x'] + dst['width'] / 2, dst['y'] + dst['height'] / 2, steps=12)
        await page.mouse.up()
        await page.locator('#selection-cards').wait_for(timeout=10000)
        assert await bench_ids(page) == []
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await wait_attached(page)
        assert await bench_ids(page) == []

        # Bench full: the attach still resolves and benches nothing.
        info = await page.evaluate(SETUP, True)
        await attach_via_tap(page, info)
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        await wait_attached(page)
        assert await bench_ids(page) == info['bench']

        assert not errors, errors
        print('TELEPATH_ENERGY_BROWSER_PASS', flush=True)


asyncio.run(main())
