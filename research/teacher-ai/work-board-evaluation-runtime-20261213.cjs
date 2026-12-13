'use strict';

// Installed inside the research copy of the canonical runtime to use its private
// rule helpers. Both sides are redacted before any rule helper sees the state.
function publicReadiness(state, actor, mon, exactProbe = false) {
 const empty = [];
 if (!state?.referenceEffectValidation || !mon || Object.hasOwn(state, 'referenceRngState') ||
     state.players.some(side => side.deck?.length || side.prizeCards?.length ||
       (side.id !== state.turnPlayer && (side.hand?.length || side.strategyDeckProfile)))) return empty;
 const owner = player(state, actor), rival = opponent(state, actor);
 if (!owner || !rival?.active || !record(mon)) return empty;
 const original = field(owner).find(card => id(card) === id(mon));
 const g = {...state, turnPlayer: actor, players: state.players.map(side => {
   const visible = side.id === state.turnPlayer ? side.hand : Array(side.handCount || 0).fill(null);
   if (side.id !== actor) return {...side, hand: Array(side.handCount ?? side.hand?.length ?? 0).fill(null)};
   return {...side, hand: visible, active: mon,
     bench: side.bench.filter(card => card !== original).concat(side.active && side.active !== original ? [side.active] : [])};
 })};
 const own = player(g, actor), other = opponent(g, actor);
 const rows = [];
 for (const [attackIndex, attack] of usableAttacks(g, mon).entries()) {
   const requirement = cost(g, mon, attack);
   const paid = pays(mon, requirement);
   const plan = attack.plan;
   const mechanic = plan?.mechanic;
   const action = {type: 'attack_turn', attackIndex,
     ...(attack.toolAttackId ? {toolAttackId: attack.toolAttackId} : {}),
     ...(attack.evolutionAttackId ? {evolutionAttackId: attack.evolutionAttackId} : {})};
   let amount = /^\d+$/.test(String(attack.damage)) ? Number(attack.damage) : null;
   // The deterministic variable-damage formulas are injected from the
   // canonical attack preview. Unknown and chance-based damage stays null.
   const m=mechanic,p=own,o=other,source=mon,effect=attack;
   /* CANONICAL_VARIABLE_DAMAGE */
   if (mechanic === 'SCALED_ATTACK_DAMAGE') amount = publicScaledAttackAmount(g, plan, own, other);
   if (mechanic === 'ATTACK_DISCARD_FIELD_BASIC') {
     const pool = field(own).flatMap(card => (card.energyCards || []).filter(basicEnergy));
     // A single exchange's available damage, with payment tracked separately.
     const n = Math.min(pool.length, Math.max(1, Math.ceil((other.active.hp - other.active.damage) / plan.unit)));
     action.selections = {energy: pool.slice(0, n).map(id)};
     amount = n * plan.unit;
   }
   // Exact damage and prizes require the real preflight on the original active
   // board. Conditional bench/evolution estimates retain their provenance.
   let hit = null;
   if (exactProbe && mon === owner.active && actor === state.turnPlayer && paid &&
       !preflight(state, actor, action).errors.length) {
     const preview = previewAIAttack(state, actor, action, {evaluateKnockout: true, publicEnergyMove: true});
     if (preview.exact && Number.isFinite(preview.damage)) hit = preview;
   }
   rows.push({cost: requirement, paid, amount: hit?.damage ?? amount, hit,
     amountKind: hit ? 'exact' : Number.isFinite(amount) ? 'visible' : 'unknown',
     payment: action.selections?.energy?.length || 0,
     support: Boolean(plan?.commands?.some(command => ['DRAW', 'SEARCH', 'HEAL_DAMAGE', 'SWITCH', 'ADD_STATE'].includes(command)))});
 }
 return rows;
}

function installRuntime(source) {
 const start = 'function previewAITransition(';
 if (source.split(start).length !== 2) throw Error('Research runtime source mismatch');
 const first=source.indexOf(" if(m==='BENCH_COUNT_DAMAGE')",source.indexOf('function previewAIAttackEffect('));
 const last=source.indexOf(" else if(m==='SCALED_ATTACK_DAMAGE')",first);
 if(first<0||last<first) throw Error('Canonical variable damage source mismatch');
 const damage=source.slice(first,last);
 return source.replace(start, publicReadiness.toString().replace('/* CANONICAL_VARIABLE_DAMAGE */',damage) + '\n' + start)
   .replace('module.exports={', 'module.exports={publicReadiness,');
}

function memoRuntime(runtime) {
 const eligible = new Set(['previewAIAttack', 'previewAITransition', 'previewAIOptions', 'publicReadiness']);
 const stats = {hits: 0, misses: 0};
 const view = {...runtime};
 for (const name of eligible) {
   if (!runtime[name]) continue;
   const states = new WeakMap();
   view[name] = (state, ...args) => {
     let values = states.get(state);
     if (!values) states.set(state, values = new Map());
     // Card objects may represent a hypothetical attachment/evolution. Their
     // identity and exact projected contents are both significant.
     const key = JSON.stringify(args);
     if (values.has(key)) {stats.hits++; return values.get(key);}
     stats.misses++;
     const value = runtime[name](state, ...args);
     values.set(key, value);
     return value;
   };
 }
 return {view, stats};
}

module.exports = {installRuntime, memoRuntime};
