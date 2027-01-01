// Local, post-match, exact archive analysis. Uses one verified app engine in
// an isolated Worker. No upload, approval, network endpoints or live moves.
import {analyzeTacticalArchive,deckFingerprints} from './archive-tactical-evidence.mjs';
import {buildRoleReader} from './opponent-target-evidence.mjs';
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
let engine=null,version=null,packed=null,recordId=null,exactBase=null,exactEng=null;
export async function prepareTacticalArchive({blob,build,engineVersion,proVersion,id,checkpoint},fetcher=fetch){
 if(!blob||blob.size>4_000_000||!/^\d+$/.test(build||'')||!/^([a-f0-9]{64})$/.test(engineVersion||''))return {held:'invalid_archive'};
 const archive=await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json(),h=archive.header;
 if(archive.codec!==1||!h?.finished||h.regulation!=='H/I/J'||typeof h.aiVersion!=='string')return {held:'unsupported_archive'};
 if(h.engineVersion!==(h.aiVersion.startsWith('pro:')?proVersion:engineVersion)){
  // Already computed pairs do not require executing the obsolete engine.
  // Recover them from the persisted checkpoint, but never rerun old boards.
  const pairs=checkpoint?.exactPairs;
  if(Array.isArray(pairs)&&pairs.length&&h.humanResearch?.initial){
   const decks=await deckFingerprints(h.humanResearch.initial);
   const bad=new Set(checkpoint.exactBad??[]);
   if(decks&&/^[a-f0-9]{64}$/.test(h.engineVersion))
    return {held:'engine_version_mismatch',exactPairs:pairs,exactBad:pairs.flatMap((p,i)=>bad.has(JSON.stringify(p.slice(0,2)))?[i]:[]),exactDecks:decks,exactBase:await hash(new TextEncoder().encode(h.aiVersion)),exactEng:h.engineVersion};
  }
  return {held:'engine_version_mismatch'};
 }
 if(!h.humanResearch||h.humanResearch.missing)return {held:h.humanResearch?.missing||'missing_archive'};
 // Only the already-installed, byte-verified engine belonging to this
 // release is executable. No archive value is used as source code.
 const url=new URL('./engine.bundle.js?build='+build,import.meta.url);
 const res=await fetcher(url,{credentials:'same-origin',cache:'force-cache',redirect:'error'});
 if(!res.ok)return {held:'engine_unavailable'};
 const bytes=await res.arrayBuffer();
 if(await hash(bytes)!==engineVersion)throw Error('engine release hash mismatch');
 const reader=buildRoleReader(new TextDecoder().decode(bytes));
 // Exact-evidence provenance of the source match: the policy identity its
 // recorded decisions were made under (same sha form the summary stores)
 // and its engine generation. Hashes only; no raw archive values leave.
 const exactBase=await hash(new TextEncoder().encode(h.aiVersion));
 return {reader,packed:h.humanResearch,recordId:id,exactBase,exactEng:h.engineVersion};
}
if(typeof self!=='undefined'&&typeof self.postMessage==='function')self.onmessage=async({data})=>{
 try{
  if(data.blob){
   const r=await prepareTacticalArchive(data);
   if(r.held){const {held,...saved}=r;self.postMessage({id:data.id,status:'held',reason:held,...saved});return;}
   engine=r.reader;packed=r.packed;recordId=r.recordId;version=data.engineVersion;exactBase=r.exactBase;exactEng=r.exactEng;
  }
  if(!engine||!packed||recordId!==data.id||version!==data.engineVersion)throw Error('archive not loaded');
  const exactEnabled=data.exactEnabled===true;
  const result=await analyzeTacticalArchive(engine.engine,engine,packed,{engineVersion:version,limit:12,chunk:1,exactPassLimit:1,checkpoint:data.checkpoint??null,exactEnabled});
  // Same-origin terminal storage only. Never post raw archive/state/action.
  self.postMessage({id:data.id,status:result.status,complete:result.complete,reason:result.reason??null,
   checkpoint:result.checkpoint??null,processed:result.processed??0,selected:result.selected??0,evidence:result.evidence??[],
   counts:result.counts??{},reasons:result.reasons??{},approved:false,
   ...(exactEnabled?{exactPairs:result.exactPairs??[],exactBad:result.exactBad??[],exactDecks:result.exactDecks??null,exactBase,exactEng}:{})});
 }catch{self.postMessage({id:data?.id,status:'error',reason:'analysis_failed'});}
};
