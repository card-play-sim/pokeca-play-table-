'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
function isEmptyWorklist(w){return !!w && w.schemaVersion===1 && w.scope==="OFFICIAL_CARD_TO_ENGINE_ONE_ATOMIC_WORK_UNIT" && Array.isArray(w.groups) && w.groups.length===0 && w.unfinishedPrints===0;}
if (process.argv[2] === '--self-test') {
  const good = {"schemaVersion":1,"scope":"OFFICIAL_CARD_TO_ENGINE_ONE_ATOMIC_WORK_UNIT","groups":[],"unfinishedPrints":0};
  const cases = [[good,true],[{...good,groups:[{}]},false],[{...good,unfinishedPrints:1},false],[{...good,unfinishedPrints:"0"},false],[{...good,unfinishedPrints:undefined},false],[{...good,scope:"other"},false],[{...good,schemaVersion:2},false],[{...good,groups:null},false],[null,false],[{...good,groups:[{}],unfinishedPrints:0},false]];
  for (const [value, expected] of cases) assert.equal(isEmptyWorklist(value), expected);
  assert.throws(() => JSON.parse('{bad'));
  console.log('UNKNOWN_WORKLIST_EMPTY 11/11 PASS');
} else {
  console.log(String(isEmptyWorklist(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))));
}
