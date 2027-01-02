'use strict';
// Scene tests for base-audit hole H7: the value of a deck-search
// target was flat for Trainers (base 20, DRAW +40, stranded SWITCH
// +55 and nothing else), a Boss's Orders could never be fetched
// ahead of time, and the value of using a search card never checked
// whether a gap-filling card can still be in the deck at all.
//
// The fix is general-form only (no card names): a Trainer candidate
// is worth what its plan does for the current board and win line —
// filling a shortage now, or fetching the finisher ahead of time
// when the opponent's Bench already holds the concrete target for
// it. Fetching a card merely because it is strong earns nothing.
const assert = require('node:assert/strict');
const { rankSearchPool, preparationRank, futureTypedEnergyValue } = require('../engine/pokeca_ai_strategy.cjs');

const record = c => c._rec || null;
const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
const mon = (name, o = {}) => ({
  id: o.id || name, name, species: name, kind: 'pokemon',
  hp: o.hp ?? 100, damage: o.damage || 0, prizeCount: o.prizes ?? 1,
  basic: o.basic ?? true, evolvesFrom: o.from, enteredTurn: o.entered ?? 1,
  energyCards: o.energy || [],
  _rec: {
    facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: o.retreat ?? 0 },
    abilities: o.abilities || [], attacks: o.attacks || [], mainPlan: o.mainPlan,
  },
});
const trainer = (name, commands, mechanic) => ({
  id: name, name, kind: 'trainer',
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: { commands, mechanic } },
});
const profile = {
  attackRoutes: [
    { name: 'エースex', from: 'ミドル', attacks: [{ damage: 200, cost: ['炎', '炎'] }] },
    { name: 'ミドル', from: 'ベビー', attacks: [{ damage: 60, cost: ['炎'] }] },
  ],
  evolutionLines: { 'ベビー': 2, 'ミドル': 1 },
  energy: {},
};
const pick = (pool, field, held, foes, prof = profile, turn = 5) =>
  rankSearchPool(pool, field, held, prof,
    { record, energyUnits, space: true, turn, foes })(pool, []).best;

// A: a concrete gust target is on the opponent's Bench (a two-Prize
// Pokemon our developing route can knock out). Fetching the gust
// card ahead of time must beat a generic draw Trainer when a draw
// source is already on the field.
{
  const field = [mon('ベビー'),
    mon('ドロー役', { abilities: [{ plan: { commands: ['DRAW'], mechanic: 'ABILITY_DRAW_CARDS' } }] })];
  const foes = [mon('カベ', { hp: 300 }),
    mon('ターゲットex', { hp: 170, prizes: 2, attacks: [{ damage: '200', cost: ['炎', '炎'] }] })];
  const draw = trainer('ドローサポート', ['DRAW'], 'DRAW_SUPPORTER');
  const boss = trainer('ボス', ['FORCE_SWITCH'], 'BOSS');
  assert.equal(pick([draw, boss], field, [], foes), boss,
    'A: gust pre-fetch beats generic draw when a concrete target waits');
  console.log('PASS A gust pre-fetch');
}

// B: a Trainer that itself searches is worth fetching when it can
// fill a real gap (here the evolution the field is missing).
{
  const field = [mon('ベビー')];
  const plain = trainer('ただのグッズ', ['HEAL'], 'PLAIN_ITEM');
  const searcher = trainer('段階サーチ', ['SEARCH_DECK', 'ADD_TO_HAND'], 'SUPPORTER_SEARCH_BY_STAGE');
  assert.equal(pick([plain, searcher], field, [], []), searcher,
    'B: search-chain Trainer valued by the gap it fills');
  console.log('PASS B search-chain fills the gap');
}

// C (preservation): the opponent's Bench holds only a wall — high
// HP, weak attack, one Prize. There is no target worth dragging, so
// the gust card earns no pre-fetch value and the needed evolution
// is fetched instead, before and after the fix.
{
  const field = [mon('ベビー')];
  const foes = [mon('カベ', { hp: 300 }),
    mon('壁役', { hp: 210, prizes: 1, attacks: [{ damage: '40', cost: ['炎'] }] })];
  const boss = trainer('ボス', ['FORCE_SWITCH'], 'BOSS');
  const evolution = mon('ミドル', { from: 'ベビー', basic: false });
  assert.equal(pick([boss, evolution], field, [], foes), evolution,
    'C: no concrete target, no pre-fetch; the needed card is fetched');
  console.log('PASS C no target no fetch');
}

