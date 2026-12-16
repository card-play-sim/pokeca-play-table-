'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const e=ctx.window.Pokeca;
const runtimeStart=fs.readFileSync('ui/engine.bundle.js','utf8');
// Expose the exact generated module only to this isolated regression harness.
const marker='})();\n';
assert(runtimeStart.endsWith(marker));
const ctx2={window:{},performance,console,setTimeout};
vm.runInNewContext(runtimeStart.slice(0,-marker.length)+"window.__endRuntime=req('pokeca_reference_effect_runtime');window.__endStrategy=req('pokeca_ai_strategy');})();\n",ctx2);
const E=ctx2.window.Pokeca,R=ctx2.window.__endRuntime;
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const get=(name,pred=()=>true)=>{const r=all.find(x=>x.name===name&&pred(x));assert(r,'missing '+name);return r;};
const by=id=>all.find(r=>r.officialCardId===id);
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const id=c=>c.id||c.cardId;
const monkey=get('マシマシラ',r=>r.abilities?.some(a=>a.plan?.mechanic==='ADRENA_BRAIN'));
const dark=get('基本悪エネルギー'),psychic=get('基本超エネルギー');
const body=by('45770'),heal=by('45430');
assert(body?.facts.basic&&heal?.mainPlan);
function fixture({two=true,damage=true,holderCount=two?2:1,sourceDamage=30,healing=true}={}){
 let seed=123;
 const built=E.createReferenceValidationMatch({decks:[
  {id:'opp',name:'opp',cards:[entry(monkey,4),entry(body,4),entry(dark,52)]},
  {id:'own',name:'own',cards:[entry(body,4),entry(heal,4),entry(psychic,52)]}
 ]},{rng:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;},firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));
 let g=built.game;g.pendingReferenceChoice=null;g.turnNumber=14;g.phase='main';g.turnPlayer='ai';g.referenceTurnOwner='ai';
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 const side=actor=>g.players.find(p=>p.id===actor);
 function pull(actor,r){const p=side(actor);for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.validationReference?.officialCardId===r.officialCardId);if(i>=0)return z.splice(i,1)[0];}throw Error('fixture unavailable '+r.name);}
 function act(actor,a){assert(a,'missing action');const result=port.dispatch(actor,a);assert(result.ok,JSON.stringify(result.errors));}
 function bench(actor,r){const c=pull(actor,r);side(actor).hand.push(c);const a=E.getLegalActions(g,actor).actions.find(x=>x.type==='bench_basic'&&x.cardId===id(c));act(actor,a);return id(side(actor).bench.at(-1));}
 function attach(actor,holder,r){const c=pull(actor,r),p=side(actor);p.hand.push(c);p.normalEnergyAttached=false;const a=E.getLegalActions(g,actor).actions.find(x=>x.type==='attach_energy'&&x.cardIndex===p.hand.indexOf(c)&&(x.target==='active'?id(p.active):id(p.bench[x.target]))===holder);act(actor,a);}
 function turn(actor,n){g.turnPlayer=actor;g.referenceTurnOwner=actor;g.turnNumber=n;g.phase='main';g.attackUsed=false;}
 turn('ai',14);const ownTarget=bench('ai',body);side('ai').bench.find(c=>id(c)===ownTarget).damage=damage?body.facts.hp-60:0;
 if(healing){const potion=pull('ai',heal);side('ai').hand.push(potion);}
 turn('you',15);const holders=[];if(side('you').active.validationReference.officialCardId===monkey.officialCardId)holders.push(id(side('you').active));
 while(holders.length<holderCount)holders.push(bench('you',monkey));
 for(const holder of holders)attach('you',holder,dark);
 // Supply exactly six damage counters from two different visible bodies.
 for(const holder of holders){const c=[side('you').active,...side('you').bench].find(c=>id(c)===holder);c.damage=sourceDamage;}
 const p=side('you');const rest=p.prizeCards.splice(1);p.hand.push(...rest);p.prizes=1;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(s=>p.prizeCards.some(c=>id(c)===s)?s:null);
 // Clear prior-turn use markers via the actual turn transition where possible:
 // all abilities are unused, and no hidden card is required by the forecast.
 turn('ai',16);
 return {get:()=>g,act,ownTarget,holders,side};
}
function forecast(f){const g=f.get(),q=E.getAIPolicyOptions(g,'ai'),pass=q.legalActions.find(a=>a.type==='end_turn');assert(pass);const hit=R.previewAITerminal(q.observation,'ai',pass,{includeReply:true});assert(hit?.reply,'missing public reply');return {q,pass,reply:hit.reply,threat:R.previewAIReplyThreat(hit.reply,'you')};}
const f=fixture(),before=JSON.stringify(f.get()),x=forecast(f);
assert.equal(x.threat,'win','two counters must prove the public win');
assert.equal(JSON.stringify(f.get()),before);
const healed=x.q.legalActions.filter(a=>a.type==='play_item');
assert(healed.length,'healing candidate');
const restricted={...x.q,legalActions:[x.pass,...healed]};
const chosenStd=E.chooseTacticalCandidate(restricted);
const chosenPro=E.chooseTeacherProCandidate(restricted,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}});
for(const [label,a] of [['standard',chosenStd],['pro',chosenPro]]){
 assert(restricted.legalActions.includes(a),label+' legal');
 assert.equal(a.type,'play_item',label+' avoids proven pass loss');
}
assert.equal(JSON.stringify(f.get()),before);
const single=fixture({two:false});assert.notEqual(forecast(single).threat,'win','one transfer cannot prove the same win');
const triple=fixture({holderCount:3,sourceDamage:20});
const tripleReply=forecast(triple);
assert.equal(tripleReply.threat,'win','three sequential transfers can prove the same 60-counter loss');
const twoShort=fixture({holderCount:2,sourceDamage:20});
assert.notEqual(forecast(twoShort).threat,'win','two 20-damage transfers do not suffice');
const unavoidable=fixture({healing:false}),unavoidableReply=forecast(unavoidable);
assert.equal(unavoidableReply.threat,'win');
const onlyPass={...unavoidableReply.q,legalActions:[unavoidableReply.pass]};
assert.equal(E.chooseTacticalCandidate(onlyPass),unavoidableReply.pass);
assert.equal(E.chooseTeacherProCandidate(onlyPass,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}}),unavoidableReply.pass);
console.log('END_MXO7_THREE_COUNTER_AND_NO_ALTERNATIVE_PASS');
assert.equal(R.previewAIReplyThreat({...x.reply,referenceRngState:1},'you'),'unknown');
assert.equal(R.previewAIReplyThreat(x.reply,'you',{expired:()=>true}),'unknown');
// Actual legal opponent sequence after the unsafe pass.
f.act('ai',x.pass);
for(const holder of f.holders){
 const a=E.getLegalActions(f.get(),'you').actions.find(a=>a.type==='use_ability'&&a.sourceInstanceId===holder&&a.selections?.target?.[0]===f.ownTarget&&a.selections?.count===3);
 f.act('you',a);
}
const g=f.get();if(g.pendingPrizeSelection){const p=g.players.find(p=>p.id===g.pendingPrizeSelection.playerId),slots=p.prizeSlots.flatMap((s,i)=>s?[i]:[]).slice(0,g.pendingPrizeSelection.count);f.act(p.id,{type:'take_prizes',slots});}
assert.equal(f.get().winner,'you');
console.log('END_MXO7_COUNTER_CHAIN_BOTH_AI_PASS');


 // Canonical board fixtures for attack splash and checkup; not a recovered match log.
