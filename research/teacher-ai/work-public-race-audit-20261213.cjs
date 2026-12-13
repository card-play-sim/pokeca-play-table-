'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {gunzipSync, brotliDecompressSync} = require('node:zlib');
const {makeEngine} = require('./work-public-race-match-20261213.cjs');
const {choose, findStallExit} = require('./work-public-race-policy-20261213.cjs');
const {conserveDrawAttack} = require('./tree-conserve-draw-attack-20261213.cjs');
const {verifyRace} = require('./tree-public-race-20261213.cjs');
const {verifyEngineTempo} = require('./tree-public-engine-tempo-20261213.cjs');
const {verifyKnownPreparation} = require('./tree-known-preparation-20261213.cjs');

const key = JSON.stringify;
const actorOf = game => game.pendingPrizeSelection?.playerId || game.pendingReferenceChoice?.playerId || game.turnPlayer;

async function historical(decks, cases) {
  const rows = [];
  for (const example of cases) {
    const {actions, firstPlayer} = example.trajectory;
    const engine = makeEngine(example.seed, true);
    let seed = example.seed;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const built = engine.build({decks}, {rng, firstPlayer, firstDeck: 0});
    assert(built.ok, 'Historical setup failed');
    let game = built.game;
    const port = engine.createPort({getGame: () => game, setGame: value => {game = value;}});
    assert(port.loadGame(game).ok);
    const ui = {
      getSnapshot: () => JSON.parse(key(game)),
      getView: who => engine.adapter.view(game, who),
      dispatch: (who, action) => engine.canonical.executeCanonicalAction(game, who, action)
    };
    let prediction, timedOut, original;
    for (const [step, frame] of actions.entries()) {
      assert.equal(actorOf(game), frame.actor);
      const result = await engine.ai.chooseAndDispatch(ui, frame.actor, input => {
        original = input.legalActions.find(action => key(action) === key(frame.action));
        assert(original, example.sourceFile + ' recorded action missing at ' + step);
        if (step === example.step) {
          prediction = engine.runtime.previewAITerminal(input.observation, frame.actor, original);
          timedOut = choose(engine, input, {actor: frame.actor, variant: 'revised', expired: () => true,
            diagnostics: {search: [], evaluated: {}}});
        }
        return original;
      });
      assert(result.ok && !result.aiDiagnostic.truncated, example.sourceFile + ' dispatch failed at ' + step);
    }
    let mandatoryPrizeChoices = 0;
    while (game.pendingPrizeSelection?.count && mandatoryPrizeChoices < 2) {
      const pending = game.pendingPrizeSelection;
      if (game.players.find(p => p.id === pending.playerId).prizes !== pending.count) break;
      const result = await engine.ai.chooseAndDispatch(ui, pending.playerId, input =>
        input.legalActions.find(action => action.type === 'take_prizes'));
      assert(result.ok && !result.aiDiagnostic.truncated, 'Mandatory prize selection failed');
      mandatoryPrizeChoices++;
    }
    const actual = game.status === 'finished'
      ? game.winner === example.actor ? 'win' : game.winner === null ? 'draw' : 'loss'
      : null;
    if (prediction?.outcome) assert.equal(actual, prediction.outcome, example.sourceFile);
    if (example.category === 'optional_last_pokemon_self_knockout') {
      assert.equal(prediction?.outcome, 'loss');
      assert.equal(actual, 'loss');
      assert.notEqual(timedOut.action, original);
      assert.equal(timedOut.action.type, 'end_turn');
    }
    rows.push({case: example.sourceFile, category: example.category, steps: actions.length,
      prediction: prediction ?? null, actual, timedOut, mandatoryPrizeChoices});
  }
  return rows;
}

function regression(receipt) {
  const runtime = makeEngine(receipt.spec.seed, true).runtime;
  const retreat = receipt.log[35];
  const departure = findStallExit({observation: retreat.observation, legalActions: retreat.legalActions},
    retreat.chosen.action, runtime, () => false);
  assert.equal(departure?.type, 'retreat');
  assert(!departure.energyIds.length);

  const attack = receipt.log[78];
  const input = {observation: attack.observation, legalActions: attack.legalActions};
  const normal = input.legalActions.find(move => key(move) === key(attack.chosen.action));
  assert.equal(conserveDrawAttack(input, normal, runtime), normal);
  const better = conserveDrawAttack(input, normal, runtime, {maxReserveEnergy: 2});
  assert(better && better !== normal);
  assert.equal(better.selections.energy.length, 2);
  const proof = runtime.previewAITerminal(input.observation, attack.actor, better);
  assert.equal(proof?.taken, 1);
  return [{step: 35, alternative: departure}, {step: 78, alternative: better, proof}];
}

async function main() {
  const [historicalDecks, historicalCases, lossReceipt] = process.argv.slice(2);
  const {decks} = JSON.parse(fs.readFileSync(historicalDecks));
  const {cases} = JSON.parse(gunzipSync(fs.readFileSync(historicalCases)));
  const loss = JSON.parse(brotliDecompressSync(fs.readFileSync(lossReceipt)));
  const results = {
    unit: {race: verifyRace(), tempo: verifyEngineTempo(), preparation: verifyKnownPreparation()},
    lossReplay: regression(loss),
    historical: await historical(decks, cases)
  };
  console.log(JSON.stringify(results, null, 2));
}

if (require.main === module) main().catch(error => {console.error(error); process.exitCode = 1;});
