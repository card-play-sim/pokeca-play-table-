'use strict';
// Scene tests: the retreat-release credit is prorated by the share
// of the shortage an attachment covers (learning record rowid 56,
// 2026-12-31 recurrence diagnosis, fix item 1).
//
// The defect: both callers of the shared release value priced an
// attachment only when it COMPLETED the Active's retreat cost
// (localPreparation required unitsAfter >= cost; the main-attack
// attachment override required units + 1 >= cost). A gust-stranded
// Active whose retreat cost is 3 therefore earned zero release
// credit for the first and second Energy: in record 56 the AI's
// Bloodmoon Ursaluna ex (retreat cost 3, attack cost 5) was dragged
// Active with no Energy on turn 2, and on turns 3 and 5 the hand
// attachment went to Bench development instead (preparation ranks
// measured on the reconstructed board: release attach 22.1 with no
// credit at all, Bench development 31.5). The stranded Active was
// never released and the main attacker was lost on the Bench.
//
// The fix prorates the shared release value by the share of the
// shortage the attachment removes (retreatReleaseValue's progress
// argument): completing the cost keeps the full value, closing
// part of a larger shortage earns that share. No card names.
//
// Scenes use record 56's real decks and its turn-3 board (trace
// row 2): Active Bloodmoon Ursaluna ex with no Energy, Bench Mega
// Kangaskhan ex (0 Energy) and Lillie's Clefairy ex (2 Energy,
// attack payable), opposing Active Moltres with two Dreepy on the
// Bench, prizes 6-6. The full release value on this board is 70.
//
// Scene A (reproduction, shortage 3): the prorated value of one
// attachment is 70 x 1/3 and the preparation rank of the release
// attachment is exactly that credit. Before the fix the helper
// returned the full 70 for any progress argument (partial credit
// did not exist) and the rank held no release credit (22.1).
// Scene B (continuation, shortage 2): one attachment covers half
// the shortage, earns 35, and the release attachment outranks the
// Bench development attachment (31.5) at the preparation layer.
// Before the fix the rank was 31.9 of raw attack-progress pricing
// with zero release credit.
// Scene C (preservation, shortage 1): the completing attachment
// keeps the full release value (70) and dominates, before and
// after the fix.
// Scene D (preservation, no ready Bench): with no Bench Pokemon
// able to attack after the retreat, the release value is 0 and
// Bench development still wins, before and after the fix.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const strategy = ctx.window.strategy;
const runtime = ctx.window.runtime;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byId = id => {
  const r = records.find(x => String(x.officialCardId) === String(id) &&
    x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing or unplanned ' + id);
  return r;
};
const entry = (id, count) => { const r = byId(id); return { name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId }; };
// Record 56's two deck lists, exactly as stored in the record.
const aiList = [[36307,4],[38062,2],[41090,1],[44928,4],[45562,1],[45640,1],[45867,2],[45869,1],[46171,4],[46183,3],[46333,2],[46650,2],[46660,1],[47143,1],[47146,1],[48475,4],[49754,1],[49975,1],[50004,1],[50033,2],[50081,3],[50205,1],[50411,2],[50537,1],[50745,5],[50747,1],[50748,2],[50749,3],[50750,2],[50885,1]];
const oppList = [[36307,4],[38062,3],[42945,3],[42948,3],[42950,2],[44949,2],[45640,1],[45849,1],[45875,4],[46045,2],[46046,2],[46047,1],[46171,2],[46660,2],[47142,3],[47384,1],[47489,1],[47536,1],[48354,1],[48443,4],[49956,1],[49971,4],[49972,4],[50004,1],[50070,4],[50074,1],[50081,1],[50205,1]];
const aiDeck = { id: 'ai', name: 'rec56-ai', cards: [
  ...aiList.filter(([id]) => id !== 50411).map(([id, n]) => entry(id, n)),
  // The combined Stadium enters as its two halves.
  { ...entry(50411, 1), referenceCombinedHalf: 'left' },
  { ...entry(50411, 1), referenceCombinedHalf: 'right' },
] };
const oppDeck = { id: 'opp', name: 'rec56-opp', cards: oppList.map(([id, n]) => entry(id, n)) };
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

function build(activeEnergyTypes, withReadyBench = true) {
  let n = 5603;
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
  own.active = asField(take(own, 47146), activeEnergyTypes.map(t => takeEnergy(own, t)));
  const garu = asField(take(own, 48475), []);
  const pippi = asField(take(own, 50033), [takeEnergy(own, '超'), takeEnergy(own, '闘')]);
  own.bench = withReadyBench ? [garu, pippi] : [garu];
  own.hand = [takeEnergy(own, '闘')];
  opp.active = asField(take(opp, 48354), []);
  opp.bench = [asField(take(opp, 49971), []), asField(take(opp, 49971), [])];
  for (const side of [own, opp]) {
    side.prizes = 6; side.prizeCards = side.deck.splice(-6);
    if (side.prizeSlots) side.prizeSlots = side.prizeCards.map(c => c.id);
  }
  game.turnNumber = 5; game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null; game.pendingPrizeSelection = null;
  return { game, own, opp, garu, pippi };
}
const near = (a, b) => Math.abs(a - b) < 0.01;
function ranks(s) {
  const strat = strategy.strategyFor(s.game, s.own, s.opp, runtime);
  const toActive = strategy.preparationRank(s.game, s.own, s.opp, { type: 'attach_energy', cardIndex: 0, target: 'active' }, strat, runtime);
  const toBench = strategy.preparationRank(s.game, s.own, s.opp, { type: 'attach_energy', cardIndex: 0, target: 0 }, strat, runtime);
  const full = strategy.retreatReleaseValue(s.own, s.opp, strat, runtime, s.own.active, s.game);
  const prorated = strategy.retreatReleaseValue(s.own, s.opp, strat, runtime, s.own.active, s.game, 1);
  return { toActive, toBench, full, prorated };
}

// Scene A: shortage 3 (the record's turn-3 board).
{
  const r = ranks(build([]));
  assert(near(r.full, 70), 'scene A: full release value is 70, got ' + r.full);
  assert(near(r.prorated, r.full / 3),
    'scene A: one attachment earns a third of the release (prorated), got ' + r.prorated);
  assert(near(r.toActive, r.prorated),
    'scene A: the release attachment is priced at the prorated credit, got ' + r.toActive);
  console.log('PASS scene A: partial release credit at shortage 3 (record 56 T3)');
}
// Scene B: shortage 2 (the stranded Active already holds one).
{
  const r = ranks(build(['雷']));
  assert(near(r.prorated, r.full / 2),
    'scene B: one attachment earns half of the release, got ' + r.prorated);
  assert(near(r.toActive, r.prorated),
    'scene B: the release attachment is priced at the prorated credit, got ' + r.toActive);
  assert(r.toActive > r.toBench,
    'scene B: the release attachment outranks Bench development, got ' + r.toActive + ' vs ' + r.toBench);
  console.log('PASS scene B: prorated release outranks Bench development at shortage 2');
}
// Scene C: shortage 1 (preservation — completing attachment).
{
  const r = ranks(build(['雷', '水']));
  assert(near(r.prorated, r.full),
    'scene C: the completing attachment keeps the full release value, got ' + r.prorated);
  assert(near(r.toActive, r.full) && r.toActive > r.toBench,
    'scene C: the completing release attachment dominates, got ' + r.toActive + ' vs ' + r.toBench);
  console.log('PASS scene C: completing attachment keeps the full release value');
}
// Scene D: no ready Bench (preservation — no credit leaks).
{
  const r = ranks(build([], false));
  assert.strictEqual(r.full, 0, 'scene D: no release value without a ready Bench attacker');
  assert(r.toBench > r.toActive,
    'scene D: Bench development still wins when the retreat unlocks nothing, got ' + r.toActive + ' vs ' + r.toBench);
  console.log('PASS scene D: no release credit without a ready Bench attacker');
}
console.log('ai-stranded-release-proration: all scenes passed');

// The ranking-layer checks above did not catch the final policy override.
// Verify actual dispatch for each step of the same reconstructed retreat
// route, and preservation on a board whose Bench cannot attack.
async function choose(s, policy) {
  const port = engine.createUIPort({getGame:()=>s.game,setGame:g=>Object.assign(s.game,g)});
  let selected;
  const start=performance.now();
  const result=await engine.chooseAndDispatch(port,'ai',input=>{
    selected=policy(input);
    assert(input.legalActions.includes(selected));
    return selected;
  });
  assert(result.ok,JSON.stringify(result.errors));
  return {selected,ms:performance.now()-start};
}
(async()=>{
  for(const [mode,policy] of [['standard',engine.chooseTacticalCandidate],
    ['pro',input=>engine.chooseTeacherProCandidate(input,{expired:()=>false,onProgress:()=>{}})]]){
    for(const energies of [[],['雷'],['雷','水']]){
      const s=build(energies);
      const {selected,ms}=await choose(s,policy);
      assert.equal(selected.type,'attach_energy',mode+' shortage '+(3-energies.length));
      assert.equal(selected.target,'active',mode+' shortage '+(3-energies.length));
      assert.equal(runtime.energyUnits(s.game.players.find(p=>p.id==='ai').active).length,energies.length+1);
      console.log(JSON.stringify({mode,shortage:3-energies.length,selected:'active',ms:Math.round(ms)}));
      if(energies.length===2){
        const {selected:retreat}=await choose(s,policy);
        assert.equal(retreat.type,'retreat',mode+' completed release');
        assert.equal(s.game.players.find(p=>p.id==='ai').active.validationReference.officialCardId,'50033');
        const {selected:attack}=await choose(s,policy);
        assert.equal(attack.type,'attack_turn',mode+' ready attacker uses turn');
        console.log('PASS '+mode+' retreat and attack dispatched');
      }
    }
    const blocked=await choose(build([],false),policy);
    assert.equal(blocked.selected.type,'attach_energy');
    assert.equal(blocked.selected.target,0,mode+' no attack-ready Bench: preserve development');
  }
})().catch(error=>{console.error(error);process.exitCode=1});
