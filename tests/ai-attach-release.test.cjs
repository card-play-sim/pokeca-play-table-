'use strict';
// Regression tests: hand-attachment release value and counter-fuel
// stockpiling (learning records rowid 43 T6/T10 and rowid 40 T7,
// 2026-12-29 night analysis). Two general defects, no card-name
// branches:
//
//  (A) Counter-transfer fuel was priced as a flat 95 whenever a deck
//      profile promised synergy and a stock slot was open — without
//      asking whether the fuel could ever be spent: no damage
//      counters anywhere to move, no checkup holder to create any,
//      and a second holder stocked while the first fueled holder had
//      never once been usable. Verified prospects (the transfer is
//      usable right after the attachment, or after the turn-end
//      checkup and the public reply) keep their full price and are
//      now evaluated FIRST; a prospect-less stock is priced at the
//      small banking level, only when counters exist or a checkup
//      holder will create them, and a second stock earns nothing
//      while the first fueled holder is not usable.
//  (B) An attachment that completes the Active's retreat cost was
//      priced only by the discounted promotion value, never by the
//      attack the retreat unlocks — so it lost to the flat fuel
//      price even with two completed attackers waiting on the Bench
//      (row 43 T10: the Active Snorunt got nothing, the fuel went to
//      a bench holder, and the turn passed without an attack). The
//      release is now priced by a shared helper — the better of the
//      promotion price (charged only the shortage this attachment
//      covers) and the unlocked attack's board-estimated damage,
//      both discounted — in the override layer and in
//      localPreparation alike. With no attack-ready Bench Pokemon
//      the release stays at the small promotion price, and parking
//      Energy on an already-payable Active remains penalized.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8'), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byId = id => {
  const r = records.find(x => String(x.officialCardId) === String(id) &&
    x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + id);
  return r;
};
const entry = (id, count) => { const r = byId(id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId }; };
const byName = name => records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
const energyEntry = (type, count) => {
  const r = records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
  assert(r, 'energy record missing ' + type);
  return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId };
};
const entryC = (r, count) => entry(r.officialCardId, count);
// Row 43's print composition: Snorunt 49960, Grimmsnarl ex 50003,
// Munkidori 49784 (with Impidimp 47257 / Morgrem 47258 / Froslass
// 45724 from the same deck family).
const aiDeck = { id: 'ai', name: 'grim', cards: [
  entry(47257, 4), entry(47258, 3), entry(50003, 3),
  entry(49960, 2), entry(45724, 2), entry(49784, 2),
  energyEntry('悪', 16), energyEntry('水', 8),
  entryC(byName('ハイパーボール'), 4), entryC(byName('リーリエの決心'), 4),
  entryC(byName('ボスの指令'), 2), entryC(byName('なかよしポフィン'), 4),
  entryC(byName('ふしぎなアメ'), 2), energyEntry('悪', 4),
]};
const oppDeck = { id: 'opp', name: 'dud', cards: [
  entry(47805, 4), energyEntry('草', 16), energyEntry('超', 8),
  entryC(byName('ハイパーボール'), 4), entryC(byName('リーリエの決心'), 4),
  entryC(byName('ボスの指令'), 2), entryC(byName('なかよしポフィン'), 4),
  entryC(byName('ふしぎなアメ'), 4), entryC(byName('ピカチュウex'), 4), energyEntry('雷', 10),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, idWanted) => {
  const i = side.deck.findIndex(c => String(oid(c)) === String(idWanted));
  assert(i >= 0, 'not in deck ' + idWanted);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = [], extra = {}) => ({ ...c, damage: 0, energyCards, energies: energyCards.map(e => e.energyType), enteredTurn: 0, ...extra });

function build(mutate, seed = 4242, turn = 8) {
  let n = seed;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 400));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  for (const side of [own, opp]) {
    side.deck.push(...side.hand, ...(side.active ? [side.active] : []), ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = []; side.discard = [];
  }
  const refs = mutate({ own, opp });
  own.prizes = 4; own.prizeCards = own.deck.splice(-4);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = 4; opp.prizeCards = opp.deck.splice(-4);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = turn; game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null; game.pendingPrizeSelection = null;
  return { game, own, opp, ...refs };
}
async function playTurn(game, policy) {
  const port = engine.createUIPort({ getGame: () => game, setGame: g => { Object.assign(game, g); } });
  const steps = [];
  for (let i = 0; i < 30; i++) {
    if (game.turnPlayer !== 'ai' || game.status === 'finished') break;
    const res = await engine.chooseAndDispatch(port, 'ai', input => {
      const action = policy(input);
      assert(input.legalActions.includes(action));
      const me = input.observation.players.find(p => p.id === 'ai');
      steps.push({ action, activeId: me.active?.id, benchIds: me.bench.map(c => c.id) });
      return action;
    });
    assert(res.ok, JSON.stringify(res.errors));
    if (steps[steps.length - 1].action.type === 'end_turn') break;
  }
  return steps;
}
const tactical = input => engine.chooseTacticalCandidate(input);
const teacherPro = input => engine.chooseTeacherProCandidate(input, { expired: () => false, onProgress: () => {} });
const attachStep = steps => steps.find(s => s.action.type === 'attach_energy');
const attachTargetId = step => step.action.target === 'active' ? step.activeId : step.benchIds[step.action.target];
const oppBoard = ({ opp }) => {
  opp.active = asField(take(opp, 47805), [takeEnergy(opp, '草'), takeEnergy(opp, '草')], { enteredTurn: 2 });
  opp.bench = [asField(take(opp, 47805), [], { enteredTurn: 6 })];
};

