'use strict';
// Confirm the production address stays locked for visitors without the
// passphrase. The passphrase itself is never stored or sent here: this check
// only asserts that anonymous requests are refused and the login page is
// reachable.
const assert=require('node:assert/strict');
const base=(process.env.GATE_CHECK_BASE||'https://pokeca-play-table.pages.dev').replace(/\/$/,'');
function get(url){
 return fetch(url,{redirect:'manual',headers:{'User-Agent':'pokeca-gate-lock-check'}})
  .then(async res=>{await res.arrayBuffer().catch(()=>{});return res;});
}
(async()=>{
 const results=[];
 const root=await get(base+'/');
 const rootLocked=(root.status>=300&&root.status<400&&(root.headers.get('location')||'').includes('/__gate/login'))||root.status===401;
 results.push({path:'/',status:root.status,locked:rootLocked});
 const sw=await get(base+'/sw.js');
 results.push({path:'/sw.js',status:sw.status,locked:sw.status===401});
 const data=await get(base+'/data/deck-building/catalog.json');
 results.push({path:'/data/deck-building/catalog.json',status:data.status,locked:data.status===401});
 const login=await get(base+'/__gate/login');
 results.push({path:'/__gate/login',status:login.status,locked:login.status===200});
 const success=results.every(r=>r.locked);
 console.log(JSON.stringify({schemaVersion:1,kind:'gate-lock-verification',base,success,results},null,2));
 assert(success,'production address is not locked as expected');
})().catch(e=>{console.error(e);process.exitCode=1;});
