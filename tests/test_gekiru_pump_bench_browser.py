"""Gekiryu Pump Bench snipe against a Terastal Pokemon ex in real Chromium.

The Terastal rule prevents attack damage to a Benched Terastal Pokemon ex,
so sniping Dragapult ex with げきりゅうポンプ deals no Bench damage. That
used to look like the snipe simply failed: the Bench selection gave no hint
the target was protected and the result showed no reason. The selection
must mark the protected target, the Bench sheet must appear after the
energy choice, and a prevented snipe must record why.
"""
import asyncio, os
from playwright.async_api import async_playwright

URL = os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765')

SETUP = r'''
async (expanded=false) => {
  const E = Pokeca;
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  const swap = (deck, from, to, id, cat) => {
    const at = deck.cards.findIndex(c => c.name === from);
    if (at < 0) throw Error('Missing row ' + from);
    deck.cards[at] = {name: to, category: cat, count: deck.cards[at].count, referenceOfficialCardId: id};
  };
  swap(manifest.decks[0], 'メガガルーラex', 'オーガポン いどのめんex', '45729', 'pokemon');
  swap(manifest.decks[0], '基本超エネルギー', '基本水エネルギー', '49461', 'energy');
  swap(manifest.decks[0], '基本悪エネルギー', '基本水エネルギー', '49461', 'energy');
  swap(manifest.decks[1], 'ドロンチ', 'カビゴン', '45501', 'pokemon');
  if(expanded){
    const zero=E.getReferenceEffectCatalog({includeExtensions:true}).records.find(r=>r.deckName==='ゼロの大空洞');
    swap(manifest.decks[0], '夜の鉱山', zero.deckName, zero.officialCardId, 'stadium');
  }
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = E.createReferenceValidationMatch(manifest, {rng, firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  g.turnNumber = 10; g.turnPlayer = 'you'; g.history = []; g.effectStates = [];
  const pools = g.players.map(p => [p.active, ...p.bench, ...p.hand, ...p.deck, ...p.prizeCards].filter(Boolean));
  const take = (i,name) => { const a = pools[i].findIndex(c => c.name === name); if (a<0) throw Error('Missing '+name); return pools[i].splice(a,1)[0]; };
  const mon = c => Object.assign(c, {cardId:c.id, damage:0, enteredTurn:0, energies:[], energyCards:[]});
  const oger = mon(take(0,'オーガポン いどのめんex'));
  const waters = [take(0,'基本水エネルギー'), take(0,'基本水エネルギー'), take(0,'基本水エネルギー')];
  oger.energyCards = waters; oger.energies = ['水','水','水'];
  g.players[0].active = oger; g.players[0].bench = []; g.players[0].hand = [];
  g.players[1].active = mon(take(1,expanded?'カビゴン':'ドラパルトex'));
  g.players[1].bench = expanded?[]:[mon(take(1,'ドラパルトex')), mon(take(1,'カビゴン'))];
  g.players[1].hand = [];
  if(expanded){
    const me=g.players[0];
    me.bench=['ラティアスex','リーリエのピッピex','シェイミ','ロケット団のニューラ','ロケット団のニューラ'].map(n=>mon(take(0,n)));
    me.hand=Array.from({length:3},()=>take(0,'マシマシラ'));
    g.stadium=take(0,'ゼロの大空洞');g.stadiumOwner='you';g.referenceZeroOwner='you';
  }
  g.players.forEach((p,i) => {
    p.discard = []; p.prizes = 6; p.turnLimits = {supporterUsed:false, abilityUses:{}};
    p.normalEnergyAttached = true;
    p.prizeCards = pools[i].splice(0,6); p.deck = pools[i];
  });
  const loaded = PokecaMobile.port.loadGame(g);
  if (!loaded.ok || loaded.viewError) throw Error(JSON.stringify(loaded));
  const snap = PokecaMobile.port.getSnapshot();
  return {activeId: snap.players[0].active.id,
          energyIds: snap.players[0].active.energyCards.map(c=>c.id),
          teraId: snap.players[1].bench[0]?.id,
          tankId: snap.players[1].bench[1]?.id};
}
'''


