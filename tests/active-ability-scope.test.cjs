'use strict';
// Regression: "while this Pokemon is in the Active Spot" (バトル場にいるかぎり)
// abilities must be evaluated from the live board position:
//  - ブルンゲルex「うみののろい」locks the opponent's Items and Tools only
//    while it is Active; benching it (retreat/switch/gust/KO promotion)
//    lifts the lock immediately, returning it to the Active Spot restores it.
//  - バンギラス「いあつのがんこう」locks Items only (Tools stay legal).
//  - ダイオウドウ「どでかいからだ」locks Stadiums only (Items stay legal).
//  - ハバタクカミ「あんやのはばたき」suppresses the opposing Active's
//    abilities, which also lifts the item lock; benching it restores the lock.
//  - Field-wide abilities (ルンパッパ「バイタルサンバ」) keep working from
//    the Bench, so Active-only and field-wide scopes are not confused.
//  - The lock is visible: hand options carry a lock error code, the status
//    view lists the restriction, and card info marks the ability active only
//    in the Active Spot.
//  - Online lockstep: the guest's Active ブルンゲルex locks the host's Items
//    identically in canonical replay (seat symmetry, hash equality).
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');

function loadEngine() {
  const sandbox = { window: {}, performance, console, setTimeout, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), sandbox);
  return sandbox.window.Pokeca;
}
const E = loadEngine(), OB = E.onlineBattle;
const records = E.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byId = i => { const r = records.find(x => String(x.officialCardId) === i); assert(r, 'record ' + i); return r; };
const print = (id, count) => { const r = byId(id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: id }; };
const rng = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const player = (g, id) => g.players.find(p => p.id === id);
const idOf = c => c.id || c.instanceId;

// you: プルリル/ブルンゲルex line + switch + energies.
// ai: basics + items + supporter + tool + stadium.
const deckYou = { id: 'lock', name: 'ロック', cards: [print('47663', 4), print('47664', 4), print('43824', 4), print('49461', 48)] };
const deckAi = { id: 'items', name: 'グッズ', cards: [print('45770', 4), print('43821', 4), print('43824', 4), print('47715', 4), print('47618', 4), print('45216', 4), print('49460', 18), print('49463', 18)] };

function createMatch(seed, firstPlayer = 'ai') {
  const result = E.createReferenceValidationMatch({ decks: [deckYou, deckAi] }, { rng: rng(seed), firstPlayer, startingBench: { you: [], ai: [] } });
  assert(result.ok, 'match creation succeeds: ' + JSON.stringify(result.stage || ''));
  return result.game;
}
function becomePrint(mon, officialCardId) {
  const r = byId(officialCardId);
  mon.name = r.name; mon.hp = r.facts.hp; mon.damage = 0;
  mon.validationReference = { officialCardId: r.officialCardId, officialName: r.name, set: r.set, cardNumber: r.cardNumber, sourceSha256: r.source.sha256, imageSourceUrl: r.imageSourceUrl, adopted: false };
  mon.energyCards = []; mon.tools = [];
  return mon;
}
function giveToHand(p, predicate, label) {
  const idx = p.deck.findIndex(predicate);
  assert(idx >= 0, 'deck has ' + label);
  const card = p.deck.splice(idx, 1)[0];
  p.hand.push(card);
  return card;
}
function benchBasic(g, p) {
  const card = p.hand.find(c => c.kind === 'pokemon' && c.basic === true) || giveToHand(p, c => c.kind === 'pokemon' && c.basic === true, 'basic');
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const used = port.dispatch(p.id, { type: 'bench_basic', cardId: idOf(card) });
  assert(used.ok, 'bench basic: ' + JSON.stringify(used.errors || ''));
  return p.bench[p.bench.length - 1];
}
function clearPendingChoices(g) {
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  for (let i = 0; i < 12 && (g.pendingReferenceChoice || g.pendingPrizeSelection); i++) {
    const actor = g.pendingReferenceChoice?.playerId || g.pendingPrizeSelection.playerId;
    const legal = E.getLegalActions(g, actor);
    const choice = legal.actions.find(a => ['resolve_reference_choice', 'take_prizes', 'promote', 'switch_active'].includes(a.type)) || legal.actions[0];
    const used = port.dispatch(actor, choice);
    assert(used.ok, 'pending choice resolves: ' + JSON.stringify(used.errors || ''));
  }
}
function handOption(g, actor, card, type) {
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  return port.getHandOptions(actor, idOf(card)).find(o => o.action.type === type);
}
function setup(seed) {
  const g = createMatch(seed);
  clearPendingChoices(g);
  const you = player(g, 'you'), ai = player(g, 'ai');
  becomePrint(you.active, '47664'); // ブルンゲルex うみののろい
  g.turnPlayer = 'you'; g.turnNumber = 3;
  const spare = benchBasic(g, you); // gust / promotion target on the lock side
  g.turnPlayer = 'ai'; g.turnNumber = 4;
  benchBasic(g, ai); // switch-item target on the locked side
  const item = giveToHand(ai, c => c.cardType === 'ITEM' && recordName(c) === 'ポケモンいれかえ', 'switch item');
  const ball = giveToHand(ai, c => c.cardType === 'ITEM' && recordName(c) === 'ハイパーボール', 'ultra ball');
  const tool = giveToHand(ai, c => c.kind === 'tool', 'tool');
  const boss = giveToHand(ai, c => c.cardType === 'SUPPORTER', 'supporter');
  const stadium = giveToHand(ai, c => c.kind === 'stadium', 'stadium');
  return { g, you, ai, item, ball, tool, boss, stadium, spare };
}
function recordName(c) { return c.name || byId(String(c.validationReference?.officialCardId || c.referenceOfficialCardId || '')).name; }

