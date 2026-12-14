'use strict';

const assert = require('node:assert/strict');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');
const {effectModel} = require('./v260-attack-readiness.cjs');
const {stadiumType} = require('./v260-stadium-evaluation.cjs');
const data = require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');

const {engine, runtime} = loadStrategyEngine();
const rng = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const prints = new Map();
const stadiums = new Map();
const sets = [];
const previous = a => /^\d+$/.test(String(a.damage)) && Number(a.damage) >= 90
  && ['VANILLA_DAMAGE', 'PHANTOM'].includes(a.plan?.mechanic) && !a.plan?.costOverride;
for (let i = 0; i < data.decks.length; i++) {
  const tournament = data.decks[i];
  let built;
  for (let seed = 100; seed < 1000 && !built?.ok; seed++) {
    built = engine.createReferenceValidationMatch({decks: [tournament, data.decks[(i + 1) % data.decks.length]]},
      {rng: rng(seed), firstPlayer: 'you', firstDeck: 0});
  }
  assert(built?.ok, tournament.id);
  const player = built.game.players.find(p => p.id === 'you');
  const physical = [player.active, ...player.bench, ...player.deck, ...player.hand,
    ...player.prizeCards, ...player.discard].filter(Boolean);
  assert.equal(new Set(physical.map(c => c.id ?? c.cardId)).size, 60, tournament.id);
  const local = new Map();
  for (const card of physical) {
    const print = runtime.record(card);
    assert(print);
    if (print.category === 'pokemon') {
      local.set(print.officialCardId, print);
      prints.set(print.officialCardId, print);
    }
    if (print.category === 'stadium') stadiums.set(print.officialCardId, {name: print.name,
      type: stadiumType(print.mainPlan), mechanic: print.mainPlan.mechanic});
  }
  const slots = [...local.values()].flatMap(pokemon => pokemon.attacks);
  sets.push({name: tournament.name, uniquePokemonPrints: local.size,
    attackSlots: slots.length, oldScope: slots.filter(previous).length, modeled: slots.filter(effectModel).length});
}
const attacks = [...prints.values()].flatMap(print => print.attacks.map(attack => ({
  print: print.officialCardId, pokemon: print.name, attack: attack.name,
  mechanic: attack.plan?.mechanic, model: effectModel(attack),
  previouslyModelled: previous(attack),
})));
console.log(JSON.stringify({
  denominator: 'Attack slots of distinct Pokémon prints physically resolved by v260 in seven saved 60-card tournament decks',
  deckCount: data.decks.length, prints: prints.size, attackSlots: attacks.length,
  oldScope: attacks.filter(a => a.previouslyModelled).length, modeled: attacks.filter(a => a.model).length,
  perDeckAttackSlots: sets.reduce((n, deck) => n + deck.attackSlots, 0),
  perDeckOldScope: sets.reduce((n, deck) => n + deck.oldScope, 0),
  perDeckModeled: sets.reduce((n, deck) => n + deck.modeled, 0),
  unknown: attacks.filter(a => !a.model), sets, stadiums: [...stadiums.values()], attacks,
}, null, 2));
