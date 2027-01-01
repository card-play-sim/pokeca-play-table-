// Fixed official tournament-deck setup: independently confirm the useful
// attachment with the runtime, then exercise the same audit used by play().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {auditChangedActions,assessLearnedQuality,QUALITY_VERSION} from '../research/shared-learning/pro-action-quality.mjs';
import {assess} from '../research/shared-learning/pro-evidence.mjs';
import {hash,trainingIds,compat,onlineKey} from '../research/shared-learning/pro-match.mjs';
import {DatabaseSync} from 'node:sqlite';
import {storage} from '../research/shared-learning/pro-store.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json'));
const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c.id??c.cardId;
function make(seed0){
 let seed=seed0,g=E.createReferenceValidationMatch({decks},{rng:()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0}).game;
 for(const p of g.players){
  p.deck.push(...p.hand,...[p.active,...p.bench].filter(Boolean));p.hand=[];p.bench=[];p.active=null;
  const take=test=>{const i=p.deck.findIndex(test);if(i>=0)return p.deck.splice(i,1)[0];const j=p.prizeCards.findIndex(test);assert(j>=0);const old=p.prizeCards[j],r=p.deck.pop();p.prizeCards[j]=r;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(x=>x===id(old)?id(r):x);return old;};
  const card=()=>{const c=take(c=>c.name===(p.id==='you'?'ケロマツ':'Nのゾロア'));return {...c,enteredTurn:0,damage:0,energyCards:[],energies:[]};};
  const energy=()=>take(c=>c.kind==='energy'&&!c.isSpecial);
  p.active=card();if(p.id==='you'){p.bench=[card()];p.active.energyCards=[energy()];p.hand=[energy()];}
  // Same public test conditions; hidden deck contents/order remain seed-specific.
  p.deck.unshift(energy());
 }
 g.turnNumber=5;g.turnPlayer='you';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;g.manualPrizeSelection=false;
 return g;
}

