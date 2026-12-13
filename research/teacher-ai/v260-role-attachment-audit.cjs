'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const archive='reports/v260-human-strategy-20261213/paired-ten-archive';
const read=p=>fs.readFileSync('research/teacher-ai/'+p,'utf8');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const roles=read('v260-dynamic-roles.cjs').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const helper=read('v260-role-attachment.cjs').replace("const {describeRoles,rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={attackLines,preparationValue,chooseRoleAttachment};','');
const needle='module.exports = { chooseTeacherProCandidate,';
assert.equal(bundle.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(bundle.replace(needle,'(()=>{\n'+roles+'\n'+helper+`
globalThis.__chooseAttachment=(i,n,o)=>chooseRoleAttachment(i,n,require('./pokeca_reference_effect_runtime'),o);
globalThis.__attachmentPreview=(i,a)=>{
 const runtime=require('./pokeca_reference_effect_runtime'),g=i.observation,who=g.turnPlayer;
 const next=runtime.previewAITransition(g,who,a,{tactical:true});
 return next?preparationValue(next,who,runtime):null;
};
\n})();\n`+needle),ctx);
const files=fs.readdirSync(archive).filter(p=>/^v260-paired-\d+\.json\.br$/.test(p));
assert.equal(files.length,10);
const json=JSON.stringify;
let all=0,eligible=0,changed=0,previewChecks=0;
const rows=[];
for(const file of files){
 const receipt=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,file))));
 assert.equal(receipt.status,'finished');assert(!receipt.failure);
 for(const row of receipt.rows){
  all++;
  if(row.actor!==receipt.spec.candidateSeat||row.normal.type!=='attach_energy')continue;
  eligible++;
  const input={observation:row.observation,legalActions:row.legalActions};
  const normal=input.legalActions.find(a=>json(a)===json(row.normal));assert(normal);
  const before=json(input);
  const choice=ctx.__chooseAttachment(input,normal,{expired:()=>false});
  assert(input.legalActions.includes(choice));assert.equal(json(input),before);
  assert.equal(ctx.__chooseAttachment(input,normal,{expired:()=>true}),normal);
  if(choice!==normal){
   changed++;
   const b=ctx.__attachmentPreview(input,normal),v=ctx.__attachmentPreview(input,choice);
   assert(b&&v&&v.value>b.value+12);previewChecks++;
   rows.push({match:receipt.spec.index,step:row.step,turn:row.turn,from:normal,to:choice,before:b,after:v});
  }
 }
}
assert.equal(all,376);assert.equal(eligible,29);
const report={baseline:'741b99f1edf0b020369222fbfd9736a0a33e0d41',sourceRun:49113744452,scope:'offline counterfactual attachment choice; not replay or proof of win-rate improvement; no timing benchmark',all,eligible,changed,previewChecks,rows};
fs.mkdirSync('test-results',{recursive:true});
fs.writeFileSync('test-results/v260-role-attachment-audit.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
