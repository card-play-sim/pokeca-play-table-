'use strict';
// Keep the old synchronous deck schema for ordinary saves. If the browser
// quota is exceeded, atomically commit the complete deck state to IndexedDB.
// Legacy keys remain intact; an existing DB record is the sole authority.
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory;
 else root.PokecaDeckStorage=factory(root.localStorage,root.indexedDB);
})(typeof window!=='undefined'?window:globalThis,function(legacy,idb){
 const keys=['pokeca.deck-builder.v1','pokeca.official-deck-imports.v1','pokeca.import-to-deck-list.migration.v1'];
 const managed=k=>keys.includes(k)||k.startsWith('pokeca-ai-shared-v1:');
 const quota=e=>e?.name==='QuotaExceededError'||e?.code===22||e?.code===1014;
 let canonical=null,dbPromise,initialized=false;
 const readLegacy=()=>{
  const out=Object.create(null);
  for(const k of keys){const v=legacy.getItem(k);if(v!==null)out[k]=v;}
  for(let i=0;i<legacy.length;i++){const k=legacy.key(i);if(k&&managed(k)){const v=legacy.getItem(k);if(v!==null)out[k]=v;}}
  return out;
 };
 function validate(value){
  if(!value||value.version!==1||!value.entries||typeof value.entries!=='object'||Array.isArray(value.entries)||Object.entries(value.entries).some(([k,v])=>!managed(k)||typeof v!=='string'))throw Error('デッキ保存DBの形式が不正です。元データは変更していません。');
  return Object.assign(Object.create(null),value.entries);
 }
 function open(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   if(!idb){reject(Error('IndexedDBを利用できません'));return;}
   const req=idb.open('pokeca-deck-storage',1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('state'))req.result.createObjectStore('state');};
   req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};
   req.onerror=()=>reject(req.error||Error('デッキ保存DBを開けません'));
   req.onblocked=()=>reject(Error('デッキ保存DBがほかの画面で使用中です'));
  }).catch(e=>{dbPromise=null;throw e;});
  return dbPromise;
 }
 async function tx(mode,work){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const t=db.transaction('state',mode),os=t.objectStore('state'),req=os.get('decks');let result,problem;
   req.onsuccess=()=>{try{result=work(os,req.result);}catch(e){problem=e;t.abort();}};
   t.oncomplete=()=>resolve(result);
   t.onabort=()=>reject(problem||t.error||Error('デッキ保存処理が中断されました'));
   t.onerror=()=>reject(problem||t.error||Error('デッキ保存処理に失敗しました'));
  });
 }
 async function refresh(){
  const value=await tx('readonly',(_os,value)=>value===undefined?null:validate(value));
  if(canonical&&value===null)throw Error('デッキ保存DBが見つかりません。旧版での上書きを防止しました。');
  canonical=value;initialized=true;
 }
 const read={getItem(k){
  if(!managed(k))return legacy.getItem(k);
  if(canonical)return Object.hasOwn(canonical,k)?canonical[k]:null;
  return legacy.getItem(k);
 }};
 // Only synchronous mutation functions are supported. IDB serializes cross-tab
 // operations; the staged storage cannot escape or mutate after commit.
 async function mutate(fn){
  let committed;
  const result=await tx('readwrite',(os,record)=>{
   const current=record===undefined?readLegacy():validate(record);
   if(record===undefined&&canonical)throw Error('デッキ保存DBが見つかりません');
   const next=Object.assign(Object.create(null),current),changes=new Set();
   const staged={getItem(k){if(!managed(k))throw Error('保存対象外');return Object.hasOwn(next,k)?next[k]:null;},
    setItem(k,v){if(!managed(k))throw Error('保存対象外');next[k]=String(v);changes.add(k);},
    removeItem(k){if(!managed(k))throw Error('保存対象外');delete next[k];changes.add(k);}};
   const value=fn(staged);
   if(value&&typeof value.then==='function')throw Error('非同期保存コールバックは使用できません');
   if(record!==undefined){os.put({version:1,entries:next},'decks');committed=next;return value;}
   const written=[];
   try{
    for(const k of changes){
     if(Object.hasOwn(next,k))legacy.setItem(k,next[k]);else legacy.removeItem(k);
     written.push(k);
     if(legacy.getItem(k)!==(Object.hasOwn(next,k)?next[k]:null))throw Error('保存内容を読み戻せません');
    }
    committed=null;
   }catch(e){
    // Restore any successfully written values before falling back. Never
    // remove existing legacy data merely to make space.
    for(const k of written.reverse()){
     if(Object.hasOwn(current,k))legacy.setItem(k,current[k]);else legacy.removeItem(k);
    }
    if(!quota(e))throw e;
    os.put({version:1,entries:next},'decks');committed=next;
   }
   return value;
  });
  canonical=committed;initialized=true;return result;
 }
 return {ready:refresh,refresh,read,mutate,usingIndexedDB:()=>canonical!==null,isReady:()=>initialized};
});
