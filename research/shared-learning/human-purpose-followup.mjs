// Offline synthetic tournament logs only. The audit file contains exact roots:
// keep it local, never upload it to D1 or commit it to Git.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {describeExperience,experiencePair,validProModel} from '../../ui/learning-policy-runtime.mjs';
import {makePurposeModel,validateTrial} from '../../ui/human-exact-review.mjs';
const E=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const [input,output]=process.argv.slice(2);
assert(input&&output);
const rows=fs.readFileSync(input,'utf8').trim().split('\n').map(JSON.parse);
const counts={},outcomes={},reports=new Map(),details=[];
const bump=(o,k)=>o[k]=(o[k]??0)+1;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ordered=(a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b));
const add=(a,pair)=>{const key='natural-followup-'+a.seed;const v=reports.get(key)??{matchId:key,positions:[]};v.positions.push({complete:true,status:'bad',scope:'pairwise_only',purposePairs:[pair]});reports.set(key,v);};
const category=(a,profile)=>({
 attach_energy:'attack_preparation',evolve:'evolution_order',bench_basic:'board_development',
 attack_turn:profile?.move[1]==='counters'?'damage_allocation':profile?.move[1]==='disrupt'?'disruption':'attack_and_prizes',
 retreat:'position_and_reply',end_turn:'action_order'
}[a.type]??({search:'search',draw:'draw',acceleration:'attack_preparation',counters:'damage_allocation',disrupt:'disruption',switch:'position_and_reply'}[profile?.move[1]]??'effect_or_unsupported'));
let changed=0;
for(const a of rows){
 if(a.timedOut)continue;
 const q=E.getAIPolicyOptions(a.root,a.actor),base=q.legalActions.find(x=>same(x,a.before));
 if(!base){if(a.screen==='no_contextual_rule'){bump(counts,'unmapped_public_action');bump(outcomes,'unmapped_public_action');details.push({seed:a.seed,turn:a.root.turnNumber,category:'unmapped_public_action',status:'unmapped_public_action'});}continue;}
 if(!same(a.before,a.after)){
  const alt=q.legalActions.find(x=>same(x,a.after)),pair=alt&&experiencePair(q.observation,base,alt,E);
  const v=alt?await validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before:base,after:alt},{maxSteps:36}):null;
  if(v?.status==='improved'&&pair){add(a,pair);changed++;}
  continue;
 }
 if(a.screen!=='no_contextual_rule')continue;
 const profile=describeExperience(q.observation,base,E),kind=category(base,profile);
 bump(counts,kind);
 const pairable=q.legalActions.filter(x=>x!==base&&experiencePair(q.observation,base,x,E));
 const shortlist=[E.chooseStrategicCandidate(q,false),E.chooseTacticalCandidate(q),...pairable.slice().sort(ordered)];
 const alternative=shortlist.find(x=>x&&pairable.includes(x));
 const pair=alternative&&experiencePair(q.observation,base,alternative,E);
 const v=pair?await validateTrial(E,{beforeState:a.root,playerId:a.actor},{changed:true,before:base,after:alternative},{maxSteps:36}):null;
 const status=v?.status??'no_distinct_public_purpose';
 bump(outcomes,status);
 if(status==='improved')add(a,pair);
 details.push({seed:a.seed,turn:a.root.turnNumber,category:kind,selected:base.type,alternative:alternative?.type??null,legal:q.legalActions.length,status,evidence:v?.outcomes??[]});
 const report={counts,outcomes,previousImprovementReproduced:changed,details,reports:[...reports.values()]};
 fs.writeFileSync(output,JSON.stringify(report,null,2));
 console.log('AUDIT',JSON.stringify(details.at(-1)));
}
const model=makePurposeModel([...reports.values()]);
assert(!validProModel(model,{}));
fs.writeFileSync(output,JSON.stringify({counts,outcomes,previousImprovementReproduced:changed,details,reports:[...reports.values()],model},null,2));
console.log('RESULT',JSON.stringify({counts,outcomes,previousImprovementReproduced:changed,rules:model.rules.length,approved:0}));
