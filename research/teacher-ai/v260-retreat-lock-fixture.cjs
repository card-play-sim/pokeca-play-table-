'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const src=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const roles=fs.readFileSync('research/teacher-ai/v260-dynamic-roles.cjs','utf8').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const helper=fs.readFileSync('research/teacher-ai/v260-disruption-context.cjs','utf8').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describeDisruption};','');
const ctx={window:{},console,performance,setTimeout};
assert.equal(src.split(needle).length,2);
vm.runInNewContext(src.replace(needle,'(()=>{\n'+roles+'\n'+helper+`
const runtime=require('./pokeca_reference_effect_runtime');
globalThis.__disruption=input=>describeDisruption(input,runtime);
globalThis.__print=c=>runtime.record(c);
globalThis.__payment=(c,a)=>rolePayment(a.cost,runtime.energyUnits(c));
globalThis.__normal=input=>chooseTeacherProCandidate(input,{expired:()=>false});
globalThis.__proof=(g,actor,a)=>runtime.previewAITerminal(g,actor,a);
`+'\n})();\n'+needle),ctx);
const e=ctx.window.Pokeca,json=JSON.stringify,clone=x=>JSON.parse(json(x)),id=c=>c?.id||c?.cardId;
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const own=g=>g.players.find(p=>p.id==='you');
const checks=[];
function check(name,v){assert(v,name);checks.push(name);}
function take(p,pred){for(const zone of [p.hand,p.deck]){const i=zone.findIndex(pred);if(i>=0)return zone.splice(i,1)[0];}return null;}
function setup(){for(let seed=100;seed<900;seed++){
 const built=e.createReferenceValidationMatch({decks:data.decks.slice(0,2)},{rng:rng(seed),firstPlayer:'you',firstDeck:0});
 if(!built.ok||built.game.pendingReferenceChoice||built.game.pendingPrizeSelection)continue;
 const g=built.game,p=own(g);
 if(p.active?.name==='ニャースex'&&p.bench.length)return {g,seed};
 const i=p.bench.findIndex(c=>c.name==='ニャースex');
 if(i>=0){const old=p.active;p.active=p.bench[i];p.bench[i]=old;return {g,seed};}
 if(p.bench.length>=5)continue;
 const c=take(p,c=>c.name==='ニャースex');if(!c)continue;
 p.bench.push(p.active);p.active=c;return {g,seed};
 }throw Error('no constructed fixture using tournament deck');}
const {g,seed}=setup(),p=own(g);
g.turnNumber=13;g.referenceTurnOwner='you';g.turnPlayer='you';g.attackUsed=false;
p.active.referenceCannotRetreatTurn=g.turnNumber;
const print=ctx.__print(p.active),index=print.attacks.findIndex(a=>a.name==='しっぽをまく');
check('official print includes switching attack',index>=0);
const attack=print.attacks[index];
check('canonical switch mechanic',attack.plan.mechanic==='SWITCH_SELF_ATTACK');
const full=clone(g),fp=own(full);
for(const type of attack.cost){
 const en=take(fp,c=>c.kind==='energy'&&!c.isSpecial&&c.energyType&&(type==='無色'||type==='C'||c.energyType===type));
 if(!en)throw Error('fixture has no matching basic energy '+type);
 fp.active.energyCards.push(en);
}
fp.active.energies=fp.active.energyCards.map(c=>c.energyType);
check('payment fulfilled',ctx.__payment(fp.active,attack).total===0);
const input=s=>{const q=e.getAIPolicyOptions(s,'you');assert(!q.truncated);return {observation:q.observation,legalActions:q.legalActions};};
const low=input(g),paid=input(full),l=ctx.__disruption(low),h=ctx.__disruption(paid);
check('locked unpaid',l.retreatLock&&l.attackNeeds[index].payment.total>0);
check('locked paid',h.retreatLock&&h.attackNeeds[index].payment.total===0);
check('no ordinary retreat unpaid',!low.legalActions.some(a=>a.type==='retreat'));
check('no ordinary retreat paid',!paid.legalActions.some(a=>a.type==='retreat'));
check('unpaid attack unavailable',!low.legalActions.some(a=>a.type==='attack_turn'&&a.attackIndex===index));
const move=paid.legalActions.find(a=>a.type==='attack_turn'&&a.attackIndex===index);
check('paid attack available',Boolean(move));
check('descriptor recognizes paid escape',h.switchingAttackCandidates.some(x=>json(x.action)===json(move)));
check('descriptor does not invent unpaid escape',!l.switchingAttackCandidates.some(x=>x.action.attackIndex===index));
const normalLow=ctx.__normal(low),normalPaid=ctx.__normal(paid);
check('unchanged public menu',json(paid)===json(input(full)));
const reversed=clone(full);for(const side of reversed.players){side.deck.reverse();side.prizeCards.reverse();}
const alt=input(reversed),ad=ctx.__disruption(alt);
check('private order invariance',json(ad)===json(h));
let live=clone(full),port=e.createUIPort({getGame:()=>live,setGame:x=>{live=x;}});
const oldId=id(own(live).active);
(async()=>{
 const result=await e.chooseAndDispatch(port,'you',q=>q.legalActions.find(a=>json(a)===json(move)));
 check('canonical gateway accepted switching attack',result.ok&&!result.aiDiagnostic?.truncated);
 let choices=0;
 while(live.pendingPrizeSelection||live.pendingReferenceChoice){
  assert(choices++<20);
  const actor=live.pendingPrizeSelection?.playerId||live.pendingReferenceChoice?.playerId;
  const r=await e.chooseAndDispatch(port,actor,q=>q.legalActions[0]);assert(r.ok);
 }
 check('actual active changed',id(own(live).active)!==oldId);
 check('old active preserved on bench',own(live).bench.some(c=>id(c)===oldId));
 check('retreat restriction cleared on switch',own(live).bench.find(c=>id(c)===oldId).referenceCannotRetreatTurn===undefined);
 const report={baseline:data.baseline,scope:'constructed D/E canonical timed-lock fixture using saved tournament decks; effect flag set at fixture setup, NOT replay of Yveltal attack or original human match; old policy observation only',seed,printId:print.officialCardId,attack:attack.name,cost:attack.cost,mechanic:attack.plan.mechanic,checks:checks.length,checkNames:checks,unpaidDeficit:l.attackNeeds[index].payment,paidDeficit:h.attackNeeds[index].payment,normalLow:normalLow?.type,normalPaid:normalPaid?.type,normalPaidAttackIndex:normalPaid?.attackIndex??null,actualReplacement:own(live).active.name,choices};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-retreat-lock-fixture.json',json(report,null,2));console.log(json(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
