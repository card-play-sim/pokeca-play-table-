'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {compile}=require('../engine/reference-effect-plans.cjs');
const raw=JSON.parse(fs.readFileSync('data/reference-effects/catalog.json'));
const rawCopy=JSON.stringify(raw),built=compile(raw);
let corrected=0;
for(const [i,r] of raw.records.entries())for(const [j,a] of r.attacks.entries()){
 const out=built.records[i].attacks[j];
 const sentinel=Array.isArray(a.cost)&&a.cost.length===1&&a.cost[0]==='void';
 assert.deepEqual(out.cost,sentinel?[]:a.cost);
 if(sentinel){corrected++;console.log('ZERO_COST_SOURCE',r.officialCardId,r.name,a.name);}
}
assert.equal(JSON.stringify(raw),rawCopy,'source provenance changed');
assert(corrected>=2,'reported bad records absent');
const probe=compile({records:[{officialCardId:'1',category:'pokemon',attacks:[{name:'probe',text:'',damage:'10',cost:['void','無色']}],abilities:[],text:''}]}).records[0].attacks[0];
assert.deepEqual(probe.cost,['void','無色'],'mixed malformed cost must not be made free');
const context={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),context,{timeout:30000});
const E=context.window.Pokeca,W=require('../scripts/lib/shared-effect-engine-worker.cjs');
const rows=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const zeros=rows.flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).filter(({a})=>Array.isArray(a.cost)&&a.cost.length===0);
const unknown=rows.flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).filter(({a})=>a.cost?.includes('void'));
assert.equal(unknown.length,0,JSON.stringify(unknown.map(({r,a})=>[r.officialCardId,a.name,a.cost])));
console.log('ZERO_COST_ALL_PRINTS',JSON.stringify(zeros.map(({r,a,i})=>[r.officialCardId,r.name,i,a.name,a.plan?.mechanic||'BLOCKED'])));
const budew=zeros.filter(({r,a})=>r.name==='スボミー'&&a.name==='むずむずかふん');
for(const id of ['46662','48533','49956'])assert(budew.some(({r})=>r.officialCardId===id),'missing exact print '+id);
let success=0;
const traces=[];
for(const {r,a,i} of budew){
 const e={...a,effectIndex:i},t=W.prepare(r,e,'attack');
 assert(!t.blocked,JSON.stringify(t));const game=t.port.getSnapshot(),own=game.players[0],mon=own.active;
 assert.equal(E.getReferenceEffectRecord(mon).officialCardId,r.officialCardId);
 own.deck.push(...mon.energyCards.splice(0));mon.energies=[];
 let current=game;const p=E.createUIPort({getGame:()=>current,setGame:g=>current=g});
 assert(p.loadGame(game).ok);const before=p.getSnapshot();
 assert.equal(before.players[0].active.energyCards.length,0);
 const option=p.getPokemonActions('you',mon.id).find(o=>o.kind==='attack'&&o.action.attackIndex===i);
 assert(option?.enabled,JSON.stringify(option));
 assert(E.getLegalActions(before,'you').actions.some(o=>JSON.stringify(o)===JSON.stringify(option.action)));
 assert(p.canDispatch('you',option.action));
 assert(p.dispatch('you',option.action).ok);
 const after=p.getSnapshot();
 assert(p.restoreSession(p.getResumeSnapshot()).ok);
 assert.deepEqual(p.getSnapshot(),after);
 traces.push({before,after,actor:'you',action:option.action,option,ok:true,officialCardId:r.officialCardId});
 console.log('ZERO_ENERGY_ATTACK_PASS',r.officialCardId);success++;
}
assert.equal(success,budew.length);
fs.mkdirSync('artifacts',{recursive:true});
fs.writeFileSync('artifacts/zero-energy-attack-traces.json',JSON.stringify(traces));
console.log('ZERO_ENERGY_SCOPE',JSON.stringify({corrected,zeroPrintAttacks:zeros.length,budewSuccess:success}));
