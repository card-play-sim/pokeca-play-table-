'use strict';
// Regression tests for the 2026-12-21 playtest reports: Energy kept
// landing on wall/support Pokemon and on the self-knockout role
// (Cursed Bomb), where it is wasted or lost with the Pokemon, instead
// of developing the main line or staying in hand. General criteria
// only: weak line damage, support/draw role, self-knockout Ability.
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
  entry(byName('スボミー'), 2), entry(byName('マシマシラ'), 2), entry(byName('キチキギスex'), 1), entry(byName('ニャースex'), 1),
  entry(byName('ヨマワル'), 2), entry(byName('サマヨール'), 2), entry(byName('ヨノワール'), 1),
  entry(energyId('炎'), 6), entry(energyId('超'), 10), entry(energyId('悪'), 4),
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
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });
const energyOn = (own, name) => {
  const mon = [own.active, ...own.bench].find(c => nameOf(c) === name);
  assert(mon, 'not on field ' + name);
  return (mon.energyCards || []).length;
};

async function playScene(setup, policy) {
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
  game.turnNumber = 5;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  for (let step = 0; step < 20; step++) {
    let last = null;
    const res = await engine.chooseAndDispatch(port, 'ai', async input => { last = await policy(input); return last; });
    assert(res.ok, 'dispatch failed: ' + JSON.stringify(res.errors || res).slice(0, 200));
    if (last?.type === 'end_turn' || last?.type === 'attack_turn') break;
    if (game.status !== 'active') break;
  }
  return own;
}

const proPolicy = async input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {}, onEvaluate: null });
const standardPolicy = async input => engine.chooseTacticalCandidate(input);

(async () => {
  for (const [label, policy] of [['pro', proPolicy], ['standard', standardPolicy]]) {
    // Bench wall next to a developing main line: develop the main line.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'スボミー'));
        o.bench = [asField(take(o, 'マシマシラ')), asField(take(o, 'ドロンチ'))];
        o.hand = [takeEnergy(o, '超')];
      }, policy);
      assert.equal(energyOn(own, 'マシマシラ'), 0, label + ': no Energy on the bench wall');
      assert.equal(energyOn(own, 'ドロンチ'), 1, label + ': main line develops');
    }
    // Only walls on the Bench: hold the Energy in hand.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'スボミー'));
        o.bench = [asField(take(o, 'マシマシラ')), asField(take(o, 'キチキギスex'))];
        o.hand = [takeEnergy(o, '超')];
      }, policy);
      assert.equal(energyOn(own, 'マシマシラ'), 0, label + ': bench wall stays bare');
      assert.equal(energyOn(own, 'キチキギスex'), 0, label + ': bench support stays bare');
      assert(own.hand.some(c => c.kind === 'energy'), label + ': Energy held in hand');
    }
    // Wall Active with its Ability Energy already attached: no second
    // Energy just to swing weakly.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'マシマシラ'), [takeEnergy(o, '悪')]);
        o.bench = [asField(take(o, 'キチキギスex'))];
        o.hand = [takeEnergy(o, '超')];
      }, policy);
      assert.equal(energyOn(own, 'マシマシラ'), 1, label + ': wall Active gets no extra Energy');
      assert.equal(energyOn(own, 'キチキギスex'), 0, label + ': bench support gets none either');
      assert(own.hand.some(c => c.kind === 'energy'), label + ': Energy held in hand');
    }
    // Self-knockout role on the Bench: no Energy parked on it.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'スボミー'));
        o.bench = [asField(take(o, 'サマヨール'))];
        o.hand = [takeEnergy(o, '超')];
      }, policy);
      assert.equal(energyOn(own, 'サマヨール'), 0, label + ': no Energy on the self-knockout role');
      assert(own.hand.some(c => c.kind === 'energy'), label + ': Energy held in hand');
    }
    // Self-knockout role in the Active spot: no Energy to attack weakly
    // or to retreat to a Bench that cannot use the spot.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'サマヨール'), [takeEnergy(o, '悪')]);
        o.bench = [asField(take(o, 'キチキギスex'))];
        o.hand = [takeEnergy(o, '超')];
      }, policy);
      assert.equal(energyOn(own, 'サマヨール'), 1, label + ': self-knockout Active gets no extra Energy');
      assert(own.hand.some(c => c.kind === 'energy'), label + ': Energy held in hand');
    }
    // Energy-search supporter with only wall/self-knockout targets:
    // take one Energy to hand instead of wasting the attachment.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'スボミー'));
        o.bench = [asField(take(o, 'サマヨール')), asField(take(o, 'キチキギスex'))];
        o.hand = [take(o, 'アカマツ')];
      }, policy);
      assert.equal(energyOn(own, 'サマヨール'), 0, label + ': searched Energy not parked on self-knockout role');
      assert.equal(energyOn(own, 'キチキギスex'), 0, label + ': searched Energy not parked on support');
      assert(own.hand.some(c => c.kind === 'energy'), label + ': searched Energy taken to hand');
    }
    // Energy-search supporter with a developing main line present:
    // attach there, not to the self-knockout role.
    {
      const own = await playScene(o => {
        o.active = asField(take(o, 'スボミー'));
        o.bench = [asField(take(o, 'サマヨール')), asField(take(o, 'ドラメシヤ'))];
        o.hand = [take(o, 'アカマツ')];
      }, policy);
      assert.equal(energyOn(own, 'サマヨール'), 0, label + ': searched Energy avoids self-knockout role');
      assert(energyOn(own, 'ドラメシヤ') > 0, label + ': searched Energy develops main line');
    }
  }
  console.log('PASS ai wall/self-knockout energy-attach regression scenes');
})().catch(error => { console.error(error); process.exit(1); });
