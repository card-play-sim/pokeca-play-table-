'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
const {gzipSync, gunzipSync, brotliDecompressSync} = require('node:zlib');
const {previewAITerminal} = require('./work-public-terminal-20261213.cjs');
const {installRuntime, memoRuntime} = require('./work-board-evaluation-runtime-20261213.cjs');
const {researchStrategy, evaluationStrategy, choose, publicObservation} = require('./work-public-race-policy-20261213.cjs');

const serialize = JSON.stringify;
const root = path.resolve(__dirname, '../..');
const readSource = file => fs.readFileSync(path.join(root, file), 'utf8');
const bundle = readSource('ui/engine.bundle.js');
const definitions = new Map();
const modules = [...bundle.matchAll(/"([^"]+)":function\(require,module,exports\)\{/g)];
for (const [index, mark] of modules.entries()) {
  const start = mark.index + mark[0].length;
  const next = modules[index + 1];
  definitions.set(mark[1], bundle.slice(start, next ? next.index - 2 : bundle.indexOf('}},cache=', start)));
}

const strategy = readSource('engine/pokeca_ai_strategy.cjs');
const port = readSource('engine/pokeca_ai_port.cjs');
const runtime = readSource('engine/pokeca_reference_effect_runtime.cjs')
  .replace('function previewAITransition(', previewAITerminal.toString() + '\nfunction previewAITransition(')
  .replace('module.exports={', 'module.exports={previewAITerminal,')
  .replace('for(const e of view.history){', `for(const e of view.history){
    if(e.type==='knockout'&&e.details&&e.details.playerId!==viewer){
      delete e.details.prizeCardId;
      delete e.details.prizeCardIds;
    }`);
assert(runtime.includes('module.exports={previewAITerminal,'));