// --- ブルンゲルex Active: opponent Items and Tools are locked ---
{
  const { g, ai, item, ball, tool, boss } = setup(101);
  const itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt && itemOpt.ok === false, 'item option is not playable while ブルンゲルex is Active');
  assert((itemOpt.errors || []).includes('ITEM_LOCKED'), 'item lock carries ITEM_LOCKED: ' + JSON.stringify(itemOpt.errors));
  const toolOpt = handOption(g, 'ai', tool, 'attach_tool');
  assert(toolOpt && toolOpt.ok === false, 'tool option is not playable while ブルンゲルex is Active');
  assert((toolOpt.errors || []).includes('TOOL_LOCKED'), 'tool lock carries TOOL_LOCKED: ' + JSON.stringify(toolOpt.errors));
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  assert(port.dispatch('ai', itemOpt.action).ok === false, 'playing an item is rejected');
  assert(port.dispatch('ai', toolOpt.action).ok === false, 'attaching a tool is rejected');
  const legal = E.getLegalActions(g, 'ai');
  assert(!legal.actions.some(a => a.type === 'play_item' || a.type === 'attach_tool'), 'legal actions (AI candidates) exclude locked items/tools');
  const bossOpt = handOption(g, 'ai', boss, 'play_supporter');
  assert(bossOpt && bossOpt.ok === true, 'supporters are not locked by うみののろい');
  const statuses = port.getStatusView();
  assert(statuses.some(s => s.scope === 'PLAYER' && s.playerId === 'ai' && s.sourceCard === 'ブルンゲルex'), 'status view lists the item/tool lock for the locked player');
  console.log('PASS ブルンゲルex Active locks opponent items and tools');
}

// --- Gusting ブルンゲルex to the Bench lifts the lock in the same turn ---
{
  const { g, you, ai, item, boss, spare } = setup(202);
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const bossOpt = handOption(g, 'ai', boss, 'play_supporter');
  assert(bossOpt.ok, 'ボスの指令 is playable');
  const targetReq = (bossOpt.requests || []).find(r => (r.candidates || []).some(c => idOf(c) === idOf(spare)));
  assert(targetReq, 'gust offers the bench target');
  const action = { ...bossOpt.action, selections: { ...(bossOpt.action.selections || {}), [targetReq.key]: [idOf(spare)] } };
  const used = port.dispatch('ai', action);
  assert(used.ok, 'gust resolves: ' + JSON.stringify(used.errors || ''));
  assert(you.bench.some(c => recordName(c) === 'ブルンゲルex'), 'ブルンゲルex moved to the bench');
  const itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === true, 'item becomes playable in the same turn after the gust');
  const played = port.dispatch('ai', itemOpt.action);
  assert(played.ok, 'item actually plays after the lock lifts: ' + JSON.stringify(played.errors || ''));
  console.log('PASS gusting ブルンゲルex to the bench lifts the lock mid-turn');
}