// C2 (preservation): a gust card is already in hand. Even with a
// concrete target out, a second copy earns no pre-fetch value and
// the draw Trainer (no draw source anywhere) wins.
{
  const field = [mon('ベビー')];
  const foes = [mon('カベ', { hp: 300 }),
    mon('ターゲットex', { hp: 170, prizes: 2, attacks: [{ damage: '200', cost: ['炎', '炎'] }] })];
  const held = [trainer('手札のボス', ['FORCE_SWITCH'], 'BOSS')];
  const boss = trainer('ボス', ['FORCE_SWITCH'], 'BOSS');
  const draw = trainer('ドローサポート', ['DRAW'], 'DRAW_SUPPORTER');
  assert.equal(pick([boss, draw], field, held, foes), draw,
    'C2: no stockpiling a second gust card');
  console.log('PASS C2 no gust stockpile');
}

// D: a healing Trainer is worth fetching when there is real damage
// on the field to heal.
{
  const field = [mon('タンク', { hp: 320, damage: 150 })];
  const plain = trainer('ただのサポート', [], 'PLAIN_SUPPORTER');
  const heal = trainer('回復サポート', ['HEAL'], 'HEAL_SUPPORTER');
  assert.equal(pick([plain, heal], field, [], []), heal,
    'D: heal valued by the damage actually on the field');
  console.log('PASS D heal value');
}

// E: an energy-attach Trainer is worth fetching when an attack
// route is short of Energy.
{
  const field = [mon('ベビー')];
  const plain = trainer('ただのグッズ', [], 'PLAIN_ITEM');
  const accel = trainer('エネ加速', ['ATTACH_ENERGY'], 'ENERGY_ACCEL');
  assert.equal(pick([plain, accel], field, [], []), accel,
    'E: energy acceleration valued by the shortage');
  console.log('PASS E energy acceleration value');
}

// H: the stranded bonus is for switching our own Active out. A
// gust card (FORCE_SWITCH only) must not collect it through a
// substring match — that incidentally priced the gust card at 75
// whenever the Active was short of retreat Energy, for a switch it
// cannot perform.
{
  const field = [mon('ベビー', { retreat: 2 })];
  const boss = trainer('ボス', ['FORCE_SWITCH'], 'BOSS');
  const swap = trainer('いれかえ', ['SWITCH'], 'SWITCH');
  assert.equal(pick([boss, swap], field, [], []), swap,
    'H: stranded bonus only for a real own-switch');
  console.log('PASS H stranded bonus is for own-switch only');
}

// A draw attack consumes the whole turn and is not a draw engine.
{
 const drawAttack=mon('攻撃で1枚引くたね',{attacks:[{cost:['無色'],damage:0,plan:{mechanic:'ATTACK_DRAW',commands:['DRAW']}}]});
 const accel=trainer('加速サポート',['SEARCH_DECK','ADD_TO_HAND','ATTACH_ENERGY'],'ENERGY_ACCEL');
 const draw=trainer('ドローサポート',['DRAW'],'DRAW_SUPPORTER');
 assert.equal(pick([accel,draw],[drawAttack,mon('ベビー')],[],[]),draw);
 const reset4=trainer('相互４枚',['RETURN_TO_DECK','DRAW','SHUFFLE_DECK'],'RESET_BOTH');
 reset4._rec.text='おたがいのプレイヤーは、それぞれ手札をすべて山札にもどして切る。その後、それぞれ山札を4枚引く。';
 const reset6=trainer('自分６枚',['RETURN_TO_DECK','DRAW','SHUFFLE_DECK'],'RESET_SELF');
 reset6._rec.text='自分の手札をすべて山札にもどして切る。その後、山札を6枚引く。';
 assert.equal(pick([reset4,reset6],[drawAttack,mon('ベビー')],[],[]),reset6);
 const fixture={...profile,planningRoutes:[
  {name:'主力ex',from:'中間',attacks:[{damage:200,cost:['炎','超']}]},
  {name:'中間',from:'たね',attacks:[]},
  {name:'後続ex',from:'後続たね',attacks:[{damage:200,cost:['炎','無色']}]}
 ],prebattle:{primary:'主力ex',second:'後続ex'},energy:{炎:3,超:3,悪:2}};
 const self={strategyDeckProfile:fixture};
 let main=mon('たね'),backup=mon('後続たね');
 assert(futureTypedEnergyValue(self,main,[],[['炎']])>0);
 assert(futureTypedEnergyValue(self,main,[['炎']],[['炎'],['超']])>0);
 assert.equal(futureTypedEnergyValue(self,main,[],[['悪']]),0);
 assert.equal(futureTypedEnergyValue(self,backup,[],[['悪']]),0);
 console.log('PASS draw-attack versus actual draw engine; primary typed energy and off-type rejection');
}

