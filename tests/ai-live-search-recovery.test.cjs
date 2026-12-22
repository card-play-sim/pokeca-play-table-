'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ctx={window:{},performance,console,setTimeout,process};
require('node:vm').runInNewContext(require('node:fs').readFileSync('ui/engine.bundle.js','utf8'),ctx);
const e=ctx.window.Pokeca;
const catalog=e.getReferenceEffectCatalog({includeExtensions:true}).records;
function entry(name,count){
 const r=catalog.find(c=>c.deckName===name&&c.attacks?.every(a=>a.plan)&&c.abilities?.every(a=>a.plan));
 assert(r,name);
 return {name,category:r.category,count,referenceOfficialCardId:r.officialCardId};
}
test('trainer-only search -> recover missing type -> attach -> attack through live gateway',()=>{
 const deck={id:'ai',name:'recovery',cards:[
  entry('ドラメシヤ',4),entry('ヨマワル',4),entry('ロケット団のラムダ',4),
  entry('ボスの指令',4),entry('夜のタンカ',4),entry('基本超エネルギー',20),entry('基本炎エネルギー',20)
 ]};
 let seed=42;
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const built=e.createReferenceValidationMatch({decks:[deck,deck]},{rng,firstPlayer:'ai',firstDeck:1});
 assert(built.ok,JSON.stringify(built.errors));
 let g=built.game;
 const own=()=>g.players.find(p=>p.id==='ai');
 for(const p of g.players){
  p.deck.push(...p.hand,p.active,...p.bench);
  p.hand=[];
  const take=name=>{
   const i=p.deck.findIndex(c=>c.name===name);
   assert(i>=0,name);
   return p.deck.splice(i,1)[0];
  };
  const mon=name=>({...take(name),damage:0,energyCards:[],energies:[],enteredTurn:0});
  p.active=mon('ドラメシヤ');
  p.bench=[mon('ヨマワル')];
  if(p.id==='ai'){
   p.hand=[take('ロケット団のラムダ')];
   p.discard.push(take('基本炎エネルギー'),take('基本超エネルギー'));
  }
 }
 g.turnPlayer='ai';g.turnNumber=5;g.pendingPrizeSelection=null;g.pendingReferenceChoice=null;
 const port=e.createUIPort({getGame:()=>g,setGame:next=>{g=next;}});
 const actions=()=>e.getLegalActions(g,'ai').actions;
 const play=a=>{assert(a);const result=port.dispatch('ai',a);assert(result.ok,JSON.stringify(result.errors));};
 const search=()=>actions().find(a=>a.cardId===own().hand[0].id);
 assert(search(),JSON.stringify([g.status,actions().map(a=>a.type),own().hand[0].cardType]));
 assert(!actions().some(a=>a.type==='attack_turn'));
 const id=search().selections.cards[0];
 assert.equal(own().deck.find(c=>c.id===id).name,'夜のタンカ');
 own().deck.reverse();
 assert.equal(search().selections.cards[0],id);
 play(search());
 play(actions().find(a=>a.type==='play_item'));
 assert.equal(own().hand[0].energyType,'超');
 play(actions().find(a=>a.type==='attach_energy'&&a.target==='active'));
 play(actions().find(a=>a.type==='attack_turn'));
 assert.equal(g.players.find(p=>p.id!=='ai').active.damage,10);
});
