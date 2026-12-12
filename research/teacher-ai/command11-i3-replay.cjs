'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {E, recoveredTournamentDecks} = require('./command10-benchmark.cjs');
const {evaluateTeacherBoard} = require('./teacher-board-value.cjs');

const actorOf = game => game.pendingPrizeSelection?.playerId ||
  game.pendingReferenceChoice?.playerId || game.turnPlayer;
const key = value => JSON.stringify(value);

function initialGame(decks, seed, firstPlayer) {
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const opened = E.createReferenceValidationMatch({decks}, {rng, firstPlayer, firstDeck:0});
  assert(opened.ok, opened.stage);
  return opened.game;
}

function replayPort(initial) {
  let game = structuredClone(initial);
  const port = E.createUIPort({getGame:() => game, setGame:next => {game = next;}});
  assert(port.loadGame(game).ok);
  return {port, get game() {return game;}};
}

async function execute(replay, select) {
  const result = await E.chooseAndDispatch(replay.port, actorOf(replay.game), select);
  assert(result.ok && !result.aiDiagnostic?.truncated, key(result.errors));
}

function evaluate(observation, actor) {
  try { return evaluateTeacherBoard(observation,actor).value; }
  catch { return 0; }
}

async function replayToNextTurn(initial, actor, firstAction) {
  const replay = replayPort(initial);
  const firstTurn = initial.turnNumber;
  let attacks = 0;
  let actions = 0;
  let reachedOwnTurn = false;
  let immediate;
  while (replay.game.status === 'active' && actions < 100) {
    const who = actorOf(replay.game);
    if (actions && replay.game.turnNumber > firstTurn && replay.game.turnPlayer === actor && who === actor) {
      reachedOwnTurn = true;
      break;
    }
    await execute(replay, input => {
      if (actions === 0) return input.legalActions.find(action => key(action) === key(firstAction));
      const reduced = input.legalActions.filter(action => action.type !== 'draw');
      const legalActions = reduced.length ? reduced : input.legalActions;
      const action = E.chooseTeacherProCandidate({...input,legalActions}, {
        evaluate, expired:() => false, onProgress:() => {}
      });
      if (who === actor && action?.type === 'attack_turn') attacks++;
      return action;
    });
    actions++;
    if (actions === 1) immediate = capture(replay, actor);
  }
  return {action:firstAction, immediate, ...capture(replay, actor), attacks, actions, reachedOwnTurn};
}

function capture(replay, actor) {
  const view = replay.port.getView(actor);
  return {
    winner:view.winner ?? null,
    status:view.status,
    turn:view.turnNumber,
    sides:view.players.map(p => ({
      id:p.id, prizes:p.prizes, handCount:p.handCount, bench:p.bench.length,
      active:p.active && {name:p.active.name, hp:p.active.hp, damage:p.active.damage,
        energy:p.active.energyCards?.length ?? 0}
    }))
  };
}

async function main() {
  const [deckEvidence, casesPath] = process.argv.slice(2);
  const cases = JSON.parse(fs.readFileSync(casesPath));
  for (const sample of cases) {
    const decks = recoveredTournamentDecks(deckEvidence,sample.lane === 'alternate');
    const replay = replayPort(initialGame(decks,sample.seed,sample.firstPlayer));
    for (const frame of sample.prefix) {
      assert.equal(actorOf(replay.game),frame.actor);
      await execute(replay,input=>input.legalActions.find(a=>key(a)===key(frame.action)));
    }
    const q = E.getAIPolicyOptions(replay.game,sample.actor);
    assert.equal(q.observation.turnNumber,sample.turnNumber);
    assert.equal(key(q.observation.players.map(p=>[p.id,p.active?.id,p.prizes])),
      key(sample.board));
    const incumbent = q.legalActions.find(a=>key(a)===key(sample.action));
    assert(incumbent,'Archived selected action is absent');
    const archived = sample.alternatives ?? sample.evolutions;
    const candidates = q.legalActions.filter(a=>archived.some(b=>key(a)===key(b)));
    assert.equal(candidates.length,archived.length);
    const baseline = await replayToNextTurn(replay.game,sample.actor,incumbent);
    const alternatives = [];
    for(const candidate of candidates) alternatives.push(await replayToNextTurn(replay.game,sample.actor,candidate));
    console.log(JSON.stringify({file:sample.file,step:sample.prefix.length,actor:sample.actor,
      override:sample.override??'evolve->end_turn',baseline,alternatives}));
  }
}

if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
