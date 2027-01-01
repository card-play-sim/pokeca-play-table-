/* Save before activating a verified release; installed PWA identity and saves stay intact. */
(()=>{
 'use strict';
 const loaded=window.PokecaLoadedRelease;
 const status=window.PokecaUpdateStatus={loadedRelease:loaded?.cacheName,htmlBuild:document.querySelector('meta[name="pokeca-build"]')?.content,mobileBuild:window.PokecaMobileBuild,controllerBuild:null,state:'checking'};
 function notice(text){let el=document.getElementById('app-update-status');if(!el){el=document.createElement('p');el.id='app-update-status';el.setAttribute('role','status');document.body.append(el);}el.textContent=text;}
 if(!isSecureContext||!('serviceWorker' in navigator)){status.state='unsupported';return;}
 let knownController=navigator.serviceWorker.controller;
 let refreshing=false,inFlight=null,registrationPromise=null,retryTimer=null,retries=0,userCheck=false,updateFailed=false;
 function pageIdentityValid(){return Boolean(loaded&&status.htmlBuild===loaded.build&&status.mobileBuild===loaded.build&&window.PokecaMobile?.features?.manualOpening===true);}
 function matchesLoaded(info){
  return Boolean(pageIdentityValid()&&info?.build===loaded.build&&info.cacheName===loaded.cacheName&&
   info.files?.['./ui/engine.bundle.js?build='+loaded.build]===loaded.engineVersion&&
   info.files?.['./ui/teacher-pro-worker.js?build='+loaded.build]===loaded.teacherDigest);
 }
 function workerInfo(worker){
  return new Promise(resolve=>{
   if(!worker)return resolve(null);
   const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(null);},1500);
   channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data);};
   try{worker.postMessage({type:'RELEASE_INFO'},[channel.port2]);}catch(_){clearTimeout(timer);resolve(null);}
  });
 }
 async function latestRelease(){
  const response=await fetch('./sw.js?new-match-check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(3000)});
  if(!response.ok)throw Error('release fetch failed');
  const source=await response.text(),build=source.match(/^const BUILD="(\d+)";$/m)?.[1],cacheName=source.match(/^const CACHE='(pokeca-first-playable-v\d+-[a-f0-9]{16})';$/m)?.[1];
  if(!build||!cacheName||!cacheName.startsWith('pokeca-first-playable-v'+build+'-'))throw Error('release identity invalid');
  return {build,cacheName};
 }
 async function ensureLatestForNewMatch(){
  // Offline play can continue with the verified installed release; don't
  // confuse inability to check the network with a confirmed update.
  const offline=navigator.onLine===false;
  try{
   const controller=navigator.serviceWorker.controller;
   const info=await workerInfo(controller);
   if(offline&&matchesLoaded(info)&&controller===navigator.serviceWorker.controller&&!refreshing)return true;
   const target=await latestRelease();
   status.networkRelease=target.cacheName;
   if(pageIdentityValid()&&target.cacheName===loaded.cacheName&&controller===navigator.serviceWorker.controller&&!refreshing&&
      (matchesLoaded(info)||!controller)){
    if(controller){status.releaseFiles=info.files;status.cacheName=info.cacheName;status.controllerBuild=info.build;status.state='ready';status.coherent=true;}
    return true;
   }
   // A browser that does not control this page may still play from the
   // directly fetched, exact current network shell; an old controller
   // is never accepted by this exception.
   status.coherent=false;status.state='updating';
   notice('最新版に更新してから対戦を開始します。保存済み対戦・デッキは保持します。');
   if(info?.cacheName===target.cacheName&&!matchesLoaded(info))void refresh();
   else void checkForUpdate();
   return false;
  }catch(error){
   status.state=offline?'offline':'update-failed';
   notice('最新版を確認できないため新規対戦を開始しません。保存対戦は再開できます。');
   return false;
  }
 }
 function controllerInfo({reloadOnMismatch=false,forceReload=false}={}){
  if(!navigator.serviceWorker.controller)return;
  const channel=new MessageChannel();
  channel.port1.onmessage=e=>{
   channel.port1.close();status.controllerBuild=e.data.build;status.releaseFiles=e.data.files;status.cacheName=e.data.cacheName;
   status.manualOpening=window.PokecaMobile?.features?.manualOpening===true;
   status.coherent=status.htmlBuild===status.mobileBuild&&status.mobileBuild===status.controllerBuild&&status.manualOpening&&matchesLoaded(e.data)&&(!status.networkRelease||status.networkRelease===e.data.cacheName);
   if(!status.coherent)status.releaseFiles=null;
   if(updateFailed||refreshing||status.state==='save-pending')return;
   status.state=status.coherent?'ready':'mismatch';
   if(status.coherent&&typeof window.dispatchEvent==='function'&&typeof Event==='function')window.dispatchEvent(new Event('pokeca-release-ready'));
   if(forceReload||(reloadOnMismatch&&!status.coherent)){void refresh();return;}
   if(!status.coherent)notice('更新を確認中です。保存済みの対戦は保持しています。');
   else if(userCheck){notice('v'+status.mobileBuild+'・手動対戦準備に対応しています。保存済みの対戦は保持しています。');userCheck=false;}
  };
  navigator.serviceWorker.controller.postMessage({type:'RELEASE_INFO'},[channel.port2]);
 }
 async function refresh(){
  if(refreshing)return;refreshing=true;
  try{if(window.PokecaMobile?.prepareForUpdate)await window.PokecaMobile.prepareForUpdate();else if(window.PokecaMobile?.port&&window.PokecaStorage)await PokecaStorage.createIndexedMatchStore(localStorage).save(PokecaMobile.port.getResumeSnapshot());else throw Error('保存準備待ち');location.reload();}
  catch(error){refreshing=false;status.state='save-pending';notice('最新版を受信しました。対戦の保存完了後に更新します。');setTimeout(refresh,3000);}
 }
 function failed(error){
  updateFailed=true;status.state='update-failed';status.error=String(error);
  notice('更新を完了できませんでした。保存対戦はそのままです。オンラインでメニューの「最新版を確認・更新」をお試しください。');
  if(retries<3&&!retryTimer){retries++;retryTimer=setTimeout(()=>{retryTimer=null;void checkForUpdate();},15000);}
 }
 function watch(worker){
  if(!worker?.addEventListener)return;
  let activated=worker.state==='activated';
  const changed=()=>{
   if(worker.state==='activated')activated=true;
   if(worker.state==='redundant'&&!activated)failed('Verified release installation failed');
   else if(worker.state==='installed'){worker.postMessage({type:'ACTIVATE_UPDATE'});status.state='updating';notice('最新版を受信しました。対戦を保存して更新します。');}
  };
  worker.addEventListener('statechange',changed);
 }
 async function checkForUpdate({userInitiated=false}={}){
  if(userInitiated){retries=0;userCheck=true;notice('最新版を確認しています。保存対戦は保持しています。');}
  // onLine is only a connectivity hint: a reachable origin (including a
  // loopback server in an isolated browser) may still report offline.
  // On first launch allow normal registration and byte verification; never
  // pretend an existing offline worker has received a fresh release.
  if(navigator.onLine===false&&navigator.serviceWorker.controller){status.state='offline';userCheck=false;if(userInitiated)notice('オフラインです。保存対戦は再開できます。更新はオンラインでお試しください。');return {ok:false,state:status.state};}
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   try{const reg=await getRegistration();updateFailed=false;status.error=null;await reg.update();reg.waiting?.postMessage({type:'ACTIVATE_UPDATE'});controllerInfo();return {ok:true};}
   catch(error){failed(error);return {ok:false,state:status.state};}
   finally{inFlight=null;}
  })();return inFlight;
 }
 navigator.serviceWorker.addEventListener('controllerchange',()=>{const next=navigator.serviceWorker.controller,changed=!!knownController&&knownController!==next;knownController=next;controllerInfo({reloadOnMismatch:true,forceReload:changed});});
 function getRegistration(){
  if(!registrationPromise)registrationPromise=navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
   watch(reg.installing);reg.addEventListener?.('updatefound',()=>watch(reg.installing));controllerInfo();return reg;
  }).catch(error=>{registrationPromise=null;throw error;});
  return registrationPromise;
 }
 window.PokecaUpdates={checkForUpdate,ensureLatestForNewMatch};
 controllerInfo();void checkForUpdate();
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void checkForUpdate();controllerInfo();}});
})();
