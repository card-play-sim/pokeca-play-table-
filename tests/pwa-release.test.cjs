'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const BUILD=fs.readFileSync('index.html','utf8').match(/name="pokeca-build" content="(\d+)"/)[1];
assert.equal(spawnSync(process.execPath,['scripts/build-pwa-release.cjs','--check']).status,0);
const MOBILE_BUILD=fs.readFileSync('ui/mobile.js','utf8').match(/window\.PokecaMobileBuild=['"](\d+)['"]/);
assert(MOBILE_BUILD,'mobile runtime build marker missing');
assert.equal(MOBILE_BUILD[1],BUILD,'HTML and mobile runtime build must match before publishing');
const identityContext={window:{}};vm.runInNewContext(fs.readFileSync('ui/release-identity.js','utf8'),identityContext);
const loaded=identityContext.window.PokecaLoadedRelease;
const releaseInfo=build=>({build,cacheName:loaded.cacheName,files:{['./ui/engine.bundle.js?build='+BUILD]:loaded.engineVersion,['./ui/teacher-pro-worker.js?build='+BUILD]:loaded.teacherDigest}});
const workerSource=fs.readFileSync('sw.js','utf8');
assert(workerSource.includes('const BUILD='+JSON.stringify(BUILD)+';'),'service worker build must match HTML');

async function worker({bad=false}={}){
 const handlers={},storage=new Map([['pokeca-first-playable-v240',new Map([['old','saved shell']])],['unrelated-app',new Map([['keep','yes']])]]);let network=0,skipped=false;
 const caches={keys:async()=>[...storage.keys()],delete:async k=>storage.delete(k),open:async k=>{if(!storage.has(k))storage.set(k,new Map());return {put:async(u,r)=>storage.get(k).set(u,r),match:async u=>storage.get(k).get(u)}}};
 const self={registration:{scope:'https://example.test/app/'},location:{origin:'https://example.test'},clients:{claim:async()=>{}},skipWaiting:async()=>{skipped=true},addEventListener:(k,f)=>handlers[k]=f};
 const context={self,caches,URL,Response,crypto:crypto.webcrypto,Uint8Array,Map,fetch:async url=>{network++;const path=new URL(url).pathname.replace('/app/','')||'index.html';return new Response(bad&&path==='ui/mobile.js'?'stale':fs.readFileSync(path));}};
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),context);
 let promise;handlers.install({waitUntil:p=>promise=p});
 if(bad){await assert.rejects(promise,/PWA_RELEASE_HASH/);assert(!skipped);assert(storage.has('pokeca-first-playable-v240'));assert(![...storage.keys()].some(k=>k.startsWith('pokeca-first-playable-v'+BUILD)));return;}
 await promise;assert(skipped);handlers.activate({waitUntil:p=>promise=p});await promise;assert(!storage.has('pokeca-first-playable-v240'));assert(storage.has('unrelated-app'));
 const before=network;let answer;handlers.fetch({request:{method:'GET',url:'https://example.test/app/?home=1',mode:'navigate'},respondWith:p=>answer=p});assert((await (await answer).text()).includes('固定デッキ対戦'));assert.equal(network,before);
 let info;handlers.message({data:{type:'RELEASE_INFO'},ports:[{postMessage:x=>info=x}]});assert.equal(info.build,BUILD);assert(info.files['./ui/mobile.js?build='+BUILD]);
}
(async()=>{await worker({bad:true});await worker();console.log('PASS atomic byte-verified PWA install, stale CDN rejection, navigation pinning and scoped cache cleanup');})().catch(e=>{console.error(e);process.exitCode=1});

