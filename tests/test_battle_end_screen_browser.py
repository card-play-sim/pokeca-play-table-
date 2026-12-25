"""Battle end screen in real Chromium.

A finished match must show a clear result panel (winner + reason), next
actions (rematch / deck list / log / view board / clear data), and must
not offer board operations or the AI resume button. Returning home or
clearing data must erase the finished match so it cannot be resumed as
an in-progress battle. Covers single-player and online (realtime) ends.
"""
import asyncio, os, json
from playwright.async_api import async_playwright

URL = os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765')

SETUP_COMBO = r'''
async () => {
  const E = Pokeca;
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  const swap = (deck, from, to, id, cat) => {
    const at = deck.cards.findIndex(c => c.name === from);
    if (at < 0) throw Error('Missing row ' + from);
    deck.cards[at] = {name: to, category: cat, count: deck.cards[at].count, referenceOfficialCardId: id};
  };
  swap(manifest.decks[0], '基本超エネルギー', '基本水エネルギー', '49461', 'energy');
  swap(manifest.decks[0], '基本悪エネルギー', '基本水エネルギー', '49461', 'energy');
  swap(manifest.decks[1], 'ドロンチ', 'カビゴン', '45501', 'pokemon');
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = E.createReferenceValidationMatch(manifest, {rng, firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  g.turnNumber = 10; g.turnPlayer = 'you'; g.history = []; g.effectStates = [];
  const pools = g.players.map(p => [p.active, ...p.bench, ...p.hand, ...p.deck, ...p.prizeCards].filter(Boolean));
  const take = (i,name) => { const a = pools[i].findIndex(c => c.name === name); if (a<0) throw Error('Missing '+name); return pools[i].splice(a,1)[0]; };
  const mon = c => Object.assign(c, {cardId:c.id, damage:0, enteredTurn:0, energies:[], energyCards:[]});
  const attacker = mon(take(0,'メガガルーラex'));
  const waters = [take(0,'基本水エネルギー'), take(0,'基本水エネルギー'), take(0,'基本水エネルギー')];
  attacker.energyCards = waters; attacker.energies = ['水','水','水'];
  g.players[0].active = attacker; g.players[0].bench = []; g.players[0].hand = [];
  g.players[1].active = mon(take(1,'ドラパルトex'));
  g.players[1].bench = [mon(take(1,'ドラパルトex')), mon(take(1,'カビゴン'))];
  g.players[1].hand = [];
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
          teraId: snap.players[1].bench[0].id,
          tankId: snap.players[1].bench[1].id};
}
'''

SETUP_FINISHED = r'''
async () => {
  const E = Pokeca;
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = E.createReferenceValidationMatch(manifest, {rng, firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  g.turnNumber = 9; g.turnPlayer = 'ai'; g.history = []; g.effectStates = [];
  g.status = 'finished'; g.winner = 'you';
  g.players[0].prizes = 0; g.players[0].prizeCards = [];
  g.players[0].discard = [g.players[0].deck.pop()];
  const loaded = PokecaMobile.port.loadGame(g);
  if (!loaded.ok || loaded.viewError) throw Error(JSON.stringify(loaded));
  PokecaMobile.render();
  const snap = PokecaMobile.port.getSnapshot();
  return {handId: snap.players[0].hand[0]?.id || null, history: snap.history.length};
}
'''

# A legal terminal loss can leave a multi-selection Supporter in hand and
# no Pokémon to receive its Energy. The finished UI must not resolve it.
SETUP_LOST_NO_FIELD = r'''
async () => {
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = Pokeca.createReferenceValidationMatch(manifest,{rng,firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  const me=g.players[0];
  const all=[...me.hand,...me.deck,...me.prizeCards];
  const supporter=all.find(c=>c.name==='アカマツ');
  if(!supporter)throw Error('Missing multi-selection Supporter');
  for(const zone of ['hand','deck','prizeCards'])me[zone]=me[zone].filter(c=>c.id!==supporter.id);
  me.hand.push(supporter);
  // Keep two distinct energy types in the deck, and card counts conserved.
  for(const energy of ['基本超エネルギー','基本悪エネルギー']){
    const card=[...me.hand,...me.prizeCards].find(c=>c.name===energy);
    if(!me.deck.some(c=>c.name===energy)&&card){
      for(const zone of ['hand','prizeCards'])me[zone]=me[zone].filter(c=>c.id!==card.id);
      me.deck.push(card);
    }
  }
  me.prizes=me.prizeCards.length;
  me.discard.push(...[me.active,...me.bench].filter(Boolean));me.active=null;me.bench=[];
  g.turnNumber=6;g.turnPlayer='ai';g.history=[];g.effectStates=[];g.status='finished';g.winner='ai';
  const result=PokecaMobile.port.loadGame(g);
  if(!result.ok||result.viewError)throw Error(JSON.stringify(result));
  PokecaMobile.render();
  return {hand:me.hand.length};
}
'''

