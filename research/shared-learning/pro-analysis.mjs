import {validate} from './validate-summary.mjs';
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
export function analyze(rows,compat,activeVersion,previous=null){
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
 const audit={compared:0,betterAlternatives:0,qualityDelta:0,pro:0,human:0,ignored:0,reported:{},inferred:{},immediatePrizeGains:0,legalAlternatives:0,humanResults:{prizes:0,benchGrowth:0,energyGrowth:0,damageIncrease:0},humanMenus:'unobserved'};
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
  if(p.schema!==2||p.engineVersion!==compat.engineVersion||p.aiVersion!==activeVersion){audit.ignored++;continue;}
  seen.add(p.matchId);audit.pro++;
  for(const d of p.decisions){
   const known=d.reasonCode!=='unknown';
   record('pro',d.chosenType,known?d.reasonCode:purpose(d.chosenType),known?'reported':'inferred',p.ending==='win',p.matchId,
    Math.max(0,d.ownPrizes-d.nextOwnPrizes),d.legalTypes);
   if(d.reasonCode==='unknown')bump(audit.inferred,purpose(d.chosenType));else bump(audit.reported,d.reasonCode);
   audit.immediatePrizeGains+=Math.max(0,d.ownPrizes-d.nextOwnPrizes);
   audit.legalAlternatives+=d.legalTypes.length-1;
   if(!d.comparison)continue;
   const {chosen,alternatives}=d.comparison;
   for(const [alt,unique,...values] of alternatives){
    const delta=quality(values)-quality(chosen);
    audit.compared++;audit.qualityDelta+=delta;
    const improved=delta>=3&&values[1]>=chosen[1]&&values[2]<=chosen[2];
    if(improved)audit.betterAlternatives++;
    if(!unique||d.ownPrizes<=2||d.opponentPrizes<=2||d.legalTypes.includes('attack_turn'))continue;
    const win=p.ending==='win';
    if(win?!(delta<=-3&&chosen[1]>=values[1]&&chosen[2]<=values[2]):!improved)continue;
    const board=proBoard(d.ownPrizes,d.opponentPrizes,d.ownBench);
    const from=win?alt:d.chosenType,to=win?d.chosenType:alt;
    const rule={...board,from,to};
    if(from==='use_ability'||!validProModel({...model,rules:[rule]},compat))continue;
    const key=JSON.stringify(rule),s=pairs.get(key)||{rule,wins:new Set(),losses:new Set()};
    (win?s.wins:s.losses).add(p.matchId);pairs.set(key,s);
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
  if(losses.size&&score>0&&new Set([...wins,...losses]).size>=2)ranked.push({rule,score,losses:losses.size,wins:wins.size,humanSupport:support});
 }
 ranked.sort((a,b)=>b.score-a.score||JSON.stringify(a.rule).localeCompare(JSON.stringify(b.rule)));
 const key=r=>[r.race,r.space,r.from].join('/');
 const old=previous?.rules||[];
 for(const {rule} of ranked){
  if(model.rules.length>=4)break;
  if(model.rules.some(r=>key(r)===key(rule))||old.some(r=>key(r)===key(rule)&&r.to===rule.to))continue;
  model.rules.push(rule);
 }
 const candidate=audit.pro>=3&&model.rules.length?{...model,rules:[...model.rules,...old.filter(r=>!model.rules.some(x=>key(x)===key(r)))].slice(0,16)}:null;
 audit.byPurpose=[...breakdown.values()].map(({outcomes,...entry})=>{
  const votes=[...outcomes.values()];
  return {...entry,winningMatches:votes.filter(x=>x===true).length,losingMatches:votes.filter(x=>x===false).length,
   bothSeats:votes.filter(x=>x===null).length};
 });
 return {audit,ranked:ranked.slice(0,16),candidate};
}
