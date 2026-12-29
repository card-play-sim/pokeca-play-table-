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
// Attacker: Dragapult ex using Phantom Dive (200 to the Active, then 6
// damage counters on the opponent's Bench in any distribution).
// Opponent Bench: a counter-transfer holder (moves up to 3 counters from
// its side onto ours once a turn when its Energy requirement is met) and
// a Doronchi at 40 damage (five counters knock it out for a prize).
const aiDeck = { id: 'ai', name: 'dragapult', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('アチャモ'), 4), entry(byName('ワカシャモ'), 4), entry(byName('バシャーモex'), 2),
  entry(energyId('炎'), 12), entry(energyId('超'), 10), entry(energyId('雷'), 2),
  entry(byName('ハイパーボール'), 4), entry(byName('なかよしポフィン'), 4),
  entry(byName('リーリエの決心'), 4), entry(byName('ボスの指令'), 2), entry(byName('ふしぎなアメ'), 1),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(byName('マシマシラ'), 4), entry(energyId('悪'), 14), entry(energyId('炎'), 6),
  entry(byName('ハイパーボール'), 4), entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
]};
const oid = c => c.validationReference?.officialCardId;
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
async function playScene(moverReady, policy, turn = 7) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench);
  own.hand = []; own.bench = [];
  own.active = asField(take(own, 'ドラパルトex'), [takeEnergy(own, '炎'), takeEnergy(own, '超')]);
  opp.active = asField(take(opp, 'ドラパルトex'));
  const holder = asField(take(opp, 'マシマシラ'), moverReady ? [takeEnergy(opp, '悪')] : []);
  const victim = asField(take(opp, 'ドロンチ'));
  victim.damage = 40; // 50 HP left: five counters knock it out
  opp.bench = [holder, victim];
  opp.hand = [];
  game.turnNumber = turn;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  let action;
  const res = await engine.chooseAndDispatch(port, 'ai', input => {
    action = policy(input);
    assert(input.legalActions.includes(action));
    return action;
  });
  assert(res.ok, JSON.stringify(res.errors));
  return { action, victimId: victim.id, holderId: holder.id };
}
(async () => {
  for (const policy of [engine.chooseTacticalCandidate, input => engine.chooseTeacherProCandidate(input,
      { expired: () => false, onProgress: () => {} })]) {
    // Counter-transfer holder ready: the gateway default (all six on the
    // first Bench candidate, the holder itself) takes no prize and lets
    // the holder move three counters back. The chosen distribution must
    // take the available Bench knockout instead.
    const ready = await playScene(true, policy);
    assert.equal(ready.action.type, 'attack_turn', JSON.stringify(ready.action));
    const readyAlloc = ready.action.selections?.allocation || {};
    assert.ok((readyAlloc[ready.victimId] || 0) >= 5,
      'expected the knockout distribution, got ' + JSON.stringify(readyAlloc));

    // No counter-transfer threat (holder has no Energy): the most
    // advantageous distribution is still the knockout distribution.
    const plain = await playScene(false, policy);
    assert.equal(plain.action.type, 'attack_turn', JSON.stringify(plain.action));
    const plainAlloc = plain.action.selections?.allocation || {};
    assert.ok((plainAlloc[plain.victimId] || 0) >= 5,
      'expected the knockout distribution, got ' + JSON.stringify(plainAlloc));
  }
  // Separate controlled learning-path test. Do not count the intentionally
  // wrong proposal below as a natural AI error.
  const {experiencePair,describeExperience,proChoice,validProModel}=await import('../ui/learning-policy-runtime.mjs');
  const {makePurposeModel}=await import('../ui/human-exact-review.mjs');
  let tested=false;
  await playScene(true,input=>{
    const attacks=input.legalActions.filter(a=>a.type==='attack_turn'&&a.selections?.allocation);
    const good=attacks.find(a=>describeExperience(input.observation,a,engine)?.move[5].startsWith('ko'));
    const bad=attacks.find(a=>!describeExperience(input.observation,a,engine)?.move[5].startsWith('ko'));
    assert(good&&bad,'legal allocation features must distinguish taking a prize from pressure');
    const pair=experiencePair(input.observation,bad,good,engine);assert(pair);
    const model=makePurposeModel([{matchId:'controlled',positions:[{status:'bad',complete:true,purposePairs:[pair]}]}]);
    assert.equal(model.rules.length,1);assert(!validProModel(model,{}));
    // Do not bypass the live terminal or private evaluation guard.
    const narrow={...input,legalActions:[bad,good]};
    assert.equal(proChoice(narrow,bad,{},model,engine),good);
    assert.equal(proChoice(narrow,bad,{privateEvaluated:true},model,engine),bad);
    assert(!JSON.stringify(model).includes('reference-'));
    tested=true;
    return good;
  });
  assert(tested);
  console.log('counter allocation choice scenarios passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
