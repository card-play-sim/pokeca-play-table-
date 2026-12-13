'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {brotliDecompressSync} = require('node:zlib');
const {makeEngine} = require('./work-public-race-match-20261213.cjs');
const {planKnownPreparation} = require('./tree-known-preparation-20261213.cjs');
const {improve} = require('./work-attack-tempo-20261213.cjs');
const {publicObservation} = require('./work-public-race-policy-20261213.cjs');

const key = JSON.stringify;
const id = card => card?.instanceId ?? card?.id;
const old = 'reports/v259-work-public-race-20261213';
const knownRoots = new Set(['attach_energy', 'evolve', 'retreat']);

function entries(runtime, mon) {
  return (runtime.record(mon)?.attacks || []).map(a => ({name: a.name, cost: a.cost, mechanic: a.plan?.mechanic}));
}

function typedMissing(cost, available) {
  const pool = available.map(unit => [...unit]);
  const missing = [];
  for (const type of (cost || []).filter(type => !['C', '無色', 'colorless'].includes(type))) {
    const i = pool.findIndex(unit => unit.includes(type));
    if (i < 0) missing.push(type);
    else pool.splice(i, 1);
  }
  return missing;
}

function inspectPreparation(input, incumbent, runtime, baselineDiagnostic, detailed) {
  const menu = input.legalActions;
  const state = input.observation;
  const rejectedAction = !knownRoots.has(incumbent.type) && incumbent.type !== 'end_turn';
  const out = {
    reason: baselineDiagnostic?.reason ?? 'not_called', rejectedAction,
    legalAttack: menu.some(a => a.type === 'attack_turn'),
    eligibleRoots: menu.filter(a => knownRoots.has(a.type) && a !== incumbent).length,
    omittedTypes: [...new Set(menu.filter(a => !knownRoots.has(a.type) &&
      !['end_turn', 'attack_turn'].includes(a.type)).map(a => a.type))]
  };
  if (!detailed || !['no_material_gain', 'unknown_baseline'].includes(out.reason)) return out;
  const replay = planKnownPreparation(input, incumbent, runtime);
  out.replay = {reason: replay.reason, probes: replay.probes, accepted: replay.accepted,
    incumbent: replay.baseline && {hit: replay.baseline.hit, future: replay.baseline.future, value: replay.baseline.value,
      threat: replay.baseline.threat},
    alternatives: (replay.results || []).slice(1).map(row => ({
      action: row.action, hit: row.hit, future: row.future, value: row.value, threat: row.threat
    }))};
  return out;
}

function analyseGame(game, index) {
  const runtime = makeEngine(game.spec.seed, true).runtime;
  const actor = game.spec.candidateSeat;
  const rows = [];
  for (const row of game.log) {
    if (row.actor !== actor) {
      rows.push({step: row.step, turn: row.turn, actor: row.actor, chosen: row.chosen.action, after: row.after});
      continue;
    }
    const state = row.observation;
    assert(publicObservation(state, actor));
    const own = state.players.find(side => side.id === actor);
    const incumbent = row.legalActions.find(action => key(action) === key(row.chosen.action));
    assert(incumbent, 'Missing recorded legal action');
    const input = {observation: state, legalActions: row.legalActions};
    const terminal = new Map();
    for (const [action, value] of row.diagnostics.terminal || []) {
      const actual = row.legalActions.find(candidate => key(candidate) === key(action));
      if (actual) terminal.set(actual, value);
    }
    const safe = input.legalActions.filter(action => terminal.get(action)?.outcome !== 'loss');
    const diagnostics = {};
    let alternative = null;
    if (![...terminal.values()].some(value => value.outcome === 'win') && safe.includes(incumbent)) {
      alternative = improve({...input, legalActions: safe}, incumbent, runtime, terminal, () => false, diagnostics);
      if (alternative) {
        assert(safe.includes(alternative.action));
        assert.notEqual(key(alternative.action), key(incumbent));
      }
    }
    const attackers = [own.active, ...own.bench].filter(Boolean).map(mon => ({
      id: id(mon), name: mon.name, slot: mon === own.active ? 'active' : 'bench',
      energies: runtime.energyUnits(mon), attacks: entries(runtime, mon).filter(a => a.mechanic !== 'ATTACK_DISCARD_HAND_DRAW')
    }));
    const lead = attackers.filter(mon => mon.name === 'タケルライコex');
    const damageAttacks = row.legalActions.filter(action => action.type === 'attack_turn');
    const energyInHand = own.hand.filter(card => card.kind === 'energy').map(card => card.energyType || card.name);
    const categories = [];
    if (lead.some(mon => mon.attacks.some(attack => typedMissing(attack.cost, mon.energies).length ||
      attack.cost.length > mon.energies.length))) categories.push('energy');
    if (lead.length && lead.every(mon => mon.slot === 'bench')) categories.push('switching');
    if (categories.includes('energy') && !energyInHand.length || !own.hand.length) categories.push('hand');
    const effectOptions = row.legalActions.filter(action => action.type === 'use_ability').map(action => {
      const source = [own.active, ...own.bench, ...own.hand].find(card => id(card) === action.sourceInstanceId);
      return {action, mechanic: runtime.record(source)?.abilities.find(a => a.effectId === action.abilityId)?.plan?.mechanic ?? null};
    });
    if (effectOptions.length) categories.push('ability_option');
    if (alternative) categories.push('action_order');
    const oldPreparation = inspectPreparation(input, incumbent, runtime, row.diagnostics.preparation, true);
    rows.push({step: row.step, turn: row.turn, actor, deck: own.deckCount, prizes: own.prizes, categories,
      lead: lead.map(mon => ({...mon, missing: mon.attacks.map(a => typedMissing(a.cost, mon.energies))})),
      active: own.active?.name, hand: own.hand.map(card => card.name), chosen: incumbent,
      attackOptions: damageAttacks, effectOptions, preparation: oldPreparation, alternative, diagnostics, after: row.after});
  }
  return {index, spec: game.spec, outcome: game.outcome, terminal: game.endReason, rows};
}

