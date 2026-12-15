'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
function make(src){const box={};new Function('window','self','globalThis','performance',src)(box,box,box,{now:()=>Date.now()});return box.Pokeca}
function choose(e,g){
 const input=e.getAIPolicyOptions(g,'ai'),before=JSON.stringify(g),start=Date.now(),receipts=[];
 const a=e.chooseTeacherProCandidate(input,{expired:()=>Date.now()-start>=950,evaluate:(s,id)=>{try{return evaluateTeacherBoard(s,id).value}catch{return 0}},onProgress:(a,r)=>receipts.push({a,r})});
 assert(input.legalActions.includes(a));assert.equal(JSON.stringify(g),before);
 assert(!Object.hasOwn(input.observation,'referenceRngState'));assert(!input.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&(p.hand?.length||p.strategyDeckProfile)));
 return {a,receipts,ms:Date.now()-start};
}
const browserCases=[];
async function fixture(e,mode){
 const rec=e.getReferenceEffectCatalog({includeExtensions:true}).records;
 const suppressor=rec.find(r=>r.category==='pokemon'&&r.facts?.basic&&r.abilities?.some(a=>a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION')&&r.attacks?.every(a=>a.plan));
 assert(suppressor,'missing active ability suppressor');
 const entries=[['45770',4],['45771',3],['45772',3],['45746',2],['49412',2],['46033',1],['49463',15],['49460',15],['49465',13],[suppressor.officialCardId,2]];
 const cards=entries.map(([id,count])=>{const r=rec.find(r=>r.officialCardId===id);assert(r,id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id}});
 let n=123;let g=e.createReferenceValidationMatch({decks:[{id:'a',name:'a',cards},{id:'b',name:'b',cards}]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296},firstPlayer:'ai',firstDeck:0}).game;
 assert(g);
 const p=()=>g.players.find(x=>x.id==='ai'),q=()=>g.players.find(x=>x.id==='you');
 const ident=c=>(c?.evolutionCards?.at(-1)||c)?.validationReference?.officialCardId;
 const take=(side,id)=>{for(const zone of [side.hand,side.deck]){const i=zone.findIndex(c=>ident(c)===id);if(i>=0)return zone.splice(i,1)[0]}throw Error('missing '+id)};
 const place=(side,id)=>{if(ident(side.active)===id)return;const i=side.bench.findIndex(c=>ident(c)===id);const c=i>=0?side.bench.splice(i,1)[0]:take(side,id);if(side.active)side.bench.push(side.active);Object.assign(c,{cardId:c.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});side.active=c};
 const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v}});
 const turn=(actor,t)=>{g.turnPlayer=actor;g.turnNumber=t;g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;g.attackUsed=false;g.retreatUsed=false;const s=g.players.find(x=>x.id===actor);s.turnLimits={supporterUsed:false,abilityUses:{}};s.normalEnergyAttached=false};
 const act=(actor,predicate)=>{const a=e.getLegalActions(g,actor).actions.find(predicate);assert(a,'missing legal action '+actor);const r=port.dispatch(actor,a);assert(r.ok,JSON.stringify(r.errors));return a};
 const evolve=(actor,id,t)=>{turn(actor,t);const s=g.players.find(x=>x.id===actor),c=take(s,id);s.hand.push(c);act(actor,a=>a.type==='evolve'&&a.cardId===c.id&&a.targetInstanceId===s.active.id)};

 place(p(),'45770');place(q(),'45770');evolve('you','45771',4);evolve('you','45772',6);
 const isRecon=a=>a.type==='use_ability'&&p().bench.concat(p().active).some(c=>c.id===a.sourceInstanceId&&ident(c)==='45771');
 const menu=()=>e.getAIPolicyOptions(g,'ai').legalActions;
 const benchLine=()=>{
   let b=p().bench.find(c=>ident(c)==='45770');
   if(!b){const c=take(p(),'45770');p().hand.push(c);act('ai',a=>a.type==='bench_basic'&&a.cardId===c.id);b=p().bench.find(c=>ident(c)==='45770'&&c.enteredTurn===g.turnNumber);}
   assert(b);b.enteredTurn=0;
   const c=take(p(),'45771');p().hand.push(c);
   act('ai',a=>a.type==='evolve'&&a.cardId===c.id&&a.targetInstanceId===b.id);
 };
 if(mode==='disabled'||mode==='pass'){
   evolve('ai','45771',7);turn('ai',9);
   if(mode==='disabled')place(q(),suppressor.officialCardId);
 }else{
   evolve('ai','45771',5);evolve('ai','45772',7);
   turn('ai',9);p().hand.push(take(p(),'49463'));act('ai',a=>a.type==='attach_energy'&&a.target==='active'&&p().hand[a.cardIndex].energyType==='超');
   turn('ai',11);
   benchLine();if(mode==='double')benchLine();
   // 70-damage attack is already payable; Phantom Dive not yet ready.
   if(mode==='win'){q().active.damage=q().active.hp-1;q().deck.push(...q().bench.splice(0));}
 }
 p().deck.push(...p().hand.splice(0));
 if(mode==='lowDeck'){p().discard.push(...p().deck.splice(4));}
 if(mode==='used'){const a=menu().find(isRecon);assert(a);const result=await e.chooseAndDispatch(port,'ai',()=>a);assert(result.ok);}
 const initial=menu().filter(isRecon).length;
 if(mode==='double')assert.equal(initial,2,JSON.stringify({mode,field:p().bench.map(c=>({name:c.name,id:ident(c)})),menu:menu().map(a=>a.type)}));
 if(mode==='disabled'||mode==='used')assert.equal(initial,0,mode);
 if(!['disabled','used','double'].includes(mode))assert.equal(initial,1,JSON.stringify({mode,field:p().bench.concat(p().active).map(c=>({name:c.name,id:ident(c)})),menu:menu().map(a=>a.type)}));
 const sequence=[];let attack=false,damage=null,hiddenInvariant=null,finished=false;
 for(let i=0;i<8;i++){
   const row=choose(e,g),a=row.a,recon=isRecon(a);
   if(process.env.EARLY_BROWSER_FIXTURES){
     browserCases.push({mode,step:i,input:e.getAIPolicyOptions(g,'ai'),expected:a});
   }
   if(i===0&&['attack','double'].includes(mode)){
     const altered=JSON.parse(JSON.stringify(g));
     for(const side of altered.players){side.deck.reverse();side.prizeCards.reverse();}
     const foe=altered.players.find(x=>x.id==='you');
     if(foe.hand.length&&foe.deck.length)[foe.hand[0],foe.deck[0]]=[foe.deck[0],foe.hand[0]];
     assert.equal(JSON.stringify(e.getAIPolicyOptions(altered,'ai')),JSON.stringify(e.getAIPolicyOptions(g,'ai')));
     assert.equal(JSON.stringify(choose(e,altered).a),JSON.stringify(a));
     hiddenInvariant=true;
   }
   const handBefore=p().hand.length,prior=q().active?.id,priorDamage=q().active?.damage||0,priorHP=q().active?.hp||0;
   const result=await e.chooseAndDispatch(port,'ai',()=>a);assert(result.ok&&result.transitionAudit?.ok===true,JSON.stringify(result.errors));
   sequence.push({type:a.type,recon,source:a.sourceInstanceId,ms:row.ms,audit:true,reason:row.receipts.map(x=>x.r.reason)});
   if(recon)assert.equal(p().hand.length,handBefore+1,'RECON must add one card through canonical execution');
   if(a.type==='attack_turn'||a.type==='end_turn'){
     attack=a.type==='attack_turn';finished=true;
     if(attack)damage=q().active?.id===prior?(q().active.damage||0)-priorDamage:priorHP-priorDamage;
     break;
   }
 }
 assert(finished,'action sequence did not close');
 return {mode,initial,sequence,reconCount:sequence.filter(x=>x.recon).length,attack,damage,hiddenInvariant};
}

