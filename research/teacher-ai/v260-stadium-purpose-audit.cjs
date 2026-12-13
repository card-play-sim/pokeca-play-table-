'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {stadiumSearchOptions,chooseUsefulStadiumBeforeEnd}=require('./v260-stadium-purpose.cjs');
const end={type:'end_turn'},stadium={id:'s',kind:'stadium',plan:{mechanic:'STADIUM_ACTIVE',mode:'marnieSearch'}};
const p={id:'you',active:{id:'a',name:'basic'},bench:[],hand:[],prizes:6},o={id:'ai',active:{id:'b'},bench:[],hand:[],prizes:6};
const g={referenceEffectValidation:true,status:'active',turnPlayer:'you',turnNumber:11,stadium,players:[p,o]};
const rt={record:c=>c?{mainPlan:c.plan}:null};
const useful={type:'use_stadium',sourceInstanceId:'s',selections:{cards:['authorized-selection']}},empty={...useful,selections:{cards:[]}};
const make=(observation=g,legalActions=[end,useful])=>({observation,legalActions});
let fixtureChecks=0;
const check=(name,v)=>{assert(v,name);fixtureChecks++;};
check('nonempty legal search preferred before end',chooseUsefulStadiumBeforeEnd(make(),end,rt)===useful);
check('empty search ignored',chooseUsefulStadiumBeforeEnd(make(g,[end,empty]),end,rt)===end);
check('wrong stadium instance ignored',stadiumSearchOptions(make(g,[{...useful,sourceInstanceId:'wrong'}]),rt).length===0);
check('attack preserved',chooseUsefulStadiumBeforeEnd(make(g,[end,useful,{type:'attack_turn'}]),end,rt)===end);
check('deadline',chooseUsefulStadiumBeforeEnd(make(),end,rt,{expired:()=>true})===end);
check('last prize guard',chooseUsefulStadiumBeforeEnd(make({...g,players:[{...p,prizes:1},o]}),end,rt)===end);
check('hidden data rejection',chooseUsefulStadiumBeforeEnd(make({...g,players:[p,{...o,hand:[{id:'private'}]}]}),end,rt)===end);
check('end-turn stadium excluded',chooseUsefulStadiumBeforeEnd(make({...g,stadium:{...stadium,plan:{...stadium.plan,endTurn:true}}}),end,rt)===end);
const tree={...g,stadium:{...stadium,plan:{...stadium.plan,mode:'greatTree'}}};
const treeUse={type:'use_stadium',sourceInstanceId:'s',selections:{treeTarget:['a'],treeFirst0:['legal-first'],treeSecond0_0:['legal-second']}};
check('two authorized evolution selections',stadiumSearchOptions(make(tree,[end,treeUse]),rt)[0]?.units===2);
check('no valid target',stadiumSearchOptions(make(tree,[end,{...treeUse,selections:{...treeUse.selections,treeTarget:['other']}}]),rt).length===0);
check('no selected evolution',stadiumSearchOptions(make(tree,[end,{...treeUse,selections:{treeTarget:['a']}}]),rt).length===0);
check('opponent placement does not block',chooseUsefulStadiumBeforeEnd(make({...g,stadium:{...stadium,owner:'ai'}}),end,rt)===useful);
const src=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helper=fs.readFileSync('research/teacher-ai/v260-stadium-purpose.cjs','utf8').replace('module.exports={stadiumSearchOptions,chooseUsefulStadiumBeforeEnd};','');
assert.equal(src.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(src.replace(needle,'(()=>{\n'+helper+"\nconst rt=require('./pokeca_reference_effect_runtime');globalThis.__stadium=(input,normal)=>({options:stadiumSearchOptions(input,rt),chosen:chooseUsefulStadiumBeforeEnd(input,normal,rt)});\n})();\n"+needle),ctx);
let all=0,eligible=0,checks=0,legalStadiumPositions=0,legalStadiumActions=0,usefulPositions=0,changed=0;
const types={},examples=[],json=JSON.stringify;
for(const dir of ['reports/v260-human-strategy-20261213/pre-attack-ten-archive','reports/v260-human-strategy-20261213/prize-plan-ten-archive']){
 for(const f of fs.readdirSync(dir).filter(n=>/^v260-(pre-attack|prize-plan)-paired-\d+\.json\.br$/.test(n))){
  const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
  for(const row of r.rows){
   all++;const g=row.observation;
   if(g.turnPlayer!==row.actor||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active))continue;
   eligible++;const input={observation:g,legalActions:row.legalActions},normal=row.legalActions.find(a=>json(a)===json(row.chosen));assert(normal);
   const before=json(input),v=ctx.__stadium(input,normal);
   assert.equal(json(input),before);checks++;
   assert(row.legalActions.some(a=>json(a)===json(v.chosen)));checks++;
   const stadiumActions=row.legalActions.filter(a=>a.type==='use_stadium');
   if(stadiumActions.length){legalStadiumPositions++;legalStadiumActions+=stadiumActions.length;const name=g.stadium?.name??'unknown';types[name]=(types[name]||0)+1;}
   assert(v.options.every(x=>stadiumActions.some(a=>json(a)===json(x.action))));checks++;
   if(v.options.length)usefulPositions++;
   if(v.chosen!==normal){changed++;assert.equal(normal.type,'end_turn');assert(!row.legalActions.some(a=>a.type==='attack_turn'));examples.push({archive:path.basename(dir),match:r.spec.index,turn:row.turn,step:row.step,stadium:g.stadium.name,mode:v.options[0].mode,units:v.options[0].units});}
  }
 }
}
assert.equal(all,1511);
const report={scope:'controlled descriptor fixtures and archived canonical menus; no new canonical stadium dispatch, no win-rate claim; selection metadata only',fixtureChecks,all,eligible,checks,legalStadiumPositions,legalStadiumActions,types,usefulPositions,changed,examples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-stadium-purpose-audit.json',json(report,null,2));console.log(json(report));
