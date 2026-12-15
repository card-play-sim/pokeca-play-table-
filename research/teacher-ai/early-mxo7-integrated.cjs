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

const source=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const marker="function chooseMainAttackAttachment(input,normal,runtime,expired){",end="    return best;\n  }\n  const direct=input.legalActions",anchor="  const safe=choosePublicNextTurnSafety(input,counter,runtime,expired);";
const role="// Marginal role readiness, shared with the existing typed-attack attachment\n// comparison. Require visible counter accumulation and counter-transfer roles\n// before giving the lock attacker or counter holder a development premium.\nfunction roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired){\n if(!energy||energy.kind!=='energy'||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY'||expired())return 0;\n const abilities=c=>runtime.record(c)?.abilities||[];\n const board=field(own);\n const engine=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&x.plan.target==='bothWithAbility'));\n const transfer=board.some(c=>abilities(c).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket));\n if(!engine||!transfer)return 0;\n const before=runtime.energyUnits(target);\n const after=runtime.energyUnits({...target,energyCards:[...(target.energyCards||[]),energy]});\n if(target===own.active&&hp(target)<=30&&abilities(target).some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION')){\n   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});\n   if(next&&!expired()&&runtime.previewAIOptions(next,own.id,{preparations:12,attacks:0,includeEffects:true,tactical:true}).next.some(m=>m.type==='retreat'))return 140;\n }\n if(energy.energyType==='悪'&&!before.some(u=>u.includes('悪'))&&after.some(u=>u.includes('悪'))&&\n    abilities(target).some(x=>x.plan?.mechanic==='ADRENA_BRAIN'&&!x.plan.ownRocket)){\n   const next=runtime.previewAITransition(g,own.id,a,{tactical:true});\n   if(next&&!expired()&&runtime.publicCounterTransferReady(next,own.id,id(target))&&!runtime.publicCounterTransferReady(g,own.id,id(target)))return 100;\n }\n // A one-energy retreat lock is valuable when the public opposing active\n // has no attached energy. Do not award the bonus for redundant attachments.\n if(before.length===0&&after.length===1&&runtime.energyUnits(enemy.active).length===0&&\n    runtime.record(target)?.attacks?.some(m=>m.plan?.mechanic==='RETREAT_LOCK_ATTACK'&&m.cost?.length===1&&after[0].includes(m.cost[0])))return 65;\n return 0;\n}\n\n// Only consider a retreat for the protection role when a public, payable\n// opposing attack can KO it after checkup, and a verified alternative\n// survives the same public direct attack options. Do not infer a hidden\n// energy attachment, or claim that this rules out gust/other replies.\nfunction protectionRetreatRisk(state,actor,runtime,expired){\n if(expired())return null;\n const end=runtime.previewAITerminal(state,actor,{type:'end_turn'},{includeReply:true});\n if(expired()||end?.outcome||!end?.reply)return null;\n const reply=end.reply,own=reply.players.find(s=>s.id===actor),foe=reply.players.find(s=>s.id!==actor);\n if(!own?.active||!foe?.active)return null;\n const moves=runtime.previewAIOptions(reply,foe.id,{attacks:8,preparations:0,publicEnergyMove:true}).moves;\n let lethal=false;\n for(const m of moves){\n   if(expired())return null;\n   const hit=runtime.previewAIAttack(reply,foe.id,m,{evaluateKnockout:true,publicEnergyMove:true});\n   if(!hit.exact||!Number.isFinite(hit.damage))return null;\n   if(hit.damage>=hp(own.active))lethal=true;\n }\n return {lethal,remaining:hp(own.active),prizes:prizes(own.active)};\n}\nfunction chooseProtectionRetreat(input,normal,runtime,expired){\n const {observation:g,legalActions}=input,actor=g?.turnPlayer;\n if(expired()||normal?.type!=='end_turn'||!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||\n    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;\n const own=g.players.find(p=>p.id===actor),foe=g.players.find(p=>p.id!==actor);\n if(!own?.active||!foe?.active||own.prizes<=2||foe.prizes<=2||!runtime.record(own.active)?.abilities?.some(x=>x.plan?.mechanic==='BENCH_NON_RULE_PROTECTION'))return normal;\n if(legalActions.some(a=>a.type==='attack_turn')||!legalActions.some(a=>a.type==='retreat'))return normal;\n const base=protectionRetreatRisk(g,actor,runtime,expired);\n if(!base?.lethal)return normal;\n let best=null;\n for(const a of legalActions.filter(a=>a.type==='retreat').slice(0,10)){\n   if(expired())return normal;\n   const next=runtime.previewAITransition(g,actor,a,{tactical:true});\n   if(!next)continue;\n   const risk=protectionRetreatRisk(next,actor,runtime,expired);\n   if(!risk||risk.lethal||risk.prizes>base.prizes)continue;\n   if(!best||risk.remaining>best.remaining)best={a,remaining:risk.remaining};\n }\n return expired()?normal:best?.a||normal;\n}\n",addition="  const sheltered=chooseProtectionRetreat(input,counter,runtime,expired);\n  if(sheltered!==counter)onProgress(sheltered,{reason:'protection_role_retreat',transitions:0,depth:0});\n  const safe=choosePublicNextTurnSafety(input,sheltered,runtime,expired);\n",defer="// Hold only an evolution with a known, expiring deck-acceleration ability\n// that would become a checkup-counter target, when it cannot take over the\n// attack this turn and does not need the additional HP to survive checkup.\n// Do not apply this policy to ordinary evolution/draw abilities.\nfunction holdCounterEvolution(input,runtime){\n const {observation:g,legalActions}=input,actor=g?.turnPlayer;\n if(!g?.referenceEffectValidation||g.pendingReferenceChoice||g.pendingPrizeSelection||\n    Object.hasOwn(g,'referenceRngState')||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return input;\n const own=g.players.find(p=>p.id===actor),foe=g.players.find(p=>p.id!==actor);\n if(!own?.active||!foe?.active||own.prizes<=2||foe.prizes<=2||!legalActions.some(a=>a.type==='end_turn'))return input;\n const engine=field(own).filter(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'&&a.plan.target==='bothWithAbility'));\n if(!engine.length||!field(own).some(c=>runtime.record(c)?.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'&&!a.plan.ownRocket)))return input;\n // If a visible switching effect is legal, leave that possible attack line\n // to the normal evaluator. Hidden search results never establish a route.\n const switching=legalActions.some(a=>a.type==='retreat'||['play_item','play_supporter','use_ability','use_stadium'].includes(a.type)&&effectPlan(own,a,runtime)?.commands?.includes('SWITCH'));\n if(switching)return input;\n const kept=legalActions.filter(a=>{\n   if(a.type!=='evolve')return true;\n   const target=field(own).find(c=>id(c)===a.targetInstanceId),next=own.hand.find(c=>id(c)===a.cardId);\n   if(!target||!next||target===own.active||hp(target)<=60||runtime.record(target)?.abilities?.length)return true;\n   const plan=runtime.record(next)?.abilities?.find(x=>isDeckEvolutionAcceleration(x.plan))?.plan;\n   if(!plan||plan.target!=='own'||!plan.team||plan.limit<2||plan.holderType||plan.holderTypes||plan.holderNames)return true;\n   // Restrict to the counter setup with no other demonstrated switching line.\n   return false;\n });\n return kept.length===legalActions.length?input:{...input,legalActions:kept};\n}\n";
for(const x of [marker,end,anchor,'function chooseTeacherProCandidate(input,','  input=protectEvolutionAcceleration(conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime),runtime);'])assert.equal(source.split(x).length,2);
const patched=source.replace(marker,()=>role+marker).replace(end,()=>"    return Math.max(best,roleAttachmentGain(g,own,enemy,a,target,energy,runtime,expired));\n  }\n  const direct=input.legalActions").replace(anchor,()=>addition).replace('if(safe!==counter)onProgress(safe,','if(safe!==sheltered)onProgress(safe,').replace('function chooseTeacherProCandidate(input,',defer+'\nfunction chooseTeacherProCandidate(input,').replace('  input=protectEvolutionAcceleration(conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime),runtime);','  input=holdCounterEvolution(protectEvolutionAcceleration(conserveSearchBench(avoidLastPokemonSelfKO(input,runtime),runtime),runtime),runtime);');

