'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'ui', 'mobile.js'), 'utf8');

// Guard the actual browser entry points against regressions. These source-contract
// checks are NOT substitutes for Chromium interaction tests or live-match evidence.
test('deck-search UI delegates selection and legality to the engine', () => {
  assert.match(source, /function selectDeckSearch\(/);
  assert.match(source, /port\.getActionExplanation\('you',\{\.\.\.a,selectedCardIds:probeIds\}\)/);
  assert.match(source, /dispatch\('you',\{\.\.\.action,selectedCardIds:ids\}\)/);
  assert.match(source, /sheet\.addEventListener\('close',cancel\)/);
  assert.match(source, /disabled:!allowed/);
});
test('ability targeting uses legal engine options and shared selector', () => {
  assert.match(source, /port\.getPokemonActions\('you',id\)\.filter\(o=>o\.kind==='ability'/);
  assert.match(source, /await resolveOption\(legal\[0\]\)/);
  assert.match(source, /if\(option\.targets\)/);
  assert.match(source, /action\.targetIds=id/);
  assert.doesNotMatch(source, /特性の対象選択は未対応/);
});
test('switch and search choices are dispatched through one guarded path', () => {
  assert.match(source, /function dispatch\(playerId,action\)/);
  assert.match(source, /const result=dispatchWithPlayedCard\(playerId,action\)/);
  assert.match(source, /function dispatchWithPlayedCard\(playerId,action,options\)[\s\S]*?const result=port\.dispatch\(playerId,action,options\);/);
  assert.match(source, /getHandOptions\('you',id\)/);
  assert.match(source, /resolveOption\(option\)/);
});
test('save and restore use the existing session contract', () => {
  assert.match(source, /port\.getResumeSnapshot\(\)/);
  assert.match(source, /store\.save\(snapshot\)/);
  assert.match(source, /restoreLiveGame\(await store\.read\(item\.matchId\)\)/);
  const restore = source.slice(source.indexOf('  function restoreLiveGame(snapshot){'), source.indexOf('  port=Pokeca.createUIPort'));
  assert.match(restore, /const result=port\.restoreSession\(snapshot\);\s*if\(result\.ok\)Pokeca\.markLiveCoinGame\(game\);/);
  assert.match(restore, /if\(config&&!validProConfig\(config\)\)return \{ok:false/);
  assert.match(restore, /if\(result\.ok\)\{if\(config\)proSession=port\.getSessionId\(\);render\(\);\}/);
  assert.match(restore, /else\{proConfig=previous.config;proSession=previous.session;proReceipts=previous.receipts;\}/);
  assert.match(restore, /return result;/);
  assert.match(source,/function proResumeSnapshot\(\)\{const snapshot=port\.getResumeSnapshot\(\);if\(isProMatch\(\)\)snapshot.uiAIPro=/);
  assert.match(source, /if\(!result\.ok\)throw Error/);
});
