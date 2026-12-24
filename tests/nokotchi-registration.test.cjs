'use strict';
// Regression: ノコッチ (MC 574/742, official ID 49290) was missing its
// official-details checkpoint, so the deck-building classification carried
// pokemonStage null for this print even though the card itself was already
// in the image registry, the reference catalog and the effect plans.
// The official card (verified on the official details page and card image)
// is HP70 with いれかわる / ぶつかる; the HP60 prints are 45202 and 46790.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const registry = read('data/official-image-registry.json');
const formal = read('data/reference-effects/catalog.json');
const plansData = read('data/reference-effects/plans.json');
const classification = read('data/deck-building/catalog.json');
const extensions = read('data/effect-extensions/compiled.json');

// 1. Official-details checkpoint (registration evidence) exists and agrees
//    with the protected image registry identity for 49290.
const checkpoint = read('data/deck-building/checkpoint/49290.json');
const registryRow = registry.cards.find(r => r.officialCardId === '49290');
assert(registryRow, '49290 must stay in the official image registry');
assert.equal(checkpoint.officialCardId, '49290');
assert.equal(checkpoint.category, 'pokemon');
assert.equal(checkpoint.pokemonStage, 'たね');
assert.equal(checkpoint.pack, 'MC');
assert.equal(checkpoint.number, '574/742');
assert.equal(checkpoint.source.identityName, 'ノコッチ');
assert.equal(checkpoint.source.identityName, registryRow.name);
assert.equal(checkpoint.source.identityImageUrl, registryRow.imageSourceUrl);
assert.equal(checkpoint.source.url,
  'https://www.pokemon-card.com/card-search/details.php/card/49290/regu/XY');
assert(/^[a-f0-9]{64}$/.test(checkpoint.source.sha256));

// 2. The classification catalog now carries the stage for this print.
const classified = classification.records.find(r => r.officialCardId === '49290');
assert(classified, '49290 must stay classified');
assert.equal(classified.pokemonStage, 'たね');
assert.equal(classified.pack, 'MC');
assert.equal(classified.number, '574/742');
assert.equal(classified.regulationMark, 'I');

// 3. Reference catalog and effect plans keep the exact official card data:
//    the MC print is HP70 (not HP60), retreat 1, weakness Fighting x2.
for (const data of [formal, plansData]) {
  const record = data.records.find(r => r.officialCardId === '49290');
  assert(record, '49290 reference record missing');
  assert.equal(record.name, 'ノコッチ');
  assert.equal(record.facts.hp, 70);
  assert.equal(record.facts.retreatCost, 1);
  assert.equal(record.facts.basic, true);
  assert.deepEqual(record.facts.weakness, { types: ['闘'], value: '×2' });
  assert.deepEqual(record.attacks.map(a => a.name), ['いれかわる', 'ぶつかる']);
}
// The HP60 prints are the SV5K / SV8a ones; pin their data too.
for (const id of ['45202', '46790']) {
  const record = plansData.records.find(r => r.officialCardId === id);
  assert(record, id + ' reference record missing');
  assert.equal(record.facts.hp, 60);
  assert.equal(record.facts.retreatCost, 0);
  assert.deepEqual(record.attacks.map(a => a.name), ['かじる', 'あなをほる']);
}

// 4. Every ノコッチ print is visible in the deck-building catalog and a
//    60-card deck using any of them passes the same gate battles use.
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js', 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync('ui/saved-decks.js', 'utf8'), ctx);
const api = ctx.window.PokecaDeckCodeImport, saved = ctx.window.PokecaSavedDecks;
const cards = api.catalogFrom(registry, formal, classification,
  read('data/deck-building/m7-official-image-extension.json'),
  read('data/deck-building/official-import-verified-extension.json'));
