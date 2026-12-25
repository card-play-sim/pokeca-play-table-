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
  assert.match(source, /await restoreStoredGame\(await store\.read\(item\.matchId\)\)/);
  const restore = source.slice(source.indexOf('  function restoreLiveGame(snapshot){'), source.indexOf('  port=Pokeca.createUIPort'));
  assert.match(restore, /const result=port\.restoreSession\(snapshot\);\s*if\(result\.ok\)Pokeca\.markLiveCoinGame\(game\);/);
  assert.match(restore, /if\(config&&!validProConfig\(config\)\)return \{ok:false/);
  assert.match(restore, /return result;/);
  assert.match(source,/function proResumeSnapshot\(\)\{const snapshot=port\.getResumeSnapshot\(\);if\(isProMatch\(\)\)snapshot.uiAIPro=/);
  assert.match(source, /if\(!result\.ok\)throw Error/);
});

test('restore binds only the active policy to the live session and rolls back failed restores', () => {
  const helpers = source.indexOf('  let proConfig=');
  const end = source.indexOf('  let proRequestId=', helpers);
  const start = source.indexOf('  function restoreLiveGame(snapshot){');
  const stop = source.indexOf('  port=Pokeca.createUIPort', start);
  assert(helpers >= 0 && end > helpers && start >= 0 && stop > start);
  const create = new Function('port', 'Pokeca', 'clone', 'game', 'render', 'onlineReattach',
    source.slice(helpers, end) + source.slice(start, stop) + `
    return {restoreLiveGame, proResumeSnapshot,
      state: () => ({proConfig, proSession, proReceipts, standardReceiptSession, standardReceipts})};
    `);
  const pro = {version:'teacher-pro-public-v2', turnNumber:5, thinkMs:10, receipts:[{actionType:'attack_turn'}]};
  const standard = [{schema:1}, {schema:2, action:'bench_basic'}];
  const saves = [
    {matchId:'saved-standard', uiAIStrategy:{receipts:[...standard, {schema:99}]}},
    {matchId:'saved-pro', uiAIPro:pro}
  ];
  for (const mode of [0,1]) {
    let session, ok=true;
    const events=[];
    const port = {
      getSessionId:()=>session,
      getResumeSnapshot:()=>({}),
      restoreSession(snapshot) {
        if (ok) session='live-'+snapshot.matchId;
        return {ok};
      }
    };
    const api=create(port, {markLiveCoinGame:()=>events.push('mark')}, structuredClone, {},
      () => events.push(api.proResumeSnapshot()),
      () => events.push('onlineReattach'));
    assert(api.restoreLiveGame(saves[1-mode]).ok);
    events.length=0;
    assert(api.restoreLiveGame(saves[mode]).ok);
    const expected=mode ? {uiAIPro:{...pro,version:'teacher-pro-private-v3'}} : {uiAIStrategy:{receipts:standard}};
    assert.deepEqual(events,['mark',expected,'onlineReattach'], 'correct policy must be available at render time and online session must reattach after a successful restore');
    const before=api.state();
    assert.equal(before.proSession,mode ? session : null);
    assert.equal(before.standardReceiptSession,mode ? null : session);
    assert.deepEqual(before.proReceipts,mode ? pro.receipts : []);
    assert.deepEqual(before.standardReceipts,mode ? [] : standard);

    events.length=0;
    ok=false;
    assert.equal(api.restoreLiveGame(saves[1-mode]).ok,false);
    assert.deepEqual(events,[], 'failed restore must not mark or render');
    assert.deepEqual(api.state(),before);
    assert.deepEqual(api.proResumeSnapshot(),expected);
  }
});
