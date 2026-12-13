'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');

function loadStrategyEngine() {
  const source = fs.readFileSync(join(__dirname, '../../ui/engine.bundle.js'), 'utf8');
  const marker = 'module.exports = { chooseTeacherProCandidate,';
  assert.equal(source.split(marker).length, 2, 'teacher runtime export must be unique');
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
