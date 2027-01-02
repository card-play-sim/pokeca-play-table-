// Private offline research. No network credentials, record uploads, or policy
// installation. Only compact tournament-derived evidence leaves a game.
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {play,compat,trainingIds,selfplayMatchupCount,hash} from './pro-match.mjs';
import {RESEARCH_SOURCE_VERSION,assertResearchSourcesCurrent} from './cycle-source-version.mjs';
import {assessLearnedQuality} from './pro-action-quality.mjs';
import {pairedFeatureVotes,pairedFeaturePreferences,targetFeatureVotes,targetFeaturePreferences,validTargetRule,validTargetProfile,validMoveProfile,validProModel} from '../../ui/learning-policy-runtime.mjs';
const tag='counterfactual-tournament-training-v2';
const key=(seed,seat)=>`${seed}:${seat}`;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function validateGame(g,seed,seat,expectedDecks){
 if(!g||g.seed!==seed||g.seat!==seat||g.mode!=='pro'||!Number.isInteger(g.steps)||g.steps<1||g.steps>600||
   !Array.isArray(g.decks)||g.decks.length!==2||g.decks.some(d=>!expectedDecks.includes(d))||
   !Array.isArray(g.profiles)||g.profiles.length>6||g.review?.expected!==g.profiles.length)throw Error('selfplay checkpoint incompatible');
 const q=assessLearnedQuality([{...g,changes:g.review.expected,actionQuality:g.review}],{safety:{adopt:true}});
 if(q.measured!==q.expected||q.unmeasured||q.failures.some(x=>x!=='no_verified_improvement'&&x!=='verified_regression'))throw Error('invalid measured comparison');
 const ids=new Set(g.review.rows.map(r=>r.seq));
 if(new Set(g.profiles.map(p=>p.seq)).size!==g.profiles.length||g.profiles.some(p=>!ids.has(p.seq)||!validMoveProfile(p.from)||!validMoveProfile(p.to)||((Object.hasOwn(p,'targetFrom')||Object.hasOwn(p,'targetTo'))&&(!validTargetProfile(p.targetFrom)||!validTargetProfile(p.targetTo)||(JSON.stringify(p.targetFrom)!==JSON.stringify(p.targetTo)&&!validTargetRule({from:p.targetFrom,to:p.targetTo,weight:2}))))))throw Error('invalid selfplay feature pair');
 // Retain only deliberately enumerated fields; no full state, action or private hand.
 const review={version:g.review.version,expected:g.review.expected,rows:g.review.rows.map(r=>({seq:r.seq,turn:r.turn,actor:r.actor,from:r.from,to:r.to,rootDigest:r.rootDigest,rules:r.rules,status:r.status,reason:r.reason,
  outcomes:r.outcomes.map(o=>o.error?{error:o.error}:{direction:o.direction,reasons:o.reasons,changes:o.changes?.map(c=>({axis:c.axis,phase:c.phase,delta:c.delta}))??[]})}))};
 return {seed,seat,mode:g.mode,decks:g.decks,steps:g.steps,result:g.result,review,profiles:g.profiles.map(p=>({seq:p.seq,from:p.from,to:p.to,...(p.targetFrom&&p.targetTo&&validTargetRule({from:p.targetFrom,to:p.targetTo,weight:2})?{targetFrom:p.targetFrom,targetTo:p.targetTo}:{})}))};
}
export function summarizeTraining(games,compatibility=compat){
 const votes=new Map(),targetVotes=new Map(),quality={improved:0,regressed:0,equal:0,unknown:0};
 for(const g of games){
  for(const row of g.review.rows){quality[row.status]++;const p=g.profiles.find(x=>x.seq===row.seq);if(!p)throw Error('missing profile');
   // Two seats sharing a seed are not two independent observations.
   if(row.status==='improved')pairedFeatureVotes(votes,p.from,p.to,String(g.seed));
   if(row.status==='regressed')pairedFeatureVotes(votes,p.to,p.from,String(g.seed));
   if(p.targetFrom&&p.targetTo){if(row.status==='improved')targetFeatureVotes(targetVotes,p.targetFrom,p.targetTo,String(g.seed));if(row.status==='regressed')targetFeatureVotes(targetVotes,p.targetTo,p.targetFrom,String(g.seed));}
  }
 }
 const targetRules=targetFeaturePreferences(targetVotes).slice(0,16),rules=pairedFeaturePreferences(votes).slice(0,16);
 const targetCandidate=targetRules.length?{schema:7,...compatibility,approved:false,rules:targetRules,fallback:null}:null,candidate=rules.length?{schema:6,...compatibility,approved:false,rules}:null;
 for(const m of [targetCandidate,candidate])if(m&&!validProModel(m,compatibility))throw Error('invalid training candidate');
 return {games:games.length,quality,observed:votes.size,targetObserved:targetVotes.size,targetCorroborated:targetRules.length,corroborated:rules.length,candidate,targetCandidate,approved:false};
}
// This private D1 adapter uses the existing durable cycle lease. It is not
// a new approval route or an independent scheduler. One bounded row per
// regulation permits a replacement machine to resume an unfinished batch.
export function databaseSelfplayCheckpoint(query,{regulation,owner}){
 const maxBytes=1048576;
 const identityKey=i=>hash(JSON.stringify(i));
 const read=async identity=>{const [r]=await query('SELECT payload FROM learning_selfplay_checkpoint WHERE regulation=? AND batch_id=?',[regulation,identityKey(identity)]);if(!r)return null;
  if(Buffer.byteLength(r.payload)>maxBytes)throw Error('selfplay checkpoint too large');return JSON.parse(r.payload);};
 const save=async(identity,rows)=>{
  const payload=JSON.stringify({identity,rows});if(Buffer.byteLength(payload)>maxBytes)throw Error('selfplay checkpoint capacity');
  await query(`INSERT INTO learning_selfplay_checkpoint(regulation,batch_id,payload,updated_at)
   SELECT ?,?,?,unixepoch() WHERE EXISTS(SELECT 1 FROM learning_cycle_control WHERE regulation=? AND owner=? AND paused=0 AND lease_until>unixepoch())
   ON CONFLICT(regulation) DO UPDATE SET batch_id=excluded.batch_id,payload=excluded.payload,updated_at=excluded.updated_at`,[regulation,identityKey(identity),payload,regulation,owner]);
  const result=await read(identity);if(!result||!equal(result.rows,rows))throw Error('selfplay checkpoint lease lost');
 };
 return {read,save};
}
export async function collectSelfplayBatch({directory,start,games=6,maxNewGames=games,checkpointStore=null,run=play,compatibility=compat,sourceVersion=RESEARCH_SOURCE_VERSION,expectedDecks=trainingIds,onProgress=()=>{},checkSource=assertResearchSourcesCurrent}){
 if(!isAbsolute(directory)||!Number.isSafeInteger(start)||start<1||!Number.isInteger(games)||games<2||games>96||games%2||!Number.isInteger(maxNewGames)||maxNewGames<1||maxNewGames>games)throw Error('private directory, positive seed and even games 2..96 required');
 mkdirSync(directory,{recursive:true,mode:0o700});
 const identity={tag,engineVersion:compatibility.engineVersion,sourceVersion,expectedDecks,start,games},path=join(directory,'selfplay-'+hash(JSON.stringify(identity))+'.json');
 let rows=[];const saved=checkpointStore?await checkpointStore.read(identity):existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
 if(saved){if(!equal(saved.identity,identity)||!Array.isArray(saved.rows)||saved.rows.length>games)throw Error('invalid selfplay checkpoint');rows=saved.rows;}
 const planned=Array.from({length:games},(_,n)=>({seed:start+Math.floor(n/2),seat:n%2?'you':'ai',matchup:Math.floor(n/2)%selfplayMatchupCount}));
 const seen=new Set();rows=rows.map(g=>{const k=key(g.seed,g.seat),spec=planned.find(p=>key(p.seed,p.seat)===k);if(!spec||seen.has(k))throw Error('duplicate or unplanned selfplay game');seen.add(k);return validateGame(g,spec.seed,spec.seat,expectedDecks);});
 let newlyCompleted=0;for(const p of planned){
  if(seen.has(key(p.seed,p.seat)))continue;if(newlyCompleted>=maxNewGames)break;
  checkSource();const g=validateGame(await run({...p,mode:'pro',counterfactualTraining:true}),p.seed,p.seat,expectedDecks);checkSource();rows.push(g);
  if(checkpointStore)await checkpointStore.save(identity,rows);else{writeFileSync(path+'.tmp',JSON.stringify({identity,rows})+'\n',{mode:0o600});renameSync(path+'.tmp',path);}newlyCompleted++;
  onProgress({completed:rows.length,games,quality:summarizeTraining(rows,compatibility).quality});
 }
 const summary=summarizeTraining(rows,compatibility);return {identity,summary,complete:rows.length===games,digest:hash(JSON.stringify({identity,rows})),checkpoint:checkpointStore?null:path};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const arg=k=>process.argv.find(a=>a.startsWith('--'+k+'='))?.split('=')[1];
 collectSelfplayBatch({directory:process.env.POKECA_EVIDENCE_DIR,start:Number(arg('start')),games:Number(arg('games')??6),onProgress:p=>console.log(JSON.stringify(p))})
 .then(r=>console.log(JSON.stringify({summary:r.summary,identity:r.identity}))).catch(e=>{console.error(String(e.message));process.exitCode=1;});
}
