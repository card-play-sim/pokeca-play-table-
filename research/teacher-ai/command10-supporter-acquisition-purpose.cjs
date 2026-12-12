'use strict';
// Audit search outcomes only AFTER the actual action, using the acting
// player's visible hand. Never rank a concealed deck candidate.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const [rDir,sDir]=process.argv.slice(2);assert(rDir&&sDir);
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(crypto.createHash('sha256').update(bundle).digest('hex'),'669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e');
const anchor='function previewAIOptions(';assert.equal(bundle.split(anchor).length,2);
const ctx={window:{},performance,setTimeout};
vm.runInNewContext(bundle.replace(anchor,()=> 'globalThis.__searchAuditRecord=record;\n'+anchor),ctx);
const record=ctx.__searchAuditRecord,id=c=>c?.id||c?.cardId;
function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(d,x.name)):[path.join(d,x.name)]);}
function own(g,actor){return g?.players?.find(p=>p.id===actor);}
function safe(g,actor){return g&& !Object.hasOwn(g,'referenceRngState')&&g.players?.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||!p.hand?.length&&!p.strategyDeckProfile));}
function searchPlan(row){
 const p=own(row.observation,row.actor),a=row.action;
 if(!p||a.type!=='use_ability')return null;
 const holder=[p.active,...p.bench,...p.hand].filter(Boolean).find(c=>id(c)===a.sourceInstanceId);
 const plan=record(holder)?.abilities?.find(x=>x.effectId===a.abilityId)?.plan;
 return plan?.mechanic==='MEOWTH_ENTRY'&&plan.commands?.includes('SEARCH_DECK')?plan:null;
}
function classify(c){
 const p=record(c)?.mainPlan,cmd=p?.commands||[];
 if(!p)return [];
 const roles=[];
 if(cmd.includes('DRAW'))roles.push('hand_refill');
 if(cmd.includes('ATTACH_ENERGY'))roles.push('energy_development');
 if(cmd.includes('SEARCH_DECK'))roles.push('resource_search');
 if(cmd.includes('SWITCH'))roles.push('position_change');
 if(cmd.includes('HEAL_DAMAGE'))roles.push('healing');
 if(cmd.includes('ADD_TO_HAND')&&p.zone==='discard')roles.push('recovery');
 if(cmd.includes('RETURN_TO_DECK'))roles.push('hand_or_deck_change');
 return roles;
}
function lifecycle(m,i,card,actor){
 const start=m.log[i].turnNumber,ident=id(card);
 const future=m.log.slice(i+1).filter(r=>r.actor===actor);
 let nextTurn=null,observedNext=false,lastOwnTurn=start;
 for(const r of future){
  assert(safe(r.observation,actor));
  if(r.turnNumber>start&&nextTurn===null)nextTurn=r.turnNumber;
  if(nextTurn!==null&&r.turnNumber>nextTurn)break;
  lastOwnTurn=r.turnNumber;observedNext||=r.turnNumber>start;
  const p=own(r.observation,actor);
  if(r.action.type==='play_supporter'&&r.action.cardId===ident)
   return {result:r.turnNumber===start?'used_same_turn':'used_next_own_turn',step:r.step,turn:r.turnNumber,legal:r.candidates.some(a=>a.type==='play_supporter'&&a.cardId===ident),dispatchAccepted:r.result?.ok===true};
  if(!p.hand.some(c=>id(c)===ident))return {result:'left_hand_without_recorded_supporter_play',step:r.step,turn:r.turnNumber};
 }
 return {result:observedNext?'not_used_through_observed_next_turn':'no_next_own_turn_observed',lastOwnTurn};
}
const report={schema:'command10-supporter-acquisition-purpose-v1',sourceRuns:[48920534728,48925347312],adoptionApproved:false,counts:{matches:0,decisions:0,searchRoots:0,postActionVisible:0,acquired:0,ambiguous:0,usedSame:0,usedNext:0,otherExit:0,notUsedObservedNext:0,noNextObserved:0},cases:[]};
for(const [variant,dir] of [['R',rDir],['S',sDir]]){
 const files=walk(dir).filter(x=>x.endsWith('.json.gz')).sort();assert.equal(files.length,12);
 for(const f of files){
  const m=JSON.parse(gunzipSync(fs.readFileSync(f)));report.counts.matches++;
  for(const [i,r] of m.log.entries()){
   report.counts.decisions++;
   if(!searchPlan(r))continue;
   report.counts.searchRoots++;
   assert(safe(r.observation,r.actor));
   const entry={variant,file:path.basename(f),seed:m.seed,step:r.step,actor:r.actor,turn:r.turnNumber};
   report.cases.push(entry);
   if(!safe(r.after,r.actor)||r.after.turnNumber!==r.turnNumber){entry.result='post_action_not_comparable';report.counts.ambiguous++;continue;}
   report.counts.postActionVisible++;
   const p=own(r.observation,r.actor),after=own(r.after,r.actor),beforeIds=new Set(p.hand.map(id));
   const gained=after.hand.filter(c=>!beforeIds.has(id(c)));
   if(gained.length!==1||gained[0].cardType!=='SUPPORTER'){entry.result='no_unique_observed_supporter';report.counts.ambiguous++;continue;}
   const card=gained[0];report.counts.acquired++;
   entry.acquired={officialCardId:record(card)?.officialCardId,name:record(card)?.name,roles:classify(card),mechanic:record(card)?.mainPlan?.mechanic};
   entry.before={handCount:p.hand.length,deckCount:p.deckCount,supporterUsed:p.turnLimits?.supporterUsed===true,otherSupporters:p.hand.filter(c=>c.cardType==='SUPPORTER').length,active:p.active?.name,benchCount:p.bench.length,prizes:p.prizes};
   entry.lifecycle=lifecycle(m,i,card,r.actor);
   const k={used_same_turn:'usedSame',used_next_own_turn:'usedNext',left_hand_without_recorded_supporter_play:'otherExit',not_used_through_observed_next_turn:'notUsedObservedNext',no_next_own_turn_observed:'noNextObserved'}[entry.lifecycle.result];report.counts[k]++;
  }
 }
}
fs.mkdirSync('artifacts/command10-supporter-acquisition-purpose',{recursive:true});
fs.writeFileSync('artifacts/command10-supporter-acquisition-purpose/summary.json',JSON.stringify(report));
console.log(JSON.stringify(report));
assert.equal(report.counts.matches,24);assert.equal(report.counts.decisions,1676);
assert.equal(report.counts.acquired+report.counts.ambiguous,report.counts.searchRoots);
