import fs from 'node:fs';import assert from 'node:assert/strict';import {hash,trainingIds,selfplayMatchupCount} from '../research/shared-learning/pro-match.mjs';
import {assess,validTrainingDecks} from '../research/shared-learning/pro-evidence.mjs';
import {assessStandardCheck} from '../research/shared-learning/standard-evidence.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const base=JSON.parse(fs.readFileSync('research/prebattle-input.json')).decks,extra=JSON.parse(fs.readFileSync('research/shared-learning/training-tournament-decks.json')),holdout=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const fingerprint=d=>hash(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort()));const recs=new Map(E.getReferenceEffectCatalog({includeExtensions:true}).records.map(c=>[String(c.officialCardId),c]));
assert.equal(base.length,2);assert.equal(extra.length,2);assert.equal(holdout.length,2);assert.equal(trainingIds.length,4);assert.equal(selfplayMatchupCount,10);assert.equal(new Set([...base,...extra,...holdout].map(fingerprint)).size,6);assert.deepEqual(trainingIds,[...base,...extra].map(fingerprint));
for(const d of extra){assert.equal(d.source,'tournament');assert.match(d.id,/^[a-zA-Z0-9]{6}-[a-zA-Z0-9]{6}-[a-zA-Z0-9]{6}$/);assert.equal(d.officialRecipe,'https://www.pokemon-card.com/deck/deck.html?deckID='+d.id);assert.match(d.htmlSha256,/^[a-f0-9]{64}$/);assert.equal(d.cards.reduce((n,c)=>n+c.count,0),60);for(const c of d.cards){const r=recs.get(c.referenceOfficialCardId);assert(r);assert.equal(r.deckName,c.name);assert.equal(r.category,c.category);}
 let n=8234;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);assert(E.createReferenceValidationMatch({decks:[d,d]},{rng,firstPlayer:'ai',firstDeck:0}).ok);
}
console.log('PASS 4 distinct training decks, 2 independent holdouts, official prints 60/60, real game setup for both added tournament decks');

const held=holdout.map(fingerprint);
assert(validTrainingDecks(trainingIds));assert(validTrainingDecks(trainingIds.slice(0,2)));
assert(!validTrainingDecks([trainingIds[0],trainingIds[0]]));assert(!validTrainingDecks([trainingIds[0],'bad']));
const fixtures=mode=>Array.from({length:10},(_,i)=>({seed:Math.floor(i/2),seat:i%2?'you':'ai',mode,steps:2,changes:1,illegal:0,
 decks:[held[0],i<4?held[1]:held[0]],result:'W',ms:[10],otherMs:[10],totalMs:[11],otherTotal:[11],timeouts:0,otherTimeouts:0}));
const pro=fixtures('pro'),standard=fixtures('standard');
assert(assess(pro,trainingIds,[0],'safety').adopt,'four training decks must allow independent quality check');
assert(assessStandardCheck(standard,trainingIds,[0]).adopt,'standard retains independent anchor gate');
for(const trained of trainingIds){
 const leaked=g=>g.map(x=>({...x,decks:[held[0],trained]}));
 assert(!assess(leaked(pro),trainingIds,[0],'safety').adopt,'all training decks excluded from pro holdout');
 assert(!assessStandardCheck(leaked(standard),trainingIds,[0]).adopt,'all training decks excluded from standard holdout');
}
assert(!assessStandardCheck(standard.map((x,i)=>({...x,result:i===0?'L':'W'})),trainingIds,[0]).adopt,'standard still needs all ten wins');
console.log('PASS four-deck gate, both old/new training hashes excluded, duplicate rejection, standard unchanged');
