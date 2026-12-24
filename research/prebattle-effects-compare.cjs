'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const load=p=>{const c={window:{},performance,console,setTimeout};vm.runInNewContext(fs.readFileSync(p,'utf8'),c);return c.window.Pokeca;};
const old=load(process.argv[2]),candidate=load('ui/engine.bundle.js');
const decks=require('./prebattle-input.json').decks;
const counts=[];
for(const d of decks){
 const a=old.previewDeck(d.cards),b=candidate.previewDeck(d.cards);
 for(const k of ['primary','second','routes','alternatives','excluded','links','roles','goals'])
  assert.equal(JSON.stringify(a[k]),JSON.stringify(b[k]),d.name+' '+k);
 counts.push({deck:d.name,priorUnknown:a.unknown.length,unknown:b.unknown.length,parsed:b.effectAnalysis.filter(x=>x.category==='parsed').length,conditional:b.effectAnalysis.filter(x=>x.category==='conditional').length,primary:b.primary?.name,second:b.second?.name,routes:b.routes.length});
}
// Verify the actual battle profile, not just visible text, for both seats.
for(const seed of [730011,737930])for(const firstPlayer of ['ai','you']){
 const create=E=>{let n=seed;return E.createReferenceValidationMatch({decks},{firstPlayer,rng:()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296)});};
 const a=create(old),b=create(candidate);assert(a.ok&&b.ok);
 assert.equal(JSON.stringify(a.game.players.map(p=>p.strategyDeckProfile)),JSON.stringify(b.game.players.map(p=>p.strategyDeckProfile)));
}
console.log(JSON.stringify({passed:true,comparison:'8 strategic fields × 2 tournament decks; four paired start states/profile parity',decks:counts},null,2));
