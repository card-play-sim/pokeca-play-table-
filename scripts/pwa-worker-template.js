const absolute=url=>new URL(url,self.registration.scope).href;
const release=new Map(Object.keys(FILES).map(url=>[absolute(url),url]));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 // Fetch and verify everything before modifying the release cache. A stale CDN
 // response leaves the previous worker active, with its complete working shell.
 const responses=[];
 for(const [url,hash] of Object.entries(FILES)){
  const response=await fetch(absolute(url),{cache:'reload'});
  if(!response.ok)throw Error('PWA_RELEASE_HTTP:'+url);
  const body=await response.arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==hash)throw Error('PWA_RELEASE_HASH:'+url);
  // Cache a fresh response built from the verified bytes, never the network
  // response itself. Some hosts answer page URLs with a redirect (for
  // example /index.html -> /); a cached response that went through a
  // redirect is rejected by the browser when replayed to a navigation,
  // which makes the installed app fail to open at all (ERR_FAILED).
  responses.push([url,new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers})]);
 }
 const cache=await caches.open(CACHE);
 for(const [url,response]of responses)await cache.put(absolute(url),response);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim();
 // Only this app's obsolete shell caches; never IndexedDB/localStorage or other apps.
 for(const key of await caches.keys())if(key.startsWith('pokeca-first-playable-v')&&key!==CACHE)await caches.delete(key);
})()));
self.addEventListener('message',event=>{
 if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());
 if(event.data?.type==='RELEASE_INFO')event.ports[0]?.postMessage({build:BUILD,cacheName:CACHE,files:FILES});
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==self.location.origin)return;
 const isShell=event.request.mode==='navigate'&&(url.pathname===new URL('./',self.registration.scope).pathname||url.pathname===new URL('./index.html',self.registration.scope).pathname);
 const editor=absolute('./deck-builder.html');
 const importPage=absolute('./deck-code-import.html');
 const path=url.origin+url.pathname;
 const key=isShell?absolute('./index.html'):
  event.request.mode==='navigate'&&(path===editor||path===importPage)?path:event.request.url;
 if(!isShell&&!release.has(key))return;
 event.respondWith((async()=>{
  const response=await (await caches.open(CACHE)).match(key);
  // Never write arbitrary network responses over the verified release.
  if(!response)return new Response('Verified app release unavailable; reconnect to update.',{status:503});
  // A response that arrived via a redirect must not be replayed to a
  // navigation; rebuild it from its body so the browser accepts it.
  if(response.redirected)return new Response(await response.arrayBuffer(),{status:response.status,statusText:response.statusText,headers:response.headers});
  return response;
 })());
});
