'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const src=fs.readFileSync('ui/mobile.js','utf8').split('// AI_TRAINING_BEGIN:')[1].split('// AI_TRAINING_END')[0];
const create=new Function(src.slice(src.indexOf('\n'))+'\nreturn createTrainingCore;')();
async function fixtures(create,baseline,assert){
 const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const core=create(baseline,storage),standard=core.standard(),candidate=core.nextCandidate(standard);
 const gate=core.safety(standard,candidate);assert.ok(gate.ok);assert.ok(gate.improvement);
 assert.equal(core.adopted(),null);assert.equal(JSON.stringify(core.matchProfile('other')),JSON.stringify(standard));
 let setups=0,actions=0;
 const decks=Array.from({length:4},(_,i)=>({id:String(i),cards:[{referenceOfficialCardId:String(i+1),count:60}]}));
 const fake={createReferenceValidationMatch(manifest,options){setups++;return {ok:true,game:{status:'active',turnPlayer:'ai',firstPlayer:options.firstPlayer,rng:options.rng()}};},createUIPort({getGame,setGame}){return {loadGame:()=>({ok:true}),getSnapshot:getGame,setGame};},async chooseAndDispatch(port,actor,choose){
  const a={type:'evolve',cardId:'weak',targetInstanceId:'b1'},b={type:'evolve',cardId:'strong',targetInstanceId:'b2'};
  const state=port.getSnapshot(),p={id:actor,prizes:3,active:{id:'a',hp:150,attacks:[]},bench:[{id:'b1',hp:70,energyCards:[]},{id:'b2',hp:70,energyCards:[{energyType:'雷'}]}],hand:[{id:'weak',hp:90,attacks:[{cost:['雷','雷']}]},{id:'strong',hp:150,attacks:[{cost:['雷']}]}]};
  const result=choose({legalActions:[a,b],observation:{turnPlayer:actor,players:[p,{id:'other',active:{hp:120},bench:[{}]}]}});
  actions++;port.setGame({...state,status:'finished',winner:result===b?'ai':'you'});return {ok:true,aiDiagnostic:{truncated:false}};
 }};
 const stopped=await core.train({engine:fake,decks,current:standard,candidate,cancelled:()=>true}).then(()=>false,e=>e.message==='AI_TRAIN_CANCELLED');assert.ok(stopped);assert.equal(setups,0);
 const result=await core.train({engine:fake,decks,current:standard,candidate});assert.equal(result.accepted,true);assert.equal(setups,8);assert.equal(actions,8);
 assert.equal(core.growthView().level,1);core.adopt(result);assert.equal(core.growthView().adoptions,1);assert.equal(core.growthView().level,2);core.adopt(result);assert.equal(core.growthView().adoptions,1);const reopened=create(baseline,storage);assert.deepEqual(reopened.adopted().profile,candidate);assert.equal(reopened.growthView().level,2);
 reopened.setMatch('new',candidate);assert.deepEqual(create(baseline,storage).matchProfile('new'),candidate);
 reopened.setMatch('new',standard);assert.deepEqual(reopened.matchProfile('new'),standard);
 reopened.setMatch('trial-session','trial');assert.equal(create(baseline,storage).trialMatch('trial-session'),true);assert.equal(reopened.trialMatch('new'),false);assert.deepEqual(reopened.adopted().profile,candidate);
 reopened.setMatch('trial-session',standard);assert.equal(reopened.trialMatch('trial-session'),false);
 reopened.setMatch('trial-session','trial');reopened.setMatch('trial-session',candidate);assert.equal(reopened.trialMatch('trial-session'),false);assert.deepEqual(reopened.matchProfile('trial-session'),candidate);
 let rejected=false;try{reopened.adopt({...result,accepted:false});}catch{rejected=true;}assert.ok(rejected);assert.deepEqual(reopened.adopted().profile,candidate);
 // A rejected training candidate can be replaced, but a held-out rejection stops search.
 assert.equal(core.candidateProfiles(standard).length,26);
 assert.equal(core.safety(standard,{version:1,evolution:0,bench:1,energy:0}).ok,true);
 assert.equal(core.safety(standard,{version:1,evolution:0,bench:0,energy:1}).ok,true);
 assert.equal(core.safety(candidate,standard).ok,false);
 assert.ok(core.candidateProfiles(candidate).every(p=>JSON.stringify(p)!==JSON.stringify(candidate)));
 const selectResult=await core.search({engine:fake,decks,current:standard});assert.equal(selectResult.accepted,true);assert.equal(core.growthView().games,8);assert.equal(core.growthView().wins,8);assert.equal(core.growthView().evaluations,1);assert.equal(core.growthView().adoptions,1);
 // Reject all practice games; subsequent sessions must reach the other three profiles.
 const seen=[];
 const rejectEngine={...fake,async chooseAndDispatch(port){const state=port.getSnapshot();port.setGame({...state,status:'finished',winner:'you'});return {ok:true,aiDiagnostic:{truncated:false}};}};
 const cleanStorage={getItem:k=>memory.get('explore:'+k),setItem:(k,v)=>memory.set('explore:'+k,v),removeItem:k=>memory.delete('explore:'+k)};
 const runSearch=core=>core.search({engine:rejectEngine,decks,current:standard,onCandidate:(_i,_n,p)=>seen.push(JSON.stringify(p))});
 const explorer=create(baseline,cleanStorage);
 assert.equal((await runSearch(explorer)).accepted,false);
 assert.equal((await runSearch(create(baseline,cleanStorage))).accepted,false);
 assert.equal(seen.length,6);assert.equal(new Set(seen).size,6);
 for(let i=0;i<7;i++)await runSearch(create(baseline,cleanStorage));
 assert.equal(new Set(seen.slice(0,26)).size,26);
 assert.equal(explorer.adopted(),null);const g=explorer.growthView();assert.equal(g.adoptions,0);assert.equal(g.level,1);assert.ok(g.games>0);assert.equal(g.wins,g.games/2);assert.ok(g.history.length<=20);assert.equal(create(baseline,cleanStorage).growthView().games,g.games);
 const legacyMap=new Map([['pokeca-ai-training-v1',JSON.stringify(reopened.adopted())]]);const legacy=create(baseline,{getItem:k=>legacyMap.get(k),setItem:(k,v)=>legacyMap.set(k,v),removeItem:k=>legacyMap.delete(k)});assert.equal(legacy.growthView().legacy,true);assert.equal(legacy.growthView().games,0);assert.equal(legacy.growthView().adoptions,0);assert.equal(legacy.growthView().level,2);
 const wrong=await core.train({engine:fake,decks:[decks[0],decks[0],decks[2],decks[3]],current:standard,candidate}).then(()=>false,()=>true);assert.ok(wrong);
}
fixtures(create,chooseBaseline,assert).then(()=>console.log('PASS training candidate gate, 8-game schedule (mock), cancel, profile save/reload and rollback')).catch(e=>{console.error(e);process.exitCode=1;});
