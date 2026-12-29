import {validate} from './validate-summary.mjs';
import {schema2Human} from './human-public-analysis.mjs';
import {proBoard,validProModel} from '../../ui/learning-policy-runtime.mjs';

// Aggregate per match. Human intent is a hypothesis, never a legal menu.
const purpose=t=>({bench_basic:'develop_board',evolve:'advance_line',attach_energy:'fund_action',attack_turn:'attack',
 retreat:'switch',use_ability:'ability',play_supporter:'support',play_item:'item',play_stadium:'stadium',attach_tool:'tool'}[t]||'unknown');
const bump=(m,k)=>m[k]=(m[k]||0)+1;
// Absolute score is not an adoption decision. Neither a prize deficit nor
// greater exposure to a reply can be offset by extra setup points.
export function quality([ready,margin,risk,spent,next]){
 return 2*ready+12*margin-6*risk-spent+3*next;
}
// A vote needs two genuinely distinct continuations. A match result
// labels the audit only, never the direction of the preference.
export function lineScore([ready,margin,danger,resources,damage,end]){
 if(end)return end===2?0:end*1000;
 return 2*ready+12*margin-8*danger+resources+damage;
}
export function verdict(chosen,other){
 if(!chosen||!other)return 0;
 const different=pair=>JSON.stringify(pair[0])!==JSON.stringify(pair[1]);
 if(!different(chosen)&&!different(other))return 0;
 const better=(x,y)=>x.every((v,i)=>lineScore(v)-lineScore(y[i])>=3&&
   (v[5]===1||v[5]!==-1&&v[1]>=y[i][1]&&v[2]<=y[i][2]));
 return better(chosen,other)?1:better(other,chosen)?-1:0;
}
// Contrast preferred and rejected features in the same public context.
// Count each match once per contrast; an inverse observation vetoes it.
function contrast(votes,source,target,id){
 if(!source[0]||!target[0]||source[0]===4||target[0]===10||
    source[0]===9&&source[3]||target[0]===9&&target[3])return;
 for(let axis=0;axis<8;axis++){
  const from=source[axis],to=target[axis];
  if(from===to||([0,2].includes(axis)&&[from,to].some(v=>v===9||v===10)))continue;
  for(let context=8;context<=11;context++){
   const rule={axis,from,to,context,when:source[context]};
   const key=JSON.stringify(rule);
   if(!votes.has(key))votes.set(key,{rule,matches:new Set()});
   votes.get(key).matches.add(id);
  }
 }
}
function preferences(votes){
 const result=[];
 for(const {rule,matches} of votes.values()){
  if(matches.size<2||votes.has(JSON.stringify({...rule,from:rule.to,to:rule.from})))continue;
  result.push({...rule,weight:Math.min(48,matches.size)});
 }
 return result.sort((a,b)=>b.weight-a.weight||a.axis-b.axis||JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function analyze(rows,compat,activeVersion,previous=null){
 const votesByFeature=new Map();
 const seen=new Set(),pairs=new Map(),human=new Map();
 const breakdown=new Map();
 function record(source,action,goal,basis,won,id,prizes,available){
  const key=JSON.stringify([source,action,goal,basis]);
  const x=breakdown.get(key)||{source,action,goal,basis,occurrences:0,prizes:0,alternatives:source==='pro'?{}:null,outcomes:new Map()};
  x.occurrences++;x.prizes+=prizes;
  for(const type of available)if(type!==action)bump(x.alternatives,type);
  x.outcomes.set(id,x.outcomes.has(id)&&x.outcomes.get(id)!==won?null:won);
  breakdown.set(key,x);
 }
 const audit={judgments:{win:{good:0,bad:0,unclear:0},loss:{good:0,bad:0,unclear:0}},compared:0,betterAlternatives:0,qualityDelta:0,pro:0,human:0,ignored:0,reported:{},inferred:{},immediatePrizeGains:0,legalAlternatives:0,humanResults:{prizes:0,benchGrowth:0,energyGrowth:0,damageIncrease:0},humanMenus:'unobserved',humanPublic:{matches:0,actions:0,held:0,byAction:{},missing:{},observations:[]},historical:0};
 const model={schema:4,regulation:compat.regulation,engineVersion:compat.engineVersion,basePolicy:compat.basePolicy,approved:false,rules:[]};
 for(const row of rows){
  let p=row.payload??row;
  try{if(typeof p==='string')p=JSON.parse(p);if(!validate(p)||p.regulation!==compat.regulation||seen.has(p.matchId)||!['win','loss'].includes(p.ending))throw Error();}
  catch{audit.ignored++;continue;}
  if(p.schema===3){
   seen.add(p.matchId);audit.human++;
   for(const d of p.decisions){
    const i=d.actor==='host'?0:1;
    const t=['attack','effect_attack'].includes(d.chosenType)?'attack_turn':d.chosenType;
    bump(audit.inferred,purpose(t));
    const before=d.before[i],after=d.after[i],field=side=>side.slice(1).filter(Boolean);
    const energy=side=>field(side).reduce((n,c)=>n+c.length-3,0);
    const damage=side=>field(side).reduce((n,c)=>n+c[1],0);
    record('human',t,purpose(t),'inferred',d.actor===p.winner,p.matchId,Math.max(0,before[0]-after[0]),[]);
    audit.humanResults.prizes+=Math.max(0,before[0]-after[0]);
    audit.humanResults.benchGrowth+=Math.max(0,after.length-before.length);
    audit.humanResults.energyGrowth+=Math.max(0,energy(after)-energy(before));
    audit.humanResults.damageIncrease+=Math.max(0,damage(d.after[1-i])-damage(d.before[1-i]));
    const k=JSON.stringify({...proBoard(d.before[i][0],d.before[1-i][0],d.before[i].length-2),to:t});
    const stat=human.get(k)||new Map(),win=d.actor===p.winner;
    stat.set(p.matchId,stat.has(p.matchId)&&stat.get(p.matchId)!==win?null:win);
    human.set(k,stat);
   }
   continue;
  }
  if(p.schema===2&&p.humanPublic){
   const h=audit.humanPublic;h.matches++;
   for(const item of schema2Human(p)){
    h.actions++;h.held++;bump(h.byAction,item.facts.action);
    for(const reason of item.missing)bump(h.missing,reason);
    // Bound report size; every observation still contributes to counts.
    if(h.observations.length<300)h.observations.push(item);
    record('human',item.facts.action,item.hypothesis.goal,'inferred',p.ending==='loss',p.matchId,0,[]);
   }
  }
  if(p.schema!==2||p.engineVersion!==compat.engineVersion||p.aiVersion!==activeVersion){seen.add(p.matchId);audit.historical++;continue;}
  seen.add(p.matchId);audit.pro++;
  for(const d of p.decisions){
   const known=d.reasonCode!=='unknown';
   record('pro',d.chosenType,known?d.reasonCode:purpose(d.chosenType),known?'reported':'inferred',p.ending==='win',p.matchId,
    Math.max(0,d.ownPrizes-d.nextOwnPrizes),d.legalTypes);
   if(d.reasonCode==='unknown')bump(audit.inferred,purpose(d.chosenType));else bump(audit.reported,d.reasonCode);
   audit.immediatePrizeGains+=Math.max(0,d.ownPrizes-d.nextOwnPrizes);
   audit.legalAlternatives+=d.legalTypes.length-1;
   const judgments=audit.judgments[p.ending];
   const paths=d.comparison?.paths;
   if(!paths){judgments.unclear++;continue;}
   const decisions=paths.slice(1).map(pair=>verdict(paths[0],pair));
   // Ties with equivalent moves must not erase a verified advantage.
   // Missing branches, mixed losses or worse risk still block a positive label.
   const bad=decisions.includes(-1),good=decisions.includes(1)&&paths.slice(1).every(pair=>
    pair&&pair.every((v,j)=>lineScore(paths[0][j])>=lineScore(v)&&
     (paths[0][j][5]===1||paths[0][j][1]>=v[1]&&paths[0][j][2]<=v[2])));
   judgments[bad?'bad':good?'good':'unclear']++;
   for(const [i,[alt,unique]] of d.comparison.alternatives.entries()){
    if(!paths[i+1])continue;
    audit.compared++;
    audit.qualityDelta+=paths[i+1].reduce((sum,line,j)=>sum+lineScore(line)-lineScore(paths[0][j]),0)/2;
    const direction=decisions[i];
    if(direction<0)audit.betterAlternatives++;
    if(!direction||d.ownPrizes<=2||d.opponentPrizes<=2||d.legalTypes.includes('attack_turn'))continue;
    const preferred=direction===1;
    if(preferred&&!good)continue;
    const profiles=d.comparison.profiles;
    if(profiles){
     const [x,y]=[profiles[0],profiles[i+1]];
     if(!['complete_attack','enable_retreat','activate_ability','teacher_choice','avoid_next_loss','close_win'].includes(d.reasonCode))
      contrast(votesByFeature,preferred?y:x,preferred?x:y,p.matchId);
     continue;
    }
    if(!unique)continue;
    const board=proBoard(d.ownPrizes,d.opponentPrizes,d.ownBench);
    const from=preferred?alt:d.chosenType,to=preferred?d.chosenType:alt;
    const rule={...board,from,to};
    if(from==='use_ability'||!validProModel({...model,rules:[rule]},compat))continue;
    const key=JSON.stringify(rule),s=pairs.get(key)||{rule,wins:new Set(),losses:new Set()};
    (p.ending==='win'?s.wins:s.losses).add(p.matchId);pairs.set(key,s);
   }
  }
 }
 const ranked=[];
 for(const {rule,wins,losses} of pairs.values()){
  const {race,space,from,to}=rule;
  const reverse=pairs.get(JSON.stringify({race,space,from:to,to:from}));
  const votes=[...(human.get(JSON.stringify({race,space,to}))||new Map()).values()].filter(v=>v!==null);
  const support=votes.length>=3&&votes.filter(Boolean).length>votes.length/2;
  // An observed alternative is a reason to experiment, never to adopt.
  const score=losses.size+wins.size+(support?1:0)-(reverse?.wins.size||0)-(reverse?.losses.size||0);
  if(score>0&&!reverse&&new Set([...wins,...losses]).size>=2)ranked.push({rule,score,losses:losses.size,wins:wins.size,humanSupport:support});
 }
 ranked.sort((a,b)=>b.score-a.score||JSON.stringify(a.rule).localeCompare(JSON.stringify(b.rule)));
 const key=r=>[r.race,r.space,r.from].join('/');
 const old=previous?.rules||[];
 for(const {rule} of ranked){
  if(model.rules.length>=4)break;
  if(model.rules.some(r=>key(r)===key(rule))||old.some(r=>key(r)===key(rule)&&r.to===rule.to))continue;
  model.rules.push(rule);
 }
 const learned=preferences(votesByFeature);
 audit.contrasts=votesByFeature.size;
 audit.repeated=learned.length;
 const featureRules=learned.slice(0,16);
 let candidate=null;
 if(audit.pro>=3&&featureRules.length){
  if(previous?.schema!==5||JSON.stringify(previous.rules)!==JSON.stringify(featureRules))
   candidate={...model,schema:5,rules:featureRules};
 }else if(audit.pro>=3&&previous?.schema!==5&&model.rules.length){
  candidate={...model,rules:[...model.rules,...old.filter(r=>!model.rules.some(x=>key(x)===key(r)))].slice(0,16)};
 }
 audit.byPurpose=[...breakdown.values()].map(({outcomes,...entry})=>{
  const votes=[...outcomes.values()];
  return {...entry,winningMatches:votes.filter(x=>x===true).length,losingMatches:votes.filter(x=>x===false).length,
   bothSeats:votes.filter(x=>x===null).length};
 });
 return {audit,ranked:ranked.slice(0,16),candidate};
}