function main(output) {
  const manifest = JSON.parse(fs.readFileSync(path.join(old, 'hundred-manifest.json')));
  const prior = JSON.parse(fs.readFileSync(path.join(old, 'hundred-summary.json')));
  const losses = [];
  const preparationTotals = {};
  const allowedRootHistogram = {};
  for (const [index, spec] of manifest.games.entries()) {
    const game = JSON.parse(brotliDecompressSync(fs.readFileSync(path.join(old, 'hundred-' + index + '.json.br'))));
    assert.equal(key(game.spec), key(spec));
    for (const row of game.log.filter(r => r.actor === spec.candidateSeat)) {
      const reason = row.diagnostics.preparation?.reason ?? 'not_called';
      preparationTotals[reason] = (preparationTotals[reason] || 0) + 1;
      if (reason === 'no_material_gain') {
        const alternatives = row.legalActions.filter(a => knownRoots.has(a.type) && key(a) !== key(row.chosen.action)).length;
        const label = alternatives >= 6 ? 'atLeastSix' : String(alternatives);
        allowedRootHistogram[label] = (allowedRootHistogram[label] || 0) + 1;
      }
    }
    const candidateDeck = spec.decks[spec.candidateSeat === 'you' ? 0 : 1];
    if (game.outcome !== 'loss' || candidateDeck !== 'YD4JG8-MvnmEi-x8xccx') continue;
    losses.push(analyseGame(game, index));
  }
  assert.equal(losses.length, 11);
  assert.equal(prior.wins, 54);
  assert.equal(prior.losses, 46);
  const changes = losses.flatMap(game => game.rows.flatMap(row => row.alternative ? [{
    index: game.index, step: row.step, turn: row.turn, before: row.chosen, after: row.alternative,
    clock: row.diagnostics.clock, development: row.diagnostics.development
  }] : []));
  const rates = {};
  const detail = {};
  const stalledTurns = losses.flatMap(game => game.rows.filter(r => r.actor === game.spec.candidateSeat &&
    r.chosen.type === 'end_turn' && !r.attackOptions.length));
  for (const row of stalledTurns) for (const category of row.categories) rates[category] = (rates[category] || 0) + 1;
  for (const row of losses.flatMap(game => game.rows)) {
    const replay = row.preparation?.replay;
    if (!replay) continue;
    const count = name => {detail[name] = (detail[name] || 0) + 1;};
    if (replay.incumbent?.hit || replay.incumbent?.future) count('incumbentHasAttackRoute');
    if (replay.incumbent?.threat) count('incumbentVisibleThreat');
    if (replay.alternatives.some(a => a.hit || a.future)) count('someAlternateAttackRoute');
    if (replay.alternatives.every(a => !a.hit && !a.future)) count('noAlternateAttackRoute');
    if (replay.alternatives.length === 0) count('noEvaluatedAlternative');
  }
  assert(changes.some(row => row.after.reason === 'prize_before_refill'));
  const summary = {priorPreparation: preparationTotals, noMaterialGainRootCandidates: allowedRootHistogram,
    replayPreparation: detail, losses: losses.length, actions: losses.reduce((n, game) => n + game.rows.length, 0),
    stalledTurns: stalledTurns.length, stalledTurnCategories: rates, changes};
  fs.writeFileSync(path.join(output, 'regression.json'), JSON.stringify(summary, null, 2) + '\n');
  const zlib = require('node:zlib');
  fs.writeFileSync(path.join(output, 'eleven-losses.json.br'), zlib.brotliCompressSync(Buffer.from(key(losses)),
    {params: {[zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_LGWIN]: 23}}));
  console.log(key({...summary, changes: changes.map(row => [row.index, row.step, row.after.reason])}));
}

if (require.main === module) main(process.argv[2]);