// --- Benched ブルンゲルex does not lock; returning to Active restores it ---
{
  const { g, you, ai, item, spare } = setup(303);
  // Swap positions directly (engine-state scenario, same style as becomePrint).
  const jellicent = you.active;
  you.active = spare; you.bench = you.bench.map(c => c === spare ? jellicent : c);
  let itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === true, 'benched ブルンゲルex does not lock items');
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  assert(!port.getStatusView().some(s => s.sourceCard === 'ブルンゲルex'), 'status view drops the lock while benched');
  you.bench = you.bench.map(c => c === jellicent ? spare : c); you.active = jellicent;
  itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === false, 'returning ブルンゲルex to the Active Spot restores the lock');
  const info = port.getCardInfo('you', idOf(jellicent));
  const ability = info.entries.find(e => e.type === 'ABILITY');
  assert(ability.active === true, 'card info marks うみののろい active in the Active Spot');
  you.bench = you.bench.map(c => c === spare ? jellicent : c); you.active = spare;
  const infoBenched = port.getCardInfo('you', idOf(jellicent));
  assert(infoBenched.entries.find(e => e.type === 'ABILITY').active === false, 'card info marks うみののろい inactive on the bench');
  console.log('PASS bench/active position toggles the lock and its card-info state');
}

// --- KO of ブルンゲルex: promotion replaces it and the lock is gone ---
{
  const { g, you, ai, item } = setup(404);
  you.active.damage = you.active.hp - 20; // any solid hit KOs
  becomePrint(ai.active, '49263'); // ドロンチ リューズヘッド 70 (炎+超)
  const takeEnergy = name => { const idx = ai.deck.findIndex(c => c.kind === 'energy' && recordName(c) === name); assert(idx >= 0, 'deck has ' + name); return ai.deck.splice(idx, 1)[0]; };
  ai.active.energyCards = [takeEnergy('基本炎エネルギー'), takeEnergy('基本超エネルギー')];
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  const attack = port.getPokemonActions('ai', idOf(ai.active)).find(o => o.kind === 'attack');
  assert(attack, 'attack option available');
  const used = port.dispatch('ai', attack.action);
  assert(used.ok, 'KO attack resolves: ' + JSON.stringify(used.errors || ''));
  clearPendingChoices(g); // prizes + promotion
  assert(recordName(you.active) !== 'ブルンゲルex', 'a different Pokemon was promoted after the KO');
  assert.equal(g.turnPlayer, 'you', 'the attack ended the ai turn');
  const ended = port.dispatch('you', { type: 'end_turn' });
  assert(ended.ok, 'you end turn: ' + JSON.stringify(ended.errors || ''));
  assert.equal(g.turnPlayer, 'ai');
  const itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === true, 'items are playable after ブルンゲルex was knocked out');
  console.log('PASS KO promotion removes the lock');
}

// --- バンギラス locks Items only; ダイオウドウ locks Stadiums only ---
{
  const { g, you, ai, item, tool, stadium } = setup(505);
  becomePrint(you.active, '47066'); // バンギラス いあつのがんこう (items only)
  assert(handOption(g, 'ai', item, 'play_item').ok === false, 'バンギラス locks items');
  const toolOpt = handOption(g, 'ai', tool, 'attach_tool');
  assert(toolOpt.ok === true, 'バンギラス does not lock tools');
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  assert(port.dispatch('ai', toolOpt.action).ok, 'tool attaches under バンギラス');
  becomePrint(you.active, '45917'); // ダイオウドウ どでかいからだ (stadiums only)
  const stadiumOpt = handOption(g, 'ai', stadium, 'play_stadium');
  assert(stadiumOpt.ok === false && (stadiumOpt.errors || []).includes('STADIUM_LOCKED'), 'ダイオウドウ locks stadiums: ' + JSON.stringify(stadiumOpt.errors));
  assert(handOption(g, 'ai', item, 'play_item').ok === true, 'ダイオウドウ does not lock items');
  console.log('PASS items-only and stadium-only lock variants stay in scope');
}

