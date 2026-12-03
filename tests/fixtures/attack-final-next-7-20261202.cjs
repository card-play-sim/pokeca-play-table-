'use strict';
// Existing legal fixtures only. Run against a normally generated engine bundle
// after the next 7 prints have passed provenance compilation. Does not dispatch CI.
// The other 13 previously handed-off prints are intentionally not re-run here.
const groups=[
 {fixture:'./attack-final-20261202.cjs',ids:['50705','50102'],expected:{'50705':1,'50102':1}},
 {fixture:'./attack-final-copy-20261202.cjs',ids:['47472','47522','49276'],expected:{'47472':2,'47522':2,'49276':2}},
 {fixture:'./attack-final-coin-selection-20261202.cjs',ids:['50682'],expected:{'50682':2}},
 {fixture:'./attack-final-50914-20261202.cjs',ids:['50914'],expected:{'50914':2}}
];
function run(E){
 const reports=[],counts=new Map();
 for(const group of groups){
  const rows=require(group.fixture)(E,...(group.fixture.includes('50914')?[]:[group.ids]));
  if(!Array.isArray(rows)||!rows.length)throw Error('MISSING_FIXTURE_REPORT:'+group.fixture);
  for(const row of rows){
   const id=row.officialCardId;
   if(!group.ids.includes(id)||row.result!=='PASS')throw Error('FAILED_OR_UNEXPECTED_FIXTURE:'+JSON.stringify(row));
   const n=Array.isArray(row.scenarios)?row.scenarios.length:1;
   counts.set(id,(counts.get(id)||0)+n);
   reports.push(row);
  }
  for(const id of group.ids)if(counts.get(id)!==group.expected[id])throw Error('WRONG_SCENARIO_COUNT:'+id+':'+counts.get(id));
 }
 if(counts.size!==7||[...counts.values()].reduce((a,b)=>a+b,0)!==12)throw Error('INCOMPLETE_NEXT_BATCH');
 return reports;
}
module.exports=run;
if(require.main===module){
 const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
 console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));
}