// F: the value of using a search card drops its gap bonus when
// every copy of the gap-filling evolution is already accounted for
// outside the deck (here all four copies sit in the discard): the
// search cannot find what is not there. While a copy can remain,
// the bonus stands (preservation).
{
  const inv = (name, from, count, basic = false) =>
    ({ print: name, kind: 'pokemon', name, basic, from, hp: 100, power: 0, count });
  const prof = {
    energy: { '炎': 8, '超': 10 },
    attackRoutes: [
      { name: 'ドロンチ', from: 'ドラメシヤ', attacks: [] },
      { name: 'ドラパルトex', from: 'ドロンチ', attacks: [{ cost: ['炎', '超'], damage: 200 }] },
    ],
    evolutionLines: { 'ドラメシヤ': 4, 'ドロンチ': 3 },
    inventory: [inv('ドラメシヤ', null, 4, true), inv('ドロンチ', 'ドラメシヤ', 4), inv('ドラパルトex', 'ドロンチ', 3)],
  };
  const side = (name, o = {}) => ({
    id: o.id || name, name, species: name, kind: 'pokemon', hp: o.hp ?? 100,
    damage: 0, prizeCount: 1, basic: o.basic ?? true, evolvesFrom: o.from,
    energyCards: [], enteredTurn: 1,
  });
  const item = { id: 'search-item', name: 'サーチグッズ', kind: 'trainer' };
  const runtime = {
    energyUnits,
    record: c => c === item
      ? { mainPlan: { commands: ['SEARCH_DECK', 'ADD_TO_HAND'], mechanic: 'SEARCH_ITEM', category: 'item', text: '' } }
      : null,
  };
  const build = discard => {
    const own = {
      id: 'ai', active: side('ドラメシヤ', { basic: true }),
      bench: [side('ヨマワル'), side('スボミー'), side('マシマシラ')],
      hand: [item], discard, deckCount: 30, prizes: 6, turnLimits: {},
      strategyDeckProfile: prof,
    };
    const opponent = {
      id: 'opp', active: side('相手', { hp: 300 }), bench: [], hand: [],
      discard: [], handCount: 5, prizes: 6,
    };
    const g = { turnPlayer: 'ai', turnNumber: 5, stadium: null, stadiumOwner: null, players: [own, opponent] };
    const strategy = {
      phase: 'mid', deck: [], profile: prof, behind: false, line: null,
      objective: { phase: 'setup', readyCount: 0, priorities: { setup: 0, finish: 0 } },
    };
    return preparationRank(g, own, opponent, { type: 'play_item', cardId: item.id }, strategy, runtime);
  };
  assert.equal(build([]), 27, 'F: gap bonus stands while a copy can remain in the deck');
  const spent = Array.from({ length: 4 }, (_, i) => side('ドロンチ', { from: 'ドラメシヤ', id: 'spent' + i }));
  assert.equal(build(spent), 11, 'F: no gap bonus when the filler cannot remain in the deck');
  console.log('PASS F remaining-deck check');
}