const plans = saved.plansFrom(plansData, extensions);
const basic = [...cards.values()].find(c => c.basicEnergy);
assert(basic, 'a basic energy print is required for the fixture deck');
assert.equal(cards.get('49290')?.pokemonStage, 'たね');
for (const id of ['45202', '46790', '46944', '47086', '49290']) {
  assert(cards.has(id), 'ノコッチ print not searchable: ' + id);
  assert(plans.has(id), 'ノコッチ print has no effect plan: ' + id);
  const deck = { name: 'ノコッチ確認', cards: { [id]: 4, [basic.id]: 56 }, categories: {}, blocked: [] };
  const diagnosis = saved.diagnoseDeck(deck, cards, plans);
  assert.equal(diagnosis.deckReady, true, 'deck with ノコッチ ' + id + ' must be battle-ready: ' + JSON.stringify(diagnosis.issues));
  const entries = saved.matchEntries(deck, cards, plans);
  assert.equal(entries.reduce((n, r) => n + r.count, 0), 60);
  assert(entries.some(e => e.referenceOfficialCardId === id && e.name === 'ノコッチ'));
}
// Imported/saved exact mirror ID must be recovered without replacing it with
// a visually different print or deleting the rest of the deck.
const mirror = plans.get('46944');
assert.equal(mirror.facts.hp, 60);
assert.equal(mirror.facts.retreatCost, 0);
assert.deepEqual(JSON.parse(JSON.stringify(mirror.attacks.map(a => a.name))), ['かじる', 'あなをほる']);
assert.deepEqual(JSON.parse(JSON.stringify(mirror.attacks.map(a=>a.plan))), JSON.parse(JSON.stringify(plans.get('46790').attacks.map(a=>a.plan))));
assert.equal(cards.get('46944').url, 'https://www.pokemon-card.com/assets/images/card_images/large/SV8a/046944_P_NOKOTCHI.jpg');
const original = {name:'ハンマードラパルト', cards:{[basic.id]:59}, categories:{}, blocked:[{officialCardId:'46944',category:'pokemon',count:1,identityStatus:'UNVERIFIED',reason:'OFFICIAL_PRINT_UNVERIFIED'}]};
const refreshed = saved.refreshBlockedPrints(original,cards);
assert.equal(saved.total(refreshed),60);
assert.equal(refreshed.blocked.length,0);
assert.equal(refreshed.cards['46944'],1);
assert.equal(original.blocked.length,1);
assert.equal(saved.diagnoseDeck(refreshed,cards,plans).deckReady,true);
const entries = saved.matchEntries(refreshed,cards,plans);
assert(entries.some(e=>e.referenceOfficialCardId==='46944'&&e.count===1));
console.log(JSON.stringify({ result: 'PASS', print: '46944', stage: 'たね', recovered: 1 }));

// Use the exact imported print in the production engine, not the default
// name-based validation reference. Rig only the test opening to exercise
// both coin outcomes of its real second attack plus its first attack.
const Ectx={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),Ectx);
const E=Ectx.window.Pokeca;
const deck={name:'ミラー版の実行検証',cards:{'46944':4,[basic.id]:56},blocked:[]};
const manifest={decks:[0,1].map(()=>({name:deck.name,total:60,cards:saved.matchEntries(deck,cards,plans)}))};
function setup(seed){
 let state=seed;
 const result=E.createReferenceValidationMatch(manifest,{firstDeck:0,startingBench:{you:[],ai:[]},
 rng:()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}});
 assert(result.ok,JSON.stringify(result.errors));
 let g=result.game;
 if(g.pendingReferenceChoice||g.pendingPrizeSelection)return null;
 for (const player of g.players) assert.equal(player.active.validationReference.officialCardId,'46944');
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 assert(port.loadGame(g).ok);
 const test={port,get game(){return g;},do(actor,a){const r=port.dispatch(actor,a);assert(r.ok,JSON.stringify({actor,a,errors:r.errors}));}};
 function attach(actor){
  const hand=g.players.find(p=>p.id===actor).hand;
  const card=hand.find(c=>c.kind==='energy');
  assert(card);
  const choice=port.getHandOptions(actor,card.id).find(o=>o.ok&&o.action.target==='active');
  assert(choice);test.do(actor,choice.action);
 }
 attach('you');test.do('you',{type:'end_turn'});
 attach('ai');test.do('ai',{type:'end_turn'});
 attach('you');
 return test;
}
const gnaw=setup(2);
gnaw.do('you',{type:'attack_turn',attackIndex:0});
assert.equal(gnaw.game.players[1].active.damage,10);
const outcomes=new Set();
for(let seed=2;seed<=100&&outcomes.size<2;seed++){
 const test=setup(seed);if(!test)continue;
 test.do('you',{type:'attack_turn',attackIndex:1});
 assert.equal(test.game.players[1].active.damage,30);
 const protectedNow=Boolean(test.game.players[0].active.referenceProtection);
 test.do('ai',{type:'attack_turn',attackIndex:0});
 assert.equal(test.game.players[0].active.damage,protectedNow?0:10);
 const restored=test.port.restoreSession(test.port.getResumeSnapshot());assert(restored.ok,JSON.stringify(restored.errors));
 assert.equal(test.game.players[0].active.validationReference.officialCardId,'46944');
 outcomes.add(protectedNow);
}
assert.equal(outcomes.size,2,'both natural coin outcomes required');
console.log('PASS exact 46944: both attacks, heads/tails protection, save/restore');
