'use strict';
const assert = require('node:assert/strict');
const {guardedEngine} = require('./attack-final-worker-integration-20261202.cjs');
const dualIds = new Set(['46363', '46643', '48863', '49116', '50020', '50914']);

function verifyRecord(engine, record, kind, effect) {
  if (kind !== 'ability') return null;
  const id = String(record.officialCardId);
  const mechanic = effect.plan?.mechanic;
  const dual = dualIds.has(id) && mechanic === 'PASSIVE_FIELD_DUAL_TYPE';
  const sync = id === '50926' && mechanic === 'PASSIVE_SYNC_TYPES';
  const psyduck = ['47317', '47372'].includes(id) && mechanic === 'ABILITY_BENCH_SELF_TOP';
  const rotom = ['48369', '48502', '48518'].includes(id) && mechanic === 'PASSIVE_ROTOM_TOOL_CAP';
  const mighty = ['45726', '46706', '48931'].includes(id) && mechanic === 'ABILITY_MIGHTY_CHANGE'
    || ['45727', '45858', '46707', '47128', '48932'].includes(id) && mechanic === 'PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION';
  const teraCost = id === '46209' && mechanic === 'PASSIVE_TERA_NAMED_COST';
  const weakness = id === '50616' && mechanic === 'PASSIVE_WEAKNESS_MULTIPLIER';
  const handPeek = id === '50918' && mechanic === 'ABILITY_HAND_PEEK_DISCARD';
  const reload = ['47816','48454'].includes(id) && mechanic === 'MASS_ENERGY_ROUTE' && effect.plan.origin === 'benchReturn';
  if (!dual && !sync && !psyduck && !rotom && !mighty && !teraCost && !weakness && !handPeek && !reload) return null;

  const catalogRecord = engine.getReferenceEffectCatalog({includeExtensions: true})
    .records.find(row => String(row.officialCardId) === id);
  const registered = catalogRecord?.abilities[effect.effectIndex];
  assert(registered && registered.effectId === effect.effectId && registered.text === effect.text,
    'EXACT_ABILITY_BUNDLE_SLOT_MISMATCH');
  assert.equal(JSON.stringify(registered.plan), JSON.stringify(effect.plan), 'EXACT_ABILITY_PLAN_MISMATCH');

  const counts = {actions: 0, parity: 0, rollbacks: 0, restores: 0};
  const guarded = guardedEngine(engine, counts);
  let scenarios;
  if (sync) scenarios = [require('./ability-sync-body-legal-20261202.cjs')(guarded)];
  else if (psyduck) scenarios = require('./ability-bench-self-top-legal-20261203.cjs')(guarded, [id]);
  else if (rotom) scenarios = require('./ability-rotom-tool-cap-legal-20261203.cjs')(guarded, [id]);
  else if (mighty) scenarios = require('./ability-mighty-change-legal-20261203.cjs')(guarded, id);
  else if (teraCost) scenarios = require('./ability-tera-cost-legal-20261203.cjs')(guarded);
  else if (weakness) scenarios = require('./ability-weakness-multiplier-legal-20261203.cjs')(guarded);
  else if (handPeek) scenarios = require('./ability-hand-peek-legal-20261203.cjs')(guarded);
  else if (reload) scenarios = require('./ability-bench-reload-legal-20261203.cjs')(guarded,id);
  else if (id === '50914') scenarios = require('./attack-final-50914-20261202.cjs')(guarded);
  else scenarios = require('./ability-dual-type-legal-prints-20261202.cjs')(guarded, [id]);

  assert.equal(scenarios.length, id === '50914' || psyduck || teraCost || weakness || (mighty && ['45726','46706'].includes(id)) ? 2 : 1);
  assert(scenarios.every(row => (mighty ? [row.source,row.target].includes(id) : (row.id ?? row.officialCardId) === id) && row.result === 'PASS'));
  assert(counts.actions > 0 && counts.restores > 0, 'ABILITY_GATEWAY_PROOF_INCOMPLETE');
  return {status: 'SUCCEEDED', details: {exactPrint: id, scenarios, counts}};
}

module.exports = {verifyRecord};