SETUP_ACTIVE = r'''
async () => {
  const E = Pokeca;
  const manifest = await (await fetch('data/fixed-test-decks.json')).json();
  let seed = 2; const rng = () => { seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
  const g = E.createReferenceValidationMatch(manifest, {rng, firstDeck:0}).game;
  delete g.pendingReferenceChoice; delete g.pendingPrizeSelection;
  g.turnNumber = 3; g.turnPlayer = 'you'; g.history = []; g.effectStates = [];
  const loaded = PokecaMobile.port.loadGame(g);
  if (!loaded.ok || loaded.viewError) throw Error(JSON.stringify(loaded));
  PokecaMobile.render();
  return true;
}
'''

SETUP_ONLINE_GUEST = r'''
async () => {
  const OB = Pokeca.onlineBattle;
  const records = (await (await fetch('data/reference-effects/plans.json')).json()).records;
  const byId = new Map(records.map(r => [r.officialCardId, r]));
  const print = (id, count) => { const r = byId.get(id); if (!r) throw Error('missing print ' + id); return {name: r.deckName, category: r.category, count, referenceOfficialCardId: id}; };
  const deckHost = {id:'host-deck', name:'ホストデッキ', cards:[print('45770',4), print('49263',4), print('49460',26), print('49463',26)]};
  const deckGuest = {id:'guest-deck', name:'ゲストデッキ', cards:[print('45202',4), print('46559',4), print('45770',4), print('49463',48)]};
  const hostPreview = OB.previewOpening({decks:{host: OB.canonicalDeck(deckHost)}, seed: 2, firstPlayer: OB.HOST}, 'host');
  const hostActive = hostPreview.seven.find(c => c.kind === 'pokemon' && c.basic === true);
  const hostBench = hostPreview.seven.filter(c => c.kind === 'pokemon' && c.basic === true && c.id !== hostActive.id).slice(0,2).map(c => c.id);
  const invitation = OB.createInvitation({hostDeck: deckHost, seed: 2, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'end-screen-test', now: new Date().toISOString()});
  await PokecaMobile.onlineRealtime.hostOffer(invitation);
  const guestPreview = OB.previewOpening(invitation, 'guest', OB.canonicalDeck(deckGuest));
  const guestActive = guestPreview.seven.find(c => c.kind === 'pokemon' && c.basic === true);
  const guestBench = guestPreview.seven.filter(c => c.kind === 'pokemon' && c.basic === true && c.id !== guestActive.id).slice(0,2).map(c => c.id);
  const accepted = await PokecaMobile.onlineRealtime.guestAccept(invitation, deckGuest, {active: guestActive.id, bench: guestBench});
  const hostPreview2 = OB.previewOpening(accepted, 'host');
  const started = OB.finalizeInvitation(accepted, {hostBonusDraw: hostPreview2.bonus.actor === OB.HOST ? hostPreview2.bonus.max : 0, hostPlacement: {active: hostActive.id, bench: hostBench}, now: new Date().toISOString()});
  await PokecaMobile.onlineRealtime.guestStart(started);
  const snap = PokecaMobile.port.getSnapshot();
  return {status: snap.status, stored: !!localStorage.getItem('pokeca-online-session')};
}
'''