const helper="function chooseReconBeforeClosing(input,normal,runtime,expired){\n  const g=input.observation,actor=g?.turnPlayer;\n  if(expired()||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||\n     !['attack_turn','end_turn'].includes(normal?.type)||!input.legalActions.includes(normal)||\n     Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;\n  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);\n  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||own.hand.length>=8||!Number.isInteger(own.deckCount)||own.deckCount<5)return normal;\n  // Preserve proven wins and opaque attacks. The real draw/selection is\n  // dispatched by the canonical gateway; no hidden deck is inspected.\n  for(const action of input.legalActions.filter(a=>a.type==='attack_turn')){\n    if(expired())return normal;\n    const hit=runtime.previewAIAttack(g,actor,action,{evaluateKnockout:true,publicEnergyMove:true});\n    if(!hit.exact||hit.win)return normal;\n  }\n  return input.legalActions.find(a=>{\n    if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)return false;\n    const plan=effectPlan(own,a,runtime);\n    return plan?.mechanic==='RECON'&&plan.commands?.join(',')==='SEARCH_DECK,ADD_TO_HAND,RETURN_TO_DECK';\n  })||normal;\n}";
const git=require('node:child_process').execFileSync,base='212011e437259e4ef9f1b0e068b9091518717d26';
try{git('git',['cat-file','-e',base]);}catch{git('git',['fetch','--depth=1','origin',base],{stdio:'inherit'});}
const source=git('git',['show',base+':engine/pokeca_ai_strategy.cjs'],{encoding:'utf8'}),bundle=git('git',['show',base+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:128*1024*1024});
const anchor='  return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});';
assert.equal(source.split(anchor).length,2);
const candidateSource=source.replace(anchor,()=>`  const selected=chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});
  const recon=chooseReconBeforeClosing(input,selected,runtime,expired);
  if(recon!==selected)onProgress(recon,{reason:'free_recon_before_closing',transitions:0,depth:0});
  return recon;`).replace('function chooseTeacherProCandidate(input,',helper+'\nfunction chooseTeacherProCandidate(input,');
