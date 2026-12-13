'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),zlib=require('node:zlib');
const {chooseLockContinuity}=require('./v260-lock-continuity.cjs');
const lock={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'b',energyIds:[]};
const own={id:'you',active:{id:'a',mode:'ITEM_LOCK'},bench:[{id:'b',mode:'VANILLA_DAMAGE'}],hand:[],prizes:6},opp={id:'ai',active:{id:'e'},bench:[],hand:[],prizes:6};
const g={referenceEffectValidation:true,status:'active',turnPlayer:'you',players:[own,opp]};
const after={...g,players:[{...own,active:own.bench[0],bench:[own.active]},opp]};
const input={observation:g,legalActions:[lock,retreat,{type:'end_turn'}]};
const rt={record:c=>({attacks:[{plan:{mechanic:c.mode}}]}),previewAITerminal:()=>({outcome:null,taken:0}),previewAIAttack:()=>({exact:true,damage:10}),previewAITransition:()=>after,previewAIOptions:()=>({moves:[lock]})};
const opt={exchange:()=>10};
let fixtures=0;
function check(name,v){assert(v,name);fixtures++;}
const choose=(i=input,r=rt,o=opt)=>chooseLockContinuity(i,retreat,r,o);
check('equal damage no benefit retains lock',choose()===lock);
check('higher damage preserves switch',choose(input,{...rt,previewAIAttack:s=>({exact:true,damage:s===after?150:10})})===retreat);
check('prize benefit preserves switch',choose(input,{...rt,previewAITerminal:s=>({outcome:null,taken:s===after?2:0})})===retreat);
check('winning attack after retreat preserved',choose(input,{...rt,previewAITerminal:s=>({outcome:s===after?'win':null,taken:0})})===retreat);
check('better defense preserves switch',choose(input,rt,{exchange:s=>s===after?50:10})===retreat);
check('dangerous lock not forced',choose(input,rt,{exchange:()=>-100})===retreat);
check('unknown transition stays unchanged',choose(input,{...rt,previewAITransition:()=>null})===retreat);
check('unknown attack stays unchanged',choose(input,{...rt,previewAIAttack:()=>({exact:false,damage:10})})===retreat);
check('available development not cut short',choose({...input,legalActions:[...input.legalActions,{type:'evolve'}]})===retreat);
check('tree choice not vetoed',choose(input,rt,{...opt,reason:'teacher_tree'})===retreat);
check('final prize protected',choose({...input,observation:{...g,players:[{...own,prizes:1},opp]}})===retreat);
check('hidden hand rejected',choose({...input,observation:{...g,players:[own,{...opp,hand:[{id:'hidden'}]}]}})===retreat);
check('expired budget',choose(input,rt,{...opt,expired:()=>true})===retreat);
const src=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helper=fs.readFileSync('research/teacher-ai/v260-lock-continuity.cjs','utf8').replace('module.exports={chooseLockContinuity};','');
assert.equal(src.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(src.replace(needle,'(()=>{\n'+helper+"\nglobalThis.__lock=(input,normal,reason)=>chooseLockContinuity(input,normal,require('./pokeca_reference_effect_runtime'),{reason,exchange:publicExchange});\n})();\n"+needle),ctx);
let all=0,retreats=0,checks=0,changed=0;const examples=[],json=JSON.stringify;
for(const dir of ['reports/v260-human-strategy-20261213/pre-attack-ten-archive','reports/v260-human-strategy-20261213/prize-plan-ten-archive']){
 for(const f of fs.readdirSync(dir).filter(n=>/^v260-(pre-attack|prize-plan)-paired-\d+\.json\.br$/.test(n))){
  const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
  for(const row of r.rows){
   all++;if(row.chosen.type!=='retreat')continue;
   retreats++;const input={observation:row.observation,legalActions:row.legalActions},normal=row.legalActions.find(a=>json(a)===json(row.chosen));assert(normal);
   const before=json(input),choice=ctx.__lock(input,normal,row.reason);
   assert.equal(json(input),before);checks++;
   assert(input.legalActions.includes(choice));checks++;
   if(choice!==normal){changed++;examples.push({match:r.spec.index,step:row.step,turn:row.turn,archive:path.basename(dir),chosen:choice.type});}
  }
 }
}
assert.equal(all,1511);
const report={scope:'narrow equal-damage retreat guard; controlled decision fixtures and archived legal menus; not canonical fourth-match replay or full development strategy',fixtures,all,retreats,checks,changed,examples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-lock-continuity-audit.json',json(report,null,2));console.log(json(report));
