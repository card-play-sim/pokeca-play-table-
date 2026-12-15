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

const git=require('node:child_process').execFileSync,base='4f0f30f513945c06c08fdec01d70f4988cd57bb2';
try{git('git',['cat-file','-e',base]);}catch{git('git',['fetch','--depth=1','origin',base],{stdio:'inherit'});}
const source=git('git',['show',base+':engine/pokeca_ai_strategy.cjs'],{encoding:'utf8'}),bundle=git('git',['show',base+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:128*1024*1024});
const helper="// Upper bound only: unknown prizes and unknown deck contents are not observable.\n// Printed starting energy counts minus known cards must never be called an exact deck count.\nfunction publicEnergyReserveUpper(own,type){\n const profile=own.strategyDeckProfile;\n if(profile?.size!==60||!Number.isInteger(profile.energy?.[type]))return null;\n const known=[...own.hand,...own.discard,...field(own).flatMap(c=>c.energyCards||[])];\n const counted=new Set(known.filter(c=>c.kind==='energy'&&c.energyType===type).map(id));\n return Math.max(0,Math.min(own.deckCount??60,profile.energy[type]-counted.size));\n}\nfunction isDeckEvolutionAcceleration(plan){\n return plan?.origin==='evolve'&&plan.mechanic==='MASS_ENERGY_ROUTE'&&plan.zone==='deck'&&\n   ['self','own'].includes(plan.target)&&!!plan.type&&!plan.anyEnergy&&!plan.topWindow&&!plan.windowCount&&!plan.heal&&\n   plan.commands?.join(',')==='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK';\n}\nfunction protectEvolutionAcceleration(input,runtime){\n const {observation:g,legalActions}=input,actor=g?.turnPlayer;\n if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||Object.hasOwn(g,'referenceRngState')||\n    g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return input;\n const own=g.players.find(p=>p.id===actor);\n if(!own||!legalActions.some(a=>a.type==='end_turn'))return input;\n const kept=legalActions.filter(a=>{\n   if(a.type!=='use_ability')return true;\n   const plan=effectPlan(own,a,runtime);\n   return !isDeckEvolutionAcceleration(plan)||publicEnergyReserveUpper(own,plan.type)!==0;\n });\n return kept.length===legalActions.length?input:{...input,legalActions:kept};\n}\nfunction chooseExpiringEvolutionAcceleration(input,normal,runtime,expired){\n const {observation:g,legalActions}=input,actor=g?.turnPlayer;\n if(expired()||!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||\n    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;\n const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);\n // Initial scope: protect established terminal safety in late positions.\n if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||own.deckCount<=0)return normal;\n const candidates=[];let window=false;\n for(const a of legalActions){\n   if(expired())return normal;\n   if(a.type!=='use_ability'||a.referenceTrainerCoinStart||Object.keys(a.selections||{}).length)continue;\n   const plan=effectPlan(own,a,runtime),holder=field(own).find(c=>id(c)===a.sourceInstanceId);\n   if(!holder||plan?.origin!=='evolve'||plan.mechanic!=='MASS_ENERGY_ROUTE'||plan.zone!=='deck'||\n      !['self','own'].includes(plan.target)||!plan.type||plan.anyEnergy||plan.topWindow||plan.windowCount||plan.heal||\n      plan.commands?.join(',')!=='SEARCH_DECK,ATTACH_ENERGY,SHUFFLE_DECK')continue;\n   window=true;\n   if(publicEnergyReserveUpper(own,plan.type)===0)continue;\n   const eligible=field(own).filter(c=>(plan.target!=='self'||c===holder)&&(!plan.team||(c.species||c.name).startsWith(plan.team+'の'))&&(!plan.holderType||c.types?.includes(plan.holderType)));\n   const value=eligible.reduce((best,c)=>{\n     const supply=runtime.energyUnits(c).filter(u=>u.includes(plan.type)).length;\n     const need=Math.max(0,...(c.attacks||[]).map(m=>Array.isArray(m.cost)?m.cost.filter(t=>t===plan.type).length-supply:0));\n     return Math.max(best,need*(c===own.active?2:1));\n   },0);\n   if(value>0)candidates.push({a,value});\n }\n if(!window)return normal;\n // Resolve public terminal outcomes, including deterministic splash damage.\n // An unresolved attack is not assumed harmless.\n let uncertain=false;\n for(const move of legalActions.filter(a=>a.type==='attack_turn')){\n   if(expired())return normal;\n   const hit=runtime.previewAIAttack(g,actor,move,{evaluateKnockout:true,publicEnergyMove:true});\n   const terminal=runtime.previewAITerminal(g,actor,move);\n   if(terminal?.outcome==='win'||hit.exact&&hit.win)return move;\n   if(!hit.exact&&!terminal)uncertain=true;\n }\n return expired()||uncertain||!candidates.length?normal:candidates.sort((a,b)=>b.value-a.value)[0].a;\n}";
const anchor="  if(expired())return normal;\n  // Evaluate free development searches before a non-winning attack or pass.";
assert.equal(source.split(anchor).length,2);assert.equal(bundle.split(source).length,2);
const patched=source.replace(anchor,()=>"  if(expired())return normal;\n  const expiring=chooseExpiringEvolutionAcceleration(input,normal,runtime,expired);\n  if(expiring!==normal){onProgress(expiring,{reason:'expiring_evolution_acceleration',transitions:0,depth:0});return expiring;}\n  // Evaluate free development searches before a non-winning attack or pass.").replace('function chooseTeacherProCandidate(input,',helper+'\nfunction chooseTeacherProCandidate(input,').replace('  input=conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime);','  input=protectEvolutionAcceleration(conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime),runtime);');
const installed=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),generated=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(installed,patched,'installed strategy differs from approved candidate');
assert.equal(generated,bundle.replace(source,()=>installed),'unexpected generated changes');
const baseline=make(bundle),candidate=make(generated);
let e=baseline;
const records=e.getReferenceEffectCatalog({includeExtensions:true}).records;
const name=(n,filter=()=>true)=>{const candidates=records.filter(r=>r.name===n&&filter(r));const r=candidates.find(r=>r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan))||candidates[0];assert(r,'missing '+n);return r;};
const grim=name('マリィのオーロンゲex',r=>r.abilities?.some(a=>a.name==='パンクアップ'));
const punk=grim.abilities.find(a=>a.name==='パンクアップ');
const morg=name('マリィのギモー'),imp=name('マリィのベロバー'),munk=name('マシマシラ',r=>r.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'));
const shay=name('シェイミ',r=>r.abilities?.some(a=>a.plan?.mechanic==='BENCH_NON_RULE_PROTECTION'));
const yvel=name('イベルタル',r=>r.attacks?.some(a=>a.name==='わしづかみ'));
const fros=name('ユキメノコ',r=>r.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS')),snor=name('ユキワラシ');
const bud=name('スボミー',r=>r.attacks?.some(a=>a.name==='むずむずかふん'));
const dark=records.find(r=>r.officialCardId==='49465'),psychic=records.find(r=>r.officialCardId==='49463');
const suppressor=records.find(r=>r.category==='pokemon'&&r.facts?.basic&&r.abilities?.some(a=>a.plan?.mechanic==='ACTIVE_OPPONENT_ABILITY_SUPPRESSION')&&r.attacks?.every(a=>a.plan));
assert(dark&&psychic&&suppressor);
const roster=[imp,morg,grim,munk,shay,yvel,fros,snor,bud,dark,psychic,suppressor];
console.log('MXO7_PRINTS',JSON.stringify(roster.map(r=>({name:r.name,id:r.officialCardId,attacks:r.attacks?.map(a=>({name:a.name,cost:a.cost,damage:a.damage,plan:a.plan?.mechanic})),abilities:r.abilities?.map(a=>({name:a.name,plan:a.plan}))}))));
const entries=[[imp,4],[morg,3],[grim,3],[munk,3],[shay,2],[yvel,2],[fros,2],[snor,2],[bud,2],[dark,12],[psychic,23],[suppressor,2]];
const cards=entries.map(([r,count])=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
const ident=c=>(c?.evolutionCards?.at(-1)||c)?.validationReference?.officialCardId;
function setup(){
 let n=123;let built=e.createReferenceValidationMatch({decks:[{id:'a',name:'a',cards},{id:'b',name:'b',cards}]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296},firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));
 let g=built.game;
 const side=id=>g.players.find(p=>p.id===id),p=()=>side('ai'),q=()=>side('you');
 const take=(p,r)=>{for(const zone of [p.hand,p.deck,p.discard,p.prizeCards]){const i=zone.findIndex(c=>ident(c)===r.officialCardId);if(i>=0)return zone.splice(i,1)[0]}throw Error('missing '+r.name)};
 const place=(p,r)=>{if(ident(p.active)===r.officialCardId)return;const i=p.bench.findIndex(c=>ident(c)===r.officialCardId);const c=i>=0?p.bench.splice(i,1)[0]:take(p,r);if(p.active)p.bench.push(p.active);Object.assign(c,{cardId:c.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});p.active=c};
 const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v}});
 const turn=(actor,t)=>{g.turnPlayer=actor;g.turnNumber=t;g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;g.attackUsed=false;g.retreatUsed=false;const s=side(actor);s.turnLimits={supporterUsed:false,abilityUses:{}};s.normalEnergyAttached=false};
 const act=(actor,predicate)=>{const a=e.getLegalActions(g,actor).actions.find(predicate);assert(a,'missing legal action '+actor);const r=port.dispatch(actor,a);assert(r.ok,JSON.stringify(r.errors));return a};
 const evolve=(r,t)=>{turn('ai',t);const c=take(p(),r);p().hand.push(c);return act('ai',a=>a.type==='evolve'&&a.cardId===c.id&&a.targetInstanceId===p().active.id)};
 return {get g(){return g},p,q,take,place,port,turn,act,evolve};
}
const browserCases=[];
async function probe(mode,count,manual){
 const x=setup(),{p,q,place,take,turn,act,evolve,port}=x;
 place(p(),imp);place(q(),mode==='suppressed'?suppressor:yvel);evolve(morg,4);
 // Keep fixture composition explicit. Move only synthetic deck resources,
 // never supply these identities to policy. All ability and attack actions
 // must be accepted by the canonical dispatch gateway.
 if(mode==='energy'||mode==='win'){
   p().hand.push(take(p(),dark));turn('ai',6);act('ai',a=>a.type==='attach_energy'&&a.target==='active'&&p().hand[a.cardIndex].energyType==='悪');
   if(mode==='win'){turn('ai',7);p().hand.push(take(p(),dark));act('ai',a=>a.type==='attach_energy'&&a.target==='active'&&p().hand[a.cardIndex].energyType==='悪');}
 }
 const old=p().deck.filter(c=>ident(c)===dark.officialCardId);
 const needed=Math.max(0,count-old.length);
 for(let i=0;i<needed;i++){const zone=[p().hand,p().discard,p().prizeCards].find(z=>z.some(c=>ident(c)===dark.officialCardId));assert(zone,'fixture dark resource missing');p().deck.push(zone.splice(zone.findIndex(c=>ident(c)===dark.officialCardId),1)[0]);}
 const actual=p().deck.filter(c=>ident(c)===dark.officialCardId);
 for(const card of actual.slice(count)){p().deck.splice(p().deck.indexOf(card),1);p().discard.push(card);}
 if(mode==='knownZero'){for(const zone of [p().hand,p().prizeCards]){for(const card of zone.filter(c=>ident(c)===dark.officialCardId)){zone.splice(zone.indexOf(card),1);p().discard.push(card);if(zone===p().prizeCards){const replacement=p().deck.find(c=>ident(c)!==dark.officialCardId);assert(replacement);p().deck.splice(p().deck.indexOf(replacement),1);zone.push(replacement);}}}}
 assert.equal(p().deck.filter(c=>ident(c)===dark.officialCardId).length,count);
 evolve(grim,8);
 if(mode==='win'){q().active.damage=q().active.hp-1;q().deck.push(...q().bench.splice(0));}
 const before=JSON.stringify(x.g),input=e.getAIPolicyOptions(x.g,'ai');
 assert(!Object.hasOwn(input.observation,'referenceRngState'));
 assert(!input.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&(p.hand?.length||p.strategyDeckProfile)));
 const isPunk=a=>a.type==='use_ability'&&a.abilityId===punk.effectId;
 const ability=input.legalActions.find(isPunk);
 const first=choose(e,x.g);
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:mode+'-'+count,step:0,input,expected:first.a});
 const altered=JSON.parse(before);for(const p of altered.players){p.deck.reverse();p.prizeCards.reverse();}const rival=altered.players.find(p=>p.id==='you');if(rival.hand.length&&rival.deck.length)[rival.hand[0],rival.deck[0]]=[rival.deck[0],rival.hand[0]];
 assert.equal(JSON.stringify(e.getAIPolicyOptions(altered,'ai')),JSON.stringify(input));assert.equal(JSON.stringify(choose(e,altered).a),JSON.stringify(first.a));
 assert.equal(JSON.stringify(x.g),before);
 const action=manual?ability:first.a;
 const startEnergy=p().active.energyCards.length;
 let execution=null;
 if(action){
  const result=await e.chooseAndDispatch(port,'ai',()=>action);
  assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
  execution={type:action.type,punk:isPunk(action),energyAdded:p().active.energyCards.length-startEnergy,
    attackMenu:e.getAIPolicyOptions(x.g,'ai').legalActions.filter(a=>a.type==='attack_turn').map(a=>a.attackIndex),
    nextPunk:e.getAIPolicyOptions(x.g,'ai').legalActions.some(isPunk)};
 }
 const follow=[];
 if(e===candidate&&mode==='normal'&&count===2){
   for(let i=0;i<12;i++){
     const next=choose(e,x.g),a=next.a;
     if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:mode+'-'+count,step:i+1,input:e.getAIPolicyOptions(x.g,'ai'),expected:a});
     const result=await e.chooseAndDispatch(port,'ai',()=>a);
     assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
     follow.push({type:a.type,ms:next.ms,attackIndex:a.attackIndex});
     if(a.type==='attack_turn'||a.type==='end_turn')break;
   }
   assert.equal(follow.at(-1)?.type,'attack_turn',JSON.stringify(follow));
 }
 return {mode,count,manual,compiled:!!punk.plan,window:p().active.referenceEvolutionWindow,ability:!!ability,first:{type:first.a.type,punk:isPunk(first.a),ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},execution,follow,status:x.g.status,winner:x.g.winner};
}
async function roles(mode){
 const x=setup(),{p,q,place,take,turn,act,evolve}=x;
 place(p(),imp);place(q(),yvel);evolve(morg,4);turn('ai',6);
 const field=()=>[p().active,...p().bench];
 for(const r of [munk,shay,yvel,snor]){
  if(field().some(c=>ident(c)===r.officialCardId))continue;
  const c=take(p(),r);p().hand.push(c);
  if(p().bench.length===5){const excess=p().bench.find(c=>![morg,imp,munk,shay,yvel,snor].some(r=>ident(c)===r.officialCardId));assert(excess,'fixture bench full');p().bench.splice(p().bench.indexOf(excess),1);p().deck.push(excess);}
  act('ai',a=>a.type==='bench_basic'&&a.cardId===c.id);
 }
 const snow=p().bench.find(c=>ident(c)===snor.officialCardId);snow.enteredTurn=0;
 const evo=take(p(),fros);p().hand.push(evo);act('ai',a=>a.type==='evolve'&&a.cardId===evo.id&&a.targetInstanceId===snow.id);
 const m=field().find(c=>ident(c)===munk.officialCardId);m.damage=10;
 p().deck.push(...p().hand.splice(0));p().hand.push(take(p(),dark));
 if(mode==='evolution')p().hand.push(take(p(),grim));
 const input=e.getAIPolicyOptions(x.g,'ai'),first=choose(e,x.g);
 const target=first.a.target==='active'?p().active:p().bench[first.a.target];
 return {mode,first:{type:first.a.type,target:target?.name,ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},attachmentTargets:input.legalActions.filter(a=>a.type==='attach_energy').map(a=>a.target==='active'?p().active.name:p().bench[a.target]?.name)};
}
(async()=>{
 if(process.env.EARLY_BROWSER_FIXTURES){
   e=candidate;
   for(const [mode,count] of [['normal',2],['normal',1],['normal',0],['knownZero',0],['suppressed',2],['win',2]])await probe(mode,count,false);
   assert.equal(browserCases.length,8);
   fs.writeFileSync(process.env.EARLY_BROWSER_FIXTURES,JSON.stringify(browserCases));
   return;
 }
 const rows=[];
 for(const [mode,count] of [['normal',2],['normal',1],['normal',0],['knownZero',0],['suppressed',2],['win',2]]){
   e=baseline;const b=await probe(mode,count,false);
   e=candidate;const c=await probe(mode,count,false);
   rows.push({mode,count,baseline:b,candidate:c});
 }
 console.log('MXO7_004_COMPARE',JSON.stringify(rows,null,2));
 for(const {mode,count,baseline:b,candidate:c} of rows){
   if(mode==='normal'&&count>0){
     assert(c.ability&&c.first.punk&&c.execution.energyAdded===count&&!c.execution.nextPunk,JSON.stringify(c));
     if(count===2)assert(c.execution.attackMenu.includes(0),'attack after acceleration must be legal');
   }
   if(['knownZero','suppressed','win'].includes(mode))assert(!c.first.punk,JSON.stringify(c));
   if(mode==='win'){assert.equal(c.first.type,'attack_turn');assert.equal(c.winner,'ai');}
   assert(c.first.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.first.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 assert(rows.some(r=>!r.baseline.first.punk&&r.candidate.first.punk&&r.count>0));
 console.log('MXO7_004_RESEARCH_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
