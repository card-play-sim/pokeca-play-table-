'use strict';
// Optional chaining must begin at window, not at an undeclared global.
// Retain the same readiness, controller version, registry and save assertions.
const fs=require('node:fs'),assert=require('node:assert/strict');
const file='tests/test_control_003_update_browser.py';
const old='build=>window.PokecaMobile&&PokecaUpdateStatus?.state==="ready"&&PokecaUpdateStatus.controllerBuild===build&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"';
const next='build=>window.PokecaMobile&&window.PokecaUpdateStatus?.state==="ready"&&window.PokecaUpdateStatus.controllerBuild===build&&window.PokecaImageRegistryStatus?.state==="ready"&&document.getElementById("save-status")?.textContent==="自動保存済"';
function repair(source){assert.equal(source.split(old).length,2,'PWA_READINESS_ANCHOR_MISMATCH');return source.replace(old,next);}
module.exports={repair};
if(require.main===module){const source=fs.readFileSync(file,'utf8');fs.writeFileSync(file,repair(source));}