// G (integration, real cards): the audit's example scene, with its
// expectation revised by the 2026-12-29 readiness fix. The entry
// search of Meowth ex can fetch any Supporter. The opponent's Bench
// holds a Meowth ex — two Prizes, 170 HP — that our Dragapult ex
// route (200 damage) can knock out ON PAPER, but the route is two
// evolution steps away with neither evolution card in hand and the
// Psychic Energy missing: no attacker of the line can attack by
// the turn a fetched gust Supporter could first be played. The
// original #555 expectation (secure the finisher now) rested on
// exactly that paper-damage premise, which the playtest diagnosis
// of 2026-12-29 identified as the defect behind the finisher being
// fetched in almost every search and then going unplayed. The
// search now develops the hand instead: the draw Supporter is
// fetched. (Unit-level scenes for the readiness rule, including
// the completed-attacker preservation case, live in
// tests/ai-lambda-boss-fetch.test.cjs.) The own Active carries
// an Energy so it is not stranded — otherwise the stranded-switch
// bonus would incidentally reward the gust card through its
// FORCE_SWITCH command substring and mask the flat value.
{
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ctx = { window: {}, performance, console, setTimeout, process };
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
  const engine = ctx.window.Pokeca;
  const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
  const byName = name => {
    const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
    assert(r, 'record missing ' + name);
    return r;
  };
  const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
  const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
  const aiDeck = { id: 'ai', name: 'dragapult', cards: [
    entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
    entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2), entry(byName('ニャースex'), 2),
    entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
    entry(energyId('炎'), 8), entry(energyId('超'), 9), entry(energyId('悪'), 3),
    entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
    entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
    entry(byName('ヒカリ'), 1), entry(byName('ふしぎなアメ'), 1),
  ]};
  const oid = c => c?.validationReference?.officialCardId;
  const takeFromDeck = (side, deckName) => {
    const r = byName(deckName);
    const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
    assert(i >= 0, 'not in deck ' + deckName);
    return side.deck.splice(i, 1)[0];
  };
  const takeEnergy = (side, type) => {
    const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
    assert(i >= 0, 'energy not in deck ' + type);
    return side.deck.splice(i, 1)[0];
  };
  const asField = (c, energies = []) => ({ ...c, damage: 0, energyCards: energies, energies: energies.map(e => e.energyType), enteredTurn: 0 });

  (async () => {
    let n = 20261233;
    const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
    const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
    assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
    const game = built.game;
    const own = game.players.find(p => p.id === 'ai');
    const opp = game.players.find(p => p.id !== 'ai');
    for (const side of [own, opp]) {
      side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
      side.hand = []; side.bench = []; side.prizeCards = [];
    }
    opp.active = asField(takeFromDeck(opp, 'ドラパルトex'), [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]);
    opp.bench = [asField(takeFromDeck(opp, 'ニャースex'))];
    opp.hand = [takeEnergy(opp, '炎')];
    opp.prizes = 4; opp.prizeCards = opp.deck.splice(-4);
    if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
    own.active = asField(takeFromDeck(own, 'ドラメシヤ'), [takeEnergy(own, '炎')]);
    own.bench = [asField(takeFromDeck(own, 'ヨマワル'))];
    const meowth = takeFromDeck(own, 'ニャースex');
    own.hand = [meowth, takeEnergy(own, '炎')];
    own.prizes = 6;
    own.prizeCards = own.deck.splice(-6);
    if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
    game.turnNumber = 8;
    game.turnPlayer = 'ai';
    game.pendingReferenceChoice = null;
    game.pendingPrizeSelection = null;

    const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
    let fetched = null;
    for (let step = 0; step < 10 && !fetched; step++) {
      const legal = engine.getLegalActions(game, 'ai').actions;
      const search = legal.find(a => a.type === 'use_ability' && a.sourceInstanceId === meowth.id && a.selections?.cards?.length);
      if (search) {
        fetched = search.selections.cards.map(id => own.deck.find(c => c.id === id)?.name);
        break;
      }
      const res = await engine.chooseAndDispatch(port, 'ai', async input => engine.chooseTacticalCandidate(input));
      assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
      if (game.turnPlayer !== 'ai' || game.status !== 'active') break;
    }
    assert(fetched, 'G: entry search became available');
    assert.equal(fetched.length, 1, 'G: exactly one card fetched');
    assert.equal(fetched[0], 'リーリエの決心',
      'G: entry search develops the unprepared line instead of fetching the finisher on paper damage');
    console.log('PASS G entry search develops the unprepared line');
    console.log('PASS ai-search-value');
  })().catch(error => { console.error(error); process.exit(1); });
}
