'use strict';
// Candidate-only experience learner: no live policy modification or network I/O.
// Each row must come from a trusted replay harness comparing two legal decisions
// in the same starting state, with the same engine, seed and deck assignment.
const crypto=require('node:crypto');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const validSha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ROLES=new Set(['primary','secondary','other']);
const POS=new Set(['active','bench']);
const PHASE=new Set(['setup','exchange','closeout','unknown']);
const PURPOSE=new Set(['activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect']);
const purpose=receipt=>PURPOSE.has(receipt?.attachment?.reason)?receipt.attachment.reason:null;
const exactKeys=(o,ks)=>o&&typeof o==='object'&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const featureOK=f=>exactKeys(f,['role','position','energyCount'])&&ROLES.has(f.role)&&POS.has(f.position)&&Number.isInteger(f.energyCount)&&f.energyCount>=0&&f.energyCount<=3;
function safeObservation(o,actor){
 return o?.referenceEffectValidation&&o.status==='active'&&o.turnPlayer===actor&&!o.pendingPrizeSelection&&!o.pendingReferenceChoice&&Array.isArray(o.players)&&o.players.length===2&&!Object.hasOwn(o,'referenceRngState')&&
 o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||(!p.hand?.length&&!p.strategyDeckProfile)));
}
function feature(o,actor,a,receipt){
 if(a?.type!=='attach_energy'||!safeObservation(o,actor))return null;
 const own=o.players.find(p=>p.id===actor),c=a.target==='active'?own.active:own.bench?.[a.target],e=own.hand?.[a.cardIndex];
 if(!c||e?.kind!=='energy'||e.isSpecial)return null; // first supported class only
 const species=c.species||c.name;
 const primary=receipt?.plan?.primary?.species||receipt?.line?.main;
 const secondary=receipt?.plan?.backup?.species||receipt?.line?.backup;
 const role=species&&primary===species?'primary':species&&secondary===species?'secondary':'other';
 return {role,position:a.target==='active'?'active':'bench',energyCount:Math.min(3,c.energyCards?.length||c.energies?.length||0)};
}
function context(o,actor,receipt){
 if(!safeObservation(o,actor))return null;
 const self=o.players.find(p=>p.id===actor),opp=o.players.find(p=>p.id!==actor);
 // No turn-number phase shortcuts; exclude urgent prize and resource races.
 if(self.prizes<=2||opp.prizes<=2||self.deckCount<=4||!self.bench?.length)return null;
 return PHASE.has(receipt?.phase)?receipt.phase:'unknown';
}
const pattern=(phase,purpose,from,to)=>JSON.stringify({phase,purpose,from,to});
function learn(rows,{engineVersion,regulation,basePolicy,minPairs=3,minDecks=2}){
 if(!validSha(engineVersion)||!validSha(basePolicy)||!/^([A-Z]\/){1,5}[A-Z]$/.test(regulation))throw Error('invalid compatibility metadata');
 const data=new Map(),seen=new Set();
 for(const r of rows){
  if(!r||r.engineVersion!==engineVersion||r.regulation!==regulation||r.basePolicy!==basePolicy||r.source!=='trusted-local-paired-replay'||r.errors!==0||
    !validSha(r.matchFingerprint)||!validSha(r.deckFingerprint)||!PHASE.has(r.phase)||!PURPOSE.has(r.purpose)||!featureOK(r.from)||!featureOK(r.to)||
    !['win','loss','draw'].includes(r.baseline)||!['win','loss','draw'].includes(r.alternative))continue;
  const k=pattern(r.phase,r.purpose,r.from,r.to);
  if(JSON.stringify(r.from)===JSON.stringify(r.to))continue;
  const dedup=r.matchFingerprint+':'+k;if(seen.has(dedup))continue;seen.add(dedup);
  let group=data.get(k);if(!group)data.set(k,group={phase:r.phase,purpose:r.purpose,from:r.from,to:r.to,improve:0,worse:0,same:0,decks:new Set()});
  const value=x=>x==='win'?1:x==='loss'?-1:0;
  const v=value(r.alternative)-value(r.baseline);
  group[v>0?'improve':v<0?'worse':'same']++;
  group.decks.add(r.deckFingerprint);
 }
 const evidence=[...data.values()].map(({decks,...g})=>({...g,deckCount:decks.size}));
 // No automatic promotion; these are qualified candidates for a separate holdout.
 const rules=evidence.filter(g=>g.improve>=minPairs&&g.worse===0&&g.deckCount>=minDecks).map(({phase,purpose,from,to})=>({phase,purpose,from,to}));
 const model={schema:1,regulation,engineVersion,basePolicy,rules,approved:false};
 return {model,modelHash:hash(model),evidence,replays:seen.size};
}
// This is the prospective policy wrapper used only in research until the model
// passes the independent adoption gate. The caller must supply the same
// canonical legal-menu safety gate. Never choose outside its returned actions.
function candidateChoice(input,base,receipt,model,gate,compatibility){
 const {observation:o,legalActions:actions}=input;
 const defaultChoice=base;
 if(!model||model.schema!==1||!Array.isArray(model.rules)||!compatibility||
    model.engineVersion!==compatibility.engineVersion||model.regulation!==compatibility.regulation||model.basePolicy!==compatibility.basePolicy||
    base?.type!=='attach_energy'||!actions.includes(base))return defaultChoice;
 const actor=o?.turnPlayer,phase=context(o,actor,receipt),why=purpose(receipt),from=feature(o,actor,base,receipt);
 if(!phase||!why||!from||!model.rules.length)return defaultChoice;
 const r=model.rules.filter(x=>PHASE.has(x.phase)&&x.purpose===why&&featureOK(x.from)&&featureOK(x.to)&&x.phase===phase&&JSON.stringify(x.from)===JSON.stringify(from));
 if(!r.length)return defaultChoice;
 const safety=gate(o,actor,actions);
 if(!safety||safety.win||!Array.isArray(safety.actions)||!safety.actions.includes(base))return defaultChoice;
 const candidates=safety.actions.filter(a=>a!==base&&actions.includes(a)&&a.type==='attach_energy'&&a.cardIndex===base.cardIndex&&
   r.some(x=>JSON.stringify(x.to)===JSON.stringify(feature(o,actor,a,receipt))));
 // Ambiguous matching board features are not enough to choose an individual target.
 return candidates.length===1?candidates[0]:defaultChoice;
}
module.exports={hash,feature,context,purpose,safeObservation,learn,candidateChoice};
