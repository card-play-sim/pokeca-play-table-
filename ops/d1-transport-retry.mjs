// Only enabled by the production management workflow. Keep transport changes
// outside the research source fingerprint so saved games and review identities
// are not invalidated by a network-only repair.
import {setTimeout as sleep} from 'node:timers/promises';

const transientHttp=new Set([408,429,500,502,503,504]);
const heartbeat='UPDATE learning_cycle_control SET lease_until=unixepoch()+? WHERE regulation=? AND owner=? AND paused=0 AND lease_until>unixepoch()';
const release="UPDATE learning_cycle_control SET owner='',lease_until=0 WHERE regulation=? AND owner=?";
function endpoint(env){
 const {CLOUDFLARE_ACCOUNT_ID:a,POKECA_D1_ID:d}=env;
 if(env.POKECA_FREE_D1!=='1'||!/^[0-9a-f]{32}$/.test(a)||!/^[-0-9a-f]{36}$/.test(d))return null;
 return 'https://api.cloudflare.com/client/v4/accounts/'+a+'/d1/database/'+d;
}
export function retryClass(url,options,base){
 if(!base||typeof url!=='string'||options?.redirect!=='error')return null;
 if(url===base&&options.method==='GET'&&!options.body)return 'read';
 if(url!==base+'/query'||options.method!=='POST'||typeof options.body!=='string')return null;
 let request;try{request=JSON.parse(options.body)}catch{return null}
 const sql=request?.sql;
 if(typeof sql!=='string'||!Array.isArray(request.params))return null;
 // The caller uses single, fixed, parameterized statements. Only allow plain
 // selects without a statement separator, or two owner-fenced control writes.
 if(/^\s*SELECT\s/i.test(sql)&&!sql.includes(';'))return 'read';
 if(sql===heartbeat&&request.params.length===3)return 'heartbeat';
 if(sql===release&&request.params.length===2)return 'release';
 return 'write';
}
function networkFailure(e){
 return e?.name==='TimeoutError'||(e?.name==='TypeError'&&e.message==='fetch failed');
}
export function d1Retry(fetchImpl,{env=process.env,wait=sleep,report=()=>{}}={}){
 const base=endpoint(env);
 return async function fetchWithRetry(url,options){
  const kind=retryClass(url,options,base);
  if(!kind)return fetchImpl(url,options);
  const retryable=kind!=='write';
  for(let attempt=0;attempt<3;attempt++){
   let response;
   try{
    // d1Query supplies a 15 s timeout for its own call. Renew that bound
    // only on a retry; never reuse a signal that has already timed out.
    response=await fetchImpl(url,attempt===0?options:{...options,signal:AbortSignal.timeout(15000)});
   }catch(e){
    if(!networkFailure(e)||!retryable||attempt===2){
     if(networkFailure(e))throw Error('D1 transport '+(retryable?'exhausted '+kind:'uncertain write')+' '+(e.name==='TimeoutError'?'timeout':'fetch failed'),{cause:e});
     throw e;
    }
    report({d1Retry:kind,cause:e.name==='TimeoutError'?'timeout':'fetch_failed',attempt:attempt+1});
    await wait(attempt===0?500:1500);continue;
   }
   if(!retryable||!transientHttp.has(response.status)||attempt===2)return response;
   // A long server backoff is a real service limit, not a reason to hammer it.
   const header=response.headers?.get('Retry-After');
   const delay=header?( /^\d+$/.test(header)?Number(header)*1000:Math.max(0,Date.parse(header)-Date.now())):0;
   if(!Number.isFinite(delay)||delay>5000)return response;
   await response.body?.cancel().catch(()=>{});
   report({d1Retry:kind,cause:'http_'+response.status,attempt:attempt+1});
   await wait(Math.max(delay,attempt===0?500:1500));
  }
 };
}
if(process.env.POKECA_D1_TRANSPORT_RETRY==='1'&&endpoint(process.env)){
 globalThis.fetch=d1Retry(globalThis.fetch.bind(globalThis),{report:x=>console.error(JSON.stringify(x))});
}
