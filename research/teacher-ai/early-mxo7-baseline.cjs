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

const e=make(fs.readFileSync('ui/engine.bundle.js','utf8'));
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
async function probe(mode,count,manual){
 const x=setup(),{p,q,place,take,turn,act,evolve,port}=x;
 place(p(),imp);place(q(),mode==='suppressed'?suppressor:yvel);evolve(morg,4);
 // Keep fixture composition explicit. Move only synthetic deck resources,
 // never supply these identities to policy. All ability and attack actions
 // must be accepted by the canonical dispatch gateway.
 if(mode==='energy'){
   p().hand.push(take(p(),dark));turn('ai',6);act('ai',a=>a.type==='attach_energy'&&a.target==='active'&&p().hand[a.cardIndex].energyType==='悪');
 }
 const old=p().deck.filter(c=>ident(c)===dark.officialCardId);
 const needed=Math.max(0,count-old.length);
 for(let i=0;i<needed;i++){const zone=[p().hand,p().discard,p().prizeCards].find(z=>z.some(c=>ident(c)===dark.officialCardId));assert(zone,'fixture dark resource missing');p().deck.push(zone.splice(zone.findIndex(c=>ident(c)===dark.officialCardId),1)[0]);}
 const actual=p().deck.filter(c=>ident(c)===dark.officialCardId);
 for(const card of actual.slice(count)){p().deck.splice(p().deck.indexOf(card),1);p().discard.push(card);}
 assert.equal(p().deck.filter(c=>ident(c)===dark.officialCardId).length,count);
 evolve(grim,8);
 const before=JSON.stringify(x.g),input=e.getAIPolicyOptions(x.g,'ai');
 assert(!Object.hasOwn(input.observation,'referenceRngState'));
 assert(!input.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&(p.hand?.length||p.strategyDeckProfile)));
 const isPunk=a=>a.type==='use_ability'&&a.abilityId===punk.effectId;
 const ability=input.legalActions.find(isPunk);
 const first=choose(e,x.g);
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
 return {mode,count,manual,compiled:!!punk.plan,window:p().active.referenceEvolutionWindow,ability:!!ability,first:{type:first.a.type,punk:isPunk(first.a),ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},execution};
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
 const rows=[];
 for(const mode of ['normal','suppressed'])for(const count of (mode==='normal'?[2,1,0]:[2]))for(const manual of [true,false]){
  try{rows.push(await probe(mode,count,manual));}catch(err){rows.push({mode,count,manual,fixtureError:String(err.stack||err)});}
 }
 for(const mode of ['roles','evolution']){try{rows.push(await roles(mode));}catch(err){rows.push({mode,fixtureError:String(err.stack||err)});}}
 console.log('MXO7_BASELINE',JSON.stringify(rows,null,2));
 assert(!rows.some(r=>r.fixtureError),'fixture error: diagnostic is not a pass');
 assert(punk.plan,'PUNK_UP_UNCOMPILED');
 console.log('MXO7_BASELINE_CAPTURED_NOT_IMPROVEMENT');
})().catch(e=>{console.error(e);process.exitCode=1});