async def snap(page):
    return await page.evaluate('PokecaMobile.port.getSnapshot()')


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        device = dict(p.devices['Pixel 5']); device.pop('default_browser_type', None)
        context = await browser.new_context(**device, service_workers='block')
        page = await context.new_page()
        page.set_default_timeout(60000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)

        # Wait for both the image registry and asynchronous IndexedDB restore.
        # A direct test fixture can otherwise be overwritten by startup recovery.
        # The committed result is visible only after the last toss lands.
        await page.evaluate(SETUP_COMBO)
        await page.evaluate("""() => {
          const r = PokecaMobile.dispatch('you',{type:'attack_turn',attackIndex:0});
          if(!r.ok) throw Error(JSON.stringify(r.errors));
        }""")
        overlay = page.locator('body > .coin-result-overlay')
        await page.wait_for_function("document.querySelector('body > .coin-result-overlay')?.textContent.includes('補正前')")
        rolls = await page.evaluate("""() => PokecaMobile.port.getSnapshot().history
          .filter(e=>e.details?.command==='COIN_FLIP'&&typeof e.details.heads==='boolean')
          .map(e=>e.details.heads)""")
        assert rolls and rolls[-1] is False and all(rolls[:-1])
        summary = await overlay.inner_text()
        assert 'マシンガンコンボ' in summary and f'オモテ {sum(rolls)}回' in summary
        assert f'＝{200+50*sum(rolls)}' in summary
        assert not await page.locator('#battle-result').is_visible()
        await overlay.wait_for(state='hidden')
        await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
        await page.reload(wait_until='domcontentloaded')
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
        # --- Single-player finished match: result panel + locked board ---
        info = await page.evaluate(SETUP_FINISHED)
        await page.locator('#battle-result').wait_for(state='visible', timeout=10000)
        assert await page.locator('#battle-result-title').inner_text() == 'あなたの勝ち'
        assert 'サイド' in await page.locator('#battle-result-reason').inner_text()
        end_turn = page.locator('#end-turn')
        assert await end_turn.inner_text() == '対戦終了'
        assert await end_turn.is_disabled()
        assert await page.locator('#attack-button').is_disabled()
        assert await page.locator('#ability-button').is_disabled()
        assert await page.locator('#draw-button').is_disabled()
        for bid in ['battle-result-rematch', 'battle-result-home', 'battle-result-log', 'battle-result-view', 'battle-result-clear']:
            assert await page.locator('#' + bid).is_visible(), bid

        # Board taps must not change state after the match ends.
        await page.locator('#battle-result-view').tap()
        await page.locator('#battle-result').wait_for(state='hidden', timeout=5000)
        assert await page.locator('#battle-result-reopen').is_visible()
        before = await snap(page)
        if info['handId']:
            await page.locator(f'#self-hand [data-card-id="{info["handId"]}"]').tap()
            await page.wait_for_timeout(400)
        after = await snap(page)
        assert after['history'] == before['history'] and after['status'] == 'finished'
        assert not await page.locator('#sheet').evaluate('el => el.open')

        # Viewing stays allowed after dismissing the panel: the trash opens
        # and shows its cards without changing the finished state.
        await page.locator('[data-zone-owner="you"][data-zone="discard"]').tap()
        await page.wait_for_function('document.querySelector("#sheet").open')
        assert 'トラッシュ' in await page.locator('#sheet-title').inner_text()
        assert await page.locator('#sheet-content [data-gallery-card-id]').count() == 1
        await page.locator('#sheet-close').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')
        after_view = await snap(page)
        assert after_view['history'] == before['history'] and after_view['status'] == 'finished'

        await page.locator('#battle-result-reopen').tap()
        await page.locator('#battle-result').wait_for(state='visible', timeout=5000)

        # Log opens from the result panel.
        await page.locator('#battle-result-log').tap()
        await page.wait_for_function('document.querySelector("#sheet").open')
        assert '対戦履歴' in await page.locator('#sheet-title').inner_text()
        await page.locator('#sheet-close').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')

        # Clearing data erases the finished match and lands on an empty
        # board: no cards anywhere, no practice board, and a reload must
        # not restore the finished match or the practice board.
        await page.locator('#battle-result-clear').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function('location.hash==="#battle"')
        await page.locator('#empty-board').wait_for(state='visible', timeout=5000)
        assert await page.locator('#app').is_visible()
        assert await page.locator('#turn-label').inner_text() == '盤面は空です'
        assert await page.locator('#hand-count').inner_text() == '0枚'
        assert await page.locator('#self-hand [data-card-id]').count() == 0
        assert await page.locator('#self-active [data-card-id]').count() == 0
        assert await page.locator('#opponent-active [data-card-id]').count() == 0
        assert await page.locator('#self-bench [data-card-id]').count() == 0
        assert await page.locator('#opponent-bench [data-card-id]').count() == 0
        assert await page.locator('#concede-match').is_disabled()
        assert await page.locator('#end-turn').is_disabled()
        cleared = await page.evaluate('''async () => {
          const store = PokecaStorage.createIndexedMatchStore(window.localStorage);
          const saves = await store.list();
          return {finishedSaves: saves.filter(s => s.status === 'finished').length,
                  totalSaves: saves.length,
                  online: localStorage.getItem('pokeca-online-session')};
        }''')
        assert cleared['finishedSaves'] == 0, cleared
        assert cleared['totalSaves'] == 0, cleared
        assert cleared['online'] is None, cleared
        # The empty board panel leads back to the deck list.
        await page.locator('#empty-board-home').tap()
        await page.wait_for_function('location.hash===""')
        await page.locator('#deck-home').wait_for(state='visible', timeout=5000)
        assert not await page.locator('#app').is_visible()
        await page.reload(wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)
        await page.wait_for_timeout(1000)
        await page.locator('#deck-home').wait_for(state='visible', timeout=5000)
        assert not await page.locator('#app').is_visible()
        reloaded = await page.evaluate('''async () => {
          const store = PokecaStorage.createIndexedMatchStore(window.localStorage);
          const saves = await store.list();
          return {finishedSaves: saves.filter(s => s.status === 'finished').length,
                  totalSaves: saves.length};
        }''')
        assert reloaded['finishedSaves'] == 0, reloaded
        assert reloaded['totalSaves'] == 0, reloaded
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)
        await page.locator('#empty-board').wait_for(state='visible', timeout=10000)
        assert not await page.locator('#battle-result').is_visible()
        assert await page.locator('#self-hand [data-card-id]').count() == 0

        # The practice board opens only when explicitly chosen, and the
        # play menu can clear it back to the empty board.
        await page.locator('#empty-board-practice').tap()
        await page.locator('#empty-board').wait_for(state='hidden', timeout=5000)
        assert await page.locator('#self-hand [data-card-id]').count() > 0
        await page.locator('#menu-open').tap()
        await page.wait_for_function('document.querySelector("#sheet").open')
        await page.locator('#practice-menu button', has_text='盤面をクリア（空にする）').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.locator('#empty-board').wait_for(state='visible', timeout=5000)
        assert await page.locator('#self-hand [data-card-id]').count() == 0
        await page.reload(wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)
        await page.wait_for_timeout(1000)
        await page.locator('#empty-board').wait_for(state='visible', timeout=10000)
        assert await page.locator('#self-hand [data-card-id]').count() == 0
        recleared = await page.evaluate('''async () => {
          const store = PokecaStorage.createIndexedMatchStore(window.localStorage);
          const saves = await store.list();
          return {totalSaves: saves.length};
        }''')
        assert recleared['totalSaves'] == 0, recleared

        # --- Single-player concede: result panel stays on the board ---
        await page.evaluate(SETUP_ACTIVE)
        await page.locator('#concede-match').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.locator('#battle-result').wait_for(state='visible', timeout=10000)
        assert await page.locator('#battle-result-title').inner_text() == '相手の勝ち'
        assert '投了' in await page.locator('#battle-result-reason').inner_text()
        assert 'AIの番を再開' not in await page.locator('#end-turn').inner_text()
        async def download_log(selector):
            async with page.expect_download(timeout=10000) as saved:
                await page.locator(selector).tap()
            path = await (await saved.value).path()
            return json.loads(path.read_text(encoding='utf-8'))
        report = await download_log('#battle-result-download')
        assert report['status'] == 'finished' and report['winner'] == 'ai'
        # Home from the result panel clears the finished match.
        await page.locator('#battle-result-home').tap()
        await page.wait_for_function('location.hash===""')
        await page.locator('#deck-home').wait_for(state='visible', timeout=5000)
        assert not await page.locator('#app').is_visible()
        archived = await download_log('#deck-home-log-download')
        assert archived['matchId'] == report['matchId'] and archived['events'] == report['events']
        home_state = await page.evaluate('''async () => {
          const store = PokecaStorage.createIndexedMatchStore(window.localStorage);
          const saves = await store.list();
          return {status: PokecaMobile.port.getSnapshot().status,
                  finishedSaves: saves.filter(s => s.status === 'finished').length,
                  totalSaves: saves.length};
        }''')
        assert home_state['status'] == 'active', home_state
        assert home_state['finishedSaves'] == 0, home_state
        assert home_state['totalSaves'] == 0, home_state

        # --- Online (realtime guest) concede: no AI resume, home clears ---
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)
        online = await page.evaluate(SETUP_ONLINE_GUEST)
        assert online['status'] == 'active' and online['stored'], online
        await page.locator('#concede-match').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.locator('#battle-result').wait_for(state='visible', timeout=10000)
        assert await page.locator('#battle-result-title').inner_text() == '相手の勝ち'
        assert '投了' in await page.locator('#battle-result-reason').inner_text()
        end_text = await page.locator('#end-turn').inner_text()
        assert 'AIの番を再開' not in end_text, end_text
        assert await page.evaluate("!!localStorage.getItem('pokeca-online-session')")
        await page.locator('#battle-result-home').tap()
        await page.wait_for_function('location.hash===""')
        await page.locator('#deck-home').wait_for(state='visible', timeout=5000)
        assert not await page.locator('#app').is_visible()
        assert await page.evaluate("localStorage.getItem('pokeca-online-session')") is None
        # The online menu must not offer the finished battle as in progress.
        await page.locator('#online-battle-open').tap()
        await page.wait_for_function('document.querySelector("#sheet").open')
        sheet_text = await page.locator('#sheet-content').inner_text()
        assert '進行中' not in sheet_text, sheet_text
        assert '終了した対戦' not in sheet_text, sheet_text
        assert await page.locator('#online-discard').count() == 0
        await page.locator('#sheet-close').tap()
        await page.wait_for_function('!document.querySelector("#sheet").open')

        # Clearing from the online menu while the battle screen is open must
        # also land on the empty board, not on the reset practice board.
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)
        online = await page.evaluate(SETUP_ONLINE_GUEST)
        assert online['status'] == 'active' and online['stored'], online
        await page.locator('#concede-match').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.locator('#battle-result').wait_for(state='visible', timeout=10000)
        await page.locator('#battle-result-view').tap()
        await page.locator('#battle-result').wait_for(state='hidden', timeout=5000)
        await page.locator('#menu-open').tap()
        await page.wait_for_function('document.querySelector("#sheet").open')
        await page.locator('#practice-menu button', has_text='通信対戦').tap()
        await page.locator('#online-discard').wait_for(state='visible', timeout=5000)
        await page.locator('#online-discard').tap()
        await page.locator('#confirm-dialog').wait_for(state='visible', timeout=5000)
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function('location.hash==="#battle"')
        await page.locator('#empty-board').wait_for(state='visible', timeout=5000)
        assert await page.locator('#app').is_visible()
        assert await page.locator('#self-hand [data-card-id]').count() == 0
        menu_cleared = await page.evaluate('''async () => {
          const store = PokecaStorage.createIndexedMatchStore(window.localStorage);
          const saves = await store.list();
          return {finishedSaves: saves.filter(s => s.status === 'finished').length,
                  totalSaves: saves.length,
                  online: localStorage.getItem('pokeca-online-session')};
        }''')
        assert menu_cleared['finishedSaves'] == 0, menu_cleared
        assert menu_cleared['totalSaves'] == 0, menu_cleared
        assert menu_cleared['online'] is None, menu_cleared

        # With no own Pokémon left, no attack/Ability/hand selection
        # previews should execute at all; the result and download remain usable.
        await page.evaluate(SETUP_LOST_NO_FIELD)
        await page.locator('#battle-result').wait_for(state='visible',timeout=10000)
        assert await page.locator('#battle-result-title').inner_text()=='相手の勝ち'
        assert 'ポケモンがいなくなりました' in await page.locator('#battle-result-reason').inner_text()
        for key in ['attack-button','ability-button','draw-button','end-turn']:
            assert await page.locator('#'+key).is_disabled()
        assert await page.locator('#battle-result-download').is_visible()
        assert not errors, errors
        print('BATTLE_END_SCREEN_BROWSER_PASS', flush=True)


asyncio.run(main())
