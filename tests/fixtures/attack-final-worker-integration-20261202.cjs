'use strict';
// Exact-print engine receipt verifier. Uses actual 60-card legal fixture actions,
// never a stored PASS result. The gate's original provenance checks stay in place.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const copyIds=new Set(['47472','47522','49276']);
function identities(g){
 const ids=[];
 const collect=c=>{if(!c)return;assert(typeof c.id==='string'&&c.id,'PHYSICAL_ID_MISSING');ids.push(c.id);for(const k of ['energyCards','tools','evolutionCards'])for(const x of c[k]||[])collect(x);};
 for(const p of g.players)for(const c of [p.active,...p.bench,...p.hand,...p.deck,...p.discard,...p.prizeCards])collect(c);
 collect(g.stadium);collect(g.referenceStadiumPair);
 // The opponent's temporarily revealed top ten are physically outside its deck.
 for(const c of g.referenceLateCopyWindow?.cards||[])collect(c);
 assert.equal(ids.length,120,'PHYSICAL_CARD_COUNT');assert.equal(new Set(ids).size,120,'DUPLICATE_PHYSICAL_CARD');return ids.sort();
}
function guardedEngine(E,counts){
 const api=Object.create(null);
 for(const k of ['getReferenceEffectCatalog','getReferenceEffectRecord','createReferenceValidationMatch','getLegalActions'])api[k]=(...a)=>E[k](...a);
 api.createUIPort=options=>{
  const p=E.createUIPort(options),snapshot=()=>p.getSnapshot();
  return {...p,
   loadGame(...args){const r=p.loadGame(...args);if(r.ok)identities(snapshot());return r;},
   rejectAction(actor,a){
    const before=JSON.stringify(snapshot());
    assert.equal(p.canDispatch(actor,a),false,'INVALID_ACTION_LISTED_AS_LEGAL');
    const result=p.dispatch(actor,a);
    assert.equal(result.ok,false,'INVALID_ACTION_ACCEPTED');
    assert.equal(JSON.stringify(snapshot()),before,'INVALID_ACTION_MUTATED_GAME');
    counts.rollbacks++;
    return result;
   },
   dispatch(actor,a){
    const before=snapshot(),serialized=JSON.stringify(before),ids=identities(before);
    assert(p.canDispatch(actor,a),'LEGAL_ACTION_REJECTED_BY_PREFLIGHT');
    if(a.type==='attack_turn'||(a.type==='resolve_reference_choice'&&before.pendingReferenceChoice?.kind==='ATTACK_DEFERRED_COPY_CHOICE')){
     const legal=E.getLegalActions(before,actor).actions;
     assert(legal.length&&legal.every(x=>p.canDispatch(actor,x)),'AI_PROPOSED_ILLEGAL_ACTION');
     const canon=x=>JSON.stringify(Object.keys(x).sort().map(k=>[k,x[k]]));
     assert(legal.some(x=>canon(x)===canon(a)),'AI_UI_LEGAL_PARITY');counts.parity++;
     const bad=a.type==='attack_turn'?{...a,attackIndex:999}:{...a,copyChoice:'__invalid_copy_choice__'};
     for(const [who,action] of [[actor==='you'?'ai':'you',a],[actor,bad]]){
      assert.equal(p.dispatch(who,action).ok,false,'INVALID_ACTION_ACCEPTED');
      assert.equal(JSON.stringify(snapshot()),serialized,'INVALID_ACTION_MUTATED_GAME');counts.rollbacks++;
     }
    }
    const result=p.dispatch(actor,a);
    if(result.ok){assert.deepEqual(identities(snapshot()),ids,'PHYSICAL_CARD_CONSERVATION');counts.actions++;}
    return result;
   },
   restoreSession(...args){const before=JSON.stringify(snapshot()),ids=identities(snapshot()),r=p.restoreSession(...args);assert(r.ok,'SESSION_RESTORE_FAILED');assert.equal(JSON.stringify(snapshot()),before,'EXACT_SAVE_RESTORE');assert.deepEqual(identities(snapshot()),ids);counts.restores++;return r;}
  };
 };return api;
}
function verifyRecord(E,record,kind,e){
 if(kind!=='attack'||!['ATTACK_DEFERRED_COPY','ATTACK_NEXT_NAMED_DAMAGE_SET'].includes(e.plan?.mechanic))return null;
 const id=String(record?.officialCardId);
 if(!copyIds.has(id)&&id!=='50914')return null;
 const effect=record.attacks[e.effectIndex];
 assert(effect&&effect.effectId===e.effectId&&effect.name===e.name&&effect.text===e.text,'EXACT_ATTACK_SLOT_MISMATCH');
 // Reconfirm the selected official slot against the actual generated bundle.
 const matches=E.getReferenceEffectCatalog({includeExtensions:true}).records.filter(r=>String(r.officialCardId)===id);
 assert.equal(matches.length,1,'EXACT_ATTACK_BUNDLE_PRINT_MISSING_OR_DUPLICATE');
 const registered=matches[0].attacks[e.effectIndex];
 assert(registered&&registered.effectId===e.effectId&&registered.name===e.name&&registered.text===e.text,'EXACT_ATTACK_BUNDLE_SLOT_MISMATCH');
 assert.equal(JSON.stringify(registered.plan),JSON.stringify(e.plan),'EXACT_ATTACK_BUNDLE_PLAN_MISMATCH');
 const copy=copyIds.has(id);
 assert(copy?e.plan.mechanic==='ATTACK_DEFERRED_COPY'&&e.plan.scope==='opponentTop10':e.plan.mechanic==='ATTACK_NEXT_NAMED_DAMAGE_SET','WRONG_EXACT_MECHANIC');
 const counts={actions:0,parity:0,rollbacks:0,restores:0};
 const api=guardedEngine(E,counts);
 const rows=copy?require('./attack-final-copy-20261202.cjs')(api,[id]):require('./attack-final-50914-20261202.cjs')(api);
 assert.equal(rows.length,2,'MISSING_EXACT_SCENARIO');assert(rows.every(x=>x.officialCardId===id&&x.result==='PASS'),'UNQUALIFIED_EXACT_SCENARIO');
 assert.deepEqual(rows.map(x=>copy?x.skip:x.gap).sort(),[false,true],'MISSING_BRANCH');
 assert(counts.parity>=2&&counts.rollbacks===2*counts.parity&&counts.restores>=2&&counts.actions>0,'INCOMPLETE_WORKER_PROOF');
 return {status:'SUCCEEDED',checks:['LEGAL_ACTION_OR_PASSIVE_GUARD','INVALID_ACTION_ROLLBACK','AI_UI_LEGAL_PARITY','PHYSICAL_CARD_CONSERVATION','EXACT_SAVE_RESTORE'],details:{exactPrint:id,scenarios:rows,counts}};
}
function verify(E,t,e){
 if(t.kind!=='attack'||!['ATTACK_DEFERRED_COPY','ATTACK_NEXT_NAMED_DAMAGE_SET'].includes(e.plan?.mechanic))return null;
 return verifyRecord(E,E.getReferenceEffectRecord(t.port.getSnapshot().players[0].active),t.kind,e);
}
// Apply narrowly to the current candidate, not an old complete worker file.
function integrate(source){
 assert(!source.includes("exactAttackProof"),"WORKER_ANCHOR_MISMATCH:ALREADY_APPLIED");
 const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'WORKER_ANCHOR_MISMATCH');return s.replace(a,b);};
 let out=replace(source,'  "tests/fixtures/control-005-scenarios.js",\n','  "tests/fixtures/control-005-scenarios.js",\n  "tests/fixtures/attack-final-worker-integration-20261202.cjs",\n  "tests/fixtures/attack-final-copy-20261202.cjs",\n  "tests/fixtures/attack-final-50914-20261202.cjs",\n');
 const a='function verifyCase(t, e, captureBrowserProof) {\n  if (t.blocked) return { status: "BLOCKED", reason: t.blocked };';
 out=replace(out,a,a+'\n  const exactAttackProof = require("../../tests/fixtures/attack-final-worker-integration-20261202.cjs").verify(E,t,e);\n  if(exactAttackProof)return exactAttackProof;');
 // The worker's official source/slot and cache-identity checks have already
 // run before this point. Exact legal scenarios need no generic setup board.
 const runAnchor='          ...verifyCase(prepare(r, effect, kind), effect),';
 out=replace(out,runAnchor,'          ...(require("../../tests/fixtures/attack-final-worker-integration-20261202.cjs").verifyRecord(E,r,kind,effect) ?? verifyCase(prepare(r, effect, kind), effect)),');
 return out;
}
module.exports={verify,verifyRecord,integrate,identities,guardedEngine};
if(require.main===module){const p=path.resolve('scripts/lib/shared-effect-engine-worker.cjs'),src=fs.readFileSync(p,'utf8');const next=integrate(src);new (require('node:vm').Script)(next,{filename:p});fs.writeFileSync(p,next);console.log('EXACT_ATTACK_WORKER_INTEGRATION_APPLIED');}
