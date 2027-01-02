// A public engine hash is not a management learner or verification version.
// Use the bytes of relevant checked-out code, not a Git SHA or an operator's
// mutable evidence directory. The same content has the same version on a new
// machine. No player evidence, credentials or private highlights are read.
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const DEFAULT_ROOT=fileURLToPath(new URL('../../',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
export function researchSourceVersion({root=DEFAULT_ROOT,read=readFileSync,list=readdirSync}={}){
 const sources=(dir,extension)=>list(join(root,dir),{withFileTypes:true})
  .filter(d=>d.isFile()&&extension.test(d.name)&&!/^test-/.test(d.name)&&!/[.]test[.]/.test(d.name))
  .map(d=>dir+'/'+d.name);
 const paths=[
  ...sources('research/shared-learning',/[.](?:mjs|cjs)$/),
  // All current top-level UI ES modules are the learning/comparison modules;
  // the game engine and teacher worker are separately versioned by compat.
  ...sources('ui',/[.]mjs$/),
  'research/teacher-ai/teacher-board-value.cjs',
  'research/prebattle-input.json',
  'research/shared-learning/training-tournament-decks.json',
  'tests/fixtures/pro-private-tournament-decks.json',
  'ops/start-durable-learning-watch.sh'
 ].sort();
 return sha(JSON.stringify(paths.map(path=>[path,sha(read(join(root,path)))])));
}
export const RESEARCH_SOURCE_VERSION=researchSourceVersion();
export function assertResearchSourcesCurrent(){
 if(researchSourceVersion()!==RESEARCH_SOURCE_VERSION)
  throw Error('management learning sources changed; stop and restart from the updated checkout');
}
export function managementLearningSignature(env=process.env){
 return sha(JSON.stringify({
  gate:env.POKECA_GATE_MODE==='staged'?'staged':'quick',
  exact:env.POKECA_EXACT_VOTES!=='off',
  good:env.POKECA_AI_GOOD_VOTES!=='off',
  humanDiff:env.POKECA_HUMAN_DIFF!=='off'
 }));
}
// Used for both candidate result filenames and the D1 completed-input
// watermark; no change to the engine identity, models or old approvals.
export function reviewId(payload,source=RESEARCH_SOURCE_VERSION,config=managementLearningSignature()){
 return sha(JSON.stringify({payload,source,config}));
}
