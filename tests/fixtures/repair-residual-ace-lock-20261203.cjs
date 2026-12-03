'use strict';
// 45915: exact card wording + official FAQ (hand-origin attachment denied,
// deck-origin attachment allowed). Candidate only; legal UI/AI evidence required.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const mechanic='PASSIVE_ACE_SPEC_HAND_LOCK';
const text='このポケモンに「ポケモンのどうぐ」がついているなら、相手は手札から「ACESPEC」のカードを出して使えない。';
const faq='https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%A8%E3%83%BC%E3%82%B9%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%A9%E3%83%BC&regulation_faq_main_item1=all';
function once(s,a,b){assert.equal(s.split(a).length,2,'ACE_LOCK_ANCHOR:'+a.slice(0,100));return s.replace(a,b);}
function plans(s){
 const a=" const generic=text.normalize('NFKC');";
 return once(s,a,a+"\n if(kind==='ABILITY'&&generic.replace(/\\s/g,'')==="+JSON.stringify(text)+")return {mechanic:'"+mechanic+"',commands:['ADD_STATE'],sharedWording:true};");
}
function runtime(s){
 s=once(s,"const passive=new Set([","const passive=new Set(['"+mechanic+"',");
 const a="function handEnergyAllowed(g,p,target,energy){return ";
 s=once(s,a,`function aceSpecPrint(card){
 const rules=record(card)?.rulesText;
 return (Array.isArray(rules)?rules:[rules]).some(t=>typeof t==='string'&&t.normalize('NFKC').replace(/\\s/g,'').includes('ACESPECのカードは、デッキに1枚しか入れられない。'));
}
function aceSpecHandLocked(g,actor,card){
 return aceSpecPrint(card)&&field(opponent(g,actor)).some(holder=>
  (holder.tools||[]).length>0&&enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_ACE_SPEC_HAND_LOCK'));
}
function handEnergyAllowed(g,p,target,energy){return !aceSpecHandLocked(g,p.id,energy)&&`);
 const options="const p=player(g,actor),card=p.hand.find(c=>id(c)===ident);if(!card)return [];";
 s=once(s,options,"const p=player(g,actor),card=p.hand.find(c=>id(c)===ident);if(!card||aceSpecHandLocked(g,actor,card))return [];");
 const hand="const card=p.hand.find(c=>id(c)===action.cardId),r=record(card);assert(card&&r,'HAND_CARD_MISSING');requirePlan(card,{name:r.name,plan:r.mainPlan});";
 s=once(s,hand,hand+"\n   assert(!aceSpecHandLocked(g,actor,card),'ACE_SPEC_HAND_LOCKED');");
 const attached="function energyAttached(g,actor,target,details){\n event(g,actor,'ATTACH_ENERGY'";
 s=once(s,attached,`function energyAttached(g,actor,target,details){
 if(details.fromZone==='hand'){
  const physical=target.energyCards.find(c=>id(c)===(details.energyId??details.cardId));
  if(physical)assert(!aceSpecHandLocked(g,actor,physical),'ACE_SPEC_HAND_LOCKED');
 }
 event(g,actor,'ATTACH_ENERGY'`);
 return s;
}
module.exports={plans,runtime,mechanic,text,faq};
if(require.main===module){
 const p='engine/reference-effect-plans.cjs',r='engine/pokeca_reference_effect_runtime.cjs';
 const checkpoint=JSON.parse(fs.readFileSync('data/official-effect-intake/checkpoint.json','utf8'));
 const source=checkpoint.records.filter(c=>String(c.officialCardId)==='45915');
 assert.equal(source.length,1);assert.equal(source[0].abilities[0].text.normalize('NFKC').replace(/\\s/g,''),text);
 const next=plans(fs.readFileSync(p,'utf8')),engine=runtime(fs.readFileSync(r,'utf8'));
 new vm.Script(next,{filename:p});new vm.Script(engine,{filename:r});
 fs.writeFileSync(p,next);fs.writeFileSync(r,engine);
 console.log('ACE_SPEC_HAND_LOCK_RUNTIME_CANDIDATE_INSTALLED');
}
