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
const helper="// Marginal role readiness, shared with the existing typed-attack attachment\n// comparison. Require visible counter accumulation and counter-transfer roles\n// before giving the lock attacker or counter holder a development premium.\nfunction roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired){\n if(!energy||energy.kind!=='energy'||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY'||expired())return 0;\n const abilities=c=>runtime.record(c)?.abilities||[];\n const board=field(own);\n const engine=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&x.plan.target==='bothWithAbility'));\n const transfer=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket));\n if(!engine||!transfer)return 0;\n const before=runtime.energyUnits(target);\n const after=runtime.energyUnits({...target,energyCards:[...(target.energyCards||[]),energy]});\n if(target===own.active&&hp(target)<=30&&abilities(target).some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION')){\n   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});\n   if(next&&!expired()&&runtime.previewAIOptions(next,own.id,{preparations:12,attacks:0,includeEffects:true,tactical:true}).next.some(m=>m.type==='retreat'))return 140;\n }\n if(energy.energyType==='悪'&&!before.some(u=>u.includes('悪'))&&after.some(u=>u.includes('悪'))&&\n    abilities(target).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket)){\n   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});\n   if(next&&!expired()&&runtime.publicCounterTransferReady(next,own.id,id(target))&&!runtime.publicCounterTransferReady(g,own.id,id(target)))return 100;\n }\n // A one-energy retreat lock is valuable when the public opposing active\n // has no attached energy. Do not award the bonus for redundant attachments.\n if(before.length===0&&after.length===1&&runtime.energyUnits(enemy.active).length===0&&\n    runtime.record(target)?.attacks?.some(m=>m.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&m.cost?.length===1&&after[0].includes(m.cost[0])))return 65;\n return 0;\n}\n\n// Only consider a retreat for the protection role when a public, payable\n// opposing attack can KO it after checkup, and a verified alternative\n// survives the same public direct attack options. Do not infer a hidden\n// energy attachment, or claim that this rules out gust/other replies.\nfunction protectionRetreatRisk(state,actor,runtime,expired){\n if(expired())return null;\n const end=runtime.previewAITerminal(state,actor,{type:'end_turn'},{includeReply:true});\n if(expired()||end?.outcome||!end?.reply)return null;\n const reply=end.reply,own=reply.players.find(s=>s.id===actor),foe=reply.players.find(s=>s.id!==actor);\n if(!own?.active||!foe?.active)return null;\n const moves=runtime.previewAIOptions(reply,foe.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves;\n let lethal=false;\n for(const m of moves){\n   if(expired())return null;\n   const hit=runtime.previewAIAttack(reply,foe.id,m,{evaluateKnockout:true,publicEnergyMove:true});\n   if(!hit.exact||!Number.isFinite(hit.damage))return null;\n   if(hit.damage>=hp(own.active))lethal=true;\n }\n return {lethal,remaining:hp(own.active),prizes:prizes(own.active)};\n}\nfunction chooseProtectionRetreat(input,normal,runtime,expired){\n const {observation:g,legalActions}=input,actor=g?.turnPlayer;\n if(expired()||normal?.type!=='end_turn'||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||\n    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;\n const own=g.players.find(p=>p.id===actor),foe=g.players.find(p=>p.id!==actor);\n if(!own?.active||!foe?.active||own.prizes<=2||foe.prizes<=2||!runtime.record(own.active)?.abilities?.some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION'))return normal;\n if(legalActions.some(a=>a.type==='attack_turn')||!legalActions.some(a=>a.type==='retreat'))return normal;\n const base=protectionRetreatRisk(g,actor,runtime,expired);\n if(!base?.lethal)return normal;\n let best=null;\n for(const a of legalActions.filter(a=>a.type==='retreat').slice(0,10)){\n   if(expired())return normal;\n   const next=runtime.previewAITransition(g,actor,a,{tactical:true});\n   if(!next)continue;\n   const risk=protectionRetreatRisk(next,actor,runtime,expired);\n   if(!risk||risk.lethal||risk.prizes>base.prizes)continue;\n   if(!best||risk.remaining>best.remaining)best={a,remaining:risk.remaining};\n }\n return expired()?normal:best?.a||normal;\n}\n";
const marker="function chooseMainAttackAttachment(input,normal,runtime,expired){",old="    let best=0;\n    for(const r of routes){",end="    return best;\n  }\n  const direct=input.legalActions";
for(const a of [marker,old,end])assert.equal(source.split(a).length,2);
const patched=source.replace(marker,()=>helper+marker).replace(old,()=>old).replace(end,()=>"    return Math.max(best,roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired));\n  }\n  const direct=input.legalActions").replace("  const safe=choosePublicNextTurnSafety(input,counter,runtime,expired);",()=>"  const sheltered=chooseProtectionRetreat(input,counter,runtime,expired);\n  if(sheltered!==counter)onProgress(sheltered,{reason:'protection_role_retreat',transitions:0,depth:0});\n  const safe=choosePublicNextTurnSafety(input,sheltered,runtime,expired);").replace('if(safe!==counter)onProgress(safe,','if(safe!==sheltered)onProgress(safe,');
assert.equal(bundle.split(source).length,2);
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
 if(mode!=='noEngine'){const evo=take(p(),fros);p().hand.push(evo);act('ai',a=>a.type==='evolve'&&a.cardId===evo.id&&a.targetInstanceId===snow.id);}
 const m=field().find(c=>ident(c)===munk.officialCardId);m.damage=10;
 p().deck.push(...p().hand.splice(0));p().hand.push(take(p(),dark));
 if(mode==='powered'||mode==='retreat'){
   act('ai',a=>a.type==='attach_energy'&&a.target===p().bench.indexOf(m)&&p().hand[a.cardIndex].energyType==='悪');
   turn('ai',8);p().hand.push(take(p(),dark));
 }
 if(mode==='retreat'){
   place(p(),shay);p().active.damage=p().active.hp-10;
   // The previous retreat fixture had no payable enemy attack. Establish a
   // real visible 60-damage threat that remains lethal even after 30 healing.
   place(q(),imp);
   turn('you',5);const ev=take(q(),morg);q().hand.push(ev);
   act('you',a=>a.type==='evolve'&&a.cardId===ev.id&&a.targetInstanceId===q().active.id);
   for(const n of [5,7]){turn('you',n);q().hand.push(take(q(),dark));act('you',a=>a.type==='attach_energy'&&a.target==='active'&&q().hand[a.cardIndex].energyType==='悪');}
   turn('ai',8);
 }
 if(mode==='win'){
   // Give active Morgrem its attack energy in two separate synthetic turns.
   act('ai',a=>a.type==='attach_energy'&&a.target==='active');
   turn('ai',8);p().hand.push(take(p(),dark));act('ai',a=>a.type==='attach_energy'&&a.target==='active');
   turn('ai',10);p().hand.push(take(p(),dark));
   q().active.damage=q().active.hp-1;q().deck.push(...q().bench.splice(0));
 }
 const input=e.getAIPolicyOptions(x.g,'ai'),first=choose(e,x.g);
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode,step:0,input,expected:first.a});
 const target=first.a.target==='active'?p().active:p().bench[first.a.target];
 const chosenName=target?.species||target?.name;
 const altered=JSON.parse(JSON.stringify(x.g));for(const side of altered.players){side.deck.reverse();side.prizeCards.reverse();}
 const foe=altered.players.find(s=>s.id==='you');if(foe.hand.length&&foe.deck.length)[foe.hand[0],foe.deck[0]]=[foe.deck[0],foe.hand[0]];
 assert.equal(JSON.stringify(e.getAIPolicyOptions(altered,'ai')),JSON.stringify(input));assert.equal(JSON.stringify(choose(e,altered).a),JSON.stringify(first.a));
 const result=await e.chooseAndDispatch(x.port,'ai',()=>first.a);assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
 const afterAttach=e.getAIPolicyOptions(x.g,'ai').legalActions;
 const follow=[];
 if(e===candidate&&['roles','retreat'].includes(mode)){
   for(let i=0;i<12&&x.g.status==='active';i++){
     const next=choose(e,x.g),a=next.a;
     if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode,step:i+1,input:e.getAIPolicyOptions(x.g,'ai'),expected:a});
     const result=await e.chooseAndDispatch(x.port,'ai',()=>a);
     assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
     follow.push({type:a.type,source:a.sourceInstanceId,ms:next.ms,active:p().active?.name,remaining:p().active?.hp-p().active?.damage});
     if(a.type==='attack_turn'||a.type==='end_turn')break;
   }
 }
 return {mode,follow,first:{type:first.a.type,target:chosenName,ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},attachmentTargets:input.legalActions.filter(a=>a.type==='attach_energy').map(a=>a.target==='active'?p().active.name:p().bench[a.target]?.name),counterReady:afterAttach.some(a=>a.type==='use_ability'&&a.sourceInstanceId===m.id),retreatReady:afterAttach.some(a=>a.type==='retreat'),status:x.g.status,winner:x.g.winner};
}
(async()=>{
 if(process.env.EARLY_BROWSER_FIXTURES){
   e=candidate;
   for(const mode of ['roles','powered','retreat','noEngine','win'])await roles(mode);
   assert.equal(browserCases.length,10);
   fs.writeFileSync(process.env.EARLY_BROWSER_FIXTURES,JSON.stringify(browserCases));
   return;
 }
 const rows=[];
 for(const mode of ['roles','powered','retreat','noEngine','win']){
   e=baseline;const b=await roles(mode);
   e=candidate;const c=await roles(mode);
   rows.push({mode,baseline:b,candidate:c});
 }
 console.log('MXO7_001_COMPARE',JSON.stringify(rows,null,2));
 for(const {mode,baseline:b,candidate:c} of rows){
   if(mode==='roles')assert(c.first.type==='attach_energy'&&c.first.target===munk.name&&c.counterReady,JSON.stringify(c));
   if(mode==='powered')assert(c.first.type==='attach_energy'&&c.first.target===yvel.name,JSON.stringify(c));
   if(mode==='retreat')assert(c.first.type==='attach_energy'&&c.first.target===shay.name&&c.retreatReady,JSON.stringify(c));
   if(mode==='noEngine')assert.equal(JSON.stringify([c.first.type,c.first.target]),JSON.stringify([b.first.type,b.first.target]));
   if(mode==='win')assert(c.first.type==='attack_turn'&&c.winner==='ai',JSON.stringify(c));
   if(mode==='roles')assert(c.follow.some(a=>a.type==='use_ability'),JSON.stringify(c));
   if(mode==='retreat')assert(c.follow.some(a=>a.type==='retreat'),JSON.stringify(c));
   assert(c.first.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.first.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 console.log('MXO7_001_RESEARCH_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
