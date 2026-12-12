'use strict';
// Mocked control-flow tests, not actual battles.
function run(source){
const results=[],normal={type:'end_turn'},action={type:'bench_basic',cardIndex:0};
const own={id:'ai',active:{hp:100},bench:[],hand:[],discard:[],deck:[],prizeCards:[],prizes:6};
const g={referenceEffectValidation:true,turnPlayer:'ai',turnNumber:1,players:[own,{...own,id:'you'}]};
const input={observation:g,legalActions:[normal,action]};
const rt={previewAIOptions:()=>({moves:[],next:[]}),previewAITransition:()=>({...g,value:1}),previewAIAttack:()=>({exact:true,damage:0})};
const mod={exports:{}};
new Function('require','module','normal',source+'\nstrategyFor=()=>({});preparationRank=()=>1;repeatedEnergyMoveGain=()=>null;chooseStrategicCandidate=()=>normal;conserveSearchBench=x=>x;avoidLastPokemonSelfKO=x=>x;chooseFreeDrawBeforeSpend=(i,n)=>n;')(()=>rt,mod,normal);
const tree=mod.exports.chooseTreeCandidate,teacher=mod.exports.chooseTeacherProCandidate;
const go=(i=input,r=rt,o={})=>{let d;const selected=tree(i,normal,r,{evaluate:s=>s.value||0,onDiagnostic:x=>d=x,...o});return {d,selected};};
const check=(name,fn)=>{try{results.push({name,pass:!!fn()});}catch(e){results.push({name,pass:false,error:String(e.message)});}};
check('improvement',()=>{const {d,selected}=go();return selected===action&&d.improvements===1&&d.accepted===1&&d.maxDepth===1;});
check('rejected transition',()=>{const {d,selected}=go(input,{...rt,previewAITransition:()=>null});return selected===normal&&d.rejected===1&&d.reason==='no_valid_transition';});
check('below threshold',()=>{const {d,selected}=go(input,{...rt,previewAITransition:()=>({...g,value:0})});return selected===normal&&d.accepted===1&&d.reason==='below_threshold';});
check('expiry',()=>{const {d,selected}=go(input,rt,{expired:()=>true});return selected===normal&&d.attempted===0&&d.reason==='expired_before_expansion';});
check('privacy gate',()=>go({...input,observation:{...g,referenceRngState:7}}).d.reason==='ineligible');
check('no candidates',()=>go({...input,legalActions:[normal]}).d.reason==='no_candidates');
check('callback exception',()=>tree(input,normal,rt,{evaluate:s=>s.value||0,onDiagnostic:()=>{throw Error('mock');}})===action);
check('no callback parity',()=>tree(input,normal,rt,{evaluate:s=>s.value||0})===go().selected);
check('baseline expiry',()=>{let d=[];const selected=teacher(input,{expired:()=>true,evaluate:()=>0,onProgress:()=>{},onDiagnostic:x=>d.push(x)});return selected===normal&&d.length===1&&d[0].reason==='expired_before_tree';});
check('phase sequence',()=>{let d=[];const selected=teacher(input,{expired:()=>false,evaluate:s=>s.value||0,onProgress:()=>{},onDiagnostic:x=>d.push(x)});return selected===action&&d.map(x=>x.phase).join(',')==='baseline,information,tree';});
check('scalar receipts',()=>Object.values(go().d).every(x=>x===null||['number','boolean','string'].includes(typeof x)));
return results;
}
if(typeof __output==='function')__output(run(__source));else{const fs=require('node:fs'),path=require('node:path');const r=run(fs.readFileSync(path.join(__dirname,'../engine/pokeca_ai_strategy.cjs'),'utf8'));console.log(JSON.stringify(r,null,2));if(r.some(x=>!x.pass))process.exitCode=1;}
