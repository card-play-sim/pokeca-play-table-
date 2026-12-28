'use strict';
// Scene tests for base-audit hole H13 (2026-12-28), the last of the
// thirteen: three judgment points fell back to fixed lists, printed
// values or the gateway default instead of deriving the judgment from
// the effect classification.
//
// (1) Supporter zero-effect judgment lived only in the baseline
//     type-order fallback (#545). The main body's preparation scoring
//     had no equivalent: a Supporter whose whole effect cannot happen
//     this turn (a this-turn damage boost with no applicable attack,
//     a bonus-Prize Supporter with no knockout in reach, a switch /
//     gust / heal with no target) scored the same clamped zero as any
//     merely unvalued card, so the judgment "this does nothing" was
//     never actually made. The fix runs the same classification in
//     the main body: every command class of the plan is checked for a
//     possible effect this turn, and a Supporter that fails them all
//     scores below doing nothing.
// (2) Special Energy targets had no meaning evaluation: the baseline
//     scored every Special Energy attachment 0, and the main body's
//     attachment filter passed Special Energy unconditionally, so an
//     Energy that provides nothing on a given holder (a team Energy
//     off its team, a Stage-rainbow Energy off its Stage) was never
//     told apart from one that completes an attack there. The fix
//     values an attachment by the Energy units the shared runtime
//     itself would count once attached to that holder.
// (3) Ability target enumeration in the port covered four families
//     only; every other single-target Ability (a chosen heal target,
//     a forced switch, ...) reached the AI solely as the gateway's
//     default selection. The fix enumerates every visible target of
//     any remaining Ability whose request is a single public Pokemon
//     choice, derived from the request shape, not the family.
//
// Scenes marked "preservation" pass before and after the fix.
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
const specialEnergy = name => records.find(x => x.category === 'energy' && x.deckName === name);

// Main deck for the Supporter scenes: a Steel line (Beldum ->
// Metagross), Fezandipiti ex as an ex Active for the boost scope, the
// Dragapult ex line (a Tera Pokemon) for the Prize-bonus scope, plus
// the boost / Prize-bonus / draw / gust Supporters under test.
const aiDeck = { id: 'ai', name: 'supporters', cards: [
  entry(byName('ダンバル'), 4), entry(byName('メタング'), 3), entry(byName('メタグロス'), 3),
  entry(byName('キチキギスex'), 2),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 3), entry(byName('ドラパルトex'), 3),
  entry(energyId('鋼'), 10), entry(energyId('超'), 6), entry(energyId('炎'), 6),
  entry(byName('からておうの稽古'), 4), entry(byName('ブライア'), 2),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2),
  entry(byName('ハイパーボール'), 4),
]};
// Deck for the Special Energy scenes.
const energyDeck = { id: 'ai', name: 'special-energy', cards: [
  entry(byName('ダンバル'), 4), entry(byName('メタング'), 3), entry(byName('メタグロス'), 3),
  entry(byName('ロケット団のイオルブ'), 2), entry(byName('ラティアスex'), 2),
  entry(specialEnergy('ロケット団のエネルギー'), 4), entry(specialEnergy('ネオアッパーエネルギー'), 4),
  entry(specialEnergy('プリズムエネルギー'), 4),
  entry(energyId('鋼'), 8), entry(energyId('超'), 8),
  entry(byName('なかよしポフィン'), 2), entry(byName('ハイパーボール'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2),
  entry(byName('ふしぎなアメ'), 3), entry(byName('アカマツ'), 3),
]};
// Deck for the Ability target scenes: Alcremie ex heals one of the
// player's Pokemon by choice (MASS_HEAL_OWN, target: choice).
const healDeck = { id: 'ai', name: 'heal', cards: [
  entry(byName('マホミル'), 4), entry(byName('マホイップex'), 4),
  entry(byName('ダンバル'), 4), entry(byName('メタング'), 2),
  entry(energyId('超'), 12), entry(energyId('鋼'), 8),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2),
  entry(byName('ふしぎなアメ'), 4), entry(byName('アカマツ'), 4), entry(byName('ヒカリ'), 4),
]};
for (const d of [aiDeck, energyDeck, healDeck]) assert.equal(d.cards.reduce((s, c) => s + c.count, 0), 60, d.name + ' is 60 cards');

