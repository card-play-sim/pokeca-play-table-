'use strict';
// Run on the release branch, never main. Uses the existing release generators.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
function change(path,fn){const old=fs.readFileSync(path,'utf8'),next=fn(old);if(next===old)throw Error('v259 version anchor missing: '+path);fs.writeFileSync(path,next);}
change('index.html',s=>s.replace('name="pokeca-build" content="259"','name="pokeca-build" content="260"').replace('id="build-revision">v259','id="build-revision">v260').replace(/\?build=259(?=")/g,'?build=260'));
change('ui/mobile.js',s=>s.replace("window.PokecaMobileBuild='259';","window.PokecaMobileBuild='260';"));
const run=(file,...args)=>execFileSync(process.execPath,[file,...args],{stdio:'inherit'});
run('scripts/sync-reference-effects.cjs');
run('scripts/build-teacher-browser.cjs');
run('scripts/build-pwa-release.cjs');
run('scripts/sync-reference-effects.cjs','--check');
run('scripts/build-pwa-release.cjs','--check');
run('tests/v260-ai-terminal-safety.test.cjs');
run('tests/ai-pro-last-pokemon-self-ko.test.cjs');
run('tests/ai-pro-turn-budget.test.cjs');
run('tests/ai-standard-only.test.cjs');
