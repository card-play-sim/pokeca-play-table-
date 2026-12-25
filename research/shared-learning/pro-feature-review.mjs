// Offline verification only. No credentials, policy installation or network calls.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {analyze,verdict} from './pro-analysis.mjs';
import {validate} from './validate-summary.mjs';
import {compat,trainingIds,hash} from './pro-match.mjs';
import {assess} from './pro-evidence.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';

const path='research/shared-learning/pro-review/feature-trial/';
const read=name=>readFileSync(path+name,'utf8').trim();
const lines=name=>read(name+'.jsonl').split('\n').map(JSON.parse);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const previous=lines('../continuations'),training=lines('training');
assert([...previous,...training].every(validate));
const {candidate,audit}=analyze(training,compat,compat.basePolicy);
assert(validProModel(candidate,compat));
assert.deepEqual(candidate,JSON.parse(read('candidate.json')));
const buckets={same:0,multiple:0,protected:0,unsupported:0,single:0};
const isProtected=d=>d.ownPrizes<=2||d.opponentPrizes<=2||d.legalTypes.includes('attack_turn');
const notPrep=t=>['end_turn','retreat','attack_turn'].includes(t);
const replay={matched:0,distinct:0,unmatchedProtected:0};
for(const row of previous){
 const fresh=training.find(x=>x.matchId===row.matchId);
 for(const [index,d] of row.decisions.entries()){
  const c=d.comparison;
  if(!c?.paths)continue;
  for(const [i,alt] of c.alternatives.entries()){
   if(verdict(c.paths[0],c.paths[i+1])!==-1)continue;
   const [type,unique]=alt;
   const bucket=type===d.chosenType?'same':!unique?'multiple':isProtected(d)?'protected':
    notPrep(type)||notPrep(d.chosenType)||d.chosenType==='use_ability'?'unsupported':'single';
   buckets[bucket]++;
   // Legacy summaries cannot prove identity of individual cards. Compare
   // the decision, public state, immediate scores and both continuations.
   const f=fresh.decisions[index],n=f?.comparison;
   const fields=['turn','chosenType','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes'];
   if(n?.profiles&&fields.every(k=>same(d[k],f[k]))&&same(n.chosen,c.chosen)&&same(n.alternatives[i],alt)&&
      same(n.paths[0],c.paths[0])&&same(n.paths[i+1],c.paths[i+1])){
    replay.matched++;
    if(!same(n.profiles[0],n.profiles[i+1]))replay.distinct++;
   }else{
    assert(isProtected(d));
    replay.unmatchedProtected++;
   }
  }
 }
}
const report={buckets,replay,training:{games:audit.pro,better:audit.betterAlternatives,contrasts:audit.contrasts,
 repeated:audit.repeated,features:candidate.rules.length,version:hash(JSON.stringify(candidate))}};
if(!process.argv.includes('--training-only')){
 const flag=process.argv.indexOf('--games');
 const games=name=>flag<0?lines(name):readFileSync(process.argv[flag+1]+'/'+name+'.jsonl','utf8').trim().split('\n').map(JSON.parse);
 const rows=[...games('standard'),...games('pro')];
 const decision=assess(rows,trainingIds,1262500);
 assert(!decision.failures.some(x=>/incomplete|unpaired|invalid|different decks/.test(x)));
 report.games=rows.length;
 report.changedGames=rows.filter(r=>r.changes>0).length;
 report.byMatchup={};
 for(const mirror of [false,true]){
  const subset=rows.filter(r=>r.mode==='pro'&&(r.decks[0]===r.decks[1])===mirror);
  report.byMatchup[mirror?'mirror':'different']={
   games:subset.length,wins:subset.filter(r=>r.result==='W').length,
   losses:subset.filter(r=>r.result==='L').length,
   changes:subset.reduce((sum,r)=>sum+r.changes,0)
  };
 }
 report.decision=decision;
 report.activated=false;
}
console.log(JSON.stringify(report,null,2));
