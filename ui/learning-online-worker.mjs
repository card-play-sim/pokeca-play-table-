// Dedicated post-match worker, never starts an AI turn or calls the network API.
import {buildOnlineLearning} from './learning-online.mjs';
globalThis.window=globalThis;
let engine;
self.onmessage=async ({data})=>{
 try{
  if(!engine){await import('./engine.bundle.js?build='+data.build);engine=globalThis.Pokeca.onlineBattle;}
  const result=await buildOnlineLearning(data.pkg,engine);
  self.postMessage({ok:true,...result});
 }catch(e){self.postMessage({ok:false,error:String(e?.message||e)});}
};
