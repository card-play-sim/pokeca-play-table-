'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {brotliDecompressSync} = require('node:zlib');
const data = require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');
const {routeProfile} = require('./v260-attack-readiness.cjs');
const {stadiumImpact, stadiumType} = require('./v260-stadium-evaluation.cjs');
const {conserveDeck} = require('./v260-planning-search.cjs');
const {selectStrategy} = require('./v260-strategy-policy.cjs');
const ec = loadStrategyEngine();
const {engine, runtime} = ec;
const id = c => c?.id ?? c?.cardId;
const archive = process.argv[2] ?? 'reports/v260-human-strategy-20261213/strategy-match-archive/final';
const archived = n => JSON.parse(brotliDecompressSync(fs.readFileSync(join(archive, `${n}.json.br`))));
const checks = [];
const pass = name => checks.push(name);
const rng = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
function built(decks) {
  for (let seed = 100; seed < 1000; seed++) {
    const out = engine.createReferenceValidationMatch({decks}, {rng: rng(seed), firstPlayer: 'you', firstDeck: 0});
    if (!out.ok || out.game.pendingReferenceChoice || out.game.pendingPrizeSelection) continue;
    const game = out.game;
    game.turnNumber = 5;
    return game;
  }
  throw Error('no usable saved-deck opening');
}
function take(side, predicate) {
  for (const zone of ['hand','deck','prizeCards','discard','bench']) {
    const index = side[zone].findIndex(predicate);
    if (index < 0) continue;
    if (zone === 'prizeCards') {
      const card = side[zone][index], replacement = side.deck.shift();
      side[zone][index] = replacement;
      if (side.prizeSlots) side.prizeSlots = side.prizeSlots.map(slot => slot === id(card) ? id(replacement) : slot);
      return card;
    }
    return side[zone].splice(index, 1)[0];
  }
  throw Error('fixture card unavailable');
}
function fieldCard(side, name, turn) {
  if (side.active.name === name) {side.active.enteredTurn = turn; return side.active;}
  const card = take(side, c => c.name === name);
  side.hand.push(side.active);
  side.active = {...card, cardId: id(card), enteredTurn: turn, damage: 0, energyCards: [], energies: [], tools: []};
  return side.active;
}
function makePort(initial) {
  let game = initial;
  const port = engine.createUIPort({getGame: () => game, setGame: value => {game = value;}});
  const options = () => engine.getAIPolicyOptions(game, 'you');
  function choose(type, predicate = () => true) {
    const action = options().legalActions.find(a => a.type === type && predicate(a));
    assert(action, type);
    return action;
  }
  function dispatch(action) {
    const result = port.dispatch('you', action);
    assert(result.ok, JSON.stringify(result.errors ?? result.stage));
  }
  return {options, choose, dispatch, state: () => game};
}

