'use strict';
// Offline acceptance gate, not a runtime policy. The receipt producer must
// supply a verified semantic context; never infer missing facts from names.
// Each context is separate; votes are capped at one per seed. Intermediate
// labels alone cannot approve an action-priority rule.
const assert=require('node:assert/strict');
const contextFields=['phase','goal','route','retaliation','certainty'];
const types=['retreat','attack_turn','attach_energy','evolve','bench_basic','play_item','play_supporter','use_ability','end_turn'];
function contextKey(context){
 if(!context||context.verified!==true||!contextFields.every(k=>typeof context[k]==='string'&&context[k].length>0&&context[k]!=='unknown'))return null;
 return JSON.stringify(contextFields.map(k=>context[k]));
}
function safety(row){
 return row?.verified===true&&typeof row.immediateLoss==='boolean'&&typeof row.missedExactWin==='boolean'&&
  Number.isInteger(row.concededPrizes)&&row.concededPrizes>=0&&row.concededPrizes<=6;
}
function compareTerminal(row,better,worse){
 // Safety contradictions are vetoes, including intermediate records. A
 // terminal improvement must be directly supported by both completed games.
 if(!safety(better.safety)||!safety(worse.safety))return 'unknown';
 if(better.safety.immediateLoss&&!worse.safety.immediateLoss||
    better.safety.missedExactWin&&!worse.safety.missedExactWin||
    better.safety.concededPrizes>worse.safety.concededPrizes)return 'harm';
 if(row.label?.source!=='terminal')return 'intermediate';
 if(better.completed!==true||worse.completed!==true||![0,0.5,1].includes(better.outcome)||![0,0.5,1].includes(worse.outcome))return 'unknown';
 return better.outcome>worse.outcome?'support':better.outcome<worse.outcome?'harm':'unknown';
}
function fitContextGate(receipt){
 assert.equal(receipt.trainingSource,'development only');
 const groups=new Map(),counts={rows:0,unknownContext:0,invalid:0,intermediate:0,unknownSafetyOrOutcome:0,harm:0,support:0};
 for(const row of receipt.pairs){
  counts.rows++;
  const key=contextKey(row.context);
  if(!key){counts.unknownContext++;continue;}
  if(!Number.isInteger(row.seed)||![1,-1].includes(row.label?.target)||!types.includes(row.original?.action?.type)||!types.includes(row.alternate?.action?.type)||row.original.action.type===row.alternate.action.type){counts.invalid++;continue;}
  const preferred=row.label.target>0?row.alternate:row.original,avoided=row.label.target>0?row.original:row.alternate;
  const pair=[preferred.action.type,avoided.action.type].sort();
  const groupKey=JSON.stringify([key,pair]);
  const group=groups.get(groupKey)||{context:row.context,pair,seeds:new Map(),veto:new Set()};
  groups.set(groupKey,group);
  const direction=preferred.action.type===pair[0]?1:-1;
  const status=compareTerminal(row,preferred,avoided);
  if(status==='unknown'){counts.unknownSafetyOrOutcome++;continue;}
  if(status==='intermediate'){counts.intermediate++;continue;}
  if(status==='harm'){counts.harm++;group.veto.add(direction);continue;}
  counts.support++;
  const old=group.seeds.get(row.seed);
  group.seeds.set(row.seed,old===undefined?direction:old===direction?old:0);
 }
 const rules=[],rejected=[];
 for(const group of groups.values()){
  const votes=[...group.seeds.values()];
  const plus=votes.filter(x=>x===1).length,minus=votes.filter(x=>x===-1).length,conflicting=votes.filter(x=>x===0).length;
  for(const direction of [1,-1]){
   const n=direction===1?plus:minus,against=direction===1?minus:plus;
   if(!n&&!group.veto.has(direction))continue;
   const evidence={context:group.context,preferredType:group.pair[direction===1?0:1],avoidedType:group.pair[direction===1?1:0],supportingSeeds:n,opposingSeeds:against,conflictingSeeds:conflicting};
   // Conservative prototype threshold, not calibrated for adoption.
   if(n>=3&&!against&&!conflicting&&!group.veto.has(direction))rules.push({...evidence,adoptionApproved:false});
   else rejected.push({...evidence,safetyVeto:group.veto.has(direction)});
  }
 }
 return {schema:'command10-context-gate-prototype-v1',counts,rules,rejected,adoptionApproved:false};
}
module.exports={fitContextGate};
