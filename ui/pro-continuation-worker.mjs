// Only completed, local Pro archives are accepted here.
import {summarize,readProArchive} from './learning-client.mjs';
globalThis.window=globalThis;
self.onmessage=async ({data})=>{
 try{
  const record=await readProArchive(data.blob);
  await import('./engine.bundle.js?build='+data.build);
  self.postMessage(await summarize(record,globalThis.Pokeca));
 }catch{self.postMessage(null);}
};
