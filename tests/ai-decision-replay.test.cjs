'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const receipts=JSON.parse(fs.readFileSync('reports/ai-decision-quality-20261204.json','utf8'));
const ctx={window:{},performance,Math:Object.create(Math),console,setTimeout};
ctx.Math.random=()=>{throw Error('AI ranking consumed RNG');};
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
vm.runInNewContext(bundle.replace('window.Pokeca={',
 "window.previewAIAttack=req('pokeca_reference_effect_runtime').previewAIAttack;window.previewTacticalTransition=req('pokeca_reference_effect_runtime').previewAITransition;window.Pokeca={"),ctx);
for(const r of receipts.replays){
 const before=JSON.stringify(r.observation),legal=JSON.stringify(r.legalActions);
 const selected=ctx.window.Pokeca.chooseBaseline({observation:r.observation,legalActions:r.legalActions});
 assert.equal(JSON.stringify(selected),JSON.stringify(r.after),'replay seed '+r.seed+' turn '+r.turn);
 assert.equal(JSON.stringify(r.observation),before);assert.equal(JSON.stringify(r.legalActions),legal);
}
assert.equal(receipts.replays.length,13);
console.log('PASS 13 fixed-deck decision replays without RNG or board mutation');

{
 const engine=ctx.window.Pokeca;
 const state={referenceEffectValidation:true,referenceRngState:123456,history:[],players:[
  {id:'you',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]},
  {id:'ai',hand:[],deck:[],prizeCards:[],prizes:0,discard:[]}
 ]};
 const before=JSON.stringify(state);
 const make=g=>engine.createUIPort({getGame:()=>g,setGame:()=>{throw Error('unexpected mutation');}});
 // Only port construction generates a research-log session ID. Keep the
 // random prohibition active for all observation and ranking operations.
 const forbidRandom=ctx.Math.random;
 let a,b;
 try{
  ctx.Math.random=()=>0.5;
  a=make(state);b=make({...state,referenceRngState:987654});
 }finally{ctx.Math.random=forbidRandom;}
 for(const actor of ['you','ai']){
  const x=a.getView(actor),y=b.getView(actor);
  assert.equal(Object.hasOwn(x,'referenceRngState'),false);
  assert.equal(JSON.stringify(x),JSON.stringify(y));
 }
 assert.equal(a.getSnapshot().referenceRngState,123456);
 assert.equal(b.getSnapshot().referenceRngState,987654);
 assert.equal(JSON.stringify(state),before);
}
console.log('PASS private RNG redaction, both viewers, snapshot preserved');

