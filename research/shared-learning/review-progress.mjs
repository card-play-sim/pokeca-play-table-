// Private management-worker checkpoints for completed synthetic tournament games.
// D1 is input, not an authority for tests. Authenticate every saved game with a
// key derived locally from the existing management credential, scoped to this
// engine and mode. Missing, modified or stale data never counts as evidence.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
const prefix='review-partial-v1:';
const maxStored=512*1024,maxRaw=4*1024*1024;
const digest=/^[a-f0-9]{64}$/;
const fields=new Set(['seed','seat','mode','decks','result','steps','changes','timeouts','otherTimeouts','ms','otherMs','totalMs','otherTotal','illegal','ruleStats','learningReasonCounts','actionQuality']);
const fresh=()=>({version:1,rejected:[],candidate:null,games:{}});
export const isPartialReview=value=>typeof value==='string'&&value.startsWith(prefix);
const mac=(key,context,payload)=>createHmac('sha256',key).update('pokeca-verified-review-v1\0').update(JSON.stringify(context)).update('\0').update(payload).digest('hex');
const usableGame=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>fields.has(k))&&Number.isSafeInteger(x.seed)&&['ai','you'].includes(x.seat)&&['standard','pro'].includes(x.mode)&&['W','L','D'].includes(x.result)&&Number.isSafeInteger(x.steps)&&Array.isArray(x.ms)&&Array.isArray(x.decks);
function valid(s){
 return s?.version===1&&Array.isArray(s.rejected)&&s.rejected.length<=64&&s.rejected.every(x=>digest.test(x))&&
  (s.candidate===null||digest.test(s.candidate))&&s.games&&typeof s.games==='object'&&!Array.isArray(s.games)&&
  Object.keys(s.games).length<=400&&Object.entries(s.games).every(([k,v])=>digest.test(k)&&usableGame(v));
}
function seal(state,key,context){
 if(!valid(state))throw Error('invalid synthetic verification checkpoint');
 const raw=JSON.stringify(state);
 if(Buffer.byteLength(raw)>maxRaw)throw Error('synthetic verification checkpoint exceeds limit');
 const payload=gzipSync(raw).toString('base64');
 const packed=prefix+mac(key,context,payload)+':'+payload;
 if(Buffer.byteLength(packed)>maxStored)throw Error('synthetic verification checkpoint exceeds limit');
 return packed;
}
function open(value,key,context){
 if(!isPartialReview(value)||Buffer.byteLength(value)>maxStored)return fresh();
 const [sig,payload,...rest]=value.slice(prefix.length).split(':');
 if(!sig||!digest.test(sig)||!payload||rest.length)return fresh();
 if(!timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(mac(key,context,payload),'hex')))return fresh();
 try{const state=JSON.parse(gunzipSync(Buffer.from(payload,'base64'),{maxOutputLength:maxRaw}).toString('utf8'));return valid(state)?state:fresh();}
 catch{return fresh();}
}
export function verificationProgress(secret,context,prior,write){
 if(typeof secret!=='string'||secret.length<16||typeof write!=='function')throw Error('missing trusted verification checkpoint credential');
 const key=createHmac('sha256',secret).update('pokeca-existing-management-credential/checkpoint-v1').digest();
 let state=open(prior,key,context);
 async function persist(next){
  const payload=seal(next,key,context);
  // The caller writes under the existing SQL lease fence and verifies the
  // actual persisted bytes. Never continue/approve after losing that lease.
  if(!await write(payload))throw Error('verification checkpoint lease lost');
  state=next;
 }
 return {
  wasRejected(id){return digest.test(id)&&state.rejected.includes(id);},
  game(id,identity){return state.candidate===id&&digest.test(identity)?structuredClone(state.games[identity]??null):null;},
  async saveGame(id,identity,game){
   if(!digest.test(id)||!digest.test(identity)||!usableGame(game))throw Error('invalid synthetic game checkpoint');
   const games=state.candidate===id?state.games:{};
   if(games[identity])throw Error('duplicate verification game');
   await persist({...state,candidate:id,games:{...games,[identity]:structuredClone(game)}});
  },
  async reject(id){
   if(!digest.test(id))throw Error('invalid rejected verification identity');
   if(state.rejected.includes(id))return;
   // Keep only the bounded, authenticated verdict identity after all per-game
   // quality and safety checks have rejected the candidate. No approval here.
   await persist({...state,rejected:[...state.rejected,id].slice(-64),candidate:null,games:{}});
  }
 };
}