// Regression: on hosts that answer page URLs with a redirect (Cloudflare
// Pages/Workers send /index.html -> / and /deck-builder.html ->
// /deck-builder), the install fetch follows the redirect. A cached response
// that went through a redirect is rejected by the browser when a service
// worker replays it to a navigation (ERR_FAILED), so the installed app can
// no longer open. The worker must cache and serve rebuilt responses whose
// redirected flag is false.
async function redirectedHostWorker(){
 const handlers={},storage=new Map();
 const caches={keys:async()=>[...storage.keys()],delete:async k=>storage.delete(k),open:async k=>{if(!storage.has(k))storage.set(k,new Map());return {put:async(u,r)=>storage.get(k).set(u,r),match:async u=>storage.get(k).get(u)}}};
 const self={registration:{scope:'https://example.test/app/'},location:{origin:'https://example.test'},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(k,f)=>handlers[k]=f};
 const context={self,caches,URL,Response,crypto:crypto.webcrypto,Uint8Array,Map,fetch:async url=>{const path=new URL(url).pathname.replace('/app/','')||'index.html';const res=new Response(fs.readFileSync(path));Object.defineProperty(res,'redirected',{value:true});return res;}};
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),context);
 let promise;handlers.install({waitUntil:p=>promise=p});await promise;
 handlers.activate({waitUntil:p=>promise=p});await promise;
 let answer;handlers.fetch({request:{method:'GET',url:'https://example.test/app/',mode:'navigate'},respondWith:p=>answer=p});
 const shell=await answer;assert.equal(shell.redirected,false,'shell navigation response must not be a redirected response');assert((await shell.text()).includes('固定デッキ対戦'));
 let answer2;handlers.fetch({request:{method:'GET',url:'https://example.test/app/deck-builder.html',mode:'navigate'},respondWith:p=>answer2=p});
 const editor=await answer2;assert.equal(editor.redirected,false,'subpage navigation response must not be a redirected response');assert((await editor.text()).length>0);
 console.log('PASS redirected host responses are rebuilt before caching and serving');
}
redirectedHostWorker().catch(e=>{console.error(e);process.exitCode=1});

async function updateClient(){
 const handlers={},timers=[],events=[];let fail=true,controllerBuild=BUILD,appended=false;
 const node={textContent:'',setAttribute(){}},doc={body:{append(el){assert.equal(el,node);events.push('notice-outside-grid');appended=true;}},querySelector:()=>({content:BUILD}),getElementById:id=>id==='app'?{prepend(){throw Error('UPDATE_NOTICE_MUST_NOT_SHIFT_GRID')}}:id==='app-update-status'&&appended?node:null,createElement:()=>node,addEventListener(){}};
 const worker={postMessage(data,ports){ports[0].reply(releaseInfo(controllerBuild));}};
 const sw={controller:null,addEventListener:(k,f)=>handlers[k]=f,register:async()=>({update:async()=>{}})};
 const win={PokecaLoadedRelease:loaded,PokecaMobileBuild:BUILD,PokecaMobile:{features:{manualOpening:true},prepareForUpdate:async()=>{events.push('save');if(fail)throw Error('disk failure')}}};
 vm.runInNewContext(fs.readFileSync('ui/app-update.js','utf8'),{window:win,document:doc,navigator:{serviceWorker:sw},isSecureContext:true,location:{reload:()=>events.push('reload')},MessageChannel:class{constructor(){this.port1={close(){}};this.port2={reply:data=>this.port1.onmessage({data})}}},setTimeout:f=>timers.push(f)});
 sw.controller=worker;handlers.controllerchange();await new Promise(setImmediate);assert.deepEqual(events,[],'same-build controller claim must not race a manual reload');assert.equal(win.PokecaUpdateStatus.state,'ready');
 controllerBuild=String(Number(BUILD)+1);handlers.controllerchange();await new Promise(setImmediate);assert.deepEqual(events,['save','notice-outside-grid']);assert.equal(win.PokecaUpdateStatus.state,'save-pending');assert.equal(timers.length,1);
 fail=false;await timers[0]();assert.deepEqual(events,['save','notice-outside-grid','save','reload']);console.log('PASS update waits for successful session persistence before reloading');
}
updateClient().catch(e=>{console.error(e);process.exitCode=1});

