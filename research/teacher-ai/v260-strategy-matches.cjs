'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {join} = require('node:path');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');
const {assertVisible, selectStrategy} = require('./v260-strategy-policy.cjs');
const {planSharedDevelopment} = require('./v260-shared-development.cjs');
const {routeProfile} = require('./v260-attack-readiness.cjs');
const {stadiumType} = require('./v260-stadium-evaluation.cjs');
const data = require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');

const engineContext = loadStrategyEngine();
const {engine, runtime} = engineContext;
const output = process.env.POKECA_STRATEGY_OUTPUT ?? 'test-results/v260-strategy';
const clone = value => JSON.parse(JSON.stringify(value));
const json = JSON.stringify;
const actorOf = state => state.pendingPrizeSelection?.playerId
  ?? state.pendingReferenceChoice?.playerId ?? state.turnPlayer;
const rng = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

function matchSpec(index) {
  const pair = Math.floor(index / 2);
  // Five different opening seeds and matchups per ten games. Each matchup
  // uses the same shuffle and first player with the policies swapped.
  const matchups = [[4, 6], [0, 3], [2, 4], [3, 5], [6, 1]];
  const selections = matchups[pair % matchups.length].map(i => data.decks[i]);
  assert(selections.every(deck => deck.source === 'tournament'
    && deck.cards.reduce((sum, card) => sum + card.count, 0) === 60));
  return {
    index, pair, seed: 926420 + pair, firstPlayer: pair % 2 ? 'ai' : 'you',
    candidateSeat: index % 2 ? 'ai' : 'you', decks: selections.map(d => d.id), selections,
  };
}

function auditPrivacy(state, actor, input) {
  if (state.pendingReferenceChoice || state.pendingPrizeSelection || state.referenceLateCopyWindow
    || state.players.some(side => Object.keys(side.referenceFaceUpPrizes ?? {}).length)) return false;
  const changed = clone(state);
  changed.referenceRngState = ((changed.referenceRngState ?? 0) ^ 0x5a5a5a5a) >>> 0;
  for (const side of changed.players) {
    side.deck.reverse();
    side.prizeCards.reverse();
    if (side.prizeSlots) {
      const ids = side.prizeSlots.filter(Boolean).reverse();
      side.prizeSlots = side.prizeSlots.map(slot => slot ? ids.shift() : null);
    }
    if (side.id !== actor && side.hand.length && side.deck.length) {
      [side.hand[0], side.deck[0]] = [side.deck[0], side.hand[0]];
    }
  }
  const alternative = engine.getAIPolicyOptions(changed, actor);
  assertVisible(alternative, actor);
  assert.equal(json(alternative.observation), json(input.observation), 'hidden cards changed observation');
  assert.equal(json(alternative.legalActions), json(input.legalActions), 'hidden cards changed legal menu');
  return true;
}

function publicBoard(state) {
  const viewCard = card => card && ({
    id: card.id ?? card.cardId, name: card.name, hp: card.hp, damage: card.damage,
    energy: card.energyCards?.map(e => e.energyType ?? e.name),
  });
  return state.players.map(side => ({
    id: side.id, prizes: side.prizes, deckCount: side.deck.length, handCount: side.hand.length,
    active: viewCard(side.active), bench: side.bench.map(viewCard),
  }));
}

function decisionClass(actions, observation) {
  if (actions.length <= 1) return ['simple', 500];
  if (actions.length <= 12 || observation.pendingReferenceChoice || observation.pendingPrizeSelection) {
    return ['normal', 1000];
  }
  return ['complex', 3000];
}

function planSummary(observation, actor) {
  const plan = planSharedDevelopment(observation, actor, runtime, {maxEnergy: 5, maxPairs: 900, describeAttack: routeProfile});
  const summarize = route => route && ({
    holder: route.holder, name: route.attacker, attack: route.attack,
    prepLowerBound: Math.max(route.initialDeficit, route.depth),
    unfunded: route.unfunded,
    model: route.model,
  });
  return plan && {primary: summarize(plan.primary), reserve: summarize(plan.reserve), support: plan.support};
}