{
const records=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records;
const byId=new Map(records.map(r=>[r.officialCardId,r]));
const pick=id=>{const r=byId.get(id);assert(r,'missing print '+id);return r;};
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const trainers=['50843','50847','50853','50855','50851','50605','45209'].map(pick);
// Deterministic, distinct test-only decks. Use actual registered prints; do
// not silently duplicate the first Psychic deck when its species pool is small.
const specs=[
 ['超',['45202','45746','46248','46559']],
 ['悪',['45202','46559','47465','49694']],
 ['炎',['45202','46559','49694']],
 ['超',['45746','46248','46559','49694']]
];
const decks=specs.map(([type,ids],i)=>{
 const selected=ids.map(pick);
 assert.equal(new Set(selected.map(r=>r.deckName)).size,selected.length);
 for(const r of selected){
  assert(r.category==='pokemon'&&r.facts?.basic===true&&r.facts.types?.some(t=>[type,'無色'].includes(t))&&r.attacks?.length&&r.attacks.every(a=>a.plan)&&r.abilities?.every(a=>a.plan)&&r.attacks.some(a=>Number(a.damage)>0&&a.cost?.every(t=>[type,'無色','C'].includes(t))),'invalid benchmark print '+r.officialCardId);
 }
 const energy=pick({'超':'49463','悪':'49465','炎':'49460'}[type]);
 const cards=[...selected.map(r=>entry(r,4)),...trainers.map(r=>entry(r,4)),entry(energy,60-selected.length*4-trainers.length*4)];
 assert.equal(cards.reduce((s,c)=>s+c.count,0),60);
 return {id:'strength-fixture-'+i,name:'比較検証 '+type+' '+(i+1),cards};
});
assert.equal(new Set(decks.map(d=>JSON.stringify(d.cards))).size,4);

 const sandbox={window:{},performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),sandbox);
 const engine=sandbox.window.Pokeca;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const checked=new Set();
 for(let i=1;i<=25&&checked.size<2;i++)for(const firstPlayer of ['you','ai']){
  if(checked.has(firstPlayer))continue;
  let n=Math.imul(i,2654435761)>>>0;
  const built=engine.createReferenceValidationMatch({decks:[decks[0],decks[1]]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;},firstPlayer,firstDeck:0});
  if(!built.ok)continue;
  const game=built.game,actor=game.turnPlayer;
  if(actor!==firstPlayer||game.pendingReferenceChoice||game.pendingPrizeSelection)continue;
  const own=game.players.find(p=>p.id===actor);
  const poffin=own.hand.find(c=>engine.getReferenceEffectRecord(c)?.mainPlan?.mechanic==='POFFIN');
  if(!poffin)continue;
  const variant=clone(game);variant.players.find(p=>p.id===actor).deck.reverse();
  const before=JSON.stringify(game),after=JSON.stringify(variant);
  const select=g=>engine.getLegalActions(g,actor).actions.find(a=>a.cardId===(poffin.id||poffin.cardId)&&a.type==='play_item');
  const a=select(game),b=select(variant);
  if(!a?.selections?.cards?.length)continue;
  const projected=g=>engine.getAIPolicyOptions(g,actor).legalActions.find(x=>x.type==='play_item'&&x.cardId===a.cardId);
  assert(projected(game),'declaration remains available');
  assert.equal(projected(game).selections,undefined,'unseen physical search results stay private');
  assert.equal(JSON.stringify(projected(game)),JSON.stringify(projected(variant)));
  assert.deepEqual(JSON.stringify(a),JSON.stringify(b),'Poffin selection must not depend on hidden deck order: '+actor);
  assert.equal(JSON.stringify(game),before);assert.equal(JSON.stringify(variant),after);
  checked.add(actor);
 }
 assert.equal(checked.size,2,'Poffin search coverage for both seats');
 console.log('PASS Poffin search order invariance on actual legal actions for both seats');
}

