'use strict';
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
const aiDeck = { id: 'ai', name: 'mega', cards: [
  entry(byName('メガレックウザex'), 3), entry(byName('メガガルーラex'), 2), entry(byName('ラティアスex'), 2),
  entry(byName('ヒビキのホウオウex'), 2), entry(byName('キチキギスex'), 1),
  entry(energyId('炎'), 10), entry(energyId('雷'), 10), entry(energyId('超'), 8),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('エネルギーつけかえ'), 4), entry(byName('ふしぎなアメ'), 4),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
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
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });
async function playScene(setup, policy, turn=1) {
  let n = 777;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  setup(own);
  opp.active = asField(take(opp, 'ピカチュウex'));
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  game.turnNumber = turn;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let receipt, action;
  const res=await engine.chooseAndDispatch(port,'ai',input=>{
    assert(input.observation.players.every(p=>!p.deck.length&&!p.prizeCards.length&&
      (p.id==='ai'||!p.hand.length&&!p.strategyDeckProfile)));
    action=policy(input);
    assert(input.legalActions.includes(action));
    receipt=engine.getStrategicDecisionReceipt(action);
    return action;
  });
  assert(res.ok,JSON.stringify(res.errors));
  return {action,receipt};
}
(async()=>{
 for(const policy of [engine.chooseTacticalCandidate,input=>engine.chooseTeacherProCandidate(input,
    {expired:()=>false,onProgress:()=>{}})]){
  const scene=(energy,bench=false)=>playScene(p=>{
    p.active=asField(take(p,'ラティアスex'),energy.map(t=>takeEnergy(p,t)));
    p.active.retreatCost=0;
    if(bench)p.bench=[asField(take(p,'メガガルーラex'))];
    p.hand=[takeEnergy(p,'雷')];
  },policy);
  const escape=await playScene(p=>{
    p.active=asField(take(p,'ヒビキのホウオウex'),[takeEnergy(p,'炎')]);
    p.bench=[asField(take(p,'メガガルーラex'),['炎','炎','雷'].map(t=>takeEnergy(p,t)))];
    p.hand=[takeEnergy(p,'雷')];
  },policy,5);
  assert.equal(escape.receipt?.attachment?.reason,'enable_retreat',JSON.stringify(escape));
  const hold=await scene([]);
  assert.equal(hold.action.type,'end_turn');
  assert.equal(hold.receipt.plan.primary,null);
  const reserve=await scene([],true);
  assert.equal(reserve.action.target,0);
  assert.equal(reserve.receipt.attachment.target,'メガガルーラex');
  const ready=await scene(['超','超']);
  assert.equal(ready.receipt.attachment.reason,'complete_attack');
  assert.equal(ready.receipt.attachment.missingAfter,0);
  assert.equal((await scene(['超','超','炎'])).action.type,'end_turn');
 }
 console.log('role attachment scenarios passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