async def snap(page):
    return await page.evaluate('PokecaMobile.port.getSnapshot()')


async def use_pump(page, info, target_id):
    await page.locator(f'#self-active [data-card-id="{info["activeId"]}"]').tap()
    await page.locator('[data-action-kind="attack-menu"]').wait_for(timeout=10000)
    await page.locator('[data-action-kind="attack-menu"]').tap()
    await page.locator('[data-action-kind="attack"][data-attack-index="1"]').tap()
    # The optional snipe asks のぞむ/のぞまない explicitly first; confirming
    # an optional Energy sheet with nothing selected used to decline the
    # whole effect silently and the Bench selection never appeared.
    await page.wait_for_function(
        "document.querySelector('#sheet-title')?.textContent.includes('追加効果を使いますか')",
        timeout=10000)
    await page.locator('#selection-cards [data-selection-id="return"]').tap()
    await page.locator('#selection-confirm').tap()
    await page.wait_for_function(
        "document.querySelector('#sheet-title')?.textContent.includes('山札にもどすエネルギーを選ぶ')",
        timeout=10000)
    for eid in info['energyIds']:
        await page.locator(f'#selection-cards [data-selection-id="{eid}"]').first.tap()
        await page.wait_for_timeout(150)
    assert await page.locator('#selection-confirm').is_enabled()
    await page.locator('#selection-confirm').tap()
    # The Bench target sheet must appear after the energy choice.
    await page.wait_for_function(
        "document.querySelector('#sheet-title')?.textContent.includes('ベンチポケモンを選ぶ')",
        timeout=10000)
    await page.locator(f'#selection-cards [data-selection-id="{target_id}"]').first.tap()
    await page.wait_for_timeout(200)
    await page.locator('#selection-confirm').tap()
    await page.locator('#confirm-dialog').wait_for(timeout=10000)
    await page.locator('#confirm-dialog button', has_text='実行する').tap()
    await page.wait_for_function(
        "PokecaMobile.port.getSnapshot().players[0].active.energyCards.length===0",
        timeout=10000)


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

        # Snipe the Terastal target: the sheet marks it protected and the
        # prevented damage records the Terastal reason.
        info = await page.evaluate(SETUP)
        await page.locator(f'#self-active [data-card-id="{info["activeId"]}"]').tap()
        await page.locator('[data-action-kind="attack-menu"]').tap()
        await page.locator('[data-action-kind="attack"][data-attack-index="1"]').tap()
        await page.wait_for_function(
            "document.querySelector('#sheet-title')?.textContent.includes('追加効果を使いますか')",
            timeout=10000)
        await page.locator('#selection-cards [data-selection-id="return"]').tap()
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function(
            "document.querySelector('#sheet-title')?.textContent.includes('山札にもどすエネルギーを選ぶ')",
            timeout=10000)
        for eid in info['energyIds']:
            await page.locator(f'#selection-cards [data-selection-id="{eid}"]').first.tap()
            await page.wait_for_timeout(150)
        await page.locator('#selection-confirm').tap()
        await page.wait_for_function(
            "document.querySelector('#sheet-title')?.textContent.includes('ベンチポケモンを選ぶ')",
            timeout=10000)
        tera_tile = page.locator(f'#selection-cards .deck-selection-tile:has([data-selection-id="{info["teraId"]}"])')
        note = tera_tile.locator('.selection-protection-note')
        assert await note.count() == 1, 'Terastal target shows a protection note'
        assert 'テラスタルのルール' in (await note.text_content() or '')
        tank_tile = page.locator(f'#selection-cards .deck-selection-tile:has([data-selection-id="{info["tankId"]}"])')
        assert await tank_tile.locator('.selection-protection-note').count() == 0
        await page.locator(f'#selection-cards [data-selection-id="{info["teraId"]}"]').first.tap()
        await page.wait_for_timeout(200)
        await page.locator('#selection-confirm').tap()
        await page.locator('#confirm-dialog button', has_text='実行する').tap()
        await page.wait_for_function(
            "PokecaMobile.port.getSnapshot().players[0].active.energyCards.length===0",
            timeout=10000)
        state = await snap(page)
        opp = state['players'][1]
        assert opp['active']['damage'] == 100, opp['active']
        assert opp['bench'][0]['damage'] == 0, opp['bench'][0]
        prevented = [h for h in state['history'] if h.get('details', {}).get('command') == 'PREVENT_DAMAGE']
        assert len(prevented) == 1, prevented
        assert prevented[0]['details']['mechanic'] == 'TERA_BENCH_PROTECTION'
        # The history explains the prevented snipe in plain words. Wait for
        # the AI turn to finish so the replay does not close the sheet.
        await page.wait_for_function(
            "PokecaMobile.port.getSnapshot().turnPlayer==='you'",
            timeout=60000)
        for _ in range(10):
            await page.locator('#history-open').tap()
            await page.wait_for_timeout(1000)
            title = await page.evaluate("document.querySelector('#sheet-title')?.textContent || ''")
            if '対戦履歴' in title:
                break
        else:
            raise AssertionError('history sheet did not open')
        await page.wait_for_function(
            "document.body.textContent.includes('ダメージを受けなかった（テラスタルのルール）')",
            timeout=30000)

        # Snipe the unprotected target: 120 damage lands.
        info = await page.evaluate(SETUP)
        await use_pump(page, info, info['tankId'])
        state = await snap(page)
        opp = state['players'][1]
        assert opp['bench'][1]['damage'] == 120, opp['bench'][1]
        prevented = [h for h in state['history'] if h.get('details', {}).get('command') == 'PREVENT_DAMAGE']
        assert prevented == [], prevented

        # Declining at the gate: no Energy sheet, no Bench sheet, base
        # damage only and the Energy stays attached.
        info = await page.evaluate(SETUP)
        await page.locator(f'#self-active [data-card-id="{info["activeId"]}"]').tap()
        await page.locator('[data-action-kind="attack-menu"]').tap()
        await page.locator('[data-action-kind="attack"][data-attack-index="1"]').tap()
        await page.wait_for_function(
            "document.querySelector('#sheet-title')?.textContent.includes('追加効果を使いますか')",
            timeout=10000)
        await page.locator('#selection-cards [data-selection-id="skip"]').tap()
        await page.locator('#selection-confirm').tap()
        await page.locator('#confirm-dialog button', has_text='実行する').tap()
        await page.wait_for_function(
            "PokecaMobile.port.getSnapshot().players[1].active.damage===100",
            timeout=10000)
        state = await snap(page)
        assert state['players'][0]['active']['energyCards'].__len__() == 3, state['players'][0]['active']
        assert state['players'][1]['bench'][1]['damage'] == 0, state['players'][1]['bench']

        # Five occupied slots used to leave no tap target for a legal sixth.
        await page.evaluate(SETUP, True)
        slots = page.locator('#self-bench .bench-slot')
        assert await slots.count() == 8
        assert await page.locator('#opponent-bench .bench-slot').count() == 5
        assert '8匹' in await page.locator('#stadium-effect-summary').inner_text()
        await page.locator('#stadium').tap()
        assert 'トラッシュ' in await page.locator('#stadium-current-detail').inner_text()
        await page.locator('#sheet-close').tap()
        for n in (6,7,8):
            await page.locator('#self-hand [data-card-id]').first.tap()
            target = page.locator('#self-bench .empty.legal-target').first
            await target.wait_for(timeout=4000)
            await target.tap()
            await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().players[0].bench.length===n', arg=n, timeout=4000)
        assert await page.locator('#self-bench .empty').count() == 0
        assert await slots.evaluate_all('els=>els.every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top===els[0].getBoundingClientRect().top})')
        assert not errors, errors
        await browser.close()
        print('GEKIRU_PUMP_BENCH_BROWSER_PASS')


asyncio.run(main())
