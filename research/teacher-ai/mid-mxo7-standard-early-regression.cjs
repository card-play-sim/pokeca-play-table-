'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
function make(src){const box={};new Function('window','self','globalThis','performance',src)(box,box,box,performance);return box.Pokeca}
const generated=fs.readFileSync('ui/engine.bundle.js','utf8');
const baseline=make(generated),candidate=make(generated);let e=baseline;
function choose(e,g){
 const input=e.getAIPolicyOptions(g,'ai'),before=JSON.stringify(g),start=performance.now(),receipts=[];
 const original=input.legalActions.filter(a=>a.type!=='draw');
 const gate=e.publicTerminalSafety(input.observation,'ai',original,{expired:()=>performance.now()-start>=120});
 const a=e===candidate?(gate.win||e.chooseTacticalCandidate({...input,legalActions:gate.actions})):e.chooseTeacherProCandidate(input,{expired:()=>performance.now()-start>=950,evaluate:(s,id)=>{try{return evaluateTeacherBoard(s,id).value}catch{return 0}},onProgress:(a,r)=>receipts.push({a,r})});
 assert(input.legalActions.includes(a));assert.equal(JSON.stringify(g),before);
 assert(!Object.hasOwn(input.observation,'referenceRngState'));assert(!input.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&(p.hand?.length||p.strategyDeckProfile)));
 return {a,receipts,ms:performance.now()-start};
}
// Reuse published early fixtures and assertions. The reference here is the
// current teacher policy, not the historical pre-early baseline.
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
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'002-'+mode,step:0,input,expected:first.a});
 const changed=JSON.parse(JSON.stringify(x.g));for(const side of changed.players){side.deck.reverse();side.prizeCards.reverse();}
 const foe=changed.players.find(s=>s.id==='you');if(foe.hand.length&&foe.deck.length)[foe.hand[0],foe.deck[0]]=[foe.deck[0],foe.hand[0]];
 assert.equal(JSON.stringify(e.getAIPolicyOptions(changed,'ai')),JSON.stringify(input));assert.equal(JSON.stringify(choose(e,changed).a),JSON.stringify(first.a));
 const chosen=first.a.type==='evolve'&&first.a.cardId===ev.id;
 const result=await e.chooseAndDispatch(x.port,'ai',()=>first.a);assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
 const follow=[];
 if(e===candidate&&mode==='attack'&&chosen){
  for(let i=0;i<12&&x.g.status==='active';i++){
   const next=choose(e,x.g);
   if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'002-'+mode,step:i+1,input:e.getAIPolicyOptions(x.g,'ai'),expected:next.a});
   const r=await e.chooseAndDispatch(x.port,'ai',()=>next.a);assert(r.ok&&r.transitionAudit?.ok,JSON.stringify(r.errors));
   follow.push({type:next.a.type,punk:next.a.abilityId===punk.effectId,ms:next.ms});
   if(['attack_turn','end_turn'].includes(next.a.type))break;
  }
 }
 return {mode,chosen,first:first.a.type,ms:first.ms,follow,retreat:input.legalActions.some(a=>a.type==='retreat')};
}
async function resources(count,benchEvolution){
 const x=setup(),{p,q,place,take,turn,act,evolve}=x;
 place(p(),imp);place(q(),yvel);evolve(morg,4);
 const firstHolder=p().active;
 // Set an additional Marnie line on bench; actual search completion must
 // not merely allocate to the first listed eligible Pokemon.
 let other=p().bench.find(c=>ident(c)===imp.officialCardId);
 if(!other){
  const c=take(p(),imp);p().hand.push(c);
  if(p().bench.length===5){const excess=p().bench.pop();p().deck.push(excess);}
  turn('ai',6);act('ai',a=>a.type==='bench_basic'&&a.cardId===c.id);other=p().bench.find(c=>ident(c)===imp.officialCardId);
 }
 if(benchEvolution){turn('ai',8);const ev=take(p(),morg);p().hand.push(ev);act('ai',a=>a.type==='evolve'&&a.cardId===ev.id&&a.targetInstanceId===other.id);}
 const selectedHolder=benchEvolution?other:firstHolder;
 const deckEnergy=p().deck.filter(c=>ident(c)===dark.officialCardId);
 assert(deckEnergy.length>=count);
 for(const c of deckEnergy.slice(count)){p().deck.splice(p().deck.indexOf(c),1);p().discard.push(c);}
 turn('ai',10);const ev=take(p(),grim);p().hand.push(ev);
 act('ai',a=>a.type==='evolve'&&a.cardId===ev.id&&a.targetInstanceId===selectedHolder.id);
 const input=e.getAIPolicyOptions(x.g,'ai'),ability=input.legalActions.find(a=>a.type==='use_ability'&&a.abilityId===punk.effectId);
 assert(ability,'fixture must have a legal evolution trigger');
 const first=choose(e,x.g);
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'003-'+count+'-'+benchEvolution,step:0,input,expected:first.a});
 const swapped=JSON.parse(JSON.stringify(x.g));for(const side of swapped.players){side.deck.reverse();side.prizeCards.reverse();}
 assert.deepEqual(e.getAIPolicyOptions(swapped,'ai'),input);
 assert.deepEqual(choose(e,swapped).a,first.a);
 // Isolate legal activation and test the production completion path,
 // independently of whether current board strategy selects this ability.
 const result=await e.chooseAndDispatch(x.port,'ai',()=>ability);
 assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
 const holder=[p().active,...p().bench].find(c=>c.id===selectedHolder.id);
 const total=[p().active,...p().bench].reduce((n,c)=>n+c.energyCards.length,0);
 return {count,benchEvolution,holderEnergy:holder.energyCards.length,total,remaining:p().deck.filter(c=>ident(c)===dark.officialCardId).length,ms:first.ms,policy:first.a.type};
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
 if(mode!=='noEngine'){const evo=take(p(),fros);p().hand.push(evo);act('ai',a=>a.type==='evolve'&&a.cardId===evo.id&&a.targetInstanceId===snow.id);}
 const m=field().find(c=>ident(c)===munk.officialCardId);m.damage=mode==='anticipate'?0:10;
 p().deck.push(...p().hand.splice(0));p().hand.push(take(p(),dark));
 if(['powered','retreat','safeShaymin'].includes(mode)){
   act('ai',a=>a.type==='attach_energy'&&a.target===p().bench.indexOf(m)&&p().hand[a.cardIndex].energyType==='悪');
   turn('ai',8);p().hand.push(take(p(),dark));
 }
 if(mode==='safeShaymin'){place(p(),shay);p().active.damage=p().active.hp-30;}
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
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'001-'+mode,step:0,input,expected:first.a});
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
     if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'001-'+mode,step:i+1,input:e.getAIPolicyOptions(x.g,'ai'),expected:a});
     const result=await e.chooseAndDispatch(x.port,'ai',()=>a);
     assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
     follow.push({type:a.type,source:a.sourceInstanceId,ms:next.ms,active:p().active?.name,remaining:p().active?.hp-p().active?.damage});
     if(a.type==='attack_turn'||a.type==='end_turn')break;
   }
 }
 return {mode,follow,first:{type:first.a.type,target:chosenName,ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},attachmentTargets:input.legalActions.filter(a=>a.type==='attach_energy').map(a=>a.target==='active'?p().active.name:p().bench[a.target]?.name),counterReady:afterAttach.some(a=>a.type==='use_ability'&&a.sourceInstanceId===m.id),retreatReady:afterAttach.some(a=>a.type==='retreat'),status:x.g.status,winner:x.g.winner};
}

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
 if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'004-'+mode+'-'+count,step:0,input,expected:first.a});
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
     if(process.env.EARLY_BROWSER_FIXTURES)browserCases.push({mode:'004-'+mode+'-'+count,step:i+1,input:e.getAIPolicyOptions(x.g,'ai'),expected:a});
     const result=await e.chooseAndDispatch(port,'ai',()=>a);
     assert(result.ok&&result.transitionAudit?.ok,JSON.stringify(result.errors));
     follow.push({type:a.type,ms:next.ms,attackIndex:a.attackIndex});
     if(a.type==='attack_turn'||a.type==='end_turn')break;
   }
   assert.equal(follow.at(-1)?.type,'attack_turn',JSON.stringify(follow));
 }
 return {mode,count,manual,compiled:!!punk.plan,window:p().active.referenceEvolutionWindow,ability:!!ability,first:{type:first.a.type,punk:isPunk(first.a),ms:first.ms,reason:first.receipts.map(r=>r.r.reason)},execution,follow,status:x.g.status,winner:x.g.winner};
}