(async () => {
  // Scene 1 (reproduction, row 43 T10 with the real prints): the
  // Active Snorunt holds no Energy and cannot attack with the Dark
  // Energy in hand; two completed Grimmsnarl ex wait on the Bench.
  // Attaching to the Active pays its retreat and unlocks a 180
  // attack this turn. Before the fix the flat fuel price sent the
  // Energy to the unfueled bench Munkidori and the turn passed
  // without an attack.
  const scene1 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 49960), [], { enteredTurn: 3 });
    const grim1 = asField(take(own, 50003), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 5 }); grim1.damage = 30;
    const grim2 = asField(take(own, 50003), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 7 });
    const morgrem = asField(take(own, 47258), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 6 });
    const fueled = asField(take(own, 49784), [takeEnergy(own, '悪')], { enteredTurn: 4 });
    const unfueled = asField(take(own, 49784), [], { enteredTurn: 8 });
    own.bench = [grim1, grim2, morgrem, fueled, unfueled];
    own.hand = [takeEnergy(own, '悪'), take(own, byName('リーリエの決心').officialCardId)];
    oppBoard({ opp });
    return { unfueled };
  }, 31337, 10);
  {
    const s = scene1();
    const steps = await playTurn(s.game, tactical);
    const at = attachStep(steps);
    assert(at, 'scene1 tactical: an attachment happens');
    assert.strictEqual(at.action.target, 'active',
      'scene1 tactical: the attachment pays the Active\'s retreat (unlocking the ready Bench attacker), got target ' + JSON.stringify(at.action.target));
    assert.notStrictEqual(attachTargetId(at), s.unfueled.id,
      'scene1 tactical: the Energy does not go to the unfueled counter holder');
    const types = steps.map(x => x.action.type);
    assert(types.includes('retreat') && types.includes('attack_turn'),
      'scene1 tactical: the turn continues retreat -> attack, got ' + types.join(','));
    console.log('PASS scene1: release attachment beats prospect-less fuel (row 43 T10)');
  }
  {
    // Preservation on the teacher path: it already found the
    // release line here and must keep attacking.
    const s = scene1();
    const steps = await playTurn(s.game, teacherPro);
    const at = attachStep(steps);
    assert(at && at.action.target === 'active',
      'scene1 pro: the attachment still pays the Active\'s retreat');
    assert(steps.some(x => x.action.type === 'attack_turn'),
      'scene1 pro: the turn still reaches an attack');
    console.log('PASS scene1 pro: release line preserved on the teacher path');
  }

  // Scene 2 (reproduction): counter synergy exists only on paper
  // (deck profile), no damage counters anywhere and no checkup
  // holder in play — the fuel can never be spent. A real (banking
  // level) development attachment to the bench Morgrem must beat
  // the stockpile after the fix; before the fix the flat 95 won.
  const scene2 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 47258), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 3 });
    const mashi = asField(take(own, 49784), [], { enteredTurn: 4 });
    const gim = asField(take(own, 47258), [], { enteredTurn: 5 });
    own.bench = [mashi, gim];
    own.hand = [takeEnergy(own, '悪')];
    oppBoard({ opp });
    return { mashi, gim };
  });
  {
    const s = scene2();
    const steps = await playTurn(s.game, tactical);
    const at = attachStep(steps);
    assert(at, 'scene2: an attachment happens');
    assert.strictEqual(attachTargetId(at), s.gim.id,
      'scene2: development wins over fuel that can never be spent, got ' + JSON.stringify(at.action));
    console.log('PASS scene2: prospect-less fuel loses to real development');
  }

  // Scene 3 (preservation): the fuel has a verified prospect — a
  // damaged Bench Pokemon supplies counters and a checkup holder is
  // in play, so the transfer becomes usable the moment the holder
  // is fueled. The fuel keeps its full price and still wins, before
  // and after the fix.
  const scene3 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 47258), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 3 });
    const bel = asField(take(own, 47257), [], { enteredTurn: 4 }); bel.damage = 30;
    const fros = asField(take(own, 45724), [], { enteredTurn: 4 });
    const mashi = asField(take(own, 49784), [], { enteredTurn: 5 });
    const gim = asField(take(own, 47258), [], { enteredTurn: 6 });
    own.bench = [bel, fros, mashi, gim];
    own.hand = [takeEnergy(own, '悪')];
    oppBoard({ opp });
    return { mashi };
  });
  {
    const s = scene3();
    const steps = await playTurn(s.game, tactical);
    const at = attachStep(steps);
    assert(at, 'scene3: an attachment happens');
    assert.strictEqual(attachTargetId(at), s.mashi.id,
      'scene3: fuel with a verified prospect still wins, got ' + JSON.stringify(at.action));
    console.log('PASS scene3: fuel with a verified prospect keeps its price');
  }

  // Scene 4 (preservation/reproduction): the first holder is fueled
  // but has never been usable (no counters to move). Stocking a
  // second holder earns nothing after the fix, so development
  // wins; before the fix the second stock took the flat 95.
  const scene4 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 47258), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 3 });
    const mashi1 = asField(take(own, 49784), [takeEnergy(own, '悪')], { enteredTurn: 4 });
    const mashi2 = asField(take(own, 49784), [], { enteredTurn: 5 });
    const gim = asField(take(own, 47258), [], { enteredTurn: 6 });
    own.bench = [mashi1, mashi2, gim];
    own.hand = [takeEnergy(own, '悪')];
    oppBoard({ opp });
    return { mashi2, gim };
  });
  {
    const s = scene4();
    const steps = await playTurn(s.game, tactical);
    const at = attachStep(steps);
    assert(at, 'scene4: an attachment happens');
    assert.strictEqual(attachTargetId(at), s.gim.id,
      'scene4: no second stock while the first fueled holder is unusable, got ' + JSON.stringify(at.action));
    console.log('PASS scene4: second stock suppressed while the first is unusable');
  }

  // Scene 5 (preservation): the Active is stranded but no Bench
  // Pokemon can attack even after the retreat, so the release
  // stays at the small promotion price and the real development
  // attachment (completing the bench Grimmsnarl ex) wins, before
  // and after the fix.
  const scene5 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 49960), [], { enteredTurn: 3 });
    const grim = asField(take(own, 50003), [takeEnergy(own, '悪')], { enteredTurn: 5 });
    own.bench = [grim];
    own.hand = [takeEnergy(own, '悪')];
    oppBoard({ opp });
    return { grim };
  });
  {
    const s = scene5();
    const steps = await playTurn(s.game, tactical);
    const at = attachStep(steps);
    assert(at, 'scene5: an attachment happens');
    assert.strictEqual(attachTargetId(at), s.grim.id,
      'scene5: development wins when the retreat unlocks no attack, got ' + JSON.stringify(at.action));
    console.log('PASS scene5: no flat release bonus without a ready Bench attacker');
  }

  // Scene 6 (preservation, 2026-12-28 playtest rule): the Active's
  // retreat is already payable and a completed attacker waits on
  // the Bench — parking the turn's Energy on the departing Active
  // stays penalized; the turn retreats and attacks instead.
  const scene6 = () => build(({ own, opp }) => {
    own.active = asField(take(own, 49960), [takeEnergy(own, '水')], { enteredTurn: 3 });
    const grim = asField(take(own, 50003), [takeEnergy(own, '悪'), takeEnergy(own, '悪')], { enteredTurn: 5 });
    own.bench = [grim];
    own.hand = [takeEnergy(own, '悪')];
    oppBoard({ opp });
    return { grim };
  });
  {
    const s = scene6();
    const steps = await playTurn(s.game, tactical);
    assert(!steps.some(x => x.action.type === 'attach_energy' && x.action.target === 'active'),
      'scene6: no Energy is parked on the departing Active');
    const types = steps.map(x => x.action.type);
    assert(types.includes('retreat') && types.includes('attack_turn'),
      'scene6: the turn retreats into the ready attacker and attacks, got ' + types.join(','));
    console.log('PASS scene6: payable-retreat Active is not fed (existing -46 rule)');
  }

  console.log('ai-attach-release: all scenes passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
