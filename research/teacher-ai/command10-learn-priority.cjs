'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');

function fitPriorityRules(receipt){
 assert.equal(receipt.trainingSource,'development only');
 const features=['counter','continuation','survival','resources','immediate'];
 const grouped=new Map();
 for(const pair of receipt.pairs){
  const {original,alternate,label,seed}=pair;
  if(!label.target||!Number.isInteger(seed))continue;
  const preferred=label.target>0?alternate:original;
  const avoided=label.target>0?original:alternate;
  if(preferred.action.type===avoided.action.type)continue;
  // A cheaper action does not count as a training success unless the other
  // branch actually left a weaker public result at the matched checkpoint.
  if(label.source==='intermediate'){
   const improved=label.target>0?(pair.revised??pair.after):pair.baseline;
   const weaker=label.target>0?pair.baseline:(pair.revised??pair.after);
   if(!improved||!weaker)continue;
   if(improved.ourRemaining>=weaker.ourRemaining&&improved.theirRemaining<=weaker.theirRemaining&&
      improved.attack<=weaker.attack&&improved.bench<=weaker.bench&&improved.hp<=weaker.hp)continue;
  }
  if(!features.every(name=>Number.isFinite(preferred.features[name])&&Number.isFinite(avoided.features[name])))continue;
  const name=JSON.stringify([preferred.action.type,avoided.action.type]);
  const row=grouped.get(name)||{preferredType:preferred.action.type,avoidedType:avoided.action.type,seeds:new Set(),wins:0,terminal:0};
  row.seeds.add(seed);
  row.wins++;
  if(label.source==='terminal')row.terminal++;
  grouped.set(name,row);
 }
 const rules=[...grouped.values()].filter(row=>{
  const reverse=grouped.get(JSON.stringify([row.avoidedType,row.preferredType]));
  return row.seeds.size>=3&&row.wins>=(reverse?.wins||0)+3;
 }).map(({seeds,...row})=>({...row,distinctDevelopmentSeeds:seeds.size}));
 return {schema:'command10-action-priority-candidate-v1',rules,consideredPairs:receipt.pairs.length,adoptionApproved:false};
}

if(require.main===module){
 const [source,output]=process.argv.slice(2);
 const result=fitPriorityRules(JSON.parse(fs.readFileSync(source)));
 fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}
module.exports={fitPriorityRules};
