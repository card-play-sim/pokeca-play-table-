'use strict';
// Scene tests for the 2026-12-28 base audit H5: the Bench "job"
// classification was a fixed list of six Ability mechanics
// (BENCH_SUPPORT_MECHANICS). Any Bench Ability outside the list was
// judged jobless — base value zero and the fixed prize liability —
// even when the Ability plainly works from the Bench. Measured on the
// pre-fix code with the registered-deck path:
//   - Latias ex (SKYLINE: own Basics retreat for free) in a deck with
//     no Psychic supply: support=false, strongLine=false, bench rank
//     -23.4 while a listed support scored +139.8 on the same board.
//   - Ogerpon Mask ex (ABILITY_ATTACH_SELF_DRAW) in a light-Grass
//     deck (its attack route excluded by deck analysis): bench rank
//     -25.4 and never benched, even holding the Grass Energy its
//     Ability needs; with no Grass in hand the rank was identical,
//     because the Ability itself was invisible to the judgment.
// The fix derives the job from the verified plan — its commands and
// scope flags — in general form (benchAbilityPlan / benchJobNow),
// never from mechanic-name lists or card names:
//   - activated Bench work (draw / search / attach or move Energy /
//     move or place counters / heal / switch / devolve / evolve),
//   - passive team modifiers that run while the holder is in play
//     (retreat-cost modifiers, Bench/team damage boost and damage
//     prevention, team max-HP, checkup counter engines),
// gated by the scene: the resource the plan names must be present
// now, a draw/search engine needs a deck, and a retreat-cost passive
// needs a Basic in play that actually pays a retreat cost.
// Entry triggers, reactive Abilities, Active-only Abilities,
// self-knockout Abilities and on-own-knockout triggers stay excluded,
// and a truly jobless Basic keeps the fixed liability exactly as
// before (#545).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const strategy = ctx.window.strategy;
const runtime = ctx.window.runtime;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
// Deck A: no Psychic Energy at all. Latias ex is a pure Skyline tech
// (its attack route is excluded by deck analysis); Ogerpon has full
// Grass supply and doubles as the deck's primary attacker.
const deckA = { id: 'ai', name: 'raikoA', cards: [
  entry(byName('タケルライコex'), 4), entry(byName('オーガポン みどりのめんex'), 4),
  entry(byName('ラティアスex'), 2), entry(byName('マシマシラ'), 2), entry(byName('ヤミカラス'), 2),
  entry(energyId('雷'), 14), entry(energyId('草'), 12),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('ジャッジマン'), 2), entry(byName('アカマツ'), 2), entry(byName('ヒカリ'), 2),
]};
// Deck B: light Grass (2). Ogerpon's attack route (needs 3 Grass) is
// excluded by deck analysis; its Ability needs only 1 Grass in hand.
const deckB = { id: 'ai', name: 'raikoB', cards: [
  entry(byName('タケルライコex'), 4), entry(byName('オーガポン みどりのめんex'), 3),
  entry(byName('マシマシラ'), 2), entry(byName('ヤミカラス'), 2),
  entry(energyId('雷'), 20), entry(energyId('草'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('ジャッジマン'), 2), entry(byName('アカマツ'), 2), entry(byName('ヒカリ'), 2),
  entry(byName('からておうの稽古'), 4), entry(byName('ふしぎなアメ'), 3),
]};
// Deck C: an evolution deck with no Psychic Energy. The board can be
// filled with non-Basic Pokemon only, where Skyline changes nothing.
const deckC = { id: 'ai', name: 'dragapultC', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 3), entry(byName('ドラパルトex'), 3),
  entry(byName('ラティアスex'), 2), entry(byName('ヤミカラス'), 2),
  entry(energyId('炎'), 14), entry(energyId('雷'), 12),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('ジャッジマン'), 2), entry(byName('アカマツ'), 2), entry(byName('ヒカリ'), 2),
]};
const oid = c => c?.validationReference?.officialCardId;
function makeTake(side) {
  return deckName => {
    const r = byName(deckName);
    const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
    assert(i >= 0, 'not in deck ' + deckName);
    return side.deck.splice(i, 1)[0];
  };
}
const takeEnergyFrom = side => type => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: energyCards.map(e => e.energyType), enteredTurn: 0 });

function build(deckDef, setup) {
  let n = 777001;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [deckDef, deckDef] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  for (const side of game.players) {
    side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = []; side.discard = [];
  }
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  const takeO = makeTake(opp), takeEopp = takeEnergyFrom(opp);
  opp.active = asField(takeO(deckDef === deckC ? 'ドラパルトex' : 'タケルライコex'),
    deckDef === deckC ? [] : [takeEopp('雷'), takeEopp('雷')]);
  opp.bench = [asField(takeO('ヤミカラス'))];
  opp.hand = [];
  opp.prizes = 6; opp.prizeCards = opp.deck.splice(-6);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  setup(own, makeTake(own), takeEnergyFrom(own));
  own.prizes = 6; own.prizeCards = own.deck.splice(-6);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  game.turnNumber = 4; game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null; game.pendingPrizeSelection = null;
  return { game, own, opp };
}

