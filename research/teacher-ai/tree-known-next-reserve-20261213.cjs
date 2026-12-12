'use strict';
const fs=require('node:fs');
const {makeCandidate}=require('./tree-preserve-completed-branch-20261213.cjs');
const {makeReuseCandidate}=require('./tree-reuse-public-prediction-20261213.cjs');
const {makeCombinationCandidate}=require('./tree-retain-combinations-20261213.cjs');
const {makeThreatCandidate}=require('./tree-visible-pass-threat-20261213.cjs');
function nextReserveValue(state,actor,runtime){
 const own=state.players.find(p=>p.id===actor);
 if(!own?.active||!Array.isArray(own.hand)||!Array.isArray(own.bench))return 0;
 // One known basic attachment on the following own turn. No predicted draws,
 // acceleration, evolution, promotion or retreat; printed cost readiness only.
 const basics=own.hand.filter(c=>c.kind==='energy'&&!c.isSpecial&&!c.special&&c.energyType&&runtime.record(c)?.mainPlan?.mechanic==='BASIC_ENERGY');
 function pays(cost,units){
  if(!Array.isArray(cost)||!Array.isArray(units)||units.length<cost.length)return false;
  const typed=cost.filter(x=>x!=='無色'&&x!=='colorless'&&x!=='C'),used=Array(units.length).fill(-1);
  function place(i,seen){return units.some((u,j)=>{if(!Array.isArray(u)||seen.has(j)||!u.includes(typed[i]))return false;seen.add(j);if(used[j]>=0&&!place(used[j],seen))return false;used[j]=i;return true;});}
  return typed.every((_,i)=>place(i,new Set()));
 }
 const values=[];
 for(const mon of own.bench){
  if(!mon||mon.damage>=mon.hp)continue;
  const attacks=runtime.record(mon)?.attacks||[];
  const units=runtime.energyUnits(mon);
  let best=0;
  for(const attack of attacks){
   const damage=Number(attack.damage);
   if(!Number.isFinite(damage)||damage<=0||!Array.isArray(attack.cost))continue;
   // A printed attack is not proof of actual attack damage or legality.
   const v=Math.min(160,damage);
   if(pays(attack.cost,units))best=Math.max(best,v);
   else if(basics.some(e=>pays(attack.cost,runtime.energyUnits({...mon,energyCards:[...(mon.energyCards||[]),e]}))))best=Math.max(best,v*0.65);
  }
  values.push(best);
 }
 // Only the strongest reserve is credited; avoid spending resources on
 // multiple hypothetical attacks or assuming a single energy can be reused.
 return Math.min(64,(Math.max(0,...values))*0.4);
}
function makeReserveCandidate(source){
 const old="  const initialValue=pro?evaluate(g,actor):0;\n";
 const next=old+"  const reserveEnabled=pro&&!direct.length&&normal.type==='end_turn'&&typeof runtime.energyUnits==='function'&&typeof runtime.record==='function';\n  const reserveBase=reserveEnabled?nextReserveValue(g,actor,runtime):0;\n";
 const a="    let score=board-cost-passThreat(state),proved=false,win=false;";
 const b="    const reserve=reserveEnabled&&!expired()?nextReserveValue(state,actor,runtime)-reserveBase:0;\n    let score=board-cost-passThreat(state)+reserve,proved=false,win=false;";
 for(const [x,y] of [[old,next],[a,b]]){if(source.split(x).length!==2)throw Error("source mismatch");source=source.replace(x,y);}
 return nextReserveValue.toString()+"\n"+source;
}
function verifyReserve(source,prev,reuse,combo,threat,patch){
 const start=source.indexOf("function diverseTreeBranches("),end=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 const base=threat(combo(reuse(prev(source.slice(start,end))))),candidate=patch(base);
 const extract=n=>{const p=source.indexOf("function "+n+"("),q=source.indexOf("\nfunction ",p+1);return source.slice(p,q)};
 const hp=x=>Math.max(0,(x?.hp||0)-(x?.damage||0));
 const energy=(type,special=false)=>({kind:"energy",energyType:type,isSpecial:special});
 const mon=(name,cost,damage,attached=[],hp=120)=>({name,hp,damage:0,energyCards:attached,attacks:[{cost,damage}]});
 const rt={record:c=>c?.kind==="energy"?{mainPlan:{mechanic:c.isSpecial?"SPECIAL":"BASIC_ENERGY"}}:{attacks:c.attacks},energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType])};
 const A={type:"attach_energy",tag:"minor",target:"active",cardIndex:0},B={type:"attach_energy",tag:"reserve",target:0,cardIndex:0},P={type:"end_turn",tag:"pass"},K={type:"attack_turn",tag:"attack"};
 function fixture(opts={}){
  const hand=[energy("炎"),...(opts.noFuture?[]:[energy(opts.wrongColor?"炎":"超",!!opts.special)])];
  return {referenceEffectValidation:{},turnPlayer:"you",turnNumber:3,history:[],value:0,players:[{id:"you",active:mon("wall",["炎"],20),bench:[mon("main",["炎","超"],200)],hand,prizes:4},{id:"ai",active:mon("opponent",["炎"],30),bench:[],hand:[],handCount:0,prizes:4}]};
 }
 function run(code,opts={}){
  const g=fixture(opts);if(opts.hidden)g.referenceRngState=1;const before=JSON.stringify(g);let diag,timeout=false;const seen=[];
  const runtime={...rt,previewAIOptions:()=>({moves:[],next:[]}),previewAIAttack:()=>({exact:true,damage:100,prizes:1,win:!!opts.direct}),previewAITransition:(state,actor,a)=>{
   seen.push(a.tag);if(opts.blocked&&a===B)return null;const next=JSON.parse(JSON.stringify(state)),own=next.players[0],e=own.hand.shift(),target=a===A?own.active:own.bench[0];target.energyCards.push(e);next.value=a===A?0.12:0.02;if(opts.timeout&&a===B)timeout=true;return next;}};
  const code2=extract("futureTurn")+"\n"+extract("attackReward")+"\n"+code;
  const fn=new Function("hp","prizes","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",code2+"\nreturn chooseTreeCandidate;")(hp,x=>x?.prizeCount||1,()=>({}),()=>0,()=>null,()=>0);
  const normal=opts.direct?K:P;const result=fn({observation:g,legalActions:[A,B,normal]},normal,runtime,{evaluate:opts.standard?null:x=>x.value,expired:()=>timeout,onDiagnostic:x=>diag=x});
  return {choice:result.tag,diag,seen,unchanged:before===JSON.stringify(g)};
 }
 const before=run(base),after=run(candidate);const cases=[];const check=(name,ok,details)=>{if(!ok)throw Error(name+" "+JSON.stringify(details));cases.push({name,ok:true});};
 check("old chooses immediate minor development",before.choice==="minor",before);
 check("candidate prepares high-value reserve with known next energy",after.choice==="reserve",after);
 for(const [name,opts,expected] of [["no known future energy",{noFuture:true},"minor"],["wrong future energy color",{wrongColor:true},"minor"],["special energy not assumed",{special:true},"minor"],["blocked attachment remains illegal",{blocked:true},"minor"],["winning direct attack preserved",{direct:true},"attack"],["private input rejected",{hidden:true},"pass"],["deadline does not promote unfinished route",{timeout:true},"minor"]]){
  const v=run(candidate,opts);check(name,v.choice===expected&&v.unchanged,v);
 }
 const a=run(base,{standard:true}),b=run(candidate,{standard:true});check("standard unchanged",a.choice===b.choice&&JSON.stringify(a.seen)===JSON.stringify(b.seen));
 const g=fixture();const own=g.players[0];own.bench[0].energyCards=[energy("炎")];const v=nextReserveValue(g,"you",rt);check("one known attachment recognized",v===41.6,v);
 own.bench[0].energyCards.push(energy("超"));check("ready reserve distinguished",nextReserveValue(g,"you",rt)===64);
 own.bench[0].energyCards=[energy("炎"),energy("炎")];own.hand=[energy("炎")];check("typed energy cannot be substituted",nextReserveValue(g,"you",rt)===0);
 own.bench[0].attacks=[{cost:["炎","無色"],damage:200}];check("colorless payment accepted",nextReserveValue(g,"you",rt)===64);
 own.bench[0].damage=own.bench[0].hp;check("knocked-out reserve excluded",nextReserveValue(g,"you",rt)===0);
 check("observations preserved",before.unchanged&&after.unchanged);
 return {scope:"Actual tree source and mock states/energy units. Printed readiness heuristic, not legal future attack, actual damage, or battle result.",before,after,cases};
}
if(require.main===module)console.log(JSON.stringify(verifyReserve(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),makeCandidate,makeReuseCandidate,makeCombinationCandidate,makeThreatCandidate,makeReserveCandidate),null,2));
module.exports={nextReserveValue,makeReserveCandidate,verifyReserve};
