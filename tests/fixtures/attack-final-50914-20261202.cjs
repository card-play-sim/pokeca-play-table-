'use strict';
// Requires the genuine dual-type Ability and field type runtime; never bypass the print gate.
// Do not bypass the compiled-print gate. No state mutation or forced RNG.
function run(E,capture){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const row=map.get('50914');
 assert(row&&row.abilities.some(a=>a.name==='ダブルタイプ'&&a.plan),'BLOCKED_50914_UNCONNECTED_DUAL_TYPE_ABILITY');
 assert(JSON.stringify(row.facts.types)===JSON.stringify(['鋼']),'PRINTED_TYPE_NOT_STEEL');
 const dual=row.abilities.find(a=>a.name==='ダブルタイプ').plan;
 assert(dual.mechanic==='PASSIVE_FIELD_DUAL_TYPE'&&JSON.stringify(dual.types)===JSON.stringify(['雷','鋼']),'WRONG_DUAL_TYPE_PLAN');
 const index=row.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_NEXT_NAMED_DAMAGE_SET');
 assert(index>=0,'MISSING_ATTACK_PLAN');
 const energy=cat.records.find(r=>r.name==='基本鋼エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
 assert(energy,'STEEL_ENERGY_MISSING');
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_COMPILED_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:undefined;
 const results=[];
 for(const gap of [false,true]){
  const manifest={decks:[{id:'50914',cards:[entry('50914',4),entry(energy.officialCardId,56)]},{id:'neutral-target',cards:[entry('46548',4),entry('49463',56)]}]};
  let g=null,seed=0;for(let i=1;i<=300;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you',startingBench:{you:[],ai:[]}});if(q.ok&&cid(q.game.players[0].active)==='50914'){g=q.game;seed=i;break;}}
  assert(g,'LEGAL_OPENING_NOT_FOUND');
  const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok,'INITIAL_AUDIT');
  let actions=0,restores=0,typeChecks=0;
  const checkTypes=()=>{
   const own=g.players[0],a=own.active;
   assert(cid(a)==='50914'&&Array.isArray(a.types)&&a.types.length===2&&a.types.includes('雷')&&a.types.includes('鋼'),'FIELD_DUAL_TYPE_NOT_APPLIED:'+JSON.stringify(a?.types));
   for(const c of [...own.hand,...own.deck,...(own.prizeCards||[])].filter(c=>cid(c)==='50914'))assert(JSON.stringify(c.types)===JSON.stringify(['鋼']),'OFF_FIELD_PRINTED_TYPE_CHANGED:'+JSON.stringify(c.types));
   typeChecks++;
  };
  const send=(actor,a)=>{const r=port.dispatch(actor,a);assert(r.ok,'GATEWAY:'+JSON.stringify({a,stage:r.stage,errors:r.errors}));actions++;};
  const resume=()=>{const before=JSON.stringify(g),r=port.restoreSession(port.getResumeSnapshot());assert(r.ok&&JSON.stringify(g)===before,'RESUME_STATE_MISMATCH');restores++;checkTypes();};
  const legalAttack=()=>E.getLegalActions(g,'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===index);
  for(let n=0;n<20;n++){
   if(g.pendingReferenceChoice){assert(g.pendingReferenceChoice.kind==='MULLIGAN','UNEXPECTED_SETUP_CHOICE');send(g.pendingReferenceChoice.playerId,{type:'resolve_reference_choice',drawCount:0});continue;}
   const actor=g.turnPlayer,p=g.players[0];
   if(actor==='you'){
    if(!p.normalEnergyAttached){const k=p.hand.findIndex(c=>cid(c)===energy.officialCardId);if(k>=0)send(actor,{type:'attach_energy',cardIndex:k,target:'active'});}
    if(legalAttack())break;
   }
   send(actor,{type:'end_turn'});
  }
  const first=legalAttack();assert(first,'FIRST_ATTACK_MISSING');const targetId=g.players[1].active.id;
  if(capture&&!gap){
   const option=port.getPokemonActions('you',g.players[0].active.id).find(o=>o.kind==='attack'&&o.action.attackIndex===index&&(o.ok??o.enabled));
   assert(option,'EXACT_50914_BROWSER_OPTION_MISSING');
   capture({id:'50914',game:JSON.parse(JSON.stringify(g)),sourceId:g.players[0].active.id,option:JSON.parse(JSON.stringify(option))});
  }
  send('you',first);assert(g.players[1].active.damage===180,'FIRST_DAMAGE_NOT_180');checkTypes();resume();
  send('ai',{type:'end_turn'});
  if(gap){send('you',{type:'end_turn'});send('ai',{type:'end_turn'});resume();}
  const next=legalAttack();assert(next,'NEXT_ATTACK_MISSING');send('you',next);
  if(gap){
   assert(g.players[1].discard.some(c=>c.id===targetId),'DAMAGE_RESTRICTION_NOT_EXPIRED');
   assert(g.history.some(x=>x.type==='knockout'&&x.details?.cardId===targetId),'KNOCKOUT_PROOF_MISSING');
   for(let n=0;n<10&&(g.pendingReferenceChoice||g.pendingPrizeSelection);n++){resume();const choice=g.pendingReferenceChoice||g.pendingPrizeSelection,action=E.getLegalActions(g,choice.playerId).actions[0];assert(action,'PENDING_LEGAL_ACTION_MISSING');send(choice.playerId,action);}
   assert(!g.pendingReferenceChoice&&!g.pendingPrizeSelection,'KNOCKOUT_NOT_RESOLVED');
  }else assert(g.players[1].active.id===targetId&&g.players[1].active.damage===240,'NEXT_DAMAGE_NOT_60');
  checkTypes();results.push({officialCardId:'50914',gap,seed,actions,restores,typeChecks,result:'PASS'});
 }
 return results;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