async function play(index) {
  const {selections, ...spec} = matchSpec(index);
  const built = engine.createReferenceValidationMatch({decks: selections}, {
    rng: rng(spec.seed), firstPlayer: spec.firstPlayer, firstDeck: 0,
  });
  assert(built.ok, json(built.errors ?? built.stage));
  let state = built.game;
  const port = engine.createUIPort({getGame: () => state, setGame: next => { state = next; }});
  const rows = [];
  const turns = new Map();
  let failure = null;
  const report = () => ({
    spec, baseline: data.baseline, runMode: 'Node, real v260 engine and legal dispatch',
    outcome: failure || state.status !== 'finished' ? 'unfinished'
      : state.winner === spec.candidateSeat ? 'win' : state.winner ? 'loss' : 'draw',
    winner: state.winner ?? null, failure, turns: [...turns.values()], finalBoard: publicBoard(state), rows,
  });
  const path = join(output, `${index}.json`);
  const save = () => {
    fs.writeFileSync(path + '.tmp', json(report()));
    fs.renameSync(path + '.tmp', path);
  };
  for (let step = 0; state.status === 'active' && step < 600; step++) {
    const actor = actorOf(state);
    const turn = state.turnNumber;
    const accumulated = turns.get(turn) ?? 0;
    const candidate = actor === spec.candidateSeat;
    let row;
    try {
      const dispatched = await engine.chooseAndDispatch(port, actor, input => {
        const started = performance.now();
        const [complexity, targetMs] = decisionClass(input.legalActions, input.observation);
        const remaining = Math.max(0, 10000 - accumulated - input.menuMs);
        const deadline = started + Math.max(0, Math.min(950, targetMs - input.menuMs, remaining) - (candidate ? 85 : 25));
        const expired = () => performance.now() >= deadline;
        const policyInput = {observation: input.observation, legalActions: input.legalActions};
        const snapshot = json(policyInput);
        let tacticalDeadline;
        const chosen = selectStrategy(engineContext, policyInput, {
          candidate, expired,
          gateExpired: () => performance.now() >= Math.min(started + 120, deadline),
          tacticalExpired: () => {
            tacticalDeadline ??= performance.now() + 75;
            return expired() || performance.now() >= tacticalDeadline;
          },
        });
        assert(input.legalActions.includes(chosen.action), 'policy selected a non-menu action');
        const thinkMs = input.menuMs + performance.now() - started;
        assert.equal(json(policyInput), snapshot, 'policy mutated input');
        const privacy = step % 12 === 0 && auditPrivacy(state, actor, input);
        row = {
          actor, candidate, turn, step, complexity, targetMs, thinkMs, privacy, ...chosen,
          legalActions: input.legalActions, observation: input.observation,
          development: planSummary(input.observation, actor),
        };
        return chosen.action;
      });
      assert(dispatched.ok && !dispatched.aiDiagnostic?.truncated, json(dispatched.errors ?? dispatched.aiDiagnostic));
      row.after = publicBoard(state);
      row.stadiumType = stadiumType(runtime.record(row.observation.stadium)?.mainPlan);
      row.effect = state.history.slice(row.observation.history.length).map(({type, details}) => ({
        type, command: details?.command, count: details?.count ?? details?.selectedCount,
      }));
      row.result = dispatched.aiDiagnostic;
      rows.push(row);
      turns.set(turn, accumulated + row.thinkMs);
      if (step % 12 === 0) save();
      if (row.thinkMs > 5000 || turns.get(turn) > 10000) {
        failure = {step, reason: 'hard latency ceiling', thinkMs: row.thinkMs, turnMs: turns.get(turn)};
        break;
      }
    } catch (error) {
      failure = {step, reason: String(error.stack ?? error)};
      break;
    }
  }
  if (!failure && state.status === 'active') failure = {reason: 'action limit'};
  save();
  const result = report();
  console.log(json({
    spec, outcome: result.outcome, failure, actions: rows.length,
    targetOverruns: rows.filter(r => r.thinkMs > r.targetMs).length,
    maxActionMs: Math.max(0, ...rows.map(r => r.thinkMs)),
    maxTurnMs: Math.max(0, ...turns.values()),
    inputAudits: rows.filter(r => r.privacy).length,
  }));
  return result;
}

(async () => {
  const count = Number(process.argv[2] ?? 1);
  const start = Number(process.argv[3] ?? 0);
  assert(Number.isSafeInteger(count) && count > 0);
  assert(Number.isSafeInteger(start) && start >= 0);
  fs.mkdirSync(output, {recursive: true});
  const bundle = fs.readFileSync('ui/engine.bundle.js');
  console.log(json({bundleSha256: crypto.createHash('sha256').update(bundle).digest('hex')}));
  for (let index = start; index < start + count; index++) {
    if ((await play(index)).failure) process.exitCode = 1;
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
