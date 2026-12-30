'use strict';
// Scene tests for the delayed-Supporter fetch fix (diagnosis
// 2026-12-30, "ラムダで持ってきたサポートがその番に使えない問題").
//
// A Supporter is playable once per turn. When the search itself
// is that turn's Supporter play (e.g. Lambda), or the slot is
// already spent, a fetched Supporter cannot be played until next
// turn — but rankSearchPool priced it exactly like a card usable
// this turn: a draw Supporter fetched through Lambda scored the
// same 60 as one fetched through an Item, ahead of Items usable
// right away (42). In the recorded matches, of the searches
// inferred to have fetched a Supporter, only 3 were played on
// the next turn; 3 were never played at all (record 42 turn 9
// and record 43 turns 4/8 below).
//
// The fix is general-form only (no card names): the caller
// reports whether a fetched Supporter could still be played
// this turn (supporterPlayableThisTurn) and the deck size after
// the fetch (deckCount). A delayed Supporter's plan bonuses are
// re-judged as next-turn value — each plan must still have a
// concrete use next turn — and discounted by 0.7 onto the same
// scale as cards usable this turn. The flat base and the
// same-name holding penalty are not plan value and are not
// discounted. The gust readiness gate (#573) now uses the
// computed first playable turn instead of a blanket next-turn
// premise. Callers that do not report the slot keep the
// historical behavior exactly.
const assert = require('node:assert/strict');
const { rankSearchPool } = require('../engine/pokeca_ai_strategy.cjs');

const record = c => c._rec || null;
const energyUnits = c => (c.energyCards || []).map(e => [e.energyType]);
const mon = (name, o = {}) => ({
  id: o.id || name, name, species: name, kind: 'pokemon',
  hp: o.hp ?? 100, damage: o.damage || 0, prizeCount: o.prizes ?? 1,
  basic: o.basic ?? true, evolvesFrom: o.from, enteredTurn: o.entered ?? 1,
  energyCards: o.energy || [],
  _rec: {
    facts: { evolvesFrom: o.from, basic: o.basic ?? true, retreatCost: o.retreat ?? 0 },
    abilities: o.abilities || [], attacks: o.attacks || [], mainPlan: o.mainPlan,
  },
});
const supporter = (name, commands, mechanic) => ({
  id: name, name, kind: 'trainer', cardType: 'SUPPORTER',
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: { commands, mechanic }, category: 'supporter' },
});
const item = (name, commands, mechanic) => ({
  id: name, name, kind: 'trainer', cardType: 'ITEM',
  _rec: { facts: {}, abilities: [], attacks: [], mainPlan: { commands, mechanic }, category: 'item' },
});
// Two-stage line: ベビー -> ミドル (60) -> エースex (200).
const profile = {
  attackRoutes: [
    { name: 'エースex', from: 'ミドル', attacks: [{ damage: 200, cost: ['炎', '炎'] }] },
    { name: 'ミドル', from: 'ベビー', attacks: [{ damage: 60, cost: ['炎'] }] },
  ],
  evolutionLines: { 'ベビー': 2, 'ミドル': 1 },
  energy: {},
};
const choose = (pool, field, held, foes, opts = {}) =>
  rankSearchPool(pool, field, held, profile,
    { record, energyUnits, space: true, turn: 5, foes, ...opts });
const pick = (pool, field, held, foes, opts = {}) => choose(pool, field, held, foes, opts)(pool, []).best;
const value = (pool, field, held, foes, card, opts = {}) => choose(pool, field, held, foes, opts)([card], []).value;

const drawSup = supporter('ドローサポート', ['DRAW'], 'DRAW_SUPPORTER');
const bossSup = supporter('ボス', ['FORCE_SWITCH'], 'BOSS');
const chainItem = item('連鎖グッズ', ['SEARCH_DECK', 'ADD_TO_HAND'], 'SEARCH_ITEM');
const gustItem = item('引きずりグッズ', ['FORCE_SWITCH'], 'GUST_ITEM');
const plainHand = n => Array.from({ length: n }, (_, i) => item('手札グッズ' + i, [], 'PLAIN_ITEM'));

// R1 (reproduction, record 42 turn 9 shape): a Supporter search
// (slot spent by the search itself) with a hand already
// sufficient for next turn. The draw Supporter fetched there was
// never played — the turn itself was closed out with an Item
// and an attack. Before the fix the delayed draw Supporter (60)
// outranked the Item usable this turn (42); now its draw plan
// earns nothing for next turn (the hand is already sufficient),
// so the usable Item is fetched instead.
{
  const field = [mon('ベビー')];
  const held = plainHand(6);
  assert.equal(pick([drawSup, chainItem], field, held, []), drawSup,
    'R1 control: without the slot report the delayed draw Supporter still wins (the defect)');
  assert.equal(pick([drawSup, chainItem], field, held, [], { supporterPlayableThisTurn: false }), chainItem,
    'R1: delayed draw Supporter with a sufficient hand loses to the Item usable this turn');
  assert.equal(value([drawSup], field, held, [], drawSup, { supporterPlayableThisTurn: false }), 20,
    'R1: no next-turn draw use leaves only the flat base');
  console.log('PASS R1 record 42 turn 9 shape: sufficient hand, no delayed draw fetch');
}