// --- ハバタクカミ suppresses the opposing Active ability, lifting the lock ---
{
  const { g, you, ai, item } = setup(606);
  becomePrint(ai.active, '47494'); // ハバタクカミ あんやのはばたき
  let itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === true, 'suppressed うみののろい does not lock items');
  const spare = ai.bench[0];
  const flutter = ai.active;
  ai.active = spare; ai.bench = ai.bench.map(c => c === spare ? flutter : c);
  itemOpt = handOption(g, 'ai', item, 'play_item');
  assert(itemOpt.ok === false, 'benching ハバタクカミ ends the suppression and restores the lock');
  console.log('PASS ability suppression interacts with the lock by position');
}

// --- Field-wide ability keeps working from the Bench (scope contrast) ---
{
  const { g, you, ai } = setup(707);
  g.turnPlayer = 'you';
  const holder = benchBasic(g, you);
  becomePrint(holder, '47031'); // ルンパッパ バイタルサンバ (field-wide +40 HP)
  const victim = becomePrint(you.active, '47663'); // プルリル HP80
  const port = E.createUIPort({ getGame: () => g, setGame: () => {} });
  assert(port.dispatch('you', { type: 'end_turn' }).ok, 'turn passes');
  assert.equal(victim.hp, 120, 'benched ルンパッパ raises max HP by 40');
  victim.damage = 40; // 40 + 70 = 110: survives only with the +40 bonus
  becomePrint(ai.active, '49263'); // ドロンチ リューズヘッド 70 (炎+超)
  const takeEnergy = name => { const idx = ai.deck.findIndex(c => c.kind === 'energy' && recordName(c) === name); assert(idx >= 0, 'deck has ' + name); return ai.deck.splice(idx, 1)[0]; };
  ai.active.energyCards = [takeEnergy('基本炎エネルギー'), takeEnergy('基本超エネルギー')];
  const attackOnce = () => {
    const attack = port.getPokemonActions('ai', idOf(ai.active)).find(o => o.kind === 'attack');
    assert(attack, 'attack option available');
    assert(port.dispatch('ai', attack.action).ok, 'attack resolves');
    clearPendingChoices(g);
  };
  attackOnce();
  assert(you.active === victim && victim.damage === 110, '110 total damage does not KO the 120-HP プルリル while ルンパッパ is benched');
  assert(port.dispatch('you', { type: 'end_turn' }).ok, 'you end turn');
  victim.damage = 40; // isolate the second hit at the same total
  becomePrint(holder, '47663'); // ルンパッパ leaves the field as an ability source
  attackOnce();
  assert(you.active !== victim, 'the same 110 total damage KOs the 80-HP プルリル without ルンパッパ');
  console.log('PASS field-wide HP ability works from the bench');
}

