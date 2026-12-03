'use strict';
const assert=require('node:assert/strict'),{isDeepStrictEqual}=require('node:util');
const ids=['49663','50063','50079','50691'];
const clone=x=>JSON.parse(JSON.stringify(x));
function capture(E,r,kind,e){
 const id=String(r.officialCardId);if(kind!=='ability'||!ids.includes(id))return null;
 const light=id!=='50691',trace=[],api=Object.create(null);
 for(const k of ['getReferenceEffectCatalog','getReferenceEffectRecord','createReferenceValidationMatch','getLegalActions'])api[k]=(...args)=>E[k](...args);
 const print=c=>String(E.getReferenceEffectRecord(c)?.officialCardId);
 api.createUIPort=opts=>{
  const p=E.createUIPort(opts);
  return {...p,dispatch(actor,a){
   const before=clone(p.getSnapshot()),own=before.players[0],enemy=before.players[1];
   const relevant=actor==='you'&&(light?print(enemy.active)===id&&['use_ability','attack_turn'].includes(a.type)&&a.attackIndex!==999:a.type==='play_supporter'&&enemy.bench.some(c=>print(c)===id));
   let option;
   if(relevant){
    assert(p.canDispatch(actor,a),'FOLLOWUP_PREFLIGHT:'+id+':'+JSON.stringify(a));assert(E.getLegalActions(before,actor).actions.some(x=>isDeepStrictEqual(clone(x),clone(a))),'FOLLOWUP_AI_PARITY:'+id+':'+JSON.stringify(a));
    const candidates=a.type==='play_supporter'?p.getHandOptions(actor,a.cardId):p.getPokemonActions(actor,a.sourceInstanceId??own.active.id);
    option=candidates.find(x=>(x.ok??x.enabled)&&x.action?.type===a.type&&(a.type==='use_ability'?x.action.abilityId===a.abilityId:a.type==='attack_turn'?x.action.attackIndex===a.attackIndex:true));
    assert(option,'FOLLOWUP_UI_OPTION_MISSING:'+a.type);
   }
   const result=p.dispatch(actor,a);
   if(relevant){assert(result.ok);trace.push({before,after:clone(p.getSnapshot()),action:clone(a),option:{...clone(option),action:clone(a)}});}
   return result;
  }};
 };
 const mod=light?require('./ability-light-wings-player-dom-20261203.cjs'):require('./ability-life-bind-player-dom-20261203.cjs');
 const proof=mod.verifyRecord(api,r,kind,e);
 assert.equal(proof.status,'SUCCEEDED');
 assert.equal(trace.length,light?3:2,'FOLLOWUP_EXACT_TRACE_LENGTH');
 assert.equal(trace.filter(t=>t.action.type==='use_ability').length,light?2:0);
 return {id,trace,proof:proof.details};
}
module.exports={capture,ids};
