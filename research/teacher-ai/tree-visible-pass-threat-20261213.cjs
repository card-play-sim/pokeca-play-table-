'use strict';
const fs=require('node:fs');
const {makeCandidate}=require('./tree-preserve-completed-branch-20261213.cjs');
const {makeReuseCandidate}=require('./tree-reuse-public-prediction-20261213.cjs');
const {makeCombinationCandidate}=require('./tree-retain-combinations-20261213.cjs');
function makeThreatCandidate(source){
 const edits=[
 ["  const initialValue=pro?evaluate(g,actor):0;\n  function make(",`  const initialValue=pro?evaluate(g,actor):0;
  // A preparation without an attack still hands the opponent a turn.
  // Compare a bounded visible retaliation estimate, not a proof of safety.
  function passThreat(state){
    if(!pro||expired())return 0;
    const own=state.players.find(p=>p.id===actor),enemy=state.players.find(p=>p.id!==actor);
    if(!own?.active||!enemy?.active)return 0;
    const publicState={...state,players:state.players.map(p=>({...p,hand:[],handCount:Number.isInteger(p.handCount)?p.handCount:p.hand.length}))};
    const reply=futureTurn(publicState,enemy.id,1);
    // The defender's private cards never enter the projected opponent menu.
    const defender=reply.players.find(p=>p.id===actor);
    defender.hand=[];
    let worst=0;
    try{
      const {moves}=runtime.previewAIOptions(reply,enemy.id,{attacks:4,preparations:0,publicEnergyMove:true});
      for(const move of moves.slice(0,4)){
        if(expired())break;
        const hit=runtime.previewAIAttack(reply,enemy.id,move,{evaluateKnockout:true,publicEnergyMove:true});
        if(!hit?.exact||!Number.isFinite(hit.damage))continue;
        const value=hit.win===true?1000:Math.min(425,attackReward(hit,own.active,enemy.prizes))*0.72;
        worst=Math.max(worst,value);
      }
    }catch(_){return 0;}
    return worst;
  }
  function make(`],
 ["    let score=board-cost,proved=false,win=false;","    let score=board-cost-passThreat(state),proved=false,win=false;"],
 ["  if(pro)bestScore=Math.max(bestScore,root.score+12);","  if(pro)bestScore=normal.type==='end_turn'&&!direct.length?root.score+12:Math.max(bestScore,root.score+12);"]
 ];
 for(const [old,next] of edits){if(source.split(old).length!==2)throw Error("source mismatch "+old);source=source.replace(old,next);}return source;
}
function verifyThreat(source,previous,reuse,combo,patch){
 const start=source.indexOf("function diverseTreeBranches("),end=source.indexOf("\nfunction ",source.indexOf("function chooseTreeCandidate(")+1);
 const extract=n=>{const p=source.indexOf("function "+n+"("),q=source.indexOf("\nfunction ",p+1);return source.slice(p,q)};
 const baseCode=combo(reuse(previous(source.slice(start,end)))),candidate=patch(baseCode);
 const A={type:"attach_energy",tag:"greedy",target:0,cardIndex:0},B={type:"retreat",tag:"wall",energyIds:[]},P={type:"end_turn",tag:"pass"},K={type:"attack_turn",tag:"attack"},R={type:"attack_turn",tag:"reply"};
 function run(code,opts={}){
  let diag,timeout=false;const seen=[],replies=[],progress=[];
  const g={referenceEffectValidation:{},turnPlayer:"you",turnNumber:3,history:[],value:0,tag:"root",players:[{id:"you",active:{hp:100,damage:0,prizeCount:2},bench:[{hp:100}],hand:[{name:"PRIVATE OWN",energyType:"超"}],prizes:3},{id:"ai",active:{hp:100},bench:[],hand:[],handCount:3,prizes:2}]};
  if(opts.hidden)g.referenceRngState=7;
  const before=JSON.stringify(g);
  const rt={
   previewAIOptions:(st,actor)=>{if(actor==="ai"){replies.push({tag:st.tag,ownHand:st.players[0].hand,oppHand:st.players[1].hand});return {moves:opts.noThreat?[]:[R],next:[]};}return {moves:[],next:[]};},
   previewAIAttack:(st,actor,a)=>{if(actor==="ai"){if(opts.expire)timeout=true;return {exact:!opts.unknown,damage:st.tag==="wall"?20:100,win:st.tag!=="wall",prizes:st.tag==="wall"?0:2};}return {exact:true,damage:opts.win?100:20,win:!!opts.win,prizes:opts.win?3:0};},
   previewAITransition:(st,actor,a)=>{seen.push(a.tag);if(a===B&&opts.blocked)return null;return {...st,tag:a.tag,value:a===A?1.1:0.1};}
  };
  const code2=extract("futureTurn")+"\n"+extract("attackReward")+"\n"+code;
  const fn=new Function("hp","prizes","strategyFor","preparationRank","repeatedEnergyMoveGain","publicExchange",code2+"\nreturn chooseTreeCandidate;")(x=>Math.max(0,x.hp-(x.damage||0)),x=>x.prizeCount??1,()=>({}),()=>0,()=>null,()=>0);
  const normal=opts.win?K:P;
  const result=fn({observation:g,legalActions:[A,B,normal]},normal,rt,{evaluate:opts.standard?null:x=>x.value,expired:()=>timeout,onDiagnostic:x=>diag=x,onProgress:(a,d)=>progress.push({tag:a.tag,...d})});
  return {choice:result.tag,seen,replies,progress,diag,unchanged:before===JSON.stringify(g)};
 }
 const before=run(baseCode),after=run(candidate);const cases=[];const check=(name,ok,details)=>{if(!ok)throw Error(name+" "+JSON.stringify(details));cases.push({name,ok:true});};
 check("prior favors exposed greedy preparation",before.choice==="greedy",before);
 check("candidate protects against visible terminal reply",after.choice==="wall",after);
 check("visible terminal pass risk creates relative improvement",after.diag.threshold<0,after);
 check("private own card not supplied to opposing menu",after.replies.every(x=>x.ownHand.length===0&&x.oppHand.every(c=>c.kind==="unknown")),after);
 check("observations unchanged",before.unchanged&&after.unchanged);
 for(const [name,opts,expected] of [["no visible threat retains development",{noThreat:true},"greedy"],["unknown damage not treated as certain",{unknown:true},"greedy"],["blocked retreat cannot be selected",{blocked:true},"greedy"],["direct win preserved",{win:true},"attack"],["hidden input rejected",{hidden:true},"pass"],["deadline retains legal fallback",{expire:true},"pass"]]){
   const v=run(candidate,opts);check(name,v.choice===expected&&v.unchanged,v);
 }
 const a=run(baseCode,{standard:true}),b=run(candidate,{standard:true});check("standard policy unchanged",a.choice===b.choice&&JSON.stringify(a.seen)===JSON.stringify(b.seen)&&b.replies.length===0);
 return {scope:"Tree and futureTurn/attackReward from repository, mocked transitions and opponent attacks; not a canonical proof of loss or actual match",before,after,cases};
}
if(require.main===module)console.log(JSON.stringify(verifyThreat(fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),makeCandidate,makeReuseCandidate,makeCombinationCandidate,makeThreatCandidate),null,2));
module.exports={makeThreatCandidate,verifyThreat};