const oid = c => c?.validationReference?.officialCardId;
function build(deck, seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [deck, deck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}
function takeFromDeck(side, deckName) {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
}
function takeSpecial(side, deckName) {
  const r = specialEnergy(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'special energy not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
}
function takeEnergy(side, type) {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
}
const asField = (c, energies = [], damage = 0) => ({ ...c, damage, energyCards: energies, energies: energies.map(e => e.energyType), enteredTurn: 0 });
function reset(game, oppPrizes = 6) {
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for ( const side of [own, opp]) {
    side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.prizeCards = [];
  }
  opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
  opp.bench = [asField(takeFromDeck(opp, 'ダンバル'))];
  opp.hand = [takeEnergy(opp, '鋼')];
  // Prize cards are taken from basic Energy so every Pokemon copy
  // stays available in the deck for scene setup.
  const takePrizes = (side, count) => {
    const taken = [];
    for (let i = 0; i < count; i++) {
      const j = side.deck.findIndex(c => c.kind === 'energy' && !c.isSpecial);
      assert(j >= 0, 'energy available for prizes');
      taken.push(side.deck.splice(j, 1)[0]);
    }
    return taken;
  };
  opp.prizes = oppPrizes; opp.prizeCards = takePrizes(opp, oppPrizes);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  own.prizes = 6;
  own.prizeCards = takePrizes(own, 6);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  game.turnNumber = 5;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { own, opp };
}
async function captureInput(game) {
  let captured = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const res = await engine.chooseAndDispatch(port, 'ai', async input => {
    captured = input;
    return input.legalActions.find(a => a.type === 'end_turn') || input.legalActions[0];
  });
  assert(res.ok, 'capture dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
  return captured;
}
// Ranks a Supporter action on the captured observation snapshot (the
// shape the policy itself judges: deckCount, hand and deck profile
// included), not on the raw game object.
async function supporterRank(game, cardName, selections) {
  const input = await captureInput(game);
  const g = input.observation;
  const own = g.players.find(p => p.id === 'ai');
  const opp = g.players.find(p => p.id !== 'ai');
  const card = own.hand.find(c => c.name === cardName);
  assert(card, cardName + ' in hand');
  const strat = strategy.strategyFor(g, own, opp, runtime, undefined);
  return strategy.preparationRank(g, own, opp,
    { type: 'play_supporter', cardId: card.id, ...(selections ? { selections } : {}) }, strat, runtime);
}

const scenes = [
  // S1: a this-turn damage-boost Supporter (all MODIFY_DAMAGE) with no
  // attack the Active can pay for does nothing this turn. The main
  // body's preparation score must say so (below passing), not merely
  // clamp to the same zero as an unvalued card.
  ['S1 boost Supporter with no payable attack scores below passing', async () => {
    const game = build(aiDeck, 20261301);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'からておうの稽古')];
    assert(await supporterRank(game, 'からておうの稽古') < 0, 'zero-effect boost Supporter is priced below doing nothing');
  }],
  // S2 (preservation): the same boost Supporter with an ex Active that
  // can attack (the boost's scope) is not treated as zero-effect.
  ['S2 boost Supporter with an applicable ex attack is not zero-effect', async () => {
    const game = build(aiDeck, 20261302);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'キチキギスex'), [takeEnergy(own, '超'), takeEnergy(own, '超'), takeEnergy(own, '超')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'からておうの稽古')];
    assert(await supporterRank(game, 'からておうの稽古') >= 0, 'applicable boost Supporter keeps its legacy score');
  }],
  // S3a: a bonus-Prize Supporter (Tera scope) whose Active is a Tera
  // Pokemon with a payable attack that cannot knock out the opposing
  // Active (320 HP vs 200 damage) can never pay this turn.
  ['S3a Prize-bonus Supporter without a knockout scores below passing', async () => {
    const game = build(aiDeck, 20261303);
    const { own, opp } = reset(game, 2);
    opp.active = asField(takeFromDeck(opp, 'ドラパルトex'), [takeEnergy(opp, '炎'), takeEnergy(opp, '超')]);
    own.active = asField(takeFromDeck(own, 'ドラパルトex'), [takeEnergy(own, '炎'), takeEnergy(own, '超')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'ブライア')];
    assert(await supporterRank(game, 'ブライア') < 0, 'Prize-bonus Supporter with no knockout in reach is priced below doing nothing');
  }],
  // S3b (preservation): the same Supporter when the Tera Active's
  // attack does knock out the opposing Active is not zero-effect.
  ['S3b Prize-bonus Supporter with a knockout is not zero-effect', async () => {
    const game = build(aiDeck, 20261304);
    const { own, opp } = reset(game, 2);
    opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
    own.active = asField(takeFromDeck(own, 'ドラパルトex'), [takeEnergy(own, '炎'), takeEnergy(own, '超')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'ブライア')];
    assert(await supporterRank(game, 'ブライア') >= 0, 'Prize-bonus Supporter that can pay keeps its legacy score');
  }],
  // S4a: Boss's Orders with an empty opposing Bench has no target:
  // the gust cannot happen, so playing it spends the Supporter for
  // nothing.
  ['S4a gust Supporter with no opposing Bench scores below passing', async () => {
    const game = build(aiDeck, 20261305);
    const { own, opp } = reset(game);
    opp.bench = [];
    own.active = asField(takeFromDeck(own, 'メタグロス'), [takeEnergy(own, '鋼'), takeEnergy(own, '鋼'), takeEnergy(own, '鋼')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'ボスの指令')];
    assert(await supporterRank(game, 'ボスの指令') < 0, 'gust Supporter with no target is priced below doing nothing');
  }],
  // S4b (preservation): Boss's Orders with a Bench target keeps its
  // gust value.
  ['S4b gust Supporter with a target keeps its value', async () => {
    const game = build(aiDeck, 20261306);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'メタグロス'),
      [takeEnergy(own, '鋼'), takeEnergy(own, '鋼'), takeEnergy(own, '鋼'), takeEnergy(own, '鋼')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    opp.bench = [asField(takeFromDeck(opp, 'メタグロス'), [takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼')])];
    own.hand = [takeFromDeck(own, 'ボスの指令')];
    const rank = await supporterRank(game, 'ボスの指令', { bench: [opp.bench[0].id] });
    assert(rank > 0, 'gust Supporter with a target is valued, got ' + rank);
  }],
  // S5 (preservation): a general draw Supporter in a thin hand keeps
  // its positive preparation value.
  ['S5 draw Supporter keeps its value', async () => {
    const game = build(aiDeck, 20261307);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'));
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeFromDeck(own, 'リーリエの決心')];
    assert(await supporterRank(game, 'リーリエの決心') > 0, 'draw Supporter is valued');
  }],
  // E1: the units a Special Energy adds depend on the holder, exactly
  // as the shared runtime counts them in battle: a team Energy adds
  // nothing off its team, two units on it; a Stage-rainbow Energy
  // adds two rainbow units on its Stage and one colourless unit off
  // it.
  ['E1 Special Energy gain follows the holder', async () => {
    const game = build(energyDeck, 20261311);
    const { own } = reset(game);
    const rocket = takeSpecial(own, 'ロケット団のエネルギー');
    const neo = takeSpecial(own, 'ネオアッパーエネルギー');
    const beldum = asField(takeFromDeck(own, 'ダンバル'));
    const rocketMon = asField(takeFromDeck(own, 'ロケット団のイオルブ'));
    const metagross = asField(takeFromDeck(own, 'メタグロス'));
    assert.equal(strategy.attachedEnergyGain(beldum, rocket, runtime).length, 0,
      'team Energy adds nothing on a Pokemon outside the team');
    const onTeam = strategy.attachedEnergyGain(rocketMon, rocket, runtime);
    assert.equal(onTeam.length, 2, 'team Energy adds two units on its team');
    assert(onTeam.every(u => u.includes('超') && u.includes('悪')), 'team Energy units carry its types');
    assert.equal(strategy.attachedEnergyGain(metagross, neo, runtime).length, 2,
      'Stage-rainbow Energy adds two units on its Stage');
    // (JSON comparison: the bundle runs in a vm realm, so its arrays
    // fail deepStrictEqual against this realm's literals.)
    assert.equal(JSON.stringify(strategy.attachedEnergyGain(beldum, neo, runtime)), JSON.stringify([['無色']]),
      'Stage-rainbow Energy adds one colourless unit off its Stage');
    const prism = takeSpecial(own, 'プリズムエネルギー');
    const prismOnBasic = strategy.attachedEnergyGain(beldum, prism, runtime);
    assert.equal(prismOnBasic.length, 1, 'rainbow Energy adds one unit on a Basic');
    assert(prismOnBasic[0].includes('炎') && prismOnBasic[0].includes('悪'),
      'the rainbow unit covers every basic type');
    assert.equal(JSON.stringify(strategy.attachedEnergyGain(metagross, prism, runtime)), JSON.stringify([['無色']]),
      'rainbow Energy adds one colourless unit on an evolved Pokemon');
  }],
  // E2: the main body's attachment filter removes a Special Energy
  // attachment that adds nothing the holder needs, and keeps the same
  // Energy's attachment to a holder it works on. A rainbow Energy on
  // a fully-powered Active whose only attack is already payable is
  // excess (the reason a basic Energy would be filtered by); on a
  // Basic Bench Pokemon it completes the attack. (The one zero-unit
  // case, a team Energy off its team, is already attach-restricted
  // by the engine itself, so it cannot be offered here; its unit
  // accounting is covered by E1 and the baseline by E4/E5.)
  ['E2 attachment filter drops a Special Energy that adds nothing on the holder', async () => {
    const game = build(energyDeck, 20261312);
    const { own } = reset(game);
    own.active = asField(takeFromDeck(own, 'ラティアスex'),
      [takeEnergy(own, '超'), takeEnergy(own, '超'), takeEnergy(own, '超')]);
    own.bench = [asField(takeFromDeck(own, 'ダンバル'))];
    own.hand = [takeSpecial(own, 'プリズムエネルギー')];
    const input = await captureInput(game);
    const attaches = input.legalActions.filter(a => a.type === 'attach_energy');
    assert(attaches.some(a => a.target === 'active'), 'attach to the Active is offered');
    assert(attaches.some(a => a.target === 0), 'attach to the Bench is offered');
    const filtered = strategy.filterAttachments(input, runtime);
    const kept = filtered.legalActions.filter(a => a.type === 'attach_energy');
    assert(!kept.some(a => a.target === 'active'), 'excess attachment to the fully-powered Active is filtered out');
    assert(kept.some(a => a.target === 0), 'attachment to the Bench Pokemon it completes is kept');
  }],
  // E3: the baseline fallback now attaches a Special Energy that
  // completes the Active's attack (Stage-rainbow on a Stage 2),
  // where it previously scored every Special Energy 0 and attacked
  // for chip damage instead.
  ['E3 baseline attaches a Special Energy that completes an attack', async () => {
    const game = build(energyDeck, 20261313);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'メタグロス'), [takeEnergy(own, '鋼'), takeEnergy(own, '鋼')]);
    own.bench = [];
    own.hand = [takeSpecial(own, 'ネオアッパーエネルギー')];
    opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
    opp.bench = [asField(takeFromDeck(opp, 'ダンバル'))];
    const input = await captureInput(game);
    const chosen = engine.chooseBaseline({ legalActions: input.legalActions, observation: input.observation });
    assert.equal(chosen.type, 'attach_energy', 'baseline completes the attack with the Special Energy, got ' + chosen.type);
    assert.equal(chosen.target, 'active', 'the Special Energy goes to the Active');
  }],
  // E4: the baseline attaches a team Energy to its own team's
  // Pokemon when it advances that Pokemon's attack.
  ['E4 baseline attaches a team Energy on its team', async () => {
    const game = build(energyDeck, 20261314);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ロケット団のイオルブ'));
    own.bench = [];
    own.hand = [takeSpecial(own, 'ロケット団のエネルギー')];
    opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
    opp.bench = [asField(takeFromDeck(opp, 'ダンバル'))];
    const input = await captureInput(game);
    const chosen = engine.chooseBaseline({ legalActions: input.legalActions, observation: input.observation });
    assert.equal(chosen.type, 'attach_energy', 'baseline uses the team Energy on its team, got ' + chosen.type);
  }],
  // E5 (preservation): a team Energy is still never attached by the
  // baseline to a Pokemon outside the team, where it adds nothing:
  // the payable attack is taken instead.
  ['E5 baseline still ignores a team Energy off its team', async () => {
    const game = build(energyDeck, 20261315);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'), [takeEnergy(own, '鋼')]);
    own.bench = [];
    own.hand = [takeSpecial(own, 'ロケット団のエネルギー')];
    opp.active = asField(takeFromDeck(opp, 'メタグロス'), [takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼'), takeEnergy(opp, '鋼')]);
    opp.bench = [asField(takeFromDeck(opp, 'ダンバル'))];
    const input = await captureInput(game);
    const chosen = engine.chooseBaseline({ legalActions: input.legalActions, observation: input.observation });
    assert.equal(chosen.type, 'attack_turn', 'baseline attacks instead of wasting the team Energy, got ' + chosen.type);
  }],
  // T1: every visible target of a chosen-target Ability is offered:
  // Alcremie ex can heal the damaged Active or the damaged Bench
  // Pokemon; before the fix only the gateway default (the Active)
  // existed.
  ['T1 chosen-target Ability offers every visible target', async () => {
    const game = build(healDeck, 20261321);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'), [], 60);
    const alcremie = takeFromDeck(own, 'マホイップex');
    const metang = asField(takeFromDeck(own, 'メタング'), [takeEnergy(own, '鋼')], 50);
    own.bench = [asField(alcremie), metang];
    own.hand = [takeEnergy(own, '超')];
    opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
    const input = await captureInput(game);
    const heals = input.legalActions.filter(a => a.type === 'use_ability' && a.sourceInstanceId === alcremie.id);
    const targets = new Set(heals.map(a => (a.selections?.cards || [])[0]));
    assert(targets.has(own.active.id), 'the Active is offered as a heal target');
    assert(targets.has(metang.id), 'the Bench Pokemon is offered as a heal target');
  }],
  // T2 (preservation): the gateway default heal target still works
  // end to end: dispatching it heals the Active.
  ['T2 default heal target still resolves', async () => {
    const game = build(healDeck, 20261322);
    const { own, opp } = reset(game);
    own.active = asField(takeFromDeck(own, 'ダンバル'), [], 60);
    const alcremie = takeFromDeck(own, 'マホイップex');
    own.bench = [asField(alcremie), asField(takeFromDeck(own, 'メタング'), [takeEnergy(own, '鋼')], 50)];
    own.hand = [takeEnergy(own, '超')];
    opp.active = asField(takeFromDeck(opp, 'ダンバル'), [takeEnergy(opp, '鋼')]);
    const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
    const res = await engine.chooseAndDispatch(port, 'ai', async input => {
      const heal = input.legalActions.find(a => a.type === 'use_ability' && a.sourceInstanceId === alcremie.id &&
        (a.selections?.cards || [])[0] === own.active.id);
      assert(heal, 'default heal action exists');
      return heal;
    });
    assert(res.ok, 'heal dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    assert.equal(own.active.damage, 30, 'the Active was healed by 30');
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
  console.log('PASS ai-judgment-leftovers');
})().catch(error => { console.error(error); process.exit(1); });