// --- Online lockstep: guest ブルンゲルex locks host items identically ---
{
  const guestDeck = { id: 'guest-lock', name: 'ゲスト', cards: [print('47663', 4), print('47664', 4), print('43824', 4), print('49461', 48)] };
  const hostDeck = { id: 'host-items', name: 'ホスト', cards: [print('45770', 4), print('45202', 4), print('43824', 4), print('43821', 4), print('43823', 4), print('49412', 4), print('49463', 36)] };
  function placementFor(pkg, seat, deck) {
    const preview = OB.previewOpening(pkg, seat, seat === 'guest' ? OB.canonicalDeck(deck) : undefined);
    const bonus = preview.bonus.actor === (seat === 'guest' ? OB.GUEST : OB.HOST) ? preview.bonus.max : 0;
    const pool = [...preview.seven, ...preview.bonusCandidates.slice(0, bonus)];
    const basic = pool.find(c => c.kind === 'pokemon' && c.basic === true);
    const bench = pool.filter(c => c !== basic && c.kind === 'pokemon' && c.basic === true).slice(0, 2).map(c => c.id);
    return { placement: { active: basic.id, bench }, bonus, preview };
  }
  function startedPackage(seed) {
    const draft = { decks: { host: OB.canonicalDeck(hostDeck) }, seed, firstPlayer: OB.HOST };
    const hostPreview = OB.previewOpening(draft, 'host');
    const invitation = OB.createInvitation({ hostDeck, seed, firstPlayer: OB.HOST, hostMulligans: hostPreview.mulligans.you, matchId: 'active-scope-' + seed });
    const guest = placementFor(invitation, 'guest', guestDeck);
    const accepted = OB.acceptInvitation(invitation, { guestDeck, guestMulligans: guest.preview.mulligans.ai, guestBonusDraw: guest.bonus, guestPlacement: guest.placement });
    const host = placementFor(accepted, 'host');
    return OB.finalizeInvitation(accepted, { hostBonusDraw: host.bonus, hostPlacement: host.placement });
  }
  function makeLocal(canonicalGame, seat) {
    let local = OB.toLocalState(canonicalGame, seat);
    const port = E.createUIPort({ getGame: () => local, setGame: n => { local = n; } });
    const loaded = port.loadGame(local);
    assert(loaded.ok, 'loadGame ' + seat + ': ' + (loaded.errors || []).join('/'));
    return port;
  }
  function runOnline(seed) {
    let pkg = startedPackage(seed);
    const stepper = OB.createStepper(pkg);
    const ports = { host: makeLocal(stepper.game(), 'host'), guest: makeLocal(stepper.game(), 'guest') };
    let lockObserved = false, unlockedObserved = false;
    for (let step = 0; step < 100 && !lockObserved; step++) {
      const nextActor = stepper.actor();
      if (!nextActor) break;
      const seat = OB.seatOf(nextActor);
      const port = ports[seat];
      const game = port.getSnapshot();
      const own = game.players.find(p => p.id === 'you');
      const foe = game.players.find(p => p.id !== 'you');
      const legal = E.getLegalActions(game, 'you');
      const byType = types => legal.actions.find(a => types.includes(a.type));
      let action = byType(['take_prizes', 'resolve_reference_choice', 'promote', 'switch_active']);
      if (!action && seat === 'host') {
        const items = own.hand.filter(c => c.cardType === 'ITEM');
        const foeLocked = foe.active && recordName(foe.active) === 'ブルンゲルex';
        if (items.length) {
          const options = items.map(c => port.getHandOptions('you', idOf(c)).find(o => o.action.type === 'play_item'));
          if (foeLocked) {
            assert(options.every(o => o && o.ok === false && (o.errors || []).includes('ITEM_LOCKED')), 'host items are locked by guest ブルンゲルex in canonical play');
            assert(!legal.actions.some(a => a.type === 'play_item'), 'canonical legal actions exclude locked items');
            lockObserved = true;
          } else if (options.some(o => o && o.ok === true)) {
            unlockedObserved = true;
          }
        }
        if (!action && own.bench.length < 1) action = byType(['bench_basic']);
      }
      if (!action && seat === 'guest') {
        const frillish = [own.active, ...own.bench].find(c => c && recordName(c) === 'プルリル');
        const jellicentBenched = own.bench.find(c => recordName(c) === 'ブルンゲルex');
        const evolve = legal.actions.find(a => a.type === 'evolve' && frillish && a.targetInstanceId === idOf(frillish));
        const switchItem = jellicentBenched ? legal.actions.find(a => a.type === 'play_item' && own.hand.some(c => idOf(c) === a.cardId && recordName(c) === 'ポケモンいれかえ')) : null;
        const retreat = jellicentBenched ? byType(['retreat']) : null;
        action = evolve || switchItem || retreat
          || (own.bench.length < 2 ? byType(['bench_basic']) : null)
          || legal.actions.find(a => a.type === 'attach_energy');
      }
      if (!action) action = byType(['end_turn']) || legal.actions[0];
      const result = port.dispatch('you', action);
      assert(result.ok, 'online dispatch ok: ' + (result.errors || []).join('/'));
      const canonicalAction = OB.toCanonicalAction(action, seat);
      pkg = OB.appendCanonicalAction(pkg, nextActor, canonicalAction, OB.toCanonicalState(port.getSnapshot(), seat));
      const stepped = stepper.step(nextActor, canonicalAction);
      assert.equal(stepped.headHash, pkg.headHash, 'canonical replay hash matches after ' + action.type);
      ports[seat === 'host' ? 'guest' : 'host'] = makeLocal(stepper.game(), seat === 'host' ? 'guest' : 'host');
    }
    return { lockObserved, unlockedObserved };
  }
  let online = { lockObserved: false, unlockedObserved: false };
  for (const seed of [101, 20261220, 202, 303]) {
    online = runOnline(seed);
    if (online.lockObserved && online.unlockedObserved) break;
  }
  assert(online.unlockedObserved, 'host item legality observed before the lock');
  assert(online.lockObserved, 'host item lock observed after guest ブルンゲルex reached the Active Spot');
  console.log('PASS online guest ブルンゲルex locks host items with hash equality');
}

console.log('active-ability-scope PASS');