const root=make(9107),actor='you',q=E.getAIPolicyOptions(root,actor);
const before=q.legalActions.find(a=>a.type==='attach_energy'&&a.target===0);
const after=q.legalActions.find(a=>a.type==='attach_energy'&&a.target==='active');
assert(before&&after);
function dispatch(action){
 let g=copy(root);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
 assert(port.loadGame(g).ok);assert(port.dispatch(actor,copy(action)).ok);
 return E.getLegalActions(g,actor).actions;
}
assert(!dispatch(before).some(a=>a.type==='attack_turn'),'wrong target cannot attack');
assert(dispatch(after).some(a=>a.type==='attack_turn'),'right target has a legal attack');
const keys=['known-attachment-rule'];
const capture={root,actor,seq:1,before,after,rules:keys};
const positive=await auditChangedActions(E,[capture],1);
const negative=await auditChangedActions(E,[{...capture,before:after,after:before}],1);
assert.equal(positive.rows[0].status,'improved');
assert.equal(negative.rows[0].status,'regressed');
assert(positive.rows[0].outcomes.every(o=>o.direction===1));
assert(negative.rows[0].outcomes.every(o=>o.direction===-1));
const hidden=JSON.stringify(positive);
assert(!hidden.includes('prizeCards')&&!hidden.includes('strategyDeckProfile')&&!hidden.includes('sourceInstanceId')&&!hidden.includes('targetId'));
assert(!hidden.includes(root.players[0].deck[0].id));
const invalid=await auditChangedActions(E,[{...capture,after:{type:'not_a_legal_action'}}],1);
assert.equal(invalid.rows[0].status,'unknown');
assert(invalid.rows[0].outcomes.every(x=>x.error));
// Protocol test: the 10 rows below exercise the evidence judge only, not
// a tournament benchmark. Their old safety verdict is independent of
// wins, their new proposed verdict requires actual improvement evidence.
const fixtures=[];
for(let i=0;i<5;i++)for(const seat of ['ai','you']){
 const changes=seat==='you'&&i===0?1:0;
 fixtures.push({seed:i,seat,mode:'pro',steps:2,changes,illegal:0,
   decks:[hash('heldoutA'),hash(i%2?'heldoutB':'heldoutC')],result:'L',
   ms:[10],otherMs:[10],totalMs:[11],otherTotal:[11],timeouts:0,otherTimeouts:0,
   actionQuality:changes?positive:{version:QUALITY_VERSION,expected:0,rows:[]}});
}
const old=assess(fixtures,trainingIds,[0],'safety');assert(old.adopt,'wins remain irrelevant');
const proposed=games=>assessLearnedQuality(games,{safety:assess(games,trainingIds,[0],'safety')});
assert(proposed(fixtures).wouldAdopt);
assert.deepEqual(proposed(fixtures).counts,{improved:1,regressed:0,equal:0,unknown:0});
assert.equal(proposed(fixtures).byRule[keys[0]].improved,1);
assert(assessLearnedQuality(fixtures,{safety:old,rule:keys[0]}).wouldAdopt);
const changeIndex=fixtures.findIndex(g=>g.changes);
function swap(a){const rows=structuredClone(fixtures);rows[changeIndex].actionQuality=a;return rows;}
const equal={...positive,rows:[{...positive.rows[0],status:'equal',outcomes:[{direction:0,reasons:['equal_measured_outcomes']},{direction:0,reasons:['equal_measured_outcomes']}]}]};
for(const a of [equal,negative,invalid,undefined,{...positive,rows:[]}]){
 const games=swap(a),result=proposed(games);
 assert(assess(games,trainingIds,[0],'safety').adopt,'legacy evidence keeps its original meaning');
 assert(!result.wouldAdopt);
}
assert.equal(proposed(swap(equal)).counts.equal,1);
assert.equal(proposed(swap(invalid)).counts.unknown,1);
assert.equal(proposed(swap(undefined)).unmeasured,1);
assert.equal(proposed(swap(negative)).counts.regressed,1);
const tampered={...positive,rows:[{...positive.rows[0],status:'regressed'}]};
assert(!proposed(swap(tampered)).wouldAdopt);
const mixed=structuredClone(fixtures);const idx=mixed.findIndex(g=>g.seat==='you'&&g.seed===1);
mixed[idx].changes=1;mixed[idx].actionQuality=negative;
assert(!proposed(mixed).wouldAdopt,'one confirmed regression prevents adoption despite one improvement');
assert.equal(proposed(mixed).counts.improved,1);assert.equal(proposed(mixed).counts.regressed,1);
console.log(JSON.stringify({positive:positive.rows[0].status,negative:negative.rows[0].status,
 equal:proposed(swap(equal)).counts,unknown:proposed(swap(invalid)).counts,legacySafety:old.adopt,
 proposed:proposed(fixtures),mixedAdopt:proposed(mixed).wouldAdopt}));

// Pass the actual fixed-board proof through the same store used by the
// automatic runner. No production database or authorization is contacted.
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'));
const store=storage(async(sql,args)=>db.prepare(sql).all(...args),compat,onlineKey);
const model={schema:4,...compat,approved:false,rules:[{race:'even',space:'open',from:'play_item',to:'bench_basic'}]};
const report=rows=>({qualityGate:'required-v1',analysis:{candidate:model},incumbent:compat.basePolicy,
 games:rows,trainingIds,start:0,decision:assess(rows,trainingIds,[0],'safety')});
for(const bad of [swap(equal),swap(negative),swap(invalid),swap(undefined),mixed])
 await assert.rejects(()=>store.install(model,compat.basePolicy,report(bad)),/benchmark rejected/);
assert.equal((await store.current()).version,compat.basePolicy);
assert.equal(db.prepare('SELECT COUNT(*) n FROM approved_learning_policy').get().n,0);
const profile=await store.install(model,compat.basePolicy,report(fixtures));
assert.equal((await store.current()).version,profile);
assert.equal(db.prepare('SELECT COUNT(*) n FROM approved_learning_policy').get().n,1);
console.log('PASS measured quality through actual approval store; all-loss safe fixture proves no win requirement');