(async()=>{
 if(process.env.EARLY_BROWSER_FIXTURES){
   e=candidate;
   for(const mode of ['hold','attack','danger','noEngine','switch'])await hold(mode);
   for(const [count,bench] of [[0,false],[1,false],[2,false],[3,false],[5,false],[5,true]])await resources(count,bench);
   for(const mode of ['roles','anticipate','powered','retreat','safeShaymin','noEngine','win'])await roles(mode);
   for(const [mode,count] of [['normal',2],['normal',1],['normal',0],['knownZero',0],['suppressed',2],['win',2]])await probe(mode,count,false);
   assert.equal(browserCases.length,33);
   fs.writeFileSync(process.env.EARLY_BROWSER_FIXTURES,JSON.stringify(browserCases));
   return;
 }
 const rows=[];
 for(const mode of ['hold','attack','danger','noEngine','switch']){
   e=baseline;const b=await hold(mode);
   e=candidate;const c=await hold(mode);rows.push({mode,baseline:b,candidate:c});
 }
 console.log('MXO7_002_COMPARE',JSON.stringify(rows,null,2));
 for(const {mode,baseline:b,candidate:c} of rows){
   if(mode==='hold')assert(!c.chosen,JSON.stringify(c));
   if(mode==='attack')assert(c.chosen&&c.follow.some(a=>a.punk)&&c.follow.some(a=>a.type==='attack_turn'),JSON.stringify(c));
   if(['danger','noEngine','switch'].includes(mode))assert.equal(c.chosen,b.chosen,JSON.stringify(c));
   assert(c.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 const allocation=[];
 for(const [count,bench] of [[0,false],[1,false],[2,false],[3,false],[5,false],[5,true]]){
   e=baseline;const b=await resources(count,bench);
   e=candidate;const c=await resources(count,bench);
   allocation.push({baseline:b,candidate:c});
 }
 console.log('MXO7_003_COMPARE',JSON.stringify(allocation,null,2));
 for(const {candidate:c} of allocation){
   assert.equal(c.holderEnergy,Math.min(c.count,2),JSON.stringify(c));
   assert.equal(c.total+c.remaining,c.count,JSON.stringify(c));
   if(c.count>=4)assert(c.remaining>=2,JSON.stringify(c));
   assert(c.ms<=5000);
 }
 const roleRows=[];
 for(const mode of ['roles','anticipate','powered','retreat','safeShaymin','noEngine','win']){
  e=baseline;const b=await roles(mode);
  e=candidate;const c=await roles(mode);
  roleRows.push({mode,baseline:b,candidate:c});
 }
 console.log('MXO7_001_INTEGRATED',JSON.stringify(roleRows,null,2));
 for(const {mode,baseline:b,candidate:c} of roleRows){
  if(mode==='roles')assert(c.first.type==='attach_energy'&&c.first.target===munk.name&&c.counterReady&&c.follow.some(a=>a.type==='use_ability'),JSON.stringify(c));
  if(mode==='anticipate')assert(c.first.type==='attach_energy'&&c.first.target===munk.name,JSON.stringify(c));
  if(mode==='powered')assert(c.first.type==='attach_energy'&&c.first.target===yvel.name,JSON.stringify(c));
  if(mode==='retreat')assert(c.first.type==='attach_energy'&&c.first.target===shay.name&&c.retreatReady&&c.follow.some(a=>a.type==='retreat'),JSON.stringify(c));
  if(mode==='safeShaymin')assert(c.first.type==='attach_energy'&&c.first.target!==shay.name,JSON.stringify(c));
  if(mode==='noEngine')assert.deepEqual([c.first.type,c.first.target],[b.first.type,b.first.target]);
  if(mode==='win')assert(c.first.type==='attack_turn'&&c.winner==='ai',JSON.stringify(c));
  assert(c.first.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.first.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 const trigger=[];
 for(const [mode,count] of [['normal',2],['normal',1],['normal',0],['knownZero',0],['suppressed',2],['win',2]]){
   e=baseline;const b=await probe(mode,count,false);
   e=candidate;const c=await probe(mode,count,false);
   trigger.push({mode,count,baseline:b,candidate:c});
 }
 console.log('MXO7_004_INTEGRATED',JSON.stringify(trigger,null,2));
 for(const {mode,count,candidate:c} of trigger){
   if(mode==='normal'&&count>0){
     assert(c.ability&&c.first.punk&&c.execution.energyAdded===count&&!c.execution.nextPunk,JSON.stringify(c));
     if(count===2)assert(c.execution.attackMenu.includes(0)&&c.follow.some(a=>a.type==='attack_turn'));
   }
   if(['knownZero','suppressed','win'].includes(mode))assert(!c.first.punk,JSON.stringify(c));
   if(mode==='win'){assert.equal(c.first.type,'attack_turn');assert.equal(c.winner,'ai');}
   assert(c.first.ms<=5000&&c.follow.every(a=>a.ms<=5000)&&c.first.ms+c.follow.reduce((n,a)=>n+a.ms,0)<=10000);
 }
 console.log('MXO7_001_002_003_004_INTEGRATED_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
