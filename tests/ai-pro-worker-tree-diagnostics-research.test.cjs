'use strict';
// Simulated Worker/host protocol; clock is deterministic, not actual performance.
function run(workerSource,mobileSource){
 const results=[];
 function check(name,fn){try{results.push({name,pass:!!fn()});}catch(e){results.push({name,pass:false,error:String(e.message)});}}
 const end={type:'end_turn'},attack={type:'attack_turn'};
 const view={status:'active',turnPlayer:'ai',players:[{id:'ai',hand:[],deck:[],prizeCards:[]},{id:'you',hand:[],deck:[],prizeCards:[]}]};
 const exec=(budget,opts={})=>{
  let now=0,loads=0,calls=0;const messages=[],self={postMessage:m=>messages.push(m)};
  const mock={chooseTeacherProCandidate:(input,o)=>{
   calls++;now+=opts.baselineMs??200;
   o.onProgress(end,{reason:'public_strategy'});
   o.onDiagnostic({phase:'baseline',reason:o.expired()?'expired_before_tree':'completed',strategyMs:now});
   if(o.expired())return end;
   now+=250;o.onDiagnostic({phase:'tree',reason:'completed',accepted:1});
   if(!o.expired())o.onProgress(attack,{reason:'teacher_tree'});return o.expired()?end:attack;
  }};
  new Function('self','performance','importScripts','Pokeca','evaluateTeacherBoard',workerSource)(self,{now:()=>now},()=>{loads++;now+=opts.startupMs??0;},mock,()=>({value:0}));
  const request={requestId:1,observation:opts.view??view,legalActions:[end,attack],build:'259',budgetMs:budget};
  self.onmessage({data:request});if(opts.reuse)self.onmessage({data:{...request,requestId:2}});
  return {messages,loads,calls};
 };
 check('worker ready and phase receipts',()=>exec(950).messages.filter(m=>m.diagnostic).map(m=>m.diagnostic.phase).join(',')==='worker,baseline,tree');
 check('150ms versus 950ms synthetic budget',()=>{const a=exec(150).messages,b=exec(950).messages;return a.at(-1).action===end&&b.at(-1).action===attack&&b.some(m=>m.diagnostic?.phase==='tree');});
 check('diagnostic messages cannot supply action',()=>exec(950).messages.filter(m=>m.diagnostic).every(m=>!('action'in m)&&!('done'in m)));
 check('cold startup uses budget',()=>!exec(150,{startupMs:200}).messages.some(m=>m.diagnostic));
 check('expired diagnostic suppressed',()=>!exec(150).messages.some(m=>m.diagnostic?.phase==='baseline'));
 check('reuse loads once',()=>{const a=exec(950,{reuse:true});return a.loads===1&&a.calls===2&&a.messages.some(m=>m.requestId===2);});
 check('hidden observation blocked before load',()=>{const a=exec(950,{view:{...view,referenceRngState:1}});return a.loads===0&&a.calls===0&&!!a.messages[0].error;});
 check('invalid budget rejected',()=>exec(951).messages[0].error);
 // Compile actual host section and extract its allow-list function for direct validation.
 const start=mobileSource.indexOf('    const treeDiagnostics=[];'),stop=mobileSource.indexOf('    if(performance.now()<deadline&&candidates.length>1)',start);
 const record=new Function('candidates',mobileSource.slice(start,stop)+'\nreturn {recordDiagnostic,treeDiagnostics};')([end,attack]);
 check('host drops non-whitelisted data',()=>{record.recordDiagnostic({phase:'tree',reason:'completed',accepted:2,secret:'private',bestScore:Infinity});const d=record.treeDiagnostics[0];return d.accepted===2&&!('secret'in d)&&!('bestScore'in d);});
 check('unknown phase or reason discarded',()=>{const n=record.treeDiagnostics.length;record.recordDiagnostic({phase:'private',reason:'ready'});record.recordDiagnostic({phase:'tree',reason:'secret'});return record.treeDiagnostics.length===n;});
 check('bounded diagnostics',()=>{for(let i=0;i<20;i++)record.recordDiagnostic({phase:'tree',reason:'completed'});return record.treeDiagnostics.length===8;});
 check('host syntax',()=>{new Function(mobileSource);return true;});
 return results;
}
if(typeof __output==='function')__output(run(__worker,__mobile));else{const fs=require('node:fs');const r=run(fs.readFileSync('scripts/teacher-pro-worker-template.js','utf8'),fs.readFileSync('ui/mobile.js','utf8'));console.log(JSON.stringify(r,null,2));if(r.some(x=>!x.pass))process.exitCode=1;}
