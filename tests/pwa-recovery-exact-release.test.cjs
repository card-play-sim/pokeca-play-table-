'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const script=fs.readFileSync('ui/pwa-recovery.js','utf8');
const worker=fs.readFileSync('sw.js','utf8');
const build=worker.match(/^const BUILD="(\d+)";$/m)?.[1];
const release=worker.match(/^const CACHE='([^']+)';$/m)?.[1];
assert(build&&release,'current release must be machine-readable');
const old='pokeca-first-playable-v'+build+'-0000000000000000';
assert.notEqual(old,release);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function test(home){
 let active=old,controlled=old,updating=0,replaced=null,fetchChecked=false;
 const progress={textContent:''},button={disabled:false,onclick:null};
 class Channel{
  constructor(){this.port1={onmessage:null,close(){}};this.port2={receiver:this.port1};}
 }
 const workerMock=getRelease=>({postMessage(data,ports){if(data.type==='RELEASE_INFO'){
  const cacheName=getRelease();
  queueMicrotask(()=>ports[0].receiver.onmessage?.({data:{
   build,cacheName,files:{
    ['./data/effect-extensions/compiled.json']:'sha',
    ['./ui/saved-decks.js?build='+build]:'sha'
   }
  }}));
 }}});
 const registration={
  waiting:null,installing:null,
  active:workerMock(()=>active),
  async update(){updating++;}
 };
 const context={window:{},document:{
  querySelector:()=>({content:build}),
  getElementById:id=>id==='update-progress'?progress:button
 },isSecureContext:true,navigator:{onLine:true,serviceWorker:{
  register:async()=>registration,
  controller:workerMock(()=>controlled)
 }},MessageChannel:Channel,
 location:{search:home?'?home=1':'',replace:url=>{replaced=url;}},URLSearchParams,Date,Number,Error,Promise,encodeURIComponent,
 setTimeout,clearTimeout,
 fetch:async (url,options)=>{assert.match(url,/^\.\/sw\.js\?recovery-check=/);assert.equal(options.cache,'no-store');fetchChecked=true;return {ok:true,text:async()=>worker};}
 };
 vm.runInNewContext(script,context,{filename:'ui/pwa-recovery.js'});
 await sleep(150);
 assert.equal(fetchChecked,true,'live worker script must be fetched with no-store');
 assert.equal(updating,1,'a real service worker update must start');
 assert.equal(replaced,null,'same-build stale release must never be accepted');
 assert.equal(button.disabled,true,'still checking the incomplete release');
 active=release;
 await sleep(650);
 assert.equal(replaced,null,'an exact active worker with a stale controller must not navigate');
 assert.equal(context.window.PokecaRecoveryResult,undefined,'no release verification before the controller matches');
 assert.equal(button.disabled,true,'still checking the stale controller');
 controlled=release;
 await sleep(650);
 assert(replaced&&replaced.includes(encodeURIComponent(release)),'only exact active and controlling release may return to the app');
 assert.equal(replaced,'./?updated='+encodeURIComponent(build)+'&release='+encodeURIComponent(release)+(home?'':'#battle'),'verified release must return to the requested destination');
 assert.equal(context.window.PokecaRecoveryResult?.releaseVerified,true);
 assert.equal(context.window.PokecaRecoveryResult?.savedDataTouched,false);
 assert.equal(progress.textContent.includes('保存データ'),true);
 console.log('PASS recovery rejects same-build stale SW and stale controller until both exact verified releases match; saved data untouched');
}
Promise.all([test(false),test(true)]).catch(error=>{console.error(error);process.exitCode=1;});
