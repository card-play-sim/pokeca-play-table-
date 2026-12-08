'use strict';
// Experimental offline preference learning; never modifies the live engine or automatically approves a model.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const key=x=>JSON.stringify(x),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
// The function is serialized into the candidate bundle. No names, card IDs,
// deck identifiers, observed outcomes, opponent hidden zones or RNG are features.
function publicFeatures(q,a){
 const g=q.observation,own=g.players.find(p=>p.id===g.turnPlayer),other=g.players.find(p=>p.id!==g.turnPlayer);
 if(!own||!other)return {};
 const attacks=q.legalActions.some(x=>x.type==='attack_turn'||x.type==='attack'||x.type==='effect_attack');
 const type=a.type,known=['attach_energy','attack_turn','attack','effect_attack','end_turn','bench_basic','evolve','play_item','play_supporter','play_stadium','play_tool','use_ability','retreat','switch'];
 if(!known.includes(type))return {};
 const t='action:'+type+':',f={[t+'bias']:1};
 const add=(k,v)=>{f[t+k+':'+v]=1;};
 add('attackAvailable',Number(attacks));add('early',Number(g.turnNumber<=4));add('bench',Math.min(3,own.bench?.length||0));
 add('hand',Math.min(3,Math.floor((own.hand?.length||0)/3)));add('prizeLead',Math.sign((other.prizes??6)-(own.prizes??6)));
 add('ownLastPrize',Number(own.prizes===1));add('oppLastPrize',Number(other.prizes===1));
 add('activeDamage',Math.min(3,Math.floor(4*(own.active?.damage||0)/Math.max(1,own.active?.hp||1))));
 add('activeEnergy',Math.min(3,own.active?.energyCards?.length||0));
 add('oppEnergy',Math.min(3,other.active?.energyCards?.length||0));
 if(type==='attach_energy'){
  const target=a.target==='active'?own.active:Number.isInteger(a.target)?own.bench?.[a.target]:null;
  add('target',a.target==='active'?'active':target?'bench':'unknown');
  if(target){add('targetEnergy',Math.min(3,target.energyCards?.length||0));add('targetDamaged',Number((target.damage||0)>0));}
 }
 return f;
}
function candidatePolicy(base,model){
 return input=>{
  const trace=[],normal=base({...input,decisionTrace:e=>{trace.push(e);input.decisionTrace?.(e);}});
  const g=input.observation,reason=trace.findLast(e=>e.stage==='tactical_final')?.reason;
  // Preserve special-case tactical routes, pending choices and any available attack.
  // Start with preparation-only decisions; a learned preference is not a rule override.
  if(!['strategic_choice_retained','tree_route'].includes(reason)||g.pendingPrizeSelection||g.pendingReferenceChoice||
     g.players.some(p=>p.prizes===1)||input.legalActions.some(a=>['attack_turn','attack','effect_attack'].includes(a.type)))return normal;
  const supported=new Set(model.supportedPairs),pair=(a,b)=>a.type+'>'+b.type;
  const score=a=>Object.entries(publicFeatures(input,a)).reduce((s,[k,v])=>s+(Object.hasOwn(model.weights,k)?model.weights[k]:0)*v,0);
  const baseScore=score(normal);let best=normal,bestScore=baseScore+model.margin;
  for(const a of input.legalActions){
   if(!supported.has(pair(normal,a)))continue;
   const s=score(a);if(s>bestScore){best=a;bestScore=s;}
  }
  if(best!==normal)input.decisionTrace?.({stage:'tactical_final',reason:'offline_learned_preparation_preference',action:best});
  return best;
 };
}
function train(entries){
 assert(Array.isArray(entries)&&entries.length,'manifest entries required');
 const seen=new Set(),groups=new Map(),matches=new Set(),examples=[],support=new Map();
 for(const {log,split,deckGroup} of entries){
  const d=log.learning;
  assert(d?.version===1&&d.status==='finished'&&Array.isArray(d.records),'finished dataset required');
  assert(['tuning','holdout'].includes(split)&&typeof deckGroup==='string'&&deckGroup&&typeof d.group==='string'&&d.group,'explicit group and split required');
  assert(!matches.has(d.matchId),'duplicate match');matches.add(d.matchId);
  for(const group of ['family:'+deckGroup,'fingerprint:'+d.group]){
   assert(!groups.has(group)||groups.get(group)===split,'group crosses split');groups.set(group,split);
  }
  for(const r of d.records){
   assert(r.matchId===d.matchId&&r.group===d.group&&!seen.has(r.decisionId),'duplicate or inconsistent decision');seen.add(r.decisionId);
   if(split!=='tuning'||r.outcome?.executionMatched!==true||r.annotation?.status!=='verified'||!r.annotation.reason)continue;
   const q=r.features,g=q.observation;
   assert(g.turnPlayer==='ai'||g.pendingPrizeSelection?.playerId==='ai'||g.pendingReferenceChoice?.playerId==='ai','unexpected actor');
   assert(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&p.hand?.length),'private policy input');
   if(g.pendingPrizeSelection||g.pendingReferenceChoice||g.players.some(p=>p.prizes===1)||q.legalActions.some(a=>['attack_turn','attack','effect_attack'].includes(a.type)))continue;
   const old=r.selected,preferred=r.annotation.preferredAction;
   assert(q.legalActions.some(a=>key(a)===key(old))&&q.legalActions.some(a=>key(a)===key(preferred)),'invalid verified action');
   if(key(old)===key(preferred))continue;
   const a=publicFeatures(q,old),b=publicFeatures(q,preferred);
   if(!Object.keys(a).length||!Object.keys(b).length||key(a)===key(b))continue;
   const p=old.type+'>'+preferred.type;
   if(!support.has(p))support.set(p,new Set());support.get(p).add(deckGroup);
   const delta=Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].map(k=>[k,(b[k]||0)-(a[k]||0)]));
   examples.push({delta,p,matchId:d.matchId,deckGroup});
  }
 }
 const supportedPairs=[...support].filter(([,groups])=>groups.size>=2).map(([p])=>p).sort();
 const data=examples.filter(e=>supportedPairs.includes(e.p));
 assert(data.length>=8&&new Set(data.map(e=>e.matchId)).size>=4,'insufficient verified cross-match training data');
 assert([...groups].some(([k,v])=>k.startsWith('family:')&&v==='holdout'),'independent holdout group required');
 const weights=Object.create(null);
 // Deterministic, regularized pairwise logistic updates. Holdout is never fitted.
 for(let epoch=0;epoch<40;epoch++)for(const {delta} of data){
  const z=Object.entries(delta).reduce((s,[k,v])=>s+(weights[k]||0)*v,0);
  const step=.05/(1+Math.exp(Math.max(-30,Math.min(30,z))));
  for(const [k,v] of Object.entries(delta))weights[k]=Math.max(-2,Math.min(2,(weights[k]||0)*.995+step*v));
 }
 return {version:1,weights,supportedPairs,margin:.5,trainingDecisions:data.length,trainingMatches:new Set(data.map(e=>e.matchId)).size,trainingDeckGroups:new Set(data.map(e=>e.deckGroup)).size,adoptionApproved:false};
}
function buildCandidate(bundle,model){
 assert(model.version===1&&model.adoptionApproved===false&&Number.isFinite(model.margin)&&Array.isArray(model.supportedPairs)&&Object.values(model.weights).every(Number.isFinite),'invalid model');
 return bundle+'\n;(function(){const publicFeatures='+publicFeatures.toString()+';const candidatePolicy='+candidatePolicy.toString()+';window.Pokeca.chooseTacticalCandidate=candidatePolicy(window.Pokeca.chooseTacticalCandidate,'+JSON.stringify(model)+');})();\n';
}
function selfTest(){
 const attach={type:'attach_energy',target:'active',cardIndex:0},end={type:'end_turn'};
 function entry(id,split,deckGroup){
  const q={observation:{turnPlayer:'ai',turnNumber:3,players:[{id:'ai',bench:[],hand:[{}],prizes:6,active:{hp:100,damage:0,energyCards:[]}},{id:'you',hand:[],prizes:6,active:{energyCards:[]}}]},legalActions:[attach,end]};
  return {split,deckGroup,log:{learning:{version:1,status:'finished',matchId:id,group:deckGroup,records:[0,1].map(i=>({matchId:id,group:deckGroup,decisionId:id+':'+i,features:q,selected:end,outcome:{executionMatched:true},annotation:{status:'verified',preferredAction:attach,reason:'synthetic preference test'}}))}}};
 }
 const entries=[entry('1','tuning','a'),entry('2','tuning','a'),entry('3','tuning','b'),entry('4','tuning','b'),entry('5','holdout','c')];
 const model=train(entries),q=entries[0].log.learning.records[0].features;
 assert.equal(model.trainingDecisions,8);assert.equal(model.trainingMatches,4);
 const base=input=>{input.decisionTrace?.({stage:'tactical_final',reason:'strategic_choice_retained',action:end});return end;};
 assert.equal(key(candidatePolicy(base,model)(q)),key(attach));
 assert.equal(key(candidatePolicy(base,model)({...q,legalActions:[...q.legalActions,{type:'attack_turn'}]})),key(end));
 const fixture='window.Pokeca={chooseTacticalCandidate:function(input){const a={type:"end_turn"};input.decisionTrace?.({stage:"tactical_final",reason:"strategic_choice_retained",action:a});return a;}};';
 const ctx={window:{}};vm.runInNewContext(buildCandidate(fixture,model),ctx);assert.equal(key(ctx.window.Pokeca.chooseTacticalCandidate(q)),key(attach));
 const before=key(model);
 entries[4].log.learning.records[0].annotation.preferredAction=end;
 assert.equal(key(train(entries)),before,'holdout affected fitting');
 assert.throws(()=>train(entries.slice(0,2)),/insufficient/);
 console.log('STANDARD_OFFLINE_PREFERENCE_LEARNING_PASS');
}
if(require.main===module){
 const [,,manifest,baseline,output]=process.argv;
 if(manifest==='--self-test')selfTest();
 else{
  assert(manifest&&baseline&&output,'Usage: node scripts/train-standard-preferences.cjs manifest.json baseline.bundle.js candidate.bundle.js');
  const entries=JSON.parse(fs.readFileSync(manifest,'utf8')).map(({path,split,deckGroup})=>({split,deckGroup,log:JSON.parse(fs.readFileSync(path,'utf8'))}));
  const model=train(entries),bundle=fs.readFileSync(baseline,'utf8'),candidate=buildCandidate(bundle,model);
  fs.writeFileSync(output,candidate,{flag:'wx'});
  fs.writeFileSync(output+'.model.json',JSON.stringify({...model,baselineSha256:hash(bundle),candidateSha256:hash(candidate)},null,2),{flag:'wx'});
  console.log(JSON.stringify({trainingDecisions:model.trainingDecisions,trainingMatches:model.trainingMatches,trainingDeckGroups:model.trainingDeckGroups,adoptionApproved:false}));
 }
}
module.exports={train,buildCandidate,publicFeatures,candidatePolicy};