// R2 (reproduction, record 43 turn 4 shape): the finisher was
// fetched through a Supporter search although a card with the
// same plan was usable this turn; the fetched Supporter was
// never played in that match. At equal plan value the tie went
// to the Supporter by pool order. With the delay priced in, the
// usable-now card wins the same plan.
{
  const field = [mon('ベビー', { energy: [{ energyType: '炎' }] })];
  const held = [mon('ミドル', { from: 'ベビー', basic: false })];
  const foes = [mon('相手エース', { hp: 300 }),
    mon('育ちかけex', { hp: 55, prizes: 2, attacks: [{ damage: '150', cost: ['炎', '炎'] }] })];
  assert.equal(pick([bossSup, gustItem], field, held, foes), bossSup,
    'R2 control: without the slot report the Supporter wins the tie by pool order (the defect)');
  assert.equal(pick([bossSup, gustItem], field, held, foes, { supporterPlayableThisTurn: false }), gustItem,
    'R2: at equal plan value the card usable this turn beats the delayed Supporter');
  console.log('PASS R2 record 43 turn 4 shape: usable-now wins the same plan');
}

// P1 (preservation): a Supporter fetched through an Item search
// while the Supporter slot is still open is playable this turn:
// no discount, and the gust readiness uses this turn's remaining
// room (a route whose Basic stood from before can still evolve
// and attack this turn).
{
  const field = [mon('ベビー')];
  assert.equal(pick([drawSup, chainItem], field, [], [], { supporterPlayableThisTurn: true }), drawSup,
    'P1: slot open, draw Supporter keeps its full this-turn value');
  assert.equal(value([drawSup], field, [], [], drawSup, { supporterPlayableThisTurn: true }), 60,
    'P1: full 60 with the slot open');
  const fieldD = [mon('ベビー', { energy: [{ energyType: '炎' }] })];
  const heldD = [mon('ミドル', { from: 'ベビー', basic: false })];
  const foesD = [mon('相手エース', { hp: 300 }),
    mon('育ちかけex', { hp: 55, prizes: 2, attacks: [{ damage: '150', cost: ['炎', '炎'] }] })];
  assert.equal(pick([drawSup, bossSup], fieldD, heldD, foesD, { supporterPlayableThisTurn: true }), bossSup,
    'P1: slot open, a route ready within this turn still fetches the finisher first');
  console.log('PASS P1 slot open keeps this-turn value');
}

// P2 (preservation, #573 scene B shape): the completed attacker
// stands ready and a concrete target waits. Even fetched
// through a Supporter search, the finisher is a genuine
// next-turn pre-fetch and stays first over a draw Supporter.
{
  const field = [mon('エースex', { from: 'ミドル', basic: false,
    energy: [{ energyType: '炎' }, { energyType: '炎' }] })];
  const foes = [mon('相手エース', { hp: 300 }),
    mon('ターゲットex', { hp: 170, prizes: 2, attacks: [{ damage: '200', cost: ['炎', '炎'] }] })];
  assert.equal(pick([drawSup, bossSup], field, [], foes, { supporterPlayableThisTurn: false }), bossSup,
    'P2: ready attacker and waiting target keep the delayed pre-fetch first');
  console.log('PASS P2 delayed pre-fetch survives when it is real');
}

// B1 (slot-state boundary): one fixed scene; only the Supporter
// slot state changes. Slot open: the draw Supporter is fetched.
// Slot spent by the search itself: the same Supporter drops to
// its next-turn value and the Item usable this turn is fetched.
{
  const field = [mon('ベビー')];
  const held = plainHand(6);
  assert.equal(pick([drawSup, chainItem], field, held, [], { supporterPlayableThisTurn: true }), drawSup,
    'B1: slot open fetches the draw Supporter');
  assert.equal(pick([drawSup, chainItem], field, held, [], { supporterPlayableThisTurn: false }), chainItem,
    'B1: slot spent fetches the usable Item instead');
  console.log('PASS B1 the slot state alone flips the fetch');
}

// G1 (regression): the delay pricing touches only delayed
// Supporters. An Item with a draw plan is never discounted, and
// a delayed Supporter whose usable turn can never come (the
// deck is empty once the fetched card leaves it, so the next
// turn's draw fails first) earns no plan value at all, while
// the same scene with a deck remaining keeps the discounted
// next-turn value.
{
  const drawItem = item('ドローグッズ', ['DRAW'], 'DRAW_ITEM');
  const field = [mon('ベビー')];
  for (const flag of [true, false]) {
    assert.equal(pick([drawItem, chainItem], field, [], [], { supporterPlayableThisTurn: flag }), drawItem,
      'G1: draw Item wins regardless of the slot state');
    assert.equal(value([drawItem], field, [], [], drawItem, { supporterPlayableThisTurn: flag }), 60,
      'G1: draw Item keeps its full value regardless of the slot state');
  }
  const tankField = [mon('タンク', { hp: 320, damage: 150 })];
  const healItem = item('回復グッズ', ['HEAL'], 'HEAL_ITEM');
  assert.equal(pick([drawSup, healItem], tankField, [], [], { supporterPlayableThisTurn: false }), drawSup,
    'G1: with a deck remaining, a needed delayed draw still beats a heal Item');
  assert.equal(pick([drawSup, healItem], tankField, [], [], { supporterPlayableThisTurn: false, deckCount: 0 }), healItem,
    'G1: with no next turn, the delayed draw plan is worth nothing');
  assert.equal(value([drawSup], tankField, [], [], drawSup, { supporterPlayableThisTurn: false, deckCount: 0 }), 20,
    'G1: no next turn leaves only the flat base');
  console.log('PASS G1 only delayed Supporters are priced, no-next-turn plans are zero');
}

console.log('PASS ai-lambda-supporter-delay');
