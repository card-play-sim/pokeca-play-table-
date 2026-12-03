'use strict';
// Exact legal scenario capture for the next fourteen prints. This is fixture
// preparation only: neither this module nor its engine result is a receipt.
const assert=require('node:assert/strict');
const {isDeepStrictEqual}=require('node:util');
const groups={
 PASSIVE_WEAKNESS_MULTIPLIER:['50616'],
 PASSIVE_ROTOM_TOOL_CAP:['48369','48502','48518'],
 ABILITY_MIGHTY_CHANGE:['45726','46706','48931'],
 PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION:['45727','45858','46707','47128','48932'],
 PASSIVE_TERA_NAMED_COST:['46209'],
 PASSIVE_SYNC_TYPES:['50926']
};
const targetIds=Object.values(groups).flat();
const clone=x=>JSON.parse(JSON.stringify(x));
function capture(E,r,kind,e){
 const id=String(r.officialCardId),m=e.plan?.mechanic;
 if(kind!=='ability'||!targetIds.includes(id))return null;
 assert(groups[m]?.includes(id),'RESIDUAL_EXACT_MECHANIC_MISMATCH:'+id);
 const print=c=>c&&String(E.getReferenceEffectRecord(c)?.officialCardId);
 const sideCards=s=>[s.active,...s.bench].filter(Boolean);
 const trace=[],api=Object.create(null);
 for(const k of ['getReferenceEffectCatalog','getReferenceEffectRecord','createReferenceValidationMatch','getLegalActions'])api[k]=(...args)=>E[k](...args);
 api.createUIPort=opts=>{
  const p=E.createUIPort(opts);
  let scenario=0;
  // Each scenario constructs a fresh port. Keep both the positive and the
  // rejected branches; guardedEngine retains its original conservation checks.
  const scenarioId=trace.length;
  return {...p,dispatch(actor,a){
   const before=clone(p.getSnapshot()),own=before.players[0],other=before.players[1];
   const holder=sideCards(own).find(c=>print(c)===id);
   const hand=own.hand.find(c=>c.id===a.cardId);
   const target=sideCards(own).find(c=>c.id===a.targetInstanceId);
   const source=sideCards(own).find(c=>c.id===a.sourceInstanceId);
   let relevant=false;
   if(m==='PASSIVE_WEAKNESS_MULTIPLIER')relevant=actor==='ai'&&a.type==='attack_turn'&&print(own.active)===id&&a.attackIndex!==999;
   if(m==='PASSIVE_ROTOM_TOOL_CAP')relevant=actor==='you'&&holder&&['attach_tool','retreat','resolve_reference_choice'].includes(a.type)&&
     (a.type==='attach_tool'?print(target)==='46377':a.type==='resolve_reference_choice'?before.pendingReferenceChoice?.kind==='ROTOM_EXCESS_TOOL':a.benchInstanceId===holder.id);
   if(m==='ABILITY_MIGHTY_CHANGE'||m==='PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION'){
    const incoming=own.deck.find(c=>c.id===a.selections?.cards?.[0]);
    relevant=actor==='you'&&((a.type==='use_ability'&&source&&
      (m==='ABILITY_MIGHTY_CHANGE'?print(source)===id:print(incoming)===id))||
      (m==='PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION'&&a.type==='evolve'&&print(hand)===id));
   }
   if(m==='PASSIVE_TERA_NAMED_COST')relevant=actor==='you'&&a.type==='attack_turn'&&print(own.active)===id&&a.attackIndex===0;
   if(m==='PASSIVE_SYNC_TYPES')relevant=actor==='you'&&holder&&['play_stadium','retreat'].includes(a.type);
   const can=relevant&&p.canDispatch(actor,a);
   const legal=relevant?E.getLegalActions(before,actor).actions:[];
   const listed=relevant&&legal.some(x=>isDeepStrictEqual(clone(x),clone(a)));
   let options=[];
   if(relevant&&can){
    if(a.type==='attack_turn')options=p.getPokemonActions(actor,(actor==='you'?own:other).active.id);
    if(a.type==='use_ability'||a.type==='retreat')options=p.getPokemonActions(actor,source?.id??own.active.id);
    if(['attach_tool','evolve'].includes(a.type)&&hand)options=p.getHandOptions(actor,hand.id);
   }
   const option=options.find(o=>(o.ok??o.enabled)&&o.action&&o.action.type===a.type&&
     (a.type==='attack_turn'?o.action.attackIndex===a.attackIndex:a.type==='use_ability'?o.action.abilityId===a.abilityId:true));
   const result=p.dispatch(actor,a);
   if(relevant){
    const after=clone(p.getSnapshot());
    if(result.ok){
     assert(can,'RESIDUAL_PREFLIGHT_FAILED:'+id);
     assert(listed,'RESIDUAL_AI_PARITY_FAILED:'+id+':'+a.type);
     if(['attack_turn','use_ability','attach_tool','retreat'].includes(a.type))
       assert(option,'RESIDUAL_UI_OPTION_MISSING:'+id+':'+a.type);
    }else{
     assert(!can&&!listed&&isDeepStrictEqual(after,before),'RESIDUAL_REJECTION_MUTATED:'+id);
    }
    trace.push({scenario:scenarioId,step:scenario++,actor,action:clone(a),option:option?{...clone(option),action:clone(a)}:null,ok:result.ok,before,after});
   }
   return result;
  }};
 };
 const proof=require('./ability-final-worker-integration-20261203.cjs').verifyRecord(api,r,kind,e);
 assert(proof?.status==='SUCCEEDED'&&trace.length,'RESIDUAL_NO_LEGAL_SCENARIO:'+id);
 const good=trace.filter(t=>t.ok),bad=trace.filter(t=>!t.ok);
 if(m==='PASSIVE_WEAKNESS_MULTIPLIER'){
  assert(good.length===2&&isDeepStrictEqual(good.map(t=>t.after.players[0].active.damage).sort((a,b)=>a-b),[40,60]));
 }
 if(m==='PASSIVE_ROTOM_TOOL_CAP'){
  assert(good.filter(t=>t.action.type==='attach_tool').length===2);
  assert(good.some(t=>t.action.type==='retreat')&&good.some(t=>t.action.type==='resolve_reference_choice'));
  assert(bad.some(t=>t.action.type==='attach_tool'));
 }
 if(m==='ABILITY_MIGHTY_CHANGE'||m==='PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION'){
  assert(good.some(t=>t.action.type==='use_ability'));
  if(m==='PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION')assert(bad.some(t=>t.action.type==='evolve'));
 }
 if(m==='PASSIVE_TERA_NAMED_COST')assert(good.length===1&&bad.length>=1);
 if(m==='PASSIVE_SYNC_TYPES')assert(good.filter(t=>t.action.type==='play_stadium').length===2&&good.some(t=>t.action.type==='retreat'));
 return {id,mechanic:m,effectId:e.effectId,trace,proof:proof.details};
}
module.exports={capture,targetIds};
if(require.main===module){
 const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
 const E=ctx.window.Pokeca,records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
 const results=targetIds.map(id=>{
  const matches=records.filter(r=>String(r.officialCardId)===id);
  assert.equal(matches.length,1,'RESIDUAL_MISSING_PRINT:'+id);
  const r=matches[0],index=r.abilities.findIndex(e=>groups[e.plan?.mechanic]?.includes(id));
  assert(index>=0,'RESIDUAL_MISSING_SLOT:'+id);
  return capture(E,r,'ability',{...r.abilities[index],effectIndex:index});
 });
 const out=process.argv[2]||'work/card-auto-connect/residual-14-legal-trace.json';
 fs.mkdirSync(require('node:path').dirname(out),{recursive:true});
 fs.writeFileSync(out,JSON.stringify({state:'PREPUBLICATION_FIXTURE_ONLY',results}));
 console.log(JSON.stringify({tracePrints:results.length,steps:results.reduce((n,r)=>n+r.trace.length,0),browserVerified:0}));
}