assert.equal(bundle.split(source).length,2);
const baseline=make(bundle),candidate=make(bundle.replace(source,()=>patched));let e=baseline;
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
async function hold(mode){
 const x=setup(),{p,q,place,take,turn,act,evolve}=x;
 place(p(),imp);place(q(),yvel);evolve(morg,4);turn('ai',6);
 const holder=p().active;
 for(const r of [munk,snor,shay]){
   if([p().active,...p().bench].some(c=>ident(c)===r.officialCardId))continue;
   const c=take(p(),r);p().hand.push(c);
   if(p().bench.length===5){const excess=p().bench.find(c=>![munk,snor,shay].some(r=>ident(c)===r.officialCardId));assert(excess);p().bench.splice(p().bench.indexOf(excess),1);p().deck.push(excess);}
   act('ai',a=>a.type==='bench_basic'&&a.cardId===c.id);
 }
 const snow=p().bench.find(c=>ident(c)===snor.officialCardId);snow.enteredTurn=0;
 if(mode!=='noEngine'){const ev=take(p(),fros);p().hand.push(ev);act('ai',a=>a.type==='evolve'&&a.cardId===ev.id&&a.targetInstanceId===snow.id);}
 if(mode!=='attack'){place(p(),shay);}
 if(mode==='danger')holder.damage=holder.hp-10;
 if(mode==='switch'){p().hand.push(take(p(),dark));act('ai',a=>a.type==='attach_energy'&&a.target==='active');turn('ai',8);}
 p().deck.push(...p().hand.splice(0));const ev=take(p(),grim);p().hand.push(ev);
 const input=e.getAIPolicyOptions(x.g,'ai');
 assert(input.legalActions.some(a=>a.type==='evolve'&&a.cardId===ev.id));
 const first=choose(e,x.g);
 const changed=JSON.parse(JSON.stringify(x.g));for(const side of changed.players){side.deck.reverse();side.prizeCards.reverse();}
 const foe=changed.players.find(s=>s.id==='you');if(foe.hand.length&&foe.deck.length)[foe.hand[0],foe.deck[0]]=[foe.deck[0],foe.hand[0]];
 assert.equal(JSON.stringify(e.getAIPolicyOptions(changed,'ai')),JSON.stringify(input));assert.equal(JSON.stringify(choose(e,changed).a),JSON.stringify(first.a));
 const chosen=first.a.type==='evolve'&&first.a.cardId===ev.id;
 const result=await e.chooseAndDispatch(x.port,'ai',()=>first.a);assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
 const follow=[];
 if(e===candidate&&mode==='attack'&&chosen){
  for(let i=0;i<12&&x.g.status==='active';i++){
   const next=choose(e,x.g);const r=await e.chooseAndDispatch(x.port,'ai',()=>next.a);assert(r.ok&&r.transitionAudit?.ok,JSON.stringify(r.errors));
   follow.push({type:next.a.type,punk:next.a.abilityId===punk.effectId,ms:next.ms});
   if(['attack_turn','end_turn'].includes(next.a.type))break;
  }
 }
 return {mode,chosen,first:first.a.type,ms:first.ms,follow,retreat:input.legalActions.some(a=>a.type==='retreat')};
}
(async()=>{
 const rows=[];
 for(const mode of ['hold','attack','danger','noEngine','switch']){
   e=baseline;const b=await hold(mode);
   e=candidate;const c=await hold(mode);
   rows.push({mode,baseline:b,candidate:c});
 }
 console.log('MXO7_002_COMPARE',JSON.stringify(rows,null,2));
 for(const {mode,baseline:b,candidate:c} of rows){
   if(mode==='hold'){assert(!c.chosen,JSON.stringify(c));}
   if(mode==='attack'){assert(c.chosen&&c.follow.some(a=>a.punk)&&c.follow.some(a=>a.type==='attack_turn'),JSON.stringify(c));}
   if(['danger','noEngine','switch'].includes(mode))assert.equal(c.chosen,b.chosen,JSON.stringify(c));
   assert(c.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 console.log('MXO7_002_RESEARCH_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