assert.equal(bundle.split(source).length,2);
const installed=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),generated=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(installed,candidateSource,'installed strategy differs from audited candidate');
assert.equal(generated,bundle.replace(source,()=>installed),'unexpected generated bundle differences');
const old=make(bundle),candidate=make(generated);
(async()=>{
 if(process.env.EARLY_BROWSER_FIXTURES){
   for(const mode of ['attack','double','pass','used','disabled','lowDeck','win'])await fixture(candidate,mode);
   assert.equal(browserCases.length,12);
   fs.writeFileSync(process.env.EARLY_BROWSER_FIXTURES,JSON.stringify(browserCases));
   return;
 }
 const rows=[];
 for(const mode of ['attack','double','pass','used','disabled','lowDeck','win'])rows.push({mode,baseline:await fixture(old,mode),candidate:await fixture(candidate,mode)});
 console.log(JSON.stringify(rows,null,2));
 for(const {mode,baseline:b,candidate:c} of rows){
  const expected=mode==='double'?2:['attack','pass'].includes(mode)?1:0;
  assert.equal(c.reconCount,expected,JSON.stringify(c));
  if(expected)assert(c.sequence[0].recon,JSON.stringify(c));
  assert(c.sequence.every(s=>s.audit&&s.ms<=5000)&&c.sequence.reduce((n,s)=>n+s.ms,0)<=10000);
  if(['attack','double'].includes(mode)){
    assert(c.hiddenInvariant===true&&c.attack&&c.damage>=b.damage,JSON.stringify(c));
    assert.equal(new Set(c.sequence.filter(x=>x.recon).map(x=>x.source)).size,expected);
  }
  if(mode==='win')assert(c.attack&&c.sequence[0].type==='attack_turn');
 }
 assert(rows.some(({baseline:b,candidate:c})=>c.reconCount>b.reconCount),'No actual reduction of missed RECON opportunities');
 console.log('EARLY_MXNXT_002_RESEARCH_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
