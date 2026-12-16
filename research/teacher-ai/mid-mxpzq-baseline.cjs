'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const marker='window.Pokeca={';
assert.equal(source.split(marker).length,2);
const ctx={window:{},performance,console,setTimeout};
const exportMarker='module.exports = { earlyCounterExposure,';
assert.equal(source.split(exportMarker).length,2,'strategy export marker');
const instrumented=source.replace(exportMarker,'module.exports = { choosePublicCounterExposure, choosePublicGustPurpose, earlyCounterExposure,');
vm.runInNewContext(instrumented.replace(marker,'window.__mxpzq={runtime:req("pokeca_reference_effect_runtime"),strategy:req("pokeca_ai_strategy")};'+marker),ctx,{timeout:30000});
const P=ctx.window.Pokeca,{runtime,strategy}=ctx.window.__mxpzq;
const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
const catalog=P.getReferenceEffectCatalog({includeExtensions:true});
const names=['ドラメシヤ','ドロンチ','ドラパルトex','スボミー','マシマシラ','イベルタル','ユキメノコ','ユキワラシ','ボスの指令','リーリエの決心','基本炎エネルギー','基本超エネルギー','基本悪エネルギー'];
const fixed={'マシマシラ':'45746','イベルタル':'47773','ユキメノコ':'45724','ユキワラシ':'45722','ボスの指令':'50853'};
const records=Object.fromEntries(names.map(n=>{
 const list=catalog.records.filter(r=>r.deckName===n);
 const r=n.includes('エネルギー')?list.find(r=>r.mainPlan?.mechanic==='BASIC_ENERGY'&&(r.facts?.basicEnergyType===n[2]||r.name===n)):list.find(r=>String(r.officialCardId)===(fixed[n]||String(catalog.defaultValidationReferences[n])))||list[0];
 assert(r,n);return [n,r];
}));
const cards=names.map((name,i)=>({name,count:i<10?4:i===10?6:7,category:records[name].category,referenceOfficialCardId:records[name].officialCardId}));
const referenceIds=Object.fromEntries(names.map(n=>[n,String(records[n].officialCardId)]));
function fixture(kind){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const built=P.createReferenceValidationMatch({decks:[{id:'a',cards},{id:'b',cards}]},{rng,firstPlayer:'ai',referenceIds});
 assert(built.ok,JSON.stringify(built.errors));
 const g=built.game;
 delete g.pendingReferenceChoice;g.turnNumber=kind.startsWith('boss')?8:6;g.turnPlayer='ai';g.referenceTurnOwner='ai';g.attackUsed=false;g.manualPrizeSelection=false;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean).map(c=>{const a=copy(c);for(const k of ['cardId','enteredTurn','damage','energyCards','energies','evolutionCards','validationBase'])delete a[k];return a});
  const take=n=>{const i=pool.findIndex(c=>c.name===n);assert(i>=0,n);return pool.splice(i,1)[0]};
  const field=(name,types=[],damage=0)=>{
   const evo=name==='ドラパルトex'?['ドラメシヤ','ドロンチ',name]:name==='ドロンチ'?['ドラメシヤ',name]:name==='ユキメノコ'?['ユキワラシ',name]:[name];
   const stack=evo.map(take),base=stack[0],top=stack.at(-1),energyCards=types.map(t=>take('基本'+t+'エネルギー'));
   return {...top,id:id(base),cardId:id(base),validationReference:base.validationReference,...(stack.length>1?{validationBase:base,evolutionCards:stack.slice(1),evolvedTurn:3}:{}),damage,enteredTurn:1,energyCards,energies:types,tools:[]};
  };
  const ai=p.id==='ai';
  if(kind.startsWith('boss')){
   p.active=ai?(kind==='bossProductive'?field('ドロンチ',['炎','超']):field('マシマシラ')):field('ドラパルトex',['炎','超']);
   p.bench=ai?[field('ドロンチ',kind==='bossRetreatAttack'?['炎','超']:[]),field('ドラメシヤ')]:[field('マシマシラ',['悪'],kind==='bossProductive'||kind==='bossRetreatAttack'?90:0),field('スボミー')];
   if(ai&&kind==='bossRetreatAttack') {p.active.energyCards=[take('基本悪エネルギー')];p.active.energies=['悪'];}
   p.hand=ai?[take('ボスの指令'),take('リーリエの決心')]:[];
  }else if(kind==='control'){
   p.active=ai?field('イベルタル',['悪']):field('イベルタル',['悪']);
   p.bench=ai?[field('ユキメノコ'),field('マシマシラ',['悪'],60),field('マシマシラ',['悪'],30)]:[field('ユキメノコ'),field('マシマシラ',['悪'],10)];
   p.hand=ai?[take('ボスの指令')]:[];
  }else{
   p.active=ai?field('ドロンチ',['炎','超']):field('マシマシラ',kind==='counterUnpowered'?[]:['悪'],kind==='counterKO'?90:0);
   p.bench=ai?[field('ドラメシヤ',[],kind==='counterHealthy'?0:records['ドラメシヤ'].facts.hp-30),field(kind==='counterHealthy'?'ドロンチ':'スボミー')]:[field('ドラパルトex')];
   p.hand=[];
  }
  p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];p.deck=pool;p.normalEnergyAttached=true;
  if(kind==='control'&&!ai){p.discard=p.prizeCards.splice(4);p.prizes=4;}
  p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(id);
 }
 return g;
}
function describe(g,a){
 const p=g.players.find(p=>p.id==='ai'),o=g.players.find(p=>p.id==='you');
 return {type:a?.type,index:a?.attackIndex,card:p.hand.find(c=>id(c)===a?.cardId)?.name,target:o.bench.find(c=>id(c)===a?.selections?.bench?.[0])?.name,bench:p.bench.find(c=>id(c)===a?.benchInstanceId)?.name};
}
function readyCounters(reply){
 if(!reply)return null;
 const p=reply.players.find(p=>p.id==='you'),o=reply.players.find(p=>p.id==='ai');
 const rows=[];
 for(const holder of [p.active,...p.bench].filter(Boolean)){
  if(!runtime.publicCounterTransferReady(reply,'you',id(holder)))continue;
  for(const effect of runtime.record(holder)?.abilities||[]){
   if(effect.plan?.mechanic!=='ADRENA_BRAIN'||effect.plan.ownRocket)continue;
   for(const from of [p.active,...p.bench].filter(c=>c&&c.damage>=10)){
    const count=Math.min(3,Math.floor(from.damage/10));
    for(const target of [o.active,...o.bench].filter(Boolean)){
     const a={type:'use_ability',sourceInstanceId:id(holder),abilityId:effect.effectId,selections:{source:[id(from)],target:[id(target)],count}};
     const pre=runtime.preflight(reply,'you',a);
     if(pre.handled&&!pre.errors.length)rows.push({from:from.name,target:target.name,count,ko:target.damage+count*10>=target.hp});
    }
   }
  }
 }
 return rows;
}
for(const kind of ['counterRisk','counterHealthy','counterUnpowered','counterKO','bossNoPurpose','bossProductive','bossRetreatAttack','control']){
 const game=fixture(kind),input=P.getAIPolicyOptions(game,'ai'),o=input.observation,frozen=JSON.stringify(input);
 const candidates=input.legalActions.filter(a=>a.type!=='draw');
 assert(candidates.length,kind+' legal menu');
 const own=o.players.find(p=>p.id==='ai'),foe=o.players.find(p=>p.id==='you');
 const alternatives=[];
 for(const a of candidates){
  if(['attack_turn','end_turn'].includes(a.type)){
   const hit=runtime.previewAITerminal(o,'ai',a,{includeReply:true,includePromotionReplies:true});
   alternatives.push({action:describe(o,a),damage:a.type==='attack_turn'?runtime.previewAIAttack(o,'ai',a,{evaluateKnockout:true,publicEnergyMove:true}):null,taken:hit?.taken,outcome:hit?.outcome,counter:readyCounters(hit?.reply)});
  }else if(a.type==='play_supporter'&&runtime.record(own.hand.find(c=>id(c)===a.cardId))?.mainPlan?.mechanic==='BOSS'){
   const after=runtime.previewAITransition(o,'ai',a,{tactical:true});
   if(after){
    const direct=runtime.previewAIOptions(after,'ai',{attacks:8,preparations:0,publicEnergyMove:true}).moves;
    alternatives.push({action:describe(o,a),direct:direct.map(m=>({index:m.attackIndex,hit:runtime.previewAIAttack(after,'ai',m,{evaluateKnockout:true,publicEnergyMove:true})})),enemyActive:after.players.find(p=>p.id==='you').active.name});
   }
  }
 }
 const safety=P.publicTerminalSafety(o,'ai',candidates),start=performance.now();
 const chosen=safety.win||P.chooseTacticalCandidate({observation:o,legalActions:safety.actions});
 const ms=performance.now()-start;
 assert(candidates.includes(chosen),kind+' chosen action not in canonical menu');
 assert.equal(JSON.stringify(input),frozen,kind+' input modified');
 console.log('MXPZQ_BASELINE',JSON.stringify({kind,active:own.active.name,enemy:foe.active.name,chosen:describe(o,chosen),ms,alternatives,menu:candidates.map(a=>describe(o,a))}));
}
console.log('MXPZQ_BASELINE_DIAGNOSTICS_COMPLETE');

 // Direct canonical-menu regression: the initial policy often uses Recon
 // before an attack, so baseline diagnostics alone do not test the new hook.
 const checks=[];
 function check(kind,expected,{timeout=false,change=false}={}){
  const game=fixture(kind),input=P.getAIPolicyOptions(game,'ai'),o=input.observation;
  const before=JSON.stringify(input),own=o.players.find(p=>p.id==='ai'),foe=o.players.find(p=>p.id==='you');
  const normal=kind.startsWith('boss')?input.legalActions.find(a=>a.type==='play_supporter'&&runtime.record(own.hand.find(c=>id(c)===a.cardId))?.mainPlan?.mechanic==='BOSS'&&a.selections?.bench?.includes(id(foe.bench[0]))):input.legalActions.find(a=>a.type==='attack_turn');
  assert(normal,kind+' canonical candidate');
  const hook=kind.startsWith('boss')?strategy.choosePublicGustPurpose:strategy.choosePublicCounterExposure;
  const start=performance.now(),chosen=hook(input,normal,runtime,()=>timeout);
  const ms=performance.now()-start;
  assert(input.legalActions.includes(chosen),kind+' canonical action');
  assert.equal(JSON.stringify(input),before,kind+' input mutation');
  assert.equal(chosen.type,expected,kind+' selection');
  if(change)assert.notEqual(chosen,normal,kind+' override missing');else assert.equal(chosen,normal,kind+' unintended override');
  if(kind==='bossNoPurpose'&&change)assert.equal(own.hand.find(c=>id(c)===chosen.cardId)?.name,'リーリエの決心');
  checks.push({kind,timeout,expected,actual:describe(o,chosen),ms});
 }
 check('counterRisk','end_turn',{change:true});
 check('counterHealthy','attack_turn');
 check('counterUnpowered','attack_turn');
 check('counterKO','attack_turn');
 check('counterRisk','attack_turn',{timeout:true});
 check('bossNoPurpose','play_supporter',{change:true});
 check('bossProductive','play_supporter');
 check('bossRetreatAttack','play_supporter');
 check('bossNoPurpose','play_supporter',{timeout:true});
 console.log('MXPZQ_ASSERTED_HOOKS',JSON.stringify(checks));