async function captureInput(game) {
  let captured = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  assert(port.loadGame(game).ok,'canonical load failed');
  const res = await engine.chooseAndDispatch(port, 'ai', async input => {
    captured = input;
    return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
  });
  assert(res.ok, 'capture dispatch failed');
  return captured;
}

// The bench_basic preparation rank of the Pokemon card in hand, on a
// probe build (captureInput spends an end_turn on its own game).
async function benchRank(deckDef, setup) {
  const { game, own, opp } = build(deckDef, setup);
  const card = own.hand.find(c => c.kind === 'pokemon');
  assert(card, 'scene hand holds a Pokemon');
  const input = await captureInput(game);
  const action = input.legalActions.find(a => a.type === 'bench_basic' && a.cardId === card.id);
  assert(action, 'bench_basic is legal for the scene card');
  const strat = strategy.strategyFor(input.observation, own, opp, runtime);
  return strategy.preparationRank(input.observation, own, opp, action, strat, runtime);
}

async function playTurn(deckDef, setup, pro=false) {
  const { game, own } = build(deckDef, setup);
  const card = own.hand.find(c => c.kind === 'pokemon');
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  assert(port.loadGame(game).ok,'canonical load failed');
  const actions = [];
  for (let step = 0; step < 10; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = pro?engine.chooseTeacherProCandidate(input,{expired:()=>false,onProgress:()=>{},onEvaluate:()=>{}}):engine.chooseTacticalCandidate(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    actions.push(last);
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.turnPlayer !== 'ai' || game.status !== 'active') break;
  }
  return { card, actions };
}