{
  const g = built([data.decks[2], data.decks[4]]);
  const own = g.players[0];
  const carrier = fieldCard(own, 'フシギダネ', 5);
  const forest = take(own, c => c.name === '活力の森');
  const stageOne = take(own, c => c.name === 'フシギソウ');
  const stageTwo = take(own, c => c.name === 'メガフシギバナex');
  own.hand.push(forest, stageOne, stageTwo);
  const port = makePort(g);
  assert(!port.options().legalActions.some(a => a.type === 'evolve' && a.cardId === id(stageOne)));
  const place = port.choose('play_stadium', a => a.cardId === id(forest));
  const impact = stadiumImpact(port.options().observation, 'you', place, runtime);
  assert.equal(impact.type, 'triggered');
  assert(impact.changes[0].forestPlans > 0);
  port.dispatch(place);
  port.dispatch(port.choose('evolve', a => a.cardId === id(stageOne) && a.targetInstanceId === id(carrier)));
  port.dispatch(port.choose('evolve', a => a.cardId === id(stageTwo) && a.targetInstanceId === id(carrier)));
  assert.equal(port.state().players[0].active.name, stageTwo.name);
  pass('forest_same_turn_two_evolutions');
}
{
  const g = built([data.decks[1], data.decks[4]]);
  const [own, rival] = g.players;
  const target = fieldCard(rival, 'シロナのフカマル', 1);
  target.tools.push(take(rival, c => c.name === 'シロナのパワーウエイト'));
  runtime.refresh(g);
  target.damage = target.hp - 10;
  const jam = take(own, c => c.name === 'ジャミングタワー');
  own.hand.push(jam);
  const port = makePort(g);
  const place = port.choose('play_stadium', a => a.cardId === id(jam));
  const input = port.options();
  const impact = stadiumImpact(input.observation, 'you', place, runtime);
  assert.equal(impact.changes[1].tools, -1);
  assert(impact.changes[1].knockouts.includes(id(target)));
  port.dispatch(place);
  assert(port.state().players[1].discard.some(c => id(c) === id(target)));
  pass('tool_suppression_reduces_hp_and_knocks_out');
}
{
  const g = built([data.decks[0], data.decks[6]]);
  const [own, rival] = g.players;
  fieldCard(rival, 'スピンロトム', 1);
  const tower = take(own, c => c.name === 'ロケット団の監視塔');
  own.hand.push(tower);
  const port = makePort(g);
  const place = port.choose('play_stadium', a => a.cardId === id(tower));
  const impact = stadiumImpact(port.options().observation, 'you', place, runtime);
  assert(impact.changes[1].abilities < 0);
  port.dispatch(place);
  assert.equal(runtime.publicResearch.enabledAbilities(port.state(), port.state().players[1].active).length, 0);
  pass('ability_suppression_matches_engine');
}
{
  const g = built([data.decks[1], data.decks[4]]);
  const [own, rival] = g.players;
  fieldCard(own, 'オーガポン みどりのめんex', 1);
  const area = take(own, c => c.name === 'ゼロの大空洞');
  const jam = take(own, c => c.name === 'ジャミングタワー');
  g.stadium = area;
  g.stadiumOwner = 'you';
  g.stadiumPlayedTurn = 3;
  while (own.bench.length < 6) {
    const c = take(own, card => card.kind === 'pokemon' && card.basic && !own.bench.some(mon => id(mon) === id(card)));
    own.bench.push({...c, cardId: id(c), enteredTurn: 2, damage: 0, energyCards: [], energies: [], tools: []});
  }
  own.hand.push(jam);
  runtime.refresh(g);
  const port = makePort(g);
  const place = port.choose('play_stadium', a => a.cardId === id(jam));
  const impact = stadiumImpact(port.options().observation, 'you', place, runtime);
  assert.equal(impact.changes[0].capacity, -3);
  assert.equal(impact.changes[0].overflow, 1);
  assert(impact.net < 0);
  port.dispatch(place);
  assert.equal(port.state().pendingReferenceChoice?.kind, 'ZERO_BENCH_DISCARD');
  port.dispatch(port.choose('resolve_reference_choice'));
  assert.equal(port.state().players[0].bench.length, 5);
  assert.equal(port.state().players[1].prizes, rival.prizes);
  pass('bench_shrink_is_discard_without_prize');
}
{
  const n = archived(11);
  const row = n.rows[78];
  const input = {observation: row.observation, legalActions: row.legalActions};
  const guarded = conserveDeck(input, runtime, row.actor);
  assert(guarded.declined.some(d => d.spend === 4 && JSON.stringify(d.action) === JSON.stringify(row.action)));
  assert(guarded.input.legalActions.some(a => a.type === 'attack_turn'));
  const choice = selectStrategy(ec, input, {candidate: true, expired: () => false,
    gateExpired: () => false, tacticalExpired: () => false});
  assert.notEqual(JSON.stringify(choice.action), JSON.stringify(row.action));
  assert(choice.declined.some(d => d.reason === 'opening_draw_reserve'));
  pass('rich_energy_draw_reserve_keeps_legal_attack');
}
{
  const row = archived(1).rows[65];
  const state = row.observation;
  const side = state.players.find(p => p.id === row.actor);
  const rival = state.players.find(p => p.id !== row.actor);
  const skip = row.legalActions.find(a => a.selections?.stageTarget?.length);
  const evolved = runtime.previewAITransition(state, row.actor, skip, {tactical: true, allowStageSkip: true});
  const changed = evolved.players.find(p => p.id === row.actor);
  const attack = runtime.record(changed.active).attacks[0];
  const profile = routeProfile(evolved, changed, rival, changed.active, attack, runtime);
  assert.equal(profile.model, 'public_formula');
  assert.equal(profile.lower, changed.handCount * 20);
  assert.equal(profile.payment.total, 0);
  assert.equal(side.handCount - changed.handCount, 2);
  pass('hand_scaled_damage_and_stage_skip_payment');
}
assert.equal(stadiumType({mechanic:'STADIUM_ACTIVE'}), 'optional');
assert.equal(stadiumType({mechanic:'JAMMING'}), 'continuous');
assert.equal(stadiumType({mechanic:'STADIUM_ENERGY_STATUS_GUARD'}), 'triggered');
console.log(JSON.stringify({checks}, null, 2));