async function coherentUpdateClient(){
 const channels=[],messages=[],timers=[];let updateCalls=0,networkFailure=false;
 const node={setAttribute(){},set textContent(value){messages.push(value);}},doc={body:{append(){}},querySelector:()=>({content:BUILD}),getElementById:()=>null,createElement:()=>node,addEventListener(){}};
 const nav={onLine:true,serviceWorker:{controller:{postMessage(){}},addEventListener(){},register:async()=>({update:async()=>{updateCalls++;if(networkFailure)throw Error('network unavailable');}})}};
 const win={PokecaLoadedRelease:loaded,PokecaMobileBuild:BUILD,PokecaMobile:{features:{manualOpening:false}}};
 vm.runInNewContext(fs.readFileSync('ui/app-update.js','utf8'),{window:win,document:doc,navigator:nav,isSecureContext:true,location:{reload(){}},MessageChannel:class{constructor(){this.port1={close(){}};this.port2={};channels.push(this);}},setTimeout:f=>{timers.push(f);return timers.length;}});
 await new Promise(setImmediate);
 const reply=build=>channels.at(-1).port1.onmessage({data:releaseInfo(build)});
 reply(BUILD);assert.equal(win.PokecaUpdateStatus.state,'mismatch','matching labels alone do not prove manual preparation');
 win.PokecaMobile.features.manualOpening=true;await win.PokecaUpdates.checkForUpdate({userInitiated:true});reply(BUILD);assert.equal(win.PokecaUpdateStatus.state,'ready');
 await win.PokecaUpdates.checkForUpdate();reply('246');assert.equal(win.PokecaUpdateStatus.state,'mismatch');
 networkFailure=true;assert.equal((await win.PokecaUpdates.checkForUpdate()).ok,false);assert.equal(win.PokecaUpdateStatus.state,'update-failed');assert(messages.at(-1).includes('保存対戦はそのまま'));assert.equal(timers.length,1);
 nav.onLine=false;const before=updateCalls;await win.PokecaUpdates.checkForUpdate({userInitiated:true});assert.equal(updateCalls,before);assert.equal(win.PokecaUpdateStatus.state,'offline');
 console.log('PASS capability/version coherence, visible update failure, bounded retry and offline update guard');
}
coherentUpdateClient().catch(e=>{console.error(e);process.exitCode=1;});

async function sameVersionControllerReplacement(){
 const handlers={},events=[],worker=()=>({postMessage(message,ports){ports[0].reply(releaseInfo(BUILD));}});
 const sw={controller:worker(),addEventListener:(key,fn)=>handlers[key]=fn,register:async()=>({update:async()=>{}})};
 const win={PokecaLoadedRelease:loaded,PokecaMobileBuild:BUILD,PokecaMobile:{features:{manualOpening:true},prepareForUpdate:async()=>events.push('save')}};
 const doc={querySelector:()=>({content:BUILD}),getElementById:()=>null,addEventListener(){},createElement:()=>({setAttribute(){}}),body:{append(){}}};
 vm.runInNewContext(fs.readFileSync('ui/app-update.js','utf8'),{window:win,document:doc,navigator:{serviceWorker:sw},isSecureContext:true,location:{reload:()=>events.push('reload')},MessageChannel:class{constructor(){this.port1={close(){}};this.port2={reply:data=>this.port1.onmessage({data})};}},setTimeout(){}});
 await new Promise(setImmediate);assert.deepEqual(events,[]);sw.controller=worker();handlers.controllerchange();await new Promise(setImmediate);assert.deepEqual(events,['save','reload'],'a replacement release still refreshes even if its visible build number is unchanged');
 console.log('PASS initial coherent claim skips reload while real worker replacement saves and reloads');
}
sameVersionControllerReplacement().catch(e=>{console.error(e);process.exitCode=1;});

