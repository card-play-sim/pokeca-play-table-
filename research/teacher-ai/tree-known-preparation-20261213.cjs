'use strict';
// Research only: conditional next-turn attack preparation; no forecast of hidden draws or opponent actions.
function planKnownPreparation(input,normal,rt,{expired=()=>false,nodeBudget=18}={}){
 const empty={choice:normal,changed:false,reason:'ineligible',attempted:0,accepted:0};
 const g=input?.observation,menu=input?.legalActions,actor=g?.turnPlayer;
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.phase!=='main'||g.attackUsed||g.pendingReferenceChoice||g.pendingPrizeSelection||!Array.isArray(menu)||!menu.includes(normal)||!['attach_energy','evolve','retreat','end_turn'].includes(normal.type)||Object.hasOwn(g,'referenceRngState'))return empty;
 const own=g.players.find(p=>p.id===actor),opp=g.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||!Array.isArray(own.hand)||!Array.isArray(opp.hand)||opp.hand.length||opp.strategyDeckProfile||g.players.some(p=>p.deck?.length||p.prizeCards?.length||!Number.isInteger(p.deckCount)||p.deckCount<1||!Number.isInteger(p.prizes)||p.prizes<1||p.prizes>6))return empty;
 // Do not override an attack, uncertain attack, or irreversible trainer choice.
 if(menu.some(a=>a.type==='attack_turn'))return {...empty,reason:'attack_available'};
 const key=JSON.stringify,allowed=a=>['attach_energy','evolve','retreat'].includes(a.type)&&!a.referenceTrainerCoinStart;
 const max=Math.max(0,Math.min(24,nodeBudget)),options={evaluateKnockout:true,publicEnergyMove:true};
 let attempted=0,accepted=0,probes=0;
 const finish=(reason,choice=normal,extra={})=>({choice,changed:choice!==normal,reason,attempted,accepted,probes,...extra});
 function advance(s,a){
  if(expired()||attempted>=max)return null;
  attempted++;
  const n=rt.previewAITransition(s,actor,a,{tactical:true});
  if(n&&n.status==='active'&&n.turnPlayer===actor&&!n.pendingPrizeSelection&&!n.pendingReferenceChoice){accepted++;return n;}
  return null;
 }
 function bestAttack(s){
  if(expired())return null;
  const p=s.players.find(p=>p.id===actor),q=s.players.find(p=>p.id!==actor);
  let best=null;
  for(const a of rt.previewAIOptions(s,actor,{attacks:6,preparations:0,publicEnergyMove:true}).moves.slice(0,6)){
   if(expired())return null;
   if(s.turnNumber===1&&!rt.openingAttackAllowed?.(s,actor,a))continue;
   const h=rt.previewAIAttack(s,actor,a,options);probes++;
   if(!h?.exact||!Number.isFinite(h.damage)||h.damage<=0)continue;
   const remaining=q.active.hp-q.active.damage,ko=h.damage>=remaining;
   const prizes=ko&&Number.isInteger(h.prizes)?Math.max(0,Math.min(p.prizes,h.prizes)):0;
   const energy=h.energyAfterAttack?.energyIds?.length||0;
   // Future score is only a conditional attack opportunity, not terminal proof.
   const score=(h.win?250:0)+prizes*60+Math.min(remaining,h.damage)*.35-energy*12;
   if(!best||score>best.score)best={action:a,score,damage:h.damage,prizes,win:!!h.win,energy};
  }
  return best;
 }
 function opponentThreat(s){
  if(expired())return null;
  const rival=s.players.find(p=>p.id!==actor);
  const f={...s,turnPlayer:rival.id,referenceTurnOwner:rival.id,turnNumber:s.turnNumber+1,attackUsed:false,retreatUsed:false,players:s.players.map(p=>{const {strategyDeckProfile,...pub}=p;return {...pub,hand:[],handCount:p.id===actor?p.hand.length:p.handCount,...(p.id===rival.id?{turnLimits:{supporterUsed:false,abilityUses:{}},normalEnergyAttached:false}:{})};})};
  const defender=f.players.find(p=>p.id===actor);
  for(const a of rt.previewAIOptions(f,rival.id,{attacks:6,preparations:0,publicEnergyMove:true}).moves.slice(0,6)){
   if(expired())return null;
   const h=rt.previewAIAttack(f,rival.id,a,options);probes++;
   if(!h?.exact||h.win||h.damage>=defender.active.hp-defender.active.damage)return true;
  }
  return false;
 }
 function nextTurn(s){
  // Hypothetical unchanged board after opponent's turn. Mandatory draw only
  // decrements public count; no drawn identity or opponent action is guessed.
  return {...s,turnNumber:s.turnNumber+2,referenceTurnOwner:actor,attackUsed:false,retreatUsed:false,players:s.players.map(p=>p.id===actor?{...p,deckCount:p.deckCount-1,normalEnergyAttached:false,turnLimits:{supporterUsed:false,abilityUses:{}}}:p)};
 }
 function assess(s){
  const direct=bestAttack(s);
  if(expired())return null;
  if(direct?.win||direct?.prizes>0)return {value:400+direct.score,now:true,hit:direct,future:null};
  const threat=opponentThreat(s);
  if(threat!==false||expired())return {value:direct?.score||0,now:true,hit:direct,future:null,threat};
  const f=nextTurn(s);let future=bestAttack(f),prep=null;
  // Only a single deterministic known follow-up per root, with at most
  // two alternatives; no guessed draws/evolution or unproved retreat.
  const list=rt.previewAIOptions(f,actor,{attacks:0,preparations:12,tactical:true,includeEffects:true,diverse:true}).next.filter(allowed);
  for(const a of list.slice(0,2)){
   const n=advance(f,a);if(!n)continue;
   const hit=bestAttack(n);
   if(hit&&(!future||hit.score>future.score+8)){future=hit;prep=a;}
  }
  const futureValue=future?Math.min(150,future.score)*.55:0;
  return {value:(direct?.score||0)+futureValue,now:!!direct,hit:direct,future:future?{...future,prep,conditional:true}:null,threat:false};
 }
 try{
  const roots=[normal,...menu.filter(a=>allowed(a)&&key(a)!==key(normal)).slice(0,5)];
  let baseline=null,best=null,choice=normal;
  const results=[];
  for(const a of roots){
   if(expired())return finish('deadline',normal);
   const s=a.type==='end_turn'?g:advance(g,a);
   if(!s){if(a===normal)return finish('unknown_baseline');continue;}
   const v=assess(s);if(!v||expired())return finish('deadline');
   results.push({action:a,...v});
   if(a===normal){baseline=v;best=v;continue;}
   // Require a material, proven immediate prize gain OR a conditional next
   // turn attack when the baseline has none. Do not replace a useful attack
   // with a speculative plan, or override a visibly threatened active.
   const immediate=v.now&&v.hit?.prizes>0&&!(baseline.hit?.prizes>0);
   const future=!baseline.hit&&!baseline.future&&!!v.future&&!v.threat&&v.future.damage>=60;
   if((immediate||future)&&v.value>best.value+15){best=v;choice=a;}
  }
  return finish(choice===normal?'no_material_gain':'prepared_attack',choice,{baseline,best,results});
 }catch(e){return finish('preview_error',normal,{error:String(e?.message||e)});}
}

