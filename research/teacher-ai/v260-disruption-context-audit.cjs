'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {describeDisruption}=require('./v260-disruption-context.cjs');
// Controlled descriptor fixtures: these assert interpretation of supplied
// states/menus, NOT official card legality. Canonical A-J cases follow.
const C=(id,types,abilities=[],attacks=[],mainPlan=null)=>({id,name:id,kind:'pokemon',hp:120,damage:0,energyCards:[],record:{facts:{types,stage:0},abilities,attacks,mainPlan}});
const ability={name:'draw',effectId:'draw',plan:{commands:['DRAW'],mechanic:'ABILITY_DRAW_CARDS'}};
const attack={name:'switch attack',cost:['超','無色'],damage:'0',plan:{mechanic:'SWITCH_SELF_ATTACK',commands:['SWITCH']}};
const a=C('a',['無色'],[ability],[attack]),b=C('b',['超']),enemy=C('enemy',['悪']);
const stadium=C('stadium',[],[],[],{mechanic:'WATCHTOWER'});
const item=C('item',[],[],[],{mechanic:'SWITCH',commands:['SWITCH']});item.cardType='ITEM';item.kind='trainer';
const g={referenceEffectValidation:true,status:'active',turnNumber:13,turnPlayer:'you',stadium,players:[{id:'you',active:a,bench:[b],hand:[item],deck:[],prizeCards:[]},{id:'ai',active:enemy,bench:[],hand:[],deck:[],prizeCards:[]}],testStatuses:[{id:'reference-item-lock-you',playerId:'you'},{id:'reference-a-retreat-lock',targetInstanceId:'a',playerId:'you'}]};
const rt={record:c=>c?.record,energyUnits:c=>c.energyCards||[],statuses:s=>s.testStatuses,hasSpecialCondition:()=>false};
let fixtureChecks=0;
const check=(v,message)=>{assert(v,message);fixtureChecks++;};
const at={type:'attack_turn',attackIndex:0},sw={type:'play_item',cardId:'item'},st={type:'play_stadium',cardId:'replacement'};
let d=describeDisruption({observation:g,legalActions:[{type:'end_turn'},st]},rt);
check(d.itemLock&&d.retreatLock,'explicit locks');check(d.knownBlockedInformation===1,'suppressed draw');check(d.legalEscapeCandidates.length===0,'no legal escape');check(d.switchingAttackCandidates.length===0,'unpayable attack not legal');check(d.attackNeeds[0].payment.total===2,'typed missing cost');check(d.stadiumCandidates.length===1,'stadium replacement');check(d.opponentEscape==='unknown','hidden escape unknown');
const g2=structuredClone(g);g2.testStatuses=g2.testStatuses.filter(x=>!x.id.startsWith('reference-item-lock-'));g2.players[0].active.energyCards=[['超'],['悪']];
d=describeDisruption({observation:g2,legalActions:[at,sw]},rt);
check(!d.itemLock&&d.retreatLock,'lock separation');check(d.attackNeeds[0].payment.total===0,'paid switch attack');check(d.switchingAttackCandidates.length===1,'legal switching attack');check(!d.switchingAttackCandidates[0].guaranteed,'legality not outcome proof');check(d.legalEscapeCandidates.length===1,'legal switch item');
const bad=structuredClone(g);bad.players[1].hand=[{id:'private'}];check(describeDisruption({observation:bad,legalActions:[]},rt)===null,'reject private hand');
check(describeDisruption({observation:g,legalActions:[]},rt,{expired:()=>true})===null,'deadline');
const src=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const roles=fs.readFileSync('research/teacher-ai/v260-dynamic-roles.cjs','utf8').replace('module.exports={roleInformation,rolePayment,describeRoles};','');
const helper=fs.readFileSync('research/teacher-ai/v260-disruption-context.cjs','utf8').replace("const {rolePayment}=require('./v260-dynamic-roles.cjs');",'').replace('module.exports={describeDisruption};','');
assert.equal(src.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(src.replace(needle,'(()=>{\n'+roles+'\n'+helper+"\nglobalThis.__disruption=input=>describeDisruption(input,require('./pokeca_reference_effect_runtime'));\n})();\n"+needle),ctx);
let all=0,eligible=0,checks=0,itemLocks=0,retreatLocks=0,suppressed=0,blockedInfo=0,escape=0,attackEscape=0,stadiumReplacement=0,access=0;
const examples=[],json=JSON.stringify;
for(const dir of ['reports/v260-human-strategy-20261213/pre-attack-ten-archive','reports/v260-human-strategy-20261213/prize-plan-ten-archive']){
 for(const f of fs.readdirSync(dir).filter(n=>/^v260-(pre-attack|prize-plan)-paired-\d+\.json\.br$/.test(n))){
  const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(dir,f))));
  for(const row of r.rows){
   all++;const g=row.observation,who=row.actor;
   if(g.turnPlayer!==who||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active))continue;
   const input={observation:g,legalActions:row.legalActions},before=json(input),d=ctx.__disruption(input);
   assert(d);assert.equal(json(input),before);eligible++;checks++;
   assert.equal(d.legalAttacks,row.legalActions.filter(a=>a.type==='attack_turn').length);checks++;
   const candidates=[...d.legalEscapeCandidates,...d.switchingAttackCandidates,...d.stadiumCandidates,...d.accessCandidates];
   assert(candidates.every(x=>row.legalActions.some(a=>json(a)===json(x.action))));checks++;
   assert.equal(d.opponentEscape,'unknown');checks++;
   if(d.itemLock)itemLocks++;
   if(d.retreatLock)retreatLocks++;
   if(d.suppressed.length)suppressed++;
   if(d.knownBlockedInformation)blockedInfo++;
   if(d.legalEscapeCandidates.length)escape++;
   if(d.switchingAttackCandidates.length)attackEscape++;
   if(d.stadiumCandidates.length)stadiumReplacement++;
   if(d.accessCandidates.length)access++;
   if((d.itemLock||d.retreatLock||d.knownBlockedInformation)&&examples.length<10)examples.push({archive:path.basename(dir),match:r.spec.index,step:row.step,turn:row.turn,active:g.players.find(p=>p.id===who).active.name,itemLock:d.itemLock,retreatLock:d.retreatLock,suppression:d.suppression,blockedInfo:d.knownBlockedInformation,legalAttacks:d.legalAttacks,escape:d.legalEscapeCandidates.length,attackEscape:d.switchingAttackCandidates.length});
  }
 }
}
assert.equal(all,1511);assert(eligible>0);
const report={sourceRuns:[49114941310,49117060124],scope:'descriptor fixture tests plus archived canonical legal-menu analysis; NOT second human match replay or A-J legal fixtures; no action changes',fixtureChecks,all,eligible,checks,itemLocks,retreatLocks,suppressed,blockedInfo,escape,attackEscape,stadiumReplacement,access,examples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-disruption-context-audit.json',json(report,null,2));console.log(json(report));
