'use strict';
// Fixed public-mechanics fixtures: a useful deterministic basic-energy
// recovery must not be lost by ending a turn or by attaching to a wall.
// These are official-print synthetic scenes, not a replay of private logs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const matches = records.filter(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  const r=matches.find(x=>x.abilities?.some(a=>a.plan?.mechanic==='MASS_ENERGY_ROUTE'&&a.plan.zone==='discard'))||matches[0];
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
let aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2), entry(byName('キチキギスex'), 1), entry(byName('ニャースex'), 1),
  entry(byName('アチャモ'), 2), entry(byName('ワカシャモ'), 2), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 6), entry(energyId('超'), 9), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ふしぎなアメ'), 2),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('なかよしポフィン'), 4), entry(byName('ふしぎなアメ'), 2),
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7),
]};
const oid = c => c.validationReference?.officialCardId;
const nameOf = c => c?.name || records.find(r => String(r.officialCardId) === String(oid(c)))?.deckName;
const take = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = c => ({ ...c, damage: 0, energyCards: [], energies: [], enteredTurn: 0 });

function build(seed) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}


const id=c=>c.id||c.cardId;
const original=aiDeck;
async function scene(policy,{source='バシャーモex',energy='炎',win=false,discard=true,reserve=true,wrong=false}={}) {
 aiDeck=source==='バシャーモex'?original:{...original,cards:original.cards.map(e=>e.name==='バシャーモex'?entry(byName(source),e.count):e.name==='基本悪エネルギー'?entry(energyId(energy),e.count):e)};

 if(source==='ロケット団のワナイダー')aiDeck={...aiDeck,cards:aiDeck.cards.map(e=>e.name==='アチャモ'?entry(byName('ロケット団のタマンチュラ'),e.count):e)};
 let game=build(777), own=game.players.find(p=>p.id==='ai'), opp=game.players.find(p=>p.id!=='ai');
 for(const side of [own,opp]){side.deck.push(...side.hand,side.active,...side.bench); side.hand=[];side.bench=[];}
 own.active=asField(take(own,'スボミー'));
 own.bench=[source,...(source==='ロケット団のワナイダー'?['ロケット団のタマンチュラ','ロケット団のタマンチュラ']:['ドラメシヤ'])].map(n=>asField(take(own,n)));
 if(source==='バシャーモex')own.bench[0].energyCards=[takeEnergy(own,'悪')];
 else own.bench[0].energyCards=Array.from({length:source==='シビビール'?2:1},()=>takeEnergy(own,energy));
 own.bench[1].energyCards=[takeEnergy(own,'超')];
 if(discard)own.discard.push(takeEnergy(own,wrong?'炎':energy));
 if(!reserve){own.bench[0].energyCards.push(takeEnergy(own,energy));own.bench[1].energyCards.push(takeEnergy(own,'炎'));}
 opp.active=asField(take(opp,'ドラメシヤ')); opp.bench=[asField(take(opp,'ピカチュウex'))];
 game.turnNumber=6;game.turnPlayer='ai';game.phase='main';game.attachedEnergy=true;
 if(win){
   opp.active.damage=opp.active.hp-10;
   for(const c of own.prizeCards.slice(1))own.discard.push(c);
   own.prizeCards=own.prizeCards.slice(0,1);
   if(own.prizeSlots)own.prizeSlots=own.prizeSlots.map((v,i)=>i===0?id(own.prizeCards[0]):null);
   own.prizes=1;
 }
 game.pendingReferenceChoice=null;game.pendingPrizeSelection=null;game.manualPrizeSelection=false;
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 const loaded=port.loadGame(game);assert(loaded.ok,JSON.stringify(loaded).slice(0,500));

 const actions=[],firstTurn=game.turnNumber;
 const start=performance.now();
 for(let i=0;i<10&&game.turnNumber===firstTurn&&game.status==='active';i++){
   let last;
   const result=await engine.chooseAndDispatch(port,'ai',async input=>{last=await policy(input,port);return last;});
   assert(result.ok,JSON.stringify(result.errors));
   actions.push(last);
   if(last.type==='attack_turn'||last.type==='end_turn')break;
 }
 const side=game.players.find(p=>p.id==='ai');
 return {side,game,actions,ms:performance.now()-start};
}
function workerPolicy(compare){
 const workerCtx={performance,setTimeout,clearTimeout,console};
 workerCtx.self=workerCtx;
 vm.createContext(workerCtx);
 workerCtx.importScripts=()=>vm.runInContext(fs.readFileSync('ui/engine.bundle.js','utf8'),workerCtx);
 vm.runInContext(fs.readFileSync('ui/teacher-pro-worker.js','utf8'),workerCtx);
 let requestId=0;
 return async(input,port)=>{
  const root=port.getSnapshot();delete root.referenceRngState;
  let done;
  workerCtx.postMessage=x=>{if(x.done)done=x;};
  await workerCtx.onmessage({data:{requestId:++requestId,observation:input.observation,privateRoot:root,legalActions:input.legalActions,compare,build:'1',budgetMs:3000}});
  assert(done&&!done.error,JSON.stringify(done));
  return done.action;
 };
}
(async()=>{
 const modes=[['standard',input=>engine.chooseTacticalCandidate(input)],['pro-worker',workerPolicy(false)],['pro-worker-line-comparison',workerPolicy(true)]];
 for(const [label,policy] of modes){
  const r=await scene(policy);
  const used=r.actions[0];
  console.log(label,JSON.stringify(r.actions),r.side.active.name,r.side.bench.map(c=>[c.name,c.energyCards.map(e=>e.energyType)]),r.ms.toFixed(1));
  assert.equal(used.type,'use_ability',label+' uses free acceleration first');
  const charged=[r.side.active,...r.side.bench].find(c=>c.name==='バシャーモex');
  assert(charged.energyCards.some(c=>c.energyType==='炎'),label+' actual attack preparation');
  const lock=[r.side.active,...r.side.bench].find(c=>c.name==='スボミー');
  assert.equal(lock.energyCards.length,0,label+' no wasted control Energy');
  assert(r.actions.some(a=>a.type==='attack_turn'),label+' still attacks');
  if(r.side.active.name==='スボミー')assert(r.game.referenceItemLock?.some(x=>x.playerId==='you'),label+' retains the lock');
  else {assert.equal(r.side.active.name,'バシャーモex');assert.equal(r.game.players.find(p=>p.id==='ai').prizes,5,label+' 200 attack took a prize');}

  const w=await scene(policy,{win:true});
  assert.equal(w.actions[0].type,'attack_turn',label+' proven win first');
  assert.equal(w.game.winner,'ai');
  for(const [source,energy] of [['パーモット','雷'],['シビビール','雷'],['ロケット団のワナイダー','草']]){
   const other=await scene(policy,{source,energy});
   const selected=other.actions[0],target=[other.side.active,...other.side.bench].find(c=>c.name===source);
   assert.equal(selected.type,'use_ability',label+' '+source+' uses energy recovery');
   assert.equal(target.energyCards.length,source==='シビビール'?3:2,label+' legal target actually received Energy');
   assert(selected.selections.energy.length===1);
   if(source!=='ロケット団のワナイダー'){
    const wrong=await scene(policy,{source,energy,wrong:true});
    assert(!wrong.actions.some(a=>a.type==='use_ability'),label+' '+source+' rejects wrong energy type');
   }
  }
  const unused=await scene(policy,{reserve:false});
  assert(!unused.actions.some(a=>a.type==='use_ability'),label+' no wasted acceleration when both routes are already prepared');
  const no=await scene(policy,{discard:false});
  assert(!no.actions.some(a=>a.type==='use_ability'),label+' no discard Energy => no ability');
 }
 console.log('PASS free discard acceleration, actual gateway+worker, terminal and absent-energy checks');
})().catch(e=>{console.error(e);process.exit(1)});
