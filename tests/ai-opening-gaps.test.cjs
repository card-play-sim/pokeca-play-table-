const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 8), entry(energyId('超'), 10), entry(energyId('悪'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('アカマツ'), 3), entry(byName('リーリエの決心'), 3),
  entry(byName('ヒカリ'), 1), entry(byName('エネルギー転送'), 1),
]};
const oid = c => c.validationReference?.officialCardId;
const takeFromDeck = (side, deckName) => {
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
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, aiDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  return built.game;
}
function scenario(turn,setup,types){
 const g=build(42),p=g.players.find(x=>x.id==='ai');
 p.deck.push(...p.hand,p.active,...p.bench);
 p.hand=[];p.bench=[];g.pendingReferenceChoice=null;g.turnNumber=turn;
 const take=n=>takeFromDeck(p,n);
 const mon=(n,...types)=>{
  const card=asField(take(n));
  card.energyCards=types.map(t=>takeEnergy(p,t));card.energies=types;
  return card;
 };
 setup(p,take,mon,g.players.find(x=>x!==p));
 const input=engine.getAIPolicyOptions(g,'ai');
 input.legalActions=input.legalActions.filter(a=>types.includes(a.type));
 const action=engine.chooseTacticalCandidate(input);
 assert(input.legalActions.includes(action));
 return {action,p,menu:input.legalActions};
}
const order=scenario(1,(p,take,mon)=>{
 p.active=mon('ドラメシヤ');
 p.hand.push(take('なかよしポフィン'),take('基本超エネルギー'),take('ヨマワル'));
},['play_item','bench_basic','attach_energy','end_turn']);
assert.equal(order.action.type,'play_item');
const draw=scenario(5,(p,take,mon)=>{
 p.active=mon('ドラパルトex','超');
 p.hand.push(take('リーリエの決心'),take('ドロンチ'),take('サマヨール'),take('サマヨール'),take('ヨノワール'),take('ボスの指令'));
},['play_supporter','attack_turn','end_turn']);
assert(draw.menu.some(a=>a.type==='attack_turn'));
assert.equal(draw.p.hand.find(c=>c.id===draw.action.cardId)?.name,'リーリエの決心');
assert.equal(draw.action.type,'play_supporter');
const energy=scenario(3,(p,take,mon)=>{
 p.active=mon('スボミー');p.bench.push(mon('ドラメシヤ'));
 p.hand.push(take('基本超エネルギー'),take('基本悪エネルギー'));
},['attach_energy','end_turn']);
assert.equal(energy.action.type,'attach_energy');
assert.equal(energy.action.target,0);
assert.equal(energy.p.hand[energy.action.cardIndex].energyType,'超');
const exit=scenario(5,(p,take,mon)=>{
 p.active=mon('スボミー');p.bench.push(mon('ドラパルトex','炎','超'));
},['attack_turn','retreat','end_turn']);
assert(exit.menu.some(a=>a.type==='attack_turn'));
assert.equal(exit.action.type,'retreat');
const reserve=scenario(3,(p,take,mon)=>{
 p.active=mon('ドラメシヤ');p.bench.push(mon('ヨマワル'),mon('マシマシラ'));
 p.hand.push(take('ドラメシヤ'));
},['bench_basic','end_turn']);
assert.equal(reserve.action.type,'bench_basic');
const supply=scenario(3,(p,take,mon)=>{
 p.active=mon('ドラメシヤ');
 p.hand.push(take('エネルギー転送'));
},['play_item','end_turn']);
assert.equal(supply.action.type,'play_item');
const win=scenario(5,(p,take,mon,enemy)=>{
 p.active=mon('ドラパルトex','超');
 p.hand.push(take('リーリエの決心'));
 enemy.active.damage=enemy.active.hp-10;
 enemy.deck.push(...enemy.bench);enemy.bench=[];
},['attack_turn','play_supporter','end_turn']);
assert.equal(win.action.type,'attack_turn','never spend a guaranteed win on a draw');
const lock=scenario(5,(p,take,mon)=>{
 p.active=mon('スボミー');p.bench.push(mon('ドラメシヤ'));
},['attack_turn','retreat','end_turn']);
assert.equal(lock.action.type,'attack_turn','keep disruption while the main line cannot pay');
console.log('PASS search before spending, six-card draw, pre-evolution attachment, lock exit, reserve, energy search');

const recon=scenario(5,(p,take,mon,enemy)=>{
 p.active=mon('ドラメシヤ','超');
 p.bench.push(mon('ドロンチ'));
 p.hand.push(take('基本炎エネルギー'));
},['attack_turn','use_ability','attach_energy','end_turn']);
assert(recon.menu.some(a=>a.type==='attack_turn'));
assert.equal(recon.action.type,'use_ability','get free information before committing energy with a short hand');

const refill=scenario(7,(p,take,mon,enemy)=>{
 p.active=mon('ヨノワール','超','超','炎');
 p.hand.push(take('リーリエの決心'));
 enemy.deck.push(enemy.active);
 enemy.active=asField(takeFromDeck(enemy,'ドラパルトex'));
},['play_supporter','attack_turn','end_turn']);
assert(refill.menu.some(a=>a.type==='attack_turn'));
assert.equal(refill.action.type,'play_supporter','refresh a one-card hand before a payable non-KO');
console.log('PASS opening free information and short-hand replenishment');

// The legal menu, not elapsed time, determines whether item search comes
// before a commitment. Reuse the same cards across both former cutoffs.
for(const turn of [4,5,8,9,20]){
 const late=scenario(turn,(p,take,mon)=>{
  p.active=mon('ドラメシヤ');
  p.hand.push(take('なかよしポフィン'),take('基本超エネルギー'),take('ヨマワル'));
 },['play_item','bench_basic','attach_energy','end_turn']);
 assert.deepEqual(late.action,order.action,'same setup and legal menu at turn '+turn);
}