async function firstInstallWithOfflineHint({unreachable=false}={}){
 const handlers={},timers=[];let registrations=0,updates=0;
 const doc={querySelector:()=>({content:BUILD}),getElementById:()=>null,addEventListener(){},createElement:()=>({setAttribute(){}}),body:{append(){}}};
 const worker={postMessage(message,ports){ports[0].reply(releaseInfo(BUILD));}};
 const sw={controller:null,addEventListener:(key,fn)=>handlers[key]=fn,register:async()=>{registrations++;if(unreachable)throw Error('origin unavailable');return {update:async()=>{updates++;}};}};
 const win={PokecaLoadedRelease:loaded,PokecaMobileBuild:BUILD,PokecaMobile:{features:{manualOpening:true}}};
 vm.runInNewContext(fs.readFileSync('ui/app-update.js','utf8'),{window:win,document:doc,navigator:{serviceWorker:sw,onLine:false},isSecureContext:true,location:{reload(){throw Error('unexpected reload');}},MessageChannel:class{constructor(){this.port1={close(){}};this.port2={reply:data=>this.port1.onmessage({data})};}},setTimeout:f=>timers.push(f)});
 await new Promise(setImmediate);
 assert.equal(registrations,1,'a connectivity hint must not suppress initial registration');
 if(unreachable){assert.equal(updates,0);assert.equal(win.PokecaUpdateStatus.state,'update-failed');assert.equal(timers.length,1);return;}
 assert.equal(updates,1);
 sw.controller=worker;handlers.controllerchange();await new Promise(setImmediate);
 assert.equal(win.PokecaUpdateStatus.state,'ready','ready requires actual verified controller response');
 const result=await win.PokecaUpdates.checkForUpdate({userInitiated:true});
 assert.equal(result.ok,false);assert.equal(result.state,'offline');assert.equal(updates,1,'offline updates still blocked after initial worker installation');
}
(async()=>{await firstInstallWithOfflineHint();await firstInstallWithOfflineHint({unreachable:true});console.log('PASS initial verified worker registration with offline connectivity hint; unreachable origin fails closed');})().catch(e=>{console.error(e);process.exitCode=1;});

// Same-number releases must be distinguished at the actual new-match
// boundary; no network result can be replaced with the cached worker's label.
async function exactNewMatchGuard(){
 const handlers={},events=[];let remote=loaded.cacheName,offline=false,controllerRelease=loaded.cacheName;
 const info=()=>({...releaseInfo(BUILD),cacheName:controllerRelease});
 const worker={postMessage(data,ports){queueMicrotask(()=>ports[0].reply(info()));}};
 const sw={controller:worker,addEventListener:(k,f)=>handlers[k]=f,register:async()=>({update:async()=>{events.push('update')}})};
 const nav={serviceWorker:sw,get onLine(){return !offline}};
 const win={PokecaLoadedRelease:loaded,PokecaMobileBuild:BUILD,PokecaMobile:{features:{manualOpening:true},prepareForUpdate:async()=>events.push('save')}};
 const doc={querySelector:()=>({content:BUILD}),getElementById:()=>null,addEventListener(){},createElement:()=>({setAttribute(){}}),body:{append(){}}};
 vm.runInNewContext(fs.readFileSync('ui/app-update.js','utf8'),{window:win,document:doc,navigator:nav,isSecureContext:true,location:{reload:()=>events.push('reload')},
  MessageChannel:class{constructor(){this.port1={close(){}};this.port2={reply:data=>this.port1.onmessage({data})};}},
  setTimeout,clearTimeout,AbortSignal,Date,fetch:async(url,opts)=>{
   assert.match(url,/^\.\/sw\.js\?new-match-check=/);assert.equal(opts.cache,'no-store');events.push('network');
   return {ok:true,text:async()=>workerSource.replace(loaded.cacheName,remote)};
  }});
 await new Promise(setImmediate);
 assert.equal(await win.PokecaUpdates.ensureLatestForNewMatch(),true);
 remote='pokeca-first-playable-v'+BUILD+'-0000000000000000';
 assert.equal(await win.PokecaUpdates.ensureLatestForNewMatch(),false,'stale same-build page cannot create a match');
 assert.equal(win.PokecaUpdateStatus.coherent,false);
 await new Promise(setImmediate);
 assert.equal(win.PokecaUpdateStatus.coherent,false,'old worker polling cannot restore stale ready');
 assert(events.includes('update'));
 controllerRelease=remote;
 assert.equal(await win.PokecaUpdates.ensureLatestForNewMatch(),false,'new worker does not make already-loaded old page current');
 await new Promise(setImmediate);
 assert(events.includes('save')&&events.includes('reload'));
 // Independently check the unchanged verified offline shell.
 console.log('PASS new-match network release gate rejects stale same-build and stale loaded page');
}
exactNewMatchGuard().catch(e=>{console.error(e);process.exitCode=1;});
