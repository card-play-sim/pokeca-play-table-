'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');

function loadStrategyEngine() {
  let source = fs.readFileSync(join(__dirname, '../../ui/engine.bundle.js'), 'utf8');
  const marker = 'module.exports = { chooseTeacherProCandidate,';
  assert.equal(source.split(marker).length, 2, 'teacher runtime export must be unique');
  // Enable only explicit hand-to-field stage skips in the research probe.
  // The canonical preflight and private-effect rejection still run.
  const replacements = [
    ['publicAIPreparation(g,actor,action,tactical=false)', 'publicAIPreparation(g,actor,action,tactical=false,allowStageSkip=false)'],
    ['  if(tactical&&publicAcceleration(plan,action))return true;',
      "  if(allowStageSkip&&plan?.mechanic==='TRAINER_STAGE_CHANGE'&&plan.mode==='skip'&&!abilities(other).some(m=>m.includes('EVOLUTION')))return true;\n  if(tactical&&publicAcceleration(plan,action))return true;"],
    ['previewAITransition(observation,actor,action,{tactical=false}', 'previewAITransition(observation,actor,action,{tactical=false,allowStageSkip=false}'],
    ['!publicAIPreparation(observation,actor,action,tactical)', '!publicAIPreparation(observation,actor,action,tactical,allowStageSkip)'],
  ];
  for (const [from, to] of replacements) {
    assert.equal(source.split(from).length, 2, 'research transition hook must be unique');
    source = source.replace(from, to);
  }
  const context = {window: {}, performance, setTimeout};
  const expose = `globalThis.research = {
    runtime: require('./pokeca_reference_effect_runtime'),
    publicExchange,
    filterRepeatedEnergyMoves
  };\n`;
  vm.runInNewContext(source.replace(marker, expose + marker), context);
  return {engine: context.window.Pokeca, ...context.research};
}

module.exports = {loadStrategyEngine};
