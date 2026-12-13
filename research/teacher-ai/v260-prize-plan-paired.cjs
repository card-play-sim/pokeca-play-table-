'use strict';
// Research-only integration. Shipped engine and evaluation stay pinned.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const read=p=>fs.readFileSync('research/teacher-ai/'+p,'utf8');
const roles=read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const information=read('v260-evolution-information.cjs').replace('module.exports={preserveEvolutionInformation};','');
const evolution=read('v260-role-evolution.cjs').replace("const {describeRoles,roleInformation,rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={chooseRoleEvolution};','');
const preAttack=read('v260-pre-attack-information.cjs').replace('module.exports={chooseInformationBeforeAttack};','');
const retreat=read('v260-prize-retreat.cjs').replace('module.exports={choosePrizeRetreat};','');
const plan=read('v260-prize-plan.cjs').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describePrizePlans};','');
const route=read('v260-prize-route.cjs').replace('module.exports={rankPrizeRoutes};','');
const evaluator=read('v260-prize-plan-evaluator.cjs').replace("const {describePrizePlans}=require('./v260-prize-plan.cjs');",'').replace("const {rankPrizeRoutes}=require('./v260-prize-route.cjs');",'').replace('module.exports={createPrizePlanEvaluator};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(source.split(needle).length,2);
const injected=source.replace(needle,roles+'\n'+information+'\n'+evolution+'\n'+preAttack+'\n'+retreat+'\n'+[plan,route,evaluator].join('\n')+`
globalThis.__newEval=(legacy,options)=>createPrizePlanEvaluator(require('./pokeca_reference_effect_runtime'),legacy,options);
globalThis.__prizeRetreat=(input,normal,options)=>choosePrizeRetreat(input,normal,require('./pokeca_reference_effect_runtime'),{...options,exchange:publicExchange});
globalThis.__preAttack=(input,normal,options)=>chooseInformationBeforeAttack(input,normal,require('./pokeca_reference_effect_runtime'),options);
globalThis.__refine=(input,normal,options)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),g=input.observation,actor=g.turnPlayer;
 if(options.expired()||normal?.type!=='evolve'||g.pendingReferenceChoice||g.pendingPrizeSelection)return normal;
 // Retain any already-proven single-preparation winning attack.
 const next=runtime.previewAITransition(g,actor,normal,{tactical:true});
 if(next)for(const a of runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves){
   if(options.expired()||runtime.previewAITerminal(next,actor,a)?.outcome==='win')return normal;
 }
 const target=chooseRoleEvolution(input,normal,runtime,options);
 return preserveEvolutionInformation(input,target,runtime,options);
};
`+needle);
const ctx={window:{},console,performance,setTimeout};vm.runInNewContext(injected,ctx);
const e=ctx.window.Pokeca,clone=v=>JSON.parse(JSON.stringify(v)),json=JSON.stringify;
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const actor=g=>g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
const board=g=>g.players.map(p=>({id:p.id,prizes:p.prizes,deck:p.deck.length,hand:p.hand.length,active:p.active?.name,bench:p.bench.map(c=>({name:c.name,damage:c.damage,energy:c.energyCards?.map(x=>x.energyType||x.name)}))}));
function safeInput(q,who){
 assert(!Object.hasOwn(q.observation,'referenceRngState'));
 for(const p of q.observation.players){assert(!p.deck?.length&&!p.prizeCards?.length);if(p.id!==who)assert(!p.hand?.length&&!p.strategyDeckProfile);}
}
function audit(g,who,q){
 if(g.pendingReferenceChoice||g.pendingPrizeSelection||g.referenceLateCopyWindow||g.players.some(p=>Object.keys(p.referenceFaceUpPrizes||{}).length))return null;
 const v=clone(g);v.referenceRngState=((v.referenceRngState||0)^0x5a5a5a5a)>>>0;
 for(const p of v.players){
  p.deck.reverse();p.prizeCards.reverse();
  if(p.prizeSlots){const ids=p.prizeSlots.filter(Boolean).reverse();p.prizeSlots=p.prizeSlots.map(x=>x?ids.shift():null);}
  if(p.id!==who&&p.hand.length&&p.deck.length)[p.hand[0],p.deck[0]]=[p.deck[0],p.hand[0]];
 }
 const other=e.getAIPolicyOptions(v,who);safeInput(other,who);
 return {observation:json(other.observation)===json(q.observation),menu:json(other.legalActions)===json(q.legalActions)};
}
async function play(index){
 const pair=Math.floor(index/2),seat=index%2?'ai':'you';
 const pairs=[[0,1],[0,1],[2,5],[2,5],[3,6]],decks=pairs[pair].map(i=>data.decks[i]);
 const spec={index,pair,seed:915900+pair,firstPlayer:pair%2?'ai':'you',candidateSeat:seat,decks:decks.map(d=>d.id)};
 assert(decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
 const built=e.createReferenceValidationMatch({decks},{rng:rng(spec.seed),firstPlayer:spec.firstPlayer,firstDeck:0});
 assert(built.ok,json(built.errors));let g=built.game;
 const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
 const rows=[],turns=new Map();let failure=null;
 const report=()=>({spec,baseline:data.baseline,control:'19ecc6f798fddbd1416920921bdee9f26000df55',experiment:'prize-plan-evaluator-only',status:g.status,winner:g.winner??null,outcome:failure||g.status!=='finished'?'unfinished':g.winner===seat?'win':g.winner?'loss':'draw',failure,maxActionMs:Math.max(0,...rows.map(r=>r.ms)),maxTurnMs:Math.max(0,...turns.values()),changes:rows.filter(r=>r.changed).length,preAttackChanges:rows.filter(r=>r.preAttackChanged).length,prizeRetreatChanges:rows.filter(r=>r.prizeRetreatChanged).length,planEvaluations:rows.reduce((n,r)=>n+r.planEvaluations,0),planValueChanges:rows.reduce((n,r)=>n+r.planValueChanges,0),privacyChecks:rows.filter(r=>r.privacy).length,finalBoard:board(g),rows});
 const save=()=>fs.writeFileSync('test-results/v260-prize-plan-paired-'+index+'.json',json(report(),null,2));
 for(let step=0;g.status==='active'&&step<600;step++){
  const who=actor(g),turn=g.turnNumber,prior=turns.get(turn)||0;let row;
  try{
   const result=await e.chooseAndDispatch(port,who,q=>{
    safeInput(q,who);assert(!q.truncated,'truncated menu');
    const start=performance.now(),remaining=10000-prior-q.menuMs;
    const deadline=start+Math.min(950,Math.max(0,(remaining-Math.max(650,2*q.menuMs))/2));
    const expired=()=>performance.now()>=deadline;
    const actions=q.legalActions.filter(a=>a.type!=='draw');
    const menu=actions.length?actions:q.legalActions;
    const gate=e.publicTerminalSafety(q.observation,who,menu,{expired:()=>performance.now()>=Math.min(deadline,start+120)});
    const input={observation:q.observation,legalActions:gate.actions};
    assert(input.legalActions.length);
    const original=json(input);
    let reason='safe_legal_action',receipt=null;
    const safe=input.legalActions.find(a=>a.type==='end_turn')||input.legalActions[0];
    let planEvaluations=0,planValueChanges=0;
    const legacy=evaluateTeacherBoard;
    const evaluatePlan=who===seat?ctx.__newEval(legacy,{expired}):null;
    const evaluate=(s,id)=>{
     try{
      const old=legacy(s,id);
      if(!evaluatePlan||expired())return old.value;
      const next=evaluatePlan(s,id);
      if(next.nominalOnly){planEvaluations++;if(next.value!==old.value)planValueChanges++;}
      return next.value;
     }catch(error){if(evaluatePlan)throw error;return 0;}
    };
    const normal=gate.win||(!expired()?e.chooseTeacherProCandidate(input,{expired,evaluate,onProgress:(a,r)=>{if(!expired())receipt=r;}}):safe);
    assert(input.legalActions.includes(normal),'non-menu baseline');
    let chosen=normal,preAttackChanged=false,prizeRetreatChanged=false;
    // Both seats receive all prior rules. Only candidate uses new tree value.
    if(!gate.win&&!expired()&&receipt?.reason==='public_strategy'){
     chosen=ctx.__refine(input,normal,{expired});
     if(expired())chosen=normal;
     if(!expired()&&chosen.type==='attack_turn'){
      const a=ctx.__preAttack(input,chosen,{expired});
      if(!expired()&&a!==chosen){chosen=a;preAttackChanged=true;}
     }
     if(!expired()&&chosen.type==='attack_turn'){
      const a=ctx.__prizeRetreat(input,chosen,{expired});
      if(!expired()&&a!==chosen){chosen=a;prizeRetreatChanged=true;}
     }
    }
    assert(input.legalActions.includes(chosen),'non-menu candidate');assert.equal(json(input),original,'policy mutated input');
    reason=gate.win?'terminal_gate':prizeRetreatChanged?'prize_retreat':preAttackChanged?'pre_attack_information':chosen!==normal?'role_or_information':receipt?.reason||reason;
    const ms=q.menuMs+performance.now()-start;
    row={step,turn,actor:who,ms,reason,changed:chosen!==normal,preAttackChanged,prizeRetreatChanged,planEvaluations,planValueChanges,normal,chosen,observation:input.observation,legalActions:input.legalActions};
    if(step%12===0){row.privacy=audit(g,who,q);assert(!row.privacy||row.privacy.observation&&row.privacy.menu,'hidden substitution changed input');}
    return chosen;
   });
   assert(result.ok&&!result.aiDiagnostic?.truncated,json(result.errors??result.aiDiagnostic));
   row.after=board(g);rows.push(row);turns.set(turn,prior+row.ms);
   if(step%12===0)save();
   if(row.ms>5000||turns.get(turn)>10000){failure={step,stage:'thinking_budget',actionMs:row.ms,turnMs:turns.get(turn)};break;}
  }catch(error){failure={step,stage:'validation',error:String(error.stack||error)};break;}
 }
 if(!failure&&g.status==='active')failure={stage:'action_limit'};
 save();const r=report();console.log(json({spec:r.spec,outcome:r.outcome,failure:r.failure,actions:rows.length,changes:r.changes,preAttackChanges:r.preAttackChanges,prizeRetreatChanges:r.prizeRetreatChanges,planEvaluations:r.planEvaluations,planValueChanges:r.planValueChanges,privacyChecks:r.privacyChecks,maxActionMs:r.maxActionMs,maxTurnMs:r.maxTurnMs}));return r;
}
(async()=>{fs.mkdirSync('test-results',{recursive:true});const index=Number(process.argv[2]);assert(Number.isInteger(index)&&index>=0&&index<10);const r=await play(index);if(r.failure)process.exitCode=1;})().catch(e=>{console.error(e);process.exitCode=1;});