function seedRng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeEngine(seed, enhanced, evaluation = false) {
  const cache = new Map();
  const localMath = Object.create(Math);
  localMath.random = seedRng(seed ^ 1234);
  const enhancedStrategy = enhanced ? researchStrategy(strategy) : strategy;
  let scopedRuntime;
  const overrides = new Map([
    ['pokeca_ai_strategy', evaluation ? evaluationStrategy(enhancedStrategy) : enhancedStrategy],
    ['pokeca_ai_port', port],
    ['pokeca_reference_effect_runtime', evaluation ? installRuntime(runtime) : runtime]
  ]);
  function req(name) {
    const key = name.replace(/^\.\//, '').replace(/\.js$/, '');
    if (key === 'pokeca_reference_effect_runtime' && scopedRuntime) return scopedRuntime;
    if (cache.has(key)) return cache.get(key).exports;
    const source = overrides.get(key) ?? definitions.get(key);
    assert(source, 'Missing bundled module ' + key);
    const module = {exports: {}};
    cache.set(key, module);
    new Function('require', 'module', 'exports', 'Math', 'performance', source)(
      req, module, module.exports, localMath, performance
    );
    return module.exports;
  }
  return {
    strategy: req('pokeca_ai_strategy'),
    runtime: req('pokeca_reference_effect_runtime'),
    ai: req('pokeca_ai_port'),
    canonical: req('pokeca_canonical_controller'),
    adapter: req('pokeca_mobile_adapter'),
    build: req('pokeca_reference_validation_adapter').create,
    createPort: req('pokeca_ui_port').createUIPort,
    withEvaluation(callback) {
      const {view,stats}=memoRuntime(req('pokeca_reference_effect_runtime'));
      scopedRuntime=view;
      try {return callback(view,stats);} finally {scopedRuntime=null;}
    }
  };
}

function actorOf(game) {
  return game.pendingPrizeSelection?.playerId || game.pendingReferenceChoice?.playerId || game.turnPlayer;
}

function board(game) {
  const pokemon = c => c && {
    id: c.instanceId ?? c.id, name: c.name, hp: c.hp, damage: c.damage,
    energy: (c.energyCards || []).map(e => e.energyType || e.name)
  };
  return game.players.map(p => ({
    id: p.id, deck: p.deckCount ?? p.deck.length, hand: p.handCount ?? p.hand.length, prizes: p.prizes,
    active: pokemon(p.active), bench: p.bench.map(pokemon)
  }));
}

function privacyAudit(engine, game, actor, raw) {
  if (game.pendingPrizeSelection || game.pendingReferenceChoice || game.referenceLateCopyWindow ||
      game.players.some(p => Object.keys(p.referenceFaceUpPrizes || {}).length)) return null;
  const changed = JSON.parse(serialize(game));
  changed.referenceRngState = ((changed.referenceRngState || 0) ^ 0x5a5a5a5a) >>> 0;
  for (const side of changed.players) {
    side.deck.reverse();
    side.prizeCards.reverse();
    if (side.prizeSlots) {
      const occupied = side.prizeSlots.filter(Boolean).reverse();
      side.prizeSlots = side.prizeSlots.map(slot => slot ? occupied.shift() : null);
    }
    if (side.id !== actor && side.hand.length && side.deck.length) {
      [side.hand[0], side.deck[0]] = [side.deck[0], side.hand[0]];
    }
  }
  const other = engine.ai.getAIPolicyOptions(changed, actor);
  return {
    observation: serialize(raw.observation) === serialize(other.observation),
    menu: serialize(raw.legalActions) === serialize(other.legalActions)
  };
}

async function play(spec, decks, resume = null, checkpoint = () => {}) {
  const {seed, firstPlayer, candidateSeat, variant} = spec;
  const baselineVariant = spec.baselineVariant ?? 'control';
  const control = makeEngine(seed, baselineVariant !== 'control', baselineVariant.startsWith('evaluation'));
  const candidate = makeEngine(seed, true, variant.startsWith('evaluation'));
  const selectedDecks = spec.decks.map(id => {
    const deck = decks.find(d => d.id === id);
    assert(deck?.source === 'tournament' && deck.cards.reduce((n, card) => n + card.count, 0) === 60, id);
    return deck;
  });
  const built = control.build({decks: selectedDecks}, {rng: seedRng(seed), firstPlayer, firstDeck: 0});
  assert(built.ok, serialize(built.errors ?? built.stage));
  let game = built.game;
  const setup = control.createPort({getGame: () => game, setGame: value => {game = value;}});
  assert(setup.loadGame(game).ok);
  const ui = {
    getSnapshot: () => JSON.parse(serialize(game)),
    getView: who => control.adapter.view(game, who),
    dispatch: (who, action) => control.canonical.executeCanonicalAction(game, who, action)
  };

  const log = [];
  const turns = new Map();
  const add = row => {
    log.push(row);
    const key = String(row.turn);
    turns.set(key, (turns.get(key) ?? 0) + row.thinkMs);
  };
  let failure = null;
  const document = () => ({
    spec, failure, status: game.status, winner: game.winner ?? null,
    endReason: game.history.findLast(event => /deck|loss|win|knockout/i.test(event.type)) ?? null,
    outcome: failure || game.status !== 'finished' ? 'unfinished' :
      game.winner === candidateSeat ? 'win' : game.winner ? 'loss' : 'draw',
    maxActionMs: Math.max(0, ...log.map(row => row.thinkMs)),
    maxTurnMs: Math.max(0, ...turns.values()),
    finalBoard: board(game), log
  });

  if (resume) {
    assert.equal(serialize(spec), serialize(resume.spec), 'Checkpoint scenario mismatch');
    for (const row of resume.log) {
      assert.equal(actorOf(game), row.actor);
      assert.equal(game.turnNumber, row.turn);
      const replay = await control.ai.chooseAndDispatch(ui, row.actor, raw => {
        assert(raw.legalActions.some(action => serialize(action) === serialize(row.chosen.action)));
        return row.chosen.action;
      });
      assert(replay.ok && !replay.aiDiagnostic.truncated, 'Checkpoint dispatch failed');
      assert.equal(serialize(board(game)), serialize(row.after), 'Checkpoint board mismatch');
      add(row);
    }
  }

  for (let step = log.length; game.status === 'active' && step < 600; step++) {
    const actor = actorOf(game);
    const turn = game.turnNumber;
    const current = actor === candidateSeat ? candidate : control;
    const diagnostics = {search: [], evaluated: {}};
    let row;
    try {
      const result = await control.ai.chooseAndDispatch(ui, actor, raw => {
        assert(publicObservation(raw.observation, actor), 'Private zones in policy observation');
        const actions = raw.legalActions.filter(action => action.type !== 'draw');
        const input = {observation: raw.observation, legalActions: actions.length ? actions : raw.legalActions};
        assert(input.legalActions.length, 'No legal actions');
        const before = serialize(input);
        const start = performance.now();
        const remaining = 10000 - (turns.get(String(turn)) ?? 0) - raw.menuMs;
        const allowance = spec.reserveMenuBudget
          ? Math.min(950, Math.max(0, (remaining - Math.max(650, 2 * raw.menuMs)) / 2))
          : Math.min(950, Math.max(0, remaining));
        const deadline = start + allowance;
        const chosen = choose(current, input, {
          actor, diagnostics, variant: actor === candidateSeat ? variant : baselineVariant,
          expired: () => performance.now() >= deadline
        });
        const thinkMs = raw.menuMs + performance.now() - start;
        assert(input.legalActions.includes(chosen.action), 'Selected action absent from menu');
        assert.equal(serialize(input), before, 'Policy mutated input');
        row = {step, actor, turn, thinkMs, chosen, diagnostics,
          legalActions: input.legalActions, observation: input.observation};
        if (step % 12 === 0 && spec.audit) {
          row.privacy = privacyAudit(control, game, actor, raw);
          assert(!row.privacy || row.privacy.observation && row.privacy.menu, 'Hidden substitution changed input');
        }
        return chosen.action;
      });
      if (!result.ok || result.aiDiagnostic?.truncated) {
        failure = {step, stage: result.stage, errors: result.errors, diagnostic: result.aiDiagnostic};
        break;
      }
      row.after = board(game);
      add(row);
      if (log.length % 12 === 0) checkpoint(document());
      if (row.thinkMs > 5000 || turns.get(String(turn)) > 10000) {
        failure = {step, stage: 'thinking_budget', actionMs: row.thinkMs, turnMs: turns.get(String(turn))};
        break;
      }
    } catch (error) {
      failure = {step, stage: 'validation', error: String(error.stack || error), row};
      break;
    }
  }
  if (!failure && game.status === 'active') failure = {stage: 'action_limit'};
  return document();
}

function writeReceipt(file, result) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, gzipSync(serialize(result)));
  fs.renameSync(temporary, file);
}
function readReceipt(file) {
  return JSON.parse(gunzipSync(fs.readFileSync(file)));
}

