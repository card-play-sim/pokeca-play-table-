'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const src=fs.readFileSync('ui/mobile.js','utf8');
const coreSrc=src.split('// AI_TRAINING_BEGIN:')[1].split('// AI_TRAINING_END')[0];
const scopeSrc=src.split('// AI_DECK_SCOPE_BEGIN')[1].split('// AI_DECK_SCOPE_END')[0];
const {createTrainingCore,createDeckTraining}=new Function(coreSrc.slice(coreSrc.indexOf('\n'))+scopeSrc+';return {createTrainingCore,createDeckTraining};')();
const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const deck=(id,card)=>({id,cards:[{referenceOfficialCardId:String(card),count:60}]});
const decks=[deck('target',1),deck('practice',2),deck('heldout',3)];
const core=createDeckTraining(chooseBaseline,storage,decks[0]),global=createTrainingCore(chooseBaseline,storage),other=createDeckTraining(chooseBaseline,storage,decks[1]);
const current=core.standard(),candidate=core.nextCandidate(current),calls=[];
const engine={
 createReferenceValidationMatch({decks},{rng,firstPlayer}){calls.push({target:decks[0].id,opponent:decks[1].id,seed:rng(),firstPlayer});return {ok:true,game:{status:'active',turnPlayer:'you'}};},
 createUIPort({getGame,setGame}){return {getSnapshot:getGame,setGame,loadGame:()=>({ok:true})};},
 async chooseAndDispatch(port,actor,choose){
   const a={type:'evolve',cardId:'weak',targetInstanceId:'b1'},b={type:'evolve',cardId:'strong',targetInstanceId:'b2'};
   const p={id:actor,prizes:3,active:{id:'a',hp:150,attacks:[]},bench:[{id:'b1',hp:70,energyCards:[]},{id:'b2',hp:70,energyCards:[{energyType:'雷'}]}],hand:[{id:'weak',hp:90,attacks:[{cost:['雷','雷']}]},{id:'strong',hp:150,attacks:[{cost:['雷']}]}]};
   const result=choose({legalActions:[a,b],observation:{turnPlayer:actor,players:[p,{id:'ai',active:{hp:120},bench:[{}]}]}});
   port.setGame({status:'finished',winner:result===b?'you':'ai'});return {ok:true,aiDiagnostic:{truncated:false}};
 }
};
(async()=>{
 const result=await core.search({engine,decks,current});
 assert(result.accepted,JSON.stringify(result));assert.equal(calls.length,16);
 for(let i=0;i<16;i+=2)assert.deepEqual(calls[i],calls[i+1]);
 assert(calls.every(c=>c.target==='target'));assert.equal(calls.filter(c=>c.firstPlayer==='you').length,8);
 assert.equal(result.results.training.referenceWins,0);assert.equal(result.results.heldout.referenceWins,0);
 core.adopt(result);assert.equal(core.growthView().level,2);assert.equal(core.growthView().games,8);
 assert.equal(global.adopted(),null);assert.equal(other.adopted(),null);assert.equal(other.growthView().games,0);
 assert.equal(createDeckTraining(chooseBaseline,storage,deck('target',99)).adopted(),null);
 assert.equal(createDeckTraining(chooseBaseline,storage,deck('copy',1)).adopted(),null);
 assert.deepEqual(createDeckTraining(chooseBaseline,storage,decks[0]).adopted().profile,candidate);
 assert.throws(()=>core.adopt({...result,results:{...result.results,heldout:{wins:4,games:4,referenceWins:4}}}));
 const rejected=await other.train({engine:{...engine,async chooseAndDispatch(p){p.setGame({status:'finished',winner:'you'});return {ok:true};}},decks:[decks[1],decks[0],decks[2]],current,candidate});
 assert.equal(rejected.accepted,false);assert.equal(other.adopted(),null);
 assert.throws(()=>createDeckTraining(chooseBaseline,storage,{id:'bad',cards:[{referenceOfficialCardId:'1',count:59}]}));
 const mirror=await core.train({engine,decks:[decks[0],decks[0],decks[2]],current,candidate});assert(mirror.accepted);await assert.rejects(core.train({engine,decks:[decks[0],decks[1],decks[1]],current,candidate}),/異なる構成/);
 const split={...decks[0],cards:[{referenceOfficialCardId:'1',count:20,referenceCombinedHalf:'left'},{referenceOfficialCardId:'1',count:40,referenceCombinedHalf:'right'}]};assert.equal(core.deckSignature(split),core.deckSignature(decks[0]));core.adopt({...result,halves:[{id:'1',count:60,left:20}]});assert.deepEqual(core.adopted().halves,[{id:'1',count:60,left:20}]);
 console.log('PASS specialist isolation, exact composition, paired target-only comparisons, incumbent gate and persistence');
})().catch(e=>{console.error(e);process.exitCode=1;});
