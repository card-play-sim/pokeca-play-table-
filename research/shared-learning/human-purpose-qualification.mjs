// Offline-only admission to another research match. The current production
// approval schema deliberately rejects local-purpose-v1. Never upload this
// evidence or a local model to D1. Evaluate single rules independently.
import {createHash} from 'node:crypto';
import {STRATEGIC_LEARNING_VERSION} from '../../ui/learning-policy-runtime.mjs';
export const modelDigest=model=>createHash('sha256').update(JSON.stringify(model)).digest('hex');
export function qualifiedPurposeModel(model,evidence,engineVersion){
 if(model?.schema!=='local-purpose-v1'||model.rules?.length!==1||!Array.isArray(evidence))return null;
 const digest=modelDigest(model),matches=new Set(),decks=new Set();
 for(const e of evidence){
  if(e.digest!==digest||e.engineVersion!==engineVersion||e.strategyVersion!==STRATEGIC_LEARNING_VERSION||!e.heldout||!e.completed||
     e.illegal!==0||e.timeout!==0||e.regressed!==0||e.unknown!==0||e.fullGood!==e.changed||e.improved!==e.changed)return null;
  if(!Number.isInteger(e.changed)||e.changed<0||!e.match||!e.deck)return null;
  if(e.changed>0){matches.add(e.match);decks.add(e.deck);}
 }
 if(matches.size<2||decks.size<2)return null;
 // Snapshot so later training mutations cannot change the pinned model.
 return JSON.parse(JSON.stringify(model));
}