{
 // Move only registered prints in an actual match fixture. A mixed-energy
 // Stage 1 attack is reachable via two public root actions in the same turn.
 const engine=ctx.window.Pokeca;
 const testRecords=new Map(JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records.map(r=>[r.officialCardId,r]));
 const print=(id,count)=>{
  const r=testRecords.get(id);
  return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};
 };
 const deck=(id,cards)=>({id,name:id,cards});
 const trial=deck('stage-one',[print('45770',4),print('49263',4),print('49460',26),print('49463',26)]);
 const control=deck('basic',[print('45202',4),print('46559',4),print('49463',52)]);
 const prohibit=ctx.Math.random;
 let n=123;
 const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
 const built=engine.createReferenceValidationMatch({decks:[trial,control]},{rng,firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));
 let game=built.game;
 const own=game.players.find(p=>p.id==='you'),opp=game.players.find(p=>p.id==='ai');
 assert.equal(own.active.validationReference.officialCardId,'45770');
 const fromOwnZones=officialId=>{
  for(const zone of [own.hand,own.deck]){
   const index=zone.findIndex(card=>card.validationReference.officialCardId===officialId);
   if(index>=0)return zone.splice(index,1)[0];
  }
  throw Error('fixture missing '+officialId);
 };
 own.active.energyCards=[fromOwnZones('49460')];
 own.active.energies=['炎'];
 const energy=fromOwnZones('49463'),evolution=fromOwnZones('49263');
 own.hand.push(energy,evolution);
 game.turnNumber=3;
 game.pendingReferenceChoice=null;
 assert.equal(game.turnPlayer,'you');
 opp.active.damage=opp.active.hp-70;
 const decide=()=>{
  const input=engine.getAIPolicyOptions(game,'you');
  const original=JSON.stringify(game),options=JSON.stringify(input);
  const action=engine.chooseStandardCandidate(input);
  assert.equal(JSON.stringify(game),original);
  assert.equal(JSON.stringify(input),options);
  assert(input.legalActions.includes(action),'candidate uses a real legal action');
  return action;
 };
 ctx.Math.random=rng;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 ctx.Math.random=prohibit;
 const action=decide();
 assert(['evolve','attach_energy'].includes(action.type),JSON.stringify(action));
 ctx.Math.random=rng;
 assert(port.dispatch('you',action).ok,'first public setup dispatches');
 ctx.Math.random=prohibit;
 const follow=decide();
 assert.equal(follow.type,action.type==='evolve'?'attach_energy':'evolve');
 ctx.Math.random=rng;
 assert(port.dispatch('you',follow).ok,'second public setup dispatches');
 ctx.Math.random=prohibit;
 assert.equal(decide().type,'attack_turn');
 console.log('PASS standard candidate public same-turn evolution and energy route');
}