const stuckRaikou = benchCard => (o, take, takeE) => {
  o.active = asField(take('タケルライコex'));
  o.bench = benchCard ? [asField(take(benchCard))] : [];
};
const scenes = [
  // S1: Skyline has a job now. The Active Basic pays a retreat cost of
  // 3 and has no Energy; the Bench already holds a body, so the empty-
  // Bench base value cannot rescue the play — only the job can.
  ['S1 skyline job: retreat-cost passive counts with a stuck Active Basic', async () => {
    const setup = (o, take, takeE) => { stuckRaikou('ヤミカラス')(o, take, takeE); o.hand = [take('ラティアスex')]; };
    const rank = await benchRank(deckA, setup);
    assert(rank > 0, 'S1: bench rank is positive, got ' + rank);
    const { card, actions } = await playTurn(deckA, setup);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'S1: Latias ex is benched, actions: ' + actions.map(a => a?.type).join(','));
  }],
  // S2: Skyline has no job on a board with no Basic in play: the
  // Active is a Stage 2 and the Bench a Stage 1, so the passive would
  // change no retreat cost. The fixed liability still applies.
  ['S2 skyline no job: no Basic in play pays a retreat cost', async () => {
    const setup = (o, take, takeE) => {
      o.active = asField(take('ドラパルトex'));
      o.bench = [asField(take('ドロンチ'))];
      o.hand = [take('ラティアスex')];
    };
    const rank = await benchRank(deckC, setup);
    assert(rank < 0, 'S2: bench rank stays negative, got ' + rank);
  }],
  ['S8 duplicate zero-retreat passive has no extra job', async () => {
    const setup = (o, take) => { stuckRaikou('ラティアスex')(o, take); o.hand = [take('ラティアスex')]; };
    for(const pro of [false,true]){
      const {card,actions}=await playTurn(deckA,setup,pro);
      assert(!actions.some(a=>a?.type==='bench_basic'&&a.cardId===card.id),
        'S8: '+(pro?'Pro':'Standard')+' duplicate stays in hand, actions: '+actions.map(a=>a?.type).join(','));
    }
  }],
  // S3: the self-attach draw engine has a job in the light-Grass deck
  // when the Grass Energy it needs is in hand, even though its attack
  // route was excluded by deck analysis.
  ['S3 self-attach draw job: light-Grass deck, needed Energy in hand', async () => {
    const setup = (o, take, takeE) => {
      o.active = asField(take('タケルライコex'), [takeE('雷'), takeE('雷')]);
      o.bench = [];
      const c = take('オーガポン みどりのめんex');
      o.hand = [c, takeE('草')];
    };
    const rank = await benchRank(deckB, setup);
    assert(rank > 0, 'S3: bench rank is positive, got ' + rank);
    const { card, actions } = await playTurn(deckB, setup);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'S3: Ogerpon is benched, actions: ' + actions.map(a => a?.type).join(','));
    assert(actions.some(a => a?.type === 'use_ability'),
      'S3: the Ability is used after benching, actions: ' + actions.map(a => a?.type).join(','));
  }],
  // S4: same deck, no Grass Energy in hand: the Ability cannot fire
  // this turn, so there is no job yet and the card stays in hand.
  ['S4 self-attach draw no job: needed Energy not in hand', async () => {
    const setup = (o, take, takeE) => {
      o.active = asField(take('タケルライコex'), [takeE('雷'), takeE('雷')]);
      o.bench = [];
      o.hand = [take('オーガポン みどりのめんex')];
    };
    const rank = await benchRank(deckB, setup);
    assert(rank < 0, 'S4: bench rank stays negative, got ' + rank);
    const { card, actions } = await playTurn(deckB, setup);
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'S4: Ogerpon stays in hand, actions: ' + actions.map(a => a?.type).join(','));
  }],
  // S5: a truly jobless Basic is unchanged: no job, fixed liability,
  // stays in hand.
  ['S5 jobless Basic unchanged', async () => {
    const setup = (o, take, takeE) => { stuckRaikou(null)(o, take, takeE); o.bench = [asField(take('マシマシラ'))]; o.hand = [take('ヤミカラス')]; };
    const rank = await benchRank(deckA, setup);
    assert(rank < 0, 'S5: bench rank stays negative, got ' + rank);
    const { card, actions } = await playTurn(deckA, setup);
    assert(!actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'S5: jobless Basic stays in hand, actions: ' + actions.map(a => a?.type).join(','));
  }],
  // S6: a support from the old list keeps its job and value.
  ['S6 listed support unchanged', async () => {
    const setup = (o, take, takeE) => { stuckRaikou(null)(o, take, takeE); o.hand = [take('マシマシラ')]; };
    const rank = await benchRank(deckA, setup);
    assert(rank > 100, 'S6: bench rank stays high, got ' + rank);
    const { card, actions } = await playTurn(deckA, setup);
    assert(actions.some(a => a?.type === 'bench_basic' && a.cardId === card.id),
      'S6: Mashimashira is benched, actions: ' + actions.map(a => a?.type).join(','));
  }],
  // S7: the classification is general. Synthetic prints with invented
  // mechanics are judged by their plan's commands and scope flags:
  // a retreat-cost engine and a draw engine are Bench support; an
  // on-own-knockout search, an Active-only draw and a hand-entry draw
  // are not.
  ['S7 classification is general (synthetic plans)', async () => {
    const profile = { planningRoutes: [], attackRoutes: [], evolutionLines: {}, prebattle: null };
    const mk = (name, ability) => ({
      id: 'syn-' + name, name, species: name, kind: 'pokemon', basic: true,
      hp: 100, prizeCount: 1, retreatCost: 1, evolvesFrom: null, stage: 0,
      attacks: [], abilities: [ability],
    });
    const supportOf = card => strategy.openingRole(card, profile).support;
    assert.equal(supportOf(mk('合成にげる機関', { name: 'a', text: 'このポケモンがいるかぎり、自分のたねポケモンのにげるエネルギーはなくなる。', plan: { mechanic: 'SYNTHETIC_RETREAT_ENGINE', commands: ['MODIFY_RETREAT_COST'] } })), true, 'retreat-cost engine is support');
    assert.equal(supportOf(mk('合成ドロー機関', { name: 'a', text: '自分の番に1回使える。山札を1枚引く。', plan: { mechanic: 'SYNTHETIC_DRAW_ENGINE', commands: ['DRAW'] } })), true, 'draw engine is support');
    assert.equal(supportOf(mk('合成きぜつサーチ', { name: 'a', text: 'このポケモンがきぜつしたとき、山札からカードを1枚手札に加える。', plan: { mechanic: 'PASSIVE_KO_SYNTH_SEARCH', commands: ['SEARCH_DECK', 'ADD_TO_HAND'] } })), false, 'on-knockout search is not a Bench job');
    assert.equal(supportOf(mk('合成バトル場ドロー', { name: 'a', text: '自分の番に1回使える。山札を1枚引く。', plan: { mechanic: 'SYNTHETIC_ACTIVE_DRAW', commands: ['DRAW'], activeOnly: true } })), false, 'Active-only draw is not a Bench job');
    assert.equal(supportOf(mk('合成入口ドロー', { name: 'a', text: 'このカードを手札からベンチに出したとき、山札を1枚引く。', plan: { mechanic: 'SYNTHETIC_ENTRY_DRAW', commands: ['DRAW'] } })), false, 'hand-entry draw is not a Bench job');
    assert.equal(supportOf(mk('合成反応ドロー', { name: 'a', text: '前の相手の番に自分のポケモンがきぜつしていたなら、山札を3枚引く。', plan: { mechanic: 'SYNTHETIC_REVERSAL', commands: ['DRAW'], previousKnockout: true } })), false, 'reactive draw is not a Bench job');
  }],
];

(async () => {
  const only = (process.env.SCENES || '').split(',').map(s => s.trim()).filter(Boolean);
  let failures = 0;
  for (const [name, run] of scenes) {
    if (only.length && !only.some(prefix => name.startsWith(prefix))) continue;
    try {
      await run();
      console.log('PASS ' + name);
    } catch (error) {
      failures++;
      console.log('FAIL ' + name + ': ' + String(error.message || error).split('\n')[0]);
    }
  }
  if (failures) { console.error(failures + ' scene(s) failed'); process.exit(1); }
  console.log('PASS ai-bench-job-classification');
})().catch(error => { console.error(error); process.exit(1); });
