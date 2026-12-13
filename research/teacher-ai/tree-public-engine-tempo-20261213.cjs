'use strict';
// Research-only bounded attack pressure from redacted canonical previews. Not a terminal or multiknockout proof.
function publicEngineTempo(state,actor,rt,expired=()=>false){
 const empty={available:false,score:0};
 if(expired()||!state?.referenceEffectValidation||state.status!=='active'||state.turnPlayer!==actor||state.pendingReferenceChoice||state.pendingPrizeSelection||Object.hasOwn(state,'referenceRngState')||!Array.isArray(state.players)||state.players.length!==2)return empty;
 const own=state.players.find(p=>p.id===actor),opp=state.players.find(p=>p.id!==actor);
 if(!own?.active||!opp?.active||!Array.isArray(own.hand)||!Array.isArray(opp.hand)||opp.hand.length||opp.strategyDeckProfile||state.players.some(p=>p.deck?.length||p.prizeCards?.length||!Number.isInteger(p.deckCount)||p.deckCount<0||!Number.isInteger(p.prizes)||p.prizes<1||p.prizes>6))return empty;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const id=c=>c?.id||c?.cardId;
 const pure=new Set(['VANILLA_DAMAGE','IGNORE_DEFENDER_EFFECTS','ATTACK_IGNORE_DAMAGE_RULES','BENCH_COUNT_DAMAGE','SELF_COUNTER_DAMAGE','MOON_RONDO','EX_COUNT_DAMAGE','ATTACK_TAKEN_PRIZES_DAMAGE','SCALED_ATTACK_DAMAGE']);
 function assess(g,p,q,first){
  const remainingHP=q.active.hp-q.active.damage,prize=q.active.prizeCount;
  if(!(remainingHP>0)||!Number.isInteger(prize)||prize<1||prize>3||expired())return null;
  if(!first&&p.deckCount===0)return {deckOutBeforeAttack:true,pressure:0,probes:0,best:null};
  if(g.attackUsed)return null;
  const moves=rt.previewAIOptions(g,p.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves;
  let best=null,probes=0,unknown=0;
  for(const move of moves.slice(0,8)){
   if(expired())return null;
   if(g.turnNumber===1&&!rt.openingAttackAllowed?.(g,p.id,move))continue;
   const hit=rt.previewAIAttack(g,p.id,move,{evaluateKnockout:true,publicEnergyMove:true});probes++;
   if(!hit?.exact||!Number.isFinite(hit.damage)||hit.damage<0){unknown++;continue;}
   if(hit.damage===0&&!hit.win)continue;
   const ko=hit.damage>=remainingHP;
   // No guessed prize when the exact engine has not established one.
   const gained=ko&&Number.isInteger(hit.prizes)?clamp(hit.prizes,0,p.prizes):0;
   const cost=hit.energyAfterAttack?.energyIds?.length||0;
   // Only one public hit is priced for consumptive or otherwise complex attacks.
   const a=!move.toolAttackId&&!move.evolutionAttackId?rt.record(p.active)?.attacks?.[move.attackIndex]:null;
   const repeatable=!!a&&pure.has(a.plan?.mechanic)&&a.plan?.commands?.join(',')==='DAMAGE'&&!cost&&hit.damage>0;
   // This is a conditional hit count for the CURRENT target, not a win prediction.
   const hitsToKO=ko?1:repeatable?Math.ceil(remainingHP/hit.damage):null;
   const progress=clamp(hit.damage/remainingHP,0,1);
   const pressure=clamp((ko?gained:progress*Math.min(prize,p.prizes)*.65)/Math.max(1,p.prizes)-.025*cost,0,1);
   const v={action:move,damage:hit.damage,prizes:gained,ko,win:!!hit.win,energyCost:cost,energyMove:hit.energyAfterAttack||null,hitsToKO,repeatable,pressure};
   if(!best||Number(v.win)>Number(best.win)||v.win===best.win&&(v.pressure>best.pressure||v.pressure===best.pressure&&v.energyCost<best.energyCost))best=v;
  }
  return {pressure:best?.pressure||0,probes,unknown,best};
 }
 try{
  // Future enemy view is newly redacted; the original actor's private hand
  // is never passed to enemy probes. No new cards are sampled.
  const a=assess(state,own,opp,true);
  if(expired())return empty;
  const future={...state,turnPlayer:opp.id,referenceTurnOwner:opp.id,turnNumber:state.turnNumber+1,attackUsed:false,players:state.players.map(p=>{const {strategyDeckProfile,...publicSide}=p;return {...publicSide,hand:[],handCount:p.id===own.id?own.hand.length:p.handCount,...(p.id===opp.id?{turnLimits:{supporterUsed:false,abilityUses:{}},normalEnergyAttached:false}:{})};})};
  const b=assess(future,future.players.find(p=>p.id===opp.id),future.players.find(p=>p.id===actor),false);
  if(expired())return empty;
  // Unknown is not a proven zero-pressure opponent; omit the relative bonus.
  const both=!!a?.best&&!!b?.best;
  const ownSignal=a?.best?.pressure||0;
  const score=clamp(.045*ownSignal+(both?.045*(ownSignal-b.pressure):0),-.045,.09);
  return {available:!!a?.best||!!b?.best,score,own:a,opponent:b,heuristicOnly:true};
 }catch{return empty;}
}

function wrapEngineTempo(base,rt,expired=()=>false){
 const cache=new WeakMap();
 return (state,actor)=>{
  const v=base(state,actor);if(!Number.isFinite(v)||expired())return v;
  let x=cache.get(state);if(!x){x=publicEngineTempo(state,actor,rt,expired);if(!expired())cache.set(state,x);}
  return expired()?v:Math.max(-.95,Math.min(.95,v+x.score));
 };
}

function verifyEngineTempo(){
 const A={type:'attack_turn',attackIndex:0},B={type:'attack_turn',attackIndex:1};
 const fixture=()=>({referenceEffectValidation:{},status:'active',turnPlayer:'you',turnNumber:3,players:[{id:'you',prizes:2,deckCount:5,hand:[{secret:'own'}],active:{hp:200,damage:0,prizeCount:2},bench:[]},{id:'ai',prizes:2,deckCount:5,hand:[],handCount:3,active:{hp:200,damage:0,prizeCount:2},bench:[]}]});
 const rt={previewAIOptions:()=>({moves:[A,B]}),previewAIAttack:(g,who,a)=>who==='you'?a===A?{exact:true,damage:100}:{exact:true,damage:200,prizes:2,win:true,energyAfterAttack:{energyIds:['e1','e2']}}:{exact:true,damage:100},record:()=>({attacks:[{plan:{mechanic:'VANILLA_DAMAGE',commands:['DAMAGE']}},{plan:{mechanic:'ATTACK_DISCARD_FIELD_BASIC',commands:['DAMAGE','DISCARD']}}]})};
 const run=(g=fixture(),r=rt)=>publicEngineTempo(g,'you',r);
 const checks=[];const check=(name,f)=>{if(!f())throw Error(name);checks.push({name,ok:true});};
 check('variable attack uses engine damage, exact winning move prioritized',()=>{const x=run();return x.own.best.damage===200&&x.own.best.win&&x.own.best.prizes===2;});
 check('energy payment counted, no repeat extrapolation',()=>{const x=run();return x.own.best.energyCost===2&&!x.own.best.repeatable;});
 check('repeatable non-KO conditional hits',()=>run().opponent.best.hitsToKO===2);
 check('enemy future probe redacts original private hand',()=>{let seen=false;const r={...rt,previewAIOptions:(g,id)=>{if(id==='ai'){seen=true;if(g.players.some(p=>p.hand.length||p.strategyDeckProfile))throw Error('leak');}return {moves:[A,B]}}};const g=fixture();g.players[0].strategyDeckProfile={size:60};return run(g,r).available&&seen;});
 check('empty enemy deck cannot attack next turn',()=>{const g=fixture();g.players[1].deckCount=0;return run(g).opponent.deckOutBeforeAttack;});
 check('empty own deck can attack current turn',()=>{const g=fixture();g.players[0].deckCount=0;return run(g).own.best.win;});
 check('unknown attack not credited',()=>!run(fixture(),{...rt,previewAIAttack:()=>({exact:false,damage:999,win:true})}).available);
 check('first turn attack prohibited without exception',()=>{const g=fixture();g.turnNumber=1;return !run(g).own.best;});
 check('opening exception respected',()=>{const g=fixture();g.turnNumber=1;return run(g,{...rt,openingAttackAllowed:()=>true}).own.best.win;});
 check('hidden zones rejected',()=>{const g=fixture();g.players[1].hand=[{}];return !run(g).available;});
 check('pending choice rejected',()=>{const g=fixture();g.pendingReferenceChoice={};return !run(g).available;});
 check('rng rejected',()=>{const g=fixture();g.referenceRngState=1;return !run(g).available;});
 check('no mutation',()=>{const g=fixture(),s=JSON.stringify(g);run(g);return JSON.stringify(g)===s;});
 check('expired fallback',()=>wrapEngineTempo(()=>.2,rt,()=>true)(fixture(),'you')===.2);
 check('score bounded',()=>Math.abs(run().score)<=.09);
 check('mixed non-KO not extrapolated',()=>{const r={...rt,previewAIOptions:()=>({moves:[B]}),previewAIAttack:()=>({exact:true,damage:100,energyAfterAttack:{energyIds:['e1']}})};return run(fixture(),r).own.best.hitsToKO===null;});
 return checks;
}
if(require.main===module)console.log(JSON.stringify(verifyEngineTempo(),null,2));
module.exports={publicEngineTempo,wrapEngineTempo,verifyEngineTempo};