function verifyKnownPreparation(){
 const A={type:'attach_energy',cardIndex:0,target:0},B={type:'attach_energy',cardIndex:0,target:'active'},P={type:'end_turn'},K={type:'attack_turn',attackIndex:0};
 const fixture=()=>({referenceEffectValidation:{},status:'active',phase:'main',turnPlayer:'you',turnNumber:3,players:[{id:'you',prizes:4,deckCount:15,hand:[{}],active:{hp:200,damage:0},bench:[{hp:200,damage:0}]},{id:'ai',prizes:4,deckCount:15,hand:[],active:{hp:200,damage:0},bench:[]}]});
 const rt={previewAITransition:(s,id,a)=>({...s,tag:a===A?'reserve':'minor'}),previewAIOptions:(s,id)=>({moves:id==='you'&&s.tag==='reserve'&&s.turnNumber>=5?[K]:[],next:[]}),previewAIAttack:()=>({exact:true,damage:120})};
 const checks=[];const check=(name,f)=>{if(!f())throw Error(name);checks.push({name,ok:true});};
 const run=(g=fixture(),normal=B,r=rt,opts={})=>planKnownPreparation({observation:g,legalActions:[A,B,P]},normal,r,opts);
 check('known next-turn attack route selected',()=>run().choice===A&&run().best.future.conditional);
 check('end turn replaced with proven preparation',()=>run(fixture(),P).choice===A);
 check('no speculative action if canonical transition rejected',()=>run(fixture(),B,{...rt,previewAITransition:(s,id,a)=>a===A?null:rt.previewAITransition(s,id,a)}).choice===B);
 check('visible opposing knockout preserves normal',()=>run(fixture(),B,{...rt,previewAIOptions:(s,id)=>({moves:id==='ai'?[K]:rt.previewAIOptions(s,id).moves,next:[]}),previewAIAttack:()=>({exact:true,damage:200,prizes:2})}).choice===B);
 check('unknown opposing attack preserves normal',()=>run(fixture(),B,{...rt,previewAIOptions:(s,id)=>({moves:id==='ai'?[K]:rt.previewAIOptions(s,id).moves,next:[]}),previewAIAttack:(s,id)=>id==='ai'?{exact:false}:{exact:true,damage:120}}).choice===B);
 check('unknown attack not credited',()=>run(fixture(),B,{...rt,previewAIAttack:()=>({exact:false,damage:120})}).choice===B);
 check('existing attack menu unchanged',()=>planKnownPreparation({observation:fixture(),legalActions:[A,B,P,K]},B,rt).choice===B);
 check('deadline preserves legal normal',()=>run(fixture(),B,rt,{expired:()=>true}).choice===B);
 check('private hand rejected',()=>{const g=fixture();g.players[1].hand=[{}];return !run(g).changed;});
 check('rng rejected',()=>{const g=fixture();g.referenceRngState=1;return !run(g).changed;});
 check('pending prize rejected',()=>{const g=fixture();g.pendingPrizeSelection={};return !run(g).changed;});
 check('input unmodified',()=>{const g=fixture(),k=JSON.stringify(g);run(g);return k===JSON.stringify(g);});
 check('node budget enforced',()=>run(fixture(),B,rt,{nodeBudget:1}).attempted<=1);
 check('opposing preview redacts own hand and profile',()=>{const g=fixture();g.players[0].strategyDeckProfile={size:60};let seen=false;const r={...rt,previewAIOptions:(s,id)=>{if(id==='ai'){seen=true;if(s.players.some(p=>p.hand.length||p.strategyDeckProfile))throw Error('leak');}return rt.previewAIOptions(s,id);}};return run(g,B,r).changed&&seen;});
 return checks;
}
if(require.main===module)console.log(JSON.stringify(verifyKnownPreparation(),null,2));
module.exports={planKnownPreparation,verifyKnownPreparation};