{
 const engine=ctx.window.Pokeca;
 const fixtures=require('./fixtures/paired-stadium-scenario.cjs');
 const fixed=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
 const base=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8'));
 const extra=JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json','utf8'));
 const records=new Map([...base.records,...extra.records].map(r=>[r.officialCardId,r]));
 const stadium=records.get('50410');
 const forbid=ctx.Math.random;
 ctx.Math.random=()=>0.5;
 const load=state=>{
  let g=state;
  const port=engine.createUIPort({getGame:()=>g,setGame:next=>{g=next;}});
  assert(port.loadGame(g).ok);
  return port;
 };
 const fixture=fixtures.prepare(engine,fixed,records,stadium,load);
 assert(!fixture.blocked,fixture.blocked);
 const board=fixture.port.getSnapshot(),[own,opp]=board.players;
 assert.equal(board.turnPlayer,'you');
 const index=opp.hand.findIndex(c=>c.id===fixture.pairedProof.otherId);
 assert(index>=0,'a public bench backup is available');
 const reserve=opp.hand.splice(index,1)[0];
 opp.bench.push({...reserve,cardId:reserve.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 own.deck.push(...own.prizeCards.splice(1));
 own.prizes=1;
 if(own.prizeSlots)own.prizeSlots=own.prizeSlots.map(slot=>slot===own.prizeCards[0].id?slot:null);
 const port=load(board),attack={type:'attack_turn',attackIndex:0};
 assert(engine.getLegalActions(port.getSnapshot(),'you').actions.some(a=>JSON.stringify(a)===JSON.stringify(attack)));
 ctx.Math.random=forbid;
 const estimate=()=>{
  const observation=port.getView('you'),snapshot=JSON.stringify(port.getSnapshot());
  const result=ctx.window.previewAIAttack(observation,'you',attack,{evaluateKnockout:true});
  assert.equal(JSON.stringify(port.getSnapshot()),snapshot);
  assert(result.exact);
  return result;
 };
 assert.equal(estimate().win,true,'last prize without the stadium');
 ctx.Math.random=()=>0.5;
 assert(port.dispatch('you',fixture.option.action).ok);
 ctx.Math.random=forbid;
 const reduced=estimate();
 assert.equal(reduced.prizes,0);
 assert.equal(reduced.win,false,'a knockout with no prize does not guarantee victory when a bench remains');
 ctx.Math.random=()=>0.5;
 assert(port.dispatch('you',attack).ok);
 ctx.Math.random=forbid;
 assert.equal(port.getSnapshot().players[0].prizes,1);
 assert.equal(port.getSnapshot().status,'active');
 console.log('PASS real prize reduction prevents a false guaranteed-win prediction');

 const challenge=JSON.parse(JSON.stringify(board)),[attacking,defending]=challenge.players;
 defending.active.damage=0;
 const challengerIndex=defending.deck.findIndex(c=>c.kind==='pokemon'&&c.basic);
 assert(challengerIndex>=0);
 const challenger=defending.deck.splice(challengerIndex,1)[0];
 defending.bench.unshift({...challenger,cardId:challenger.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 const weak=defending.bench[1];
 weak.damage=weak.hp-10;
 if(!attacking.hand.some(c=>c.name==='ボスの指令')){
  const bossIndex=attacking.deck.findIndex(c=>c.name==='ボスの指令');
  assert(bossIndex>=0);
  attacking.hand.push(attacking.deck.splice(bossIndex,1)[0]);
 }
 const boss=attacking.hand.find(c=>c.name==='ボスの指令');
 ctx.Math.random=()=>0.5;
 const tactical=load(challenge);
 ctx.Math.random=forbid;
 const options=engine.getAIPolicyOptions(tactical.getSnapshot(),'you');
 const targets=options.legalActions.filter(a=>a.cardId===boss.id&&a.selections?.bench).map(a=>a.selections.bench[0]);
 assert(targets.includes(defending.bench[0].id)&&targets.includes(weak.id),'both public choices are legal');
 const selected=engine.chooseStandardCandidate(options);
 assert.equal(engine.chooseStrategicCandidate(options),selected,'the strategic candidate keeps the proven tactical win');
 assert.equal(selected.cardId,boss.id);
 assert.deepEqual(Array.from(selected.selections.bench),[weak.id]);
 ctx.Math.random=()=>0.5;
 assert(tactical.dispatch('you',selected).ok);
 assert(tactical.dispatch('you',attack).ok);
 ctx.Math.random=forbid;
 assert.equal(tactical.getSnapshot().winner,'you');
 console.log('PASS deterministic public target search finds a winning benched knockout');

 // An already legal knockout may be taken after a useful attachment.
 // Use a registered reserve and enough prizes that the attack cannot end the match.
 ctx.Math.random=()=>0.5;
 const preparedAgain=fixtures.prepare(engine,fixed,records,stadium,load);
 assert(!preparedAgain.blocked);
 const setup=preparedAgain.port.getSnapshot(),[charging,targetSide]=setup.players;
 const fromZone=(p,name)=>{
  const from=[p.hand,p.deck].find(zone=>zone.some(c=>c.name===name));
  assert(from,'missing registered print '+name);
  return from.splice(from.findIndex(c=>c.name===name),1)[0];
 };
 const backup=fromZone(charging,'ロケット団のニューラ');
 charging.bench.push({...backup,cardId:backup.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 charging.hand.push(fromZone(charging,'基本悪エネルギー'));
 const opposingBackup=fromZone(targetSide,'ドラメシヤ');
 targetSide.bench.push({...opposingBackup,cardId:opposingBackup.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 ctx.Math.random=()=>0.5;
 const reservePort=load(setup);
 ctx.Math.random=forbid;
 const reserveInput=engine.getAIPolicyOptions(reservePort.getSnapshot(),'you');
 assert.equal(engine.chooseBaseline(reserveInput).type,'attach_energy');
 const preparation=engine.chooseStandardCandidate(reserveInput);
 assert.equal(preparation.type,'attach_energy');
 ctx.Math.random=()=>0.5;
 assert(reservePort.dispatch('you',preparation).ok);
 assert(reservePort.dispatch('you',attack).ok);
 ctx.Math.random=forbid;
 assert.equal(reservePort.getSnapshot().players[0].prizes,5);
 console.log('PASS useful attachment preserves the already legal knockout');

 const transferBoard=JSON.parse(JSON.stringify(setup)),[transferOwner]=transferBoard.players;
 const secondReserve=fromZone(transferOwner,'マシマシラ');
 transferOwner.bench.push({...secondReserve,cardId:secondReserve.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 const switchCard=fromZone(transferOwner,'エネルギーつけかえ');
 transferOwner.hand.push(switchCard);
 ctx.Math.random=()=>0.5;
 const transferPort=load(transferBoard);
 ctx.Math.random=forbid;
 const routes=engine.getAIPolicyOptions(transferPort.getSnapshot(),'you').legalActions.filter(a=>
  a.cardId===switchCard.id&&a.selections?.attachTo?.length);
 for(const target of transferOwner.bench)assert(routes.some(a=>a.selections.attachTo[0]===target.id));
 assert(routes.every(a=>a.selections.attachTo[0]!==transferOwner.active.id));
 const move=routes.find(a=>a.selections.attachTo[0]===secondReserve.id);
 ctx.Math.random=()=>0.5;
 const moved=transferPort.dispatch('you',move);
 ctx.Math.random=forbid;
 assert(moved.ok&&moved.transitionAudit?.conservation?.ok);
 assert(transferPort.getSnapshot().players[0].bench.find(card=>card.id===secondReserve.id).energyCards.some(c=>c.id===move.selections.energy[0]));
 console.log('PASS compare and dispatch both visible destinations for a legal energy transfer');


}

{
 // Policy must not infer whether a specific card is in its shuffled deck or
 // face-down prizes merely from the availability of a declaration.
 // Registered ability and target prints; both variants preserve the full
 // 60-card multiset, all visible cards, public counts and the RNG state.
 const engine=ctx.window.Pokeca;
 const base=JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8'));
 const extension=JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json','utf8'));
 const byId=new Map([...base.records,...extension.records].map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=byId.get(id);assert(r,'missing official print '+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const cards=[entry('45274',4),entry('45276',1),entry('49463',55)];
 const deck=i=>({id:'privacy-availability-'+i,name:'privacy-availability-'+i,cards});
 const cardId=c=>c.id||c.cardId;
 const printId=c=>String(c.validationReference?.officialCardId);
 const results=[];
 for(const actor of ['you','ai']){
  let n=123;
  const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
  const built=engine.createReferenceValidationMatch({decks:[deck(0),deck(1)]},{rng,firstPlayer:actor,firstDeck:0});
  assert(built.ok,JSON.stringify(built.errors));
  const game=built.game,p=game.players.find(p=>p.id===actor);
  game.pendingReferenceChoice=null;
  game.turnNumber=actor==='you'?3:4;
  assert.equal(game.turnPlayer,actor);
  assert.equal(printId(p.active),'45274');
  p.active.damage=p.active.hp-30;
  // Establish the target in the deck without changing the deck list.
  const swapIntoDeck=(zone,index)=>{
   const j=p.deck.findIndex(c=>printId(c)==='49463');
   assert(j>=0);
   const old=zone[index],replacement=p.deck[j];
   [zone[index],p.deck[j]]=[replacement,old];
   if(zone===p.prizeCards&&Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeSlots.map(id=>id===cardId(old)?cardId(replacement):id);
  };
  for(const zone of [p.hand,p.prizeCards]){
   const index=zone.findIndex(c=>printId(c)==='45276');
   if(index>=0)swapIntoDeck(zone,index);
  }
  assert.equal(p.deck.filter(c=>printId(c)==='45276').length,1);
  const variant=JSON.parse(JSON.stringify(game)),q=variant.players.find(p=>p.id===actor);
  const d=q.deck.findIndex(c=>printId(c)==='45276'),s=q.prizeCards.findIndex(c=>printId(c)==='49463');
  assert(d>=0&&s>=0);
  const prize=q.prizeCards[s],target=q.deck[d];
  [q.prizeCards[s],q.deck[d]]=[target,prize];
  if(Array.isArray(q.prizeSlots))q.prizeSlots=q.prizeSlots.map(id=>id===cardId(prize)?cardId(target):id);
  const before=JSON.stringify(game),after=JSON.stringify(variant);
  const a=engine.getAIPolicyOptions(game,actor),b=engine.getAIPolicyOptions(variant,actor);
  assert.equal(JSON.stringify(a.observation),JSON.stringify(b.observation),'fixture visible state differs');
  const ability=options=>options.legalActions.filter(move=>move.type==='use_ability'&&move.sourceInstanceId===cardId(p.active)&&move.abilityId==='reference-45274-ability-0');
  const available=ability(a),concealed=ability(b);
  const raw=g=>ability({legalActions:engine.getLegalActions(g,actor).actions});
  assert.equal(raw(game).length,1,'manual/rule gateway retains the real valid effect');
  assert.equal(raw(variant).length,0,'canonical legality still rejects absent required target');
  assert.equal(available.length,0,'private mandatory search is withheld from AI until split resolution');
  assert.equal(concealed.length,0,'AI receives the same declaration set without target');
  assert.equal(JSON.stringify(a),JSON.stringify(b),'full AI input must be invariant');
  assert.equal(JSON.stringify(game),before);assert.equal(JSON.stringify(variant),after);
  results.push({actor,withTarget:available.length,withoutTarget:concealed.length,equal:JSON.stringify(available)===JSON.stringify(concealed)});
 }
 console.log('AI hidden evolution availability audit',JSON.stringify(results));
 assert.equal(results.length,2);
 assert(results.every(r=>r.equal),'hidden evolution availability differs across observationally identical states');
}

{
 const engine=ctx.window.Pokeca;
 const prints=new Map([
  ['45202',{name:'ノコッチ',category:'pokemon'}],
  ['45214',{name:'ビワ',category:'supporter'}],
  ['50843',{name:'ハイパーボール',category:'item'}],
  ['49463',{name:'基本超エネルギー',category:'energy'}]
 ]);
 const print=(id,count)=>({...prints.get(id),referenceOfficialCardId:id,count});
 const base=[print('45202',4),print('45214',4),print('50843',4),print('49463',48)];
 const extract=(p,id)=>p.hand.find(c=>c.validationReference.officialCardId===id)??p.deck.splice(p.deck.findIndex(c=>c.validationReference.officialCardId===id),1)[0];
 for(const actor of ['you','ai']){
  let seed=31;
  const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const match=engine.createReferenceValidationMatch({decks:[{id:'inspect1',cards:base},{id:'inspect2',cards:base}]},{rng,firstPlayer:actor});
  assert(match.ok);
  const game=match.game,own=game.players.find(p=>p.id===actor),other=game.players.find(p=>p.id!==actor);
  const observation=engine.getAIPolicyOptions(game,actor).observation;
  assert.equal(observation.players.find(p=>p.id===actor).strategyDeckProfile.size,60);
  assert.equal(observation.players.find(p=>p.id!==actor).strategyDeckProfile,undefined);
  const safe={type:'end_turn'};
  assert.equal(engine.chooseStrategicCandidate({observation:game,legalActions:[{type:'attack_turn',attackIndex:0},safe]}),
    safe,'an unprojected board is rejected before ranking');
  delete game.pendingReferenceChoice;
  game.turnNumber=3;
  const inspect=extract(own,'45214'),item=extract(other,'50843');
  assert.equal(inspect.validationReference.officialCardId,'45214');
  assert.equal(item.validationReference.officialCardId,'50843');
  if(!own.hand.includes(inspect))own.hand.push(inspect);
  if(!other.hand.includes(item))other.hand.push(item);
  const variant=JSON.parse(JSON.stringify(game)),hidden=variant.players.find(p=>p.id!==actor);
  for(const [index,card] of hidden.hand.entries())if(card.cardType==='ITEM'){
   const energy=hidden.deck.findIndex(c=>c.kind==='energy');
   assert(energy>=0);
   [hidden.hand[index],hidden.deck[energy]]=[hidden.deck[energy],card];
  }
  const declaration=g=>engine.getAIPolicyOptions(g,actor).legalActions.find(a=>a.type==='play_supporter'&&a.cardId===inspect.id);
  const full=g=>engine.getLegalActions(g,actor).actions.find(a=>a.type==='play_supporter'&&a.cardId===inspect.id);
  assert(full(game).selections.opponentCards.length>0);
  assert.deepEqual(Array.from(full(variant).selections.opponentCards),[]);
  assert(declaration(game)&&declaration(variant),'the effect remains usable in both hidden states');
  assert.equal(JSON.stringify(declaration(game)),JSON.stringify(declaration(variant)),'unrevealed hand eligibility is private for '+actor);
 }
 console.log('PASS opponent hand inspection declaration hides unknown eligibility for both seats');
}

{
 const engine=ctx.window.Pokeca;
 const fromCatalog=new Map([...JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json','utf8')).records,
  ...JSON.parse(fs.readFileSync('data/reference-effects/plans.json','utf8')).records].map(record=>[record.officialCardId,record]));
 const print=(id,count)=>{
  const card=fromCatalog.get(id);
  return {name:card.deckName,category:card.category,count,referenceOfficialCardId:id};
 };
 const forbidRandom=ctx.Math.random;
 const stack=[print('45202',4),print('47165',4),print('47097',4),print('49465',48)];
 let seed=82;
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const match=engine.createReferenceValidationMatch({decks:[{id:'a',cards:stack},{id:'b',cards:stack}]},{rng,firstPlayer:'you'});
 assert(match.ok);
 let board=match.game;
 delete board.pendingReferenceChoice;
 board.turnNumber=3;
 const own=board.players[0],take=(id)=>{
  for(const zone of [own.hand,own.deck]){
   const at=zone.findIndex(card=>card.validationReference.officialCardId===id);
   if(at>=0)return zone.splice(at,1)[0];
  }
  throw Error('card missing '+id);
 };
 const carrier=take('47165');
 own.bench.push({...carrier,cardId:carrier.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});
 const energy=take('49465'),accelerator=take('47097');
 own.discard.push(energy);
 own.hand.push(accelerator);
 ctx.Math.random=rng;
 const port=engine.createUIPort({getGame:()=>board,setGame:value=>{board=value;}});
 assert(port.loadGame(board).ok);
 ctx.Math.random=forbidRandom;
 const {observation,legalActions}=engine.getAIPolicyOptions(board,'you');
 const action=legalActions.find(a=>a.cardId===accelerator.id&&a.selections.attachTo0?.[0]===carrier.id);
 assert(action,JSON.stringify(legalActions.filter(a=>a.cardId===accelerator.id)));
 const start=JSON.stringify(board);
 assert.equal(ctx.window.previewTacticalTransition(observation,'you',action),null);
 const preview=ctx.window.previewTacticalTransition(observation,'you',action,{tactical:true});
 assert(preview);
 assert.equal(preview.players[0].bench.find(c=>c.id===carrier.id).energyCards[0].id,energy.id);
 assert.equal(JSON.stringify(board),start);
 ctx.Math.random=rng;
 const dispatched=port.dispatch('you',action);
 ctx.Math.random=forbidRandom;
 assert(dispatched.ok&&dispatched.transitionAudit.conservation.ok);
 assert.equal(board.players[0].bench.find(c=>c.id===carrier.id).energyCards[0].id,energy.id);
 console.log('PASS public discard energy acceleration matches canonical play without mutating the live board');
}