function board(oppCards,ownCards){
 let seed=123;
 const built=E.createReferenceValidationMatch({decks:[{id:'opp',name:'opp',cards:oppCards},{id:'own',name:'own',cards:ownCards}]},{rng:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;},firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));let g=built.game;g.pendingReferenceChoice=null;
 const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
 const side=a=>g.players.find(p=>p.id===a);
 const act=(a,m)=>{assert(m,'missing move');const q=port.dispatch(a,m);assert(q.ok,JSON.stringify(q.errors));};
 const pull=(a,r)=>{const p=side(a);for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.validationReference?.officialCardId===r.officialCardId);if(i>=0){const c=z.splice(i,1)[0];p.hand.push(c);return c;}}throw Error('missing fixture '+r.name);};
 const turn=(a,n)=>{g.turnPlayer=a;g.referenceTurnOwner=a;g.turnNumber=n;g.phase='main';g.attackUsed=false;};
 const evolve=(a,r,n,targetId=id(side(a).active))=>{turn(a,n);const c=pull(a,r);act(a,E.getLegalActions(g,a).actions.find(x=>x.type==='evolve'&&x.cardId===id(c)&&x.targetInstanceId===targetId));};
 const attach=(a,r,n)=>{turn(a,n);const c=pull(a,r);side(a).normalEnergyAttached=false;act(a,E.getLegalActions(g,a).actions.find(x=>x.type==='attach_energy'&&x.target==='active'&&x.cardIndex===side(a).hand.indexOf(c)));};
 const bench=(a,r)=>{const c=pull(a,r);act(a,E.getLegalActions(g,a).actions.find(x=>x.type==='bench_basic'&&x.cardId===id(c)));return side(a).bench.at(-1);};
 const prizes=(a,n)=>{const p=side(a),rest=p.prizeCards.splice(n);p.hand.push(...rest);p.prizes=n;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(s=>p.prizeCards.some(c=>id(c)===s)?s:null);};
 const resolvePrizes=()=>{for(let i=0;i<3&&g.pendingPrizeSelection;i++){const p=side(g.pendingPrizeSelection.playerId),slots=p.prizeSlots.flatMap((s,i)=>s?[i]:[]).slice(0,g.pendingPrizeSelection.count);act(p.id,{type:'take_prizes',slots});}};
 return {get:()=>g,act,side,turn,evolve,attach,bench,prizes,resolvePrizes};
}
const connectedPokemon=r=>r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan);
const fros=get('ユキメノコ',r=>connectedPokemon(r)&&r.abilities.some(a=>a.plan?.mechanic==='PASSIVE_CHECKUP_COUNTERS'));
const snow=get(fros.facts.evolvesFrom,r=>r.facts.basic&&connectedPokemon(r));
{
 const b=board([entry(snow,4),entry(fros,4),entry(dark,52)],[entry(monkey,4),entry(heal,4),entry(psychic,52)]);
 b.evolve('you',fros,3);b.turn('ai',14);b.side('ai').active.damage=b.side('ai').active.hp-20;
 b.prizes('you',1);
 const y=forecast(b);assert.equal(y.threat,'win','next checkup is a public winning route');
 b.act('ai',y.pass);assert.equal(b.side('ai').active.hp-b.side('ai').active.damage,10);
 b.act('you',{type:'end_turn'});b.resolvePrizes();assert.equal(b.get().winner,'you','canonical checkup win');
 console.log('END_MXO7_CHECKUP_REPLY_PASS');
}
const grim=get('マリィのオーロンゲex',r=>connectedPokemon(r)&&r.attacks.some(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE'));
const morg=get(grim.facts.evolvesFrom,r=>connectedPokemon(r)),imp=get(morg.facts.evolvesFrom,r=>r.facts.basic&&connectedPokemon(r));
{
 const b=board([entry(imp,4),entry(morg,4),entry(grim,4),entry(dark,48)],[entry(body,4),entry(heal,4),entry(psychic,52)]);
 b.evolve('you',morg,3);b.evolve('you',grim,5);
 const attackIndex=grim.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE');
 assert.equal(Number(grim.attacks[attackIndex].damage),180);assert.equal(grim.attacks[attackIndex].plan.benchDamage,30);
 for(let i=0;i<grim.attacks[attackIndex].cost.length;i++)b.attach('you',dark,7+i*2);
 b.turn('ai',14);const target=b.bench('ai',body);target.damage=target.hp-30;b.prizes('you',2);
 const y=forecast(b);assert.equal(y.threat,'win','180 plus 30 splash must predict two prizes');
 b.act('ai',y.pass);
 const a=E.getLegalActions(b.get(),'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===attackIndex&&a.targetIds?.includes(id(target)));
 b.act('you',a);b.resolvePrizes();assert.equal(b.get().winner,'you','actual splash wins');
 console.log('END_MXO7_GRIMMSNARL_SPLASH_PASS');
}
{
 const drak=by('45771'),drag=by('45772'),fire=get('基本炎エネルギー');
 assert(drak&&drag);
 const b=board([entry(body,4),entry(drak,4),entry(drag,4),entry(fire,24),entry(psychic,24)],[entry(body,4),entry(heal,4),entry(psychic,52)]);
 b.evolve('you',drak,3);b.evolve('you',drag,5);b.attach('you',fire,7);b.attach('you',psychic,9);
 b.turn('ai',14);const target=b.bench('ai',body);target.damage=target.hp-60;b.prizes('you',2);
 const y=forecast(b);assert.equal(y.threat,'win','phantom dive preserved');
 b.act('ai',y.pass);const a={type:'attack_turn',attackIndex:1,selections:{allocation:{[id(target)]:6}}};b.act('you',a);b.resolvePrizes();assert.equal(b.get().winner,'you');
 console.log('END_MXO7_PHANTOM_DIVE_PASS');
}

 // Dedicated regression for conditional evolution; public catalog hypothesis only.
{
 const b=board([entry(imp,4),entry(morg,4),entry(grim,4),entry(dark,48)],[entry(body,4),entry(heal,4),entry(psychic,52)]);
 b.evolve('you',morg,3);
 b.turn('ai',14);const target=b.bench('ai',body);target.damage=target.hp-30;b.prizes('you',2);
 const before=JSON.stringify(b.get()),y=forecast(b),replyBefore=JSON.stringify(y.reply);
 assert.notEqual(y.threat,'win','unseen evolution must not become a public proof');
 assert.equal(R.previewAIConditionalEvolutionThreat(y.reply,'you',{limit:24}),'conditional_win','ordinary evolution and typed acceleration conditional threat');
 assert.equal(JSON.stringify(y.reply),replyBefore,'hypothesis must not change public input');
 assert.equal(JSON.stringify(b.get()),before,'hypothesis must not change live board');
 assert.equal(R.previewAIConditionalEvolutionThreat(y.reply,'you',{expired:()=>true}),'unknown');
 assert.equal(R.previewAIConditionalEvolutionThreat({...y.reply,referenceRngState:1},'you'),'unknown');
 const noHand=JSON.parse(replyBefore);noHand.players.find(p=>p.id==='you').handCount=0;
 assert.equal(R.previewAIConditionalEvolutionThreat(noHand,'you'),'not_applicable');
 const newEntry=JSON.parse(replyBefore);newEntry.players.find(p=>p.id==='you').active.enteredTurn=newEntry.turnNumber;
 assert.equal(R.previewAIConditionalEvolutionThreat(newEntry,'you'),'not_applicable');
 // Execute the actual evolution and acceleration with explicitly known cards.
 b.act('ai',y.pass);b.evolve('you',grim,15);
 const p=b.side('you'),effect=grim.abilities.find(a=>a.plan?.origin==='evolve'&&a.plan?.mechanic==='MASS_ENERGY_ROUTE');
 assert(effect);const plan=effect.plan,energy=p.deck.filter(c=>c.energyType==='悪').slice(0,plan.limit);
 assert(energy.length>=2,'fixture deck has sufficient energy');
 const selections={energy:energy.map(id)};
 if(plan.target!=='self')for(let i=0;i<(plan.multi?energy.length:1);i++)selections['attachTo'+i]=[id(p.active)];
 b.act('you',{type:'use_ability',sourceInstanceId:id(p.active),abilityId:effect.effectId,selections});
 const attackIndex=grim.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE');
 b.act('you',E.getLegalActions(b.get(),'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===attackIndex&&a.targetIds?.includes(id(target))));
 b.resolvePrizes();assert.equal(b.get().winner,'you');
 console.log('END_MXO7_EVOLUTION_ACCELERATION_CONDITIONAL_PASS');
}
 // A visible self-KO counter ability must preserve the existing terminal proof.
{
 const dusk=get('ヨノワール',r=>connectedPokemon(r)&&r.abilities.some(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.selfKnockout));
 const clops=get(dusk.facts.evolvesFrom,r=>connectedPokemon(r)),skull=get(clops.facts.evolvesFrom,r=>r.facts.basic&&connectedPokemon(r));
 const b=board([entry(skull,4),entry(clops,4),entry(dusk,4),entry(psychic,48)],[entry(body,4),entry(heal,4),entry(psychic,52)]);
 b.turn('you',3);const holderId=id(b.bench('you',skull));
 b.evolve('you',clops,5,holderId);b.evolve('you',dusk,7,holderId);
 b.turn('ai',14);const target=b.bench('ai',body);target.damage=target.hp-10;b.prizes('you',1);
 const before=JSON.stringify(b.get()),y=forecast(b);
 assert.equal(y.threat,'win','visible self-KO counter ability proves win');
 assert.equal(JSON.stringify(b.get()),before);
 b.act('ai',y.pass);
 const effect=dusk.abilities.find(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.selfKnockout);
 b.act('you',{type:'use_ability',sourceInstanceId:holderId,abilityId:effect.effectId,selections:{target:[id(target)]}});
 b.resolvePrizes();assert.equal(b.get().winner,'you');
 console.log('END_MXO7_CURSED_BOMB_PUBLIC_PASS');
}

 // Bench evolution and paid retreat, using only public active energy.
{
 const b=board([entry(imp,4),entry(morg,4),entry(grim,4),entry(dark,48)],[entry(body,4),entry(heal,4),entry(psychic,52)]);
 b.turn('you',3);const holderId=id(b.bench('you',imp));
 b.evolve('you',morg,5,holderId);
 const retreatCost=imp.facts.retreatCost;
 assert(Number.isInteger(retreatCost)&&retreatCost>0);
 for(let i=0;i<retreatCost;i++)b.attach('you',dark,7+i*2);
 b.turn('ai',14);const target=b.bench('ai',body);target.damage=target.hp-30;b.prizes('you',2);
 const before=JSON.stringify(b.get()),y=forecast(b),replyBefore=JSON.stringify(y.reply);
 assert.notEqual(y.threat,'win','unseen bench evolution is not a terminal proof');
 assert.equal(R.previewAIConditionalEvolutionThreat(y.reply,'you',{limit:24}),'conditional_win','bench evolution and verified retreat');
 const unpaid=JSON.parse(replyBefore),active=unpaid.players.find(p=>p.id==='you').active;
 active.energyCards=[];active.energies=[];
 assert.notEqual(R.previewAIConditionalEvolutionThreat(unpaid,'you',{limit:24}),'conditional_win','no assumed switch card or unpaid retreat');
 assert.equal(JSON.stringify(y.reply),replyBefore);
 assert.equal(JSON.stringify(b.get()),before);
 b.act('ai',y.pass);b.evolve('you',grim,15,holderId);
 const p=b.side('you'),effect=grim.abilities.find(a=>a.plan?.origin==='evolve'&&a.plan?.mechanic==='MASS_ENERGY_ROUTE');
 assert(effect);const plan=effect.plan,energy=p.deck.filter(c=>c.energyType==='悪').slice(0,plan.limit);
 assert(energy.length>=2);
 const selections={energy:energy.map(id)};
 if(plan.target!=='self')for(let i=0;i<(plan.multi?energy.length:1);i++)selections['attachTo'+i]=[holderId];
 b.act('you',{type:'use_ability',sourceInstanceId:holderId,abilityId:effect.effectId,selections});
 b.act('you',E.getLegalActions(b.get(),'you').actions.find(a=>a.type==='retreat'&&a.benchInstanceId===holderId));
 const attackIndex=grim.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE');
 b.act('you',E.getLegalActions(b.get(),'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===attackIndex&&a.targetIds?.includes(id(target))));
 b.resolvePrizes();assert.equal(b.get().winner,'you');
 console.log('END_MXO7_BENCH_EVOLUTION_RETREAT_PASS');
}

 // Equal-prize attack alternatives: remove the visible evolution threat
 // instead of a different bench target. Both choices are canonical.
{
 const b=board([entry(imp,4),entry(morg,4),entry(grim,4),entry(dark,24),entry(psychic,24)],[entry(imp,4),entry(morg,4),entry(grim,4),entry(dark,48)]);
 b.evolve('you',morg,3);b.evolve('you',grim,5);
 b.turn('you',7);const holderId=id(b.bench('you',imp));const otherId=id(b.bench('you',imp));
 b.evolve('you',morg,9,holderId);
 for(let i=0;i<grim.facts.retreatCost;i++)b.attach('you',psychic,11+i*2);
 b.evolve('ai',morg,3);b.evolve('ai',grim,5);
 for(let i=0;i<grim.attacks.find(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE').cost.length;i++)b.attach('ai',dark,7+i*2);
 b.turn('ai',18);const vulnerable=b.bench('ai',imp);vulnerable.damage=vulnerable.hp-30;
 const own=b.side('ai'),opp=b.side('you');
 own.active.damage=own.active.hp-180;
 for(const mon of opp.bench.filter(c=>[holderId,otherId].includes(id(c))))mon.damage=mon.hp-30;
 b.prizes('you',2);
 const before=JSON.stringify(b.get()),q=E.getAIPolicyOptions(b.get(),'ai'),attackIndex=grim.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_SPLASH_DAMAGE');
 const unsafe=q.legalActions.find(a=>a.type==='attack_turn'&&a.attackIndex===attackIndex&&a.targetIds?.includes(otherId));
 const safe=q.legalActions.find(a=>a.type==='attack_turn'&&a.attackIndex===attackIndex&&a.targetIds?.includes(holderId));
 assert(unsafe&&safe,'canonical equal prize attack choices');
 const u=R.previewAITerminal(q.observation,'ai',unsafe,{includeReply:true}),v=R.previewAITerminal(q.observation,'ai',safe,{includeReply:true});
 assert(u?.reply&&v?.reply&&u.taken===v.taken);
 assert.equal(R.previewAIConditionalEvolutionThreat(u.reply,'you'),'conditional_win');
 assert.notEqual(R.previewAIConditionalEvolutionThreat(v.reply,'you'),'conditional_win');
 const restricted={...q,legalActions:[unsafe,safe]};
 assert.equal(ctx2.window.__endStrategy.choosePublicNextTurnSafety(restricted,unsafe,R),safe,'shared guard vetoes risky equal-prize attack');
 const t=performance.now(),std=E.chooseTacticalCandidate(restricted),stdMs=performance.now()-t;
 const t2=performance.now(),pro=E.chooseTeacherProCandidate(restricted,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}}),proMs=performance.now()-t2;
 assert.equal(std,safe,'standard policy chooses safe attack');
 assert.equal(pro,safe,'pro policy chooses safe attack');
 assert.equal(JSON.stringify(b.get()),before);
 assert(stdMs<5000&&proMs<5000,'single action budget');
 fs.mkdirSync('artifacts/end-mxo7-001',{recursive:true});
 fs.writeFileSync('artifacts/end-mxo7-001/worker-input.json',JSON.stringify({observation:q.observation,legalActions:[unsafe,safe],expected:safe}));
 console.log('END_MXO7_BOTH_POLICY_CONDITIONAL_ATTACK_PASS',JSON.stringify({stdMs,proMs}));
}