async function main() {
  const [manifest, directory, start = '0', end, stride = '1'] = process.argv.slice(2);
  const {decks, games} = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const phase = path.basename(manifest).replace(/-manifest\.json$/, '');
  fs.mkdirSync(directory, {recursive: true});
  for (let index = Number(start); index < Number(end ?? games.length); index += Number(stride)) {
    const output = path.join(directory, index + '.json.gz');
    const part = output + '.partial';
    if (fs.existsSync(output)) continue;
    const saved = path.join(path.dirname(manifest), phase + '-' + index + '.json.br');
    if (fs.existsSync(saved)) {
      const receipt = JSON.parse(brotliDecompressSync(fs.readFileSync(saved)));
      assert.equal(serialize(receipt.spec), serialize(games[index]), 'Saved match scenario mismatch');
      assert(receipt.status === 'finished' && !receipt.failure, 'Saved match is incomplete');
      writeReceipt(output, receipt);
      console.log(serialize({index, outcome: receipt.outcome, restored: true}));
      continue;
    }
    const result = await play(games[index], decks, fs.existsSync(part) ? readReceipt(part) : null,
      receipt => writeReceipt(part, receipt));
    writeReceipt(output, result);
    fs.rmSync(part, {force: true});
    console.log(serialize({index, outcome: result.outcome, actions: result.log.length,
      maxActionMs: result.maxActionMs, maxTurnMs: result.maxTurnMs, failure: result.failure?.stage ?? null}));
    if (result.failure) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(error => {console.error(error); process.exitCode = 1;});
module.exports = {makeEngine, play, readReceipt, writeReceipt};
