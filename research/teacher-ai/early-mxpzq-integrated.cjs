'use strict';
const fs=require('node:fs'),git=require('node:child_process').execFileSync;
function engine(src){const box={};new Function("window","self","globalThis","performance",src)(box,box,box,{now:()=>Date.now()});return box.Pokeca}
function run(e,baseline,manifest){
 const results=[],check=(value,label)=>{results.push({label,pass:!!value});};
 const rng=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const copy=x=>JSON.parse(JSON.stringify(x));
 for(let seed=1;seed<=4;seed++){
  const opts={firstDeck:seed%2,firstPlayer:seed%2?"you":"ai"};
  const g=e.createReferenceValidationMatch(manifest,{...opts,rng:rng(seed)}).game;
  const old=baseline.createReferenceValidationMatch(manifest,{...opts,rng:rng(seed)}).game;
  const ai=g.players.find(p=>p.id==="ai"),prev=old.players.find(p=>p.id==="ai");
  const ids=[ai.active,...ai.bench,...ai.hand,...ai.deck,...ai.prizeCards].map(c=>c.id);
  const port=e.createUIPort({getGame:()=>g,setGame:()=>{}});
  check(ai.active.kind==="pokemon"&&ai.bench.every(c=>c.basic===true)&&new Set(ids).size===60&&ai.bench.length+ai.hand.length===6&&port.loadGame(g).ok&&JSON.stringify(ai.deck)===JSON.stringify(prev.deck)&&JSON.stringify(ai.prizeCards)===JSON.stringify(prev.prizeCards)&&g.referenceRngState===old.referenceRngState,"opening conservation and RNG seed "+seed);
 }
 const testManifest=copy(manifest);
 testManifest.decks[1].cards.find(c=>c.name==="クラッシュハンマー").count--;
 testManifest.decks[1].cards.push({name:"ヒカリ",category:"supporter",count:1,referenceOfficialCardId:"50178"});
 let seed=10;
 function setup(handNames,benchNames,activeName="ドラメシヤ",turn=2){
  const g=e.createReferenceValidationMatch(testManifest,{rng:rng(seed++),firstDeck:0,firstPlayer:"you"}).game,p=g.players.find(p=>p.id==="ai");
  const all=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const x={...c};for(const key of ["cardId","damage","enteredTurn","energyCards","energies","evolvedTurn"])delete x[key];return x});
  const take=name=>{const i=all.findIndex(c=>c.name===name);if(i<0)throw Error("missing "+name);return all.splice(i,1)[0]};
  const asMon=c=>({...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});
  p.active=asMon(take(activeName));p.bench=benchNames.map(x=>asMon(take(x)));p.hand=handNames.map(take);
  if(turn===6){p.bench.forEach(c=>c.evolvedTurn=6);p.bench[0].energyCards=[take("基本炎エネルギー")];p.bench[0].energies=["炎"];}
  p.prizeCards=all.splice(-6);p.deck=all;p.discard=[];g.turnPlayer="ai";g.turnNumber=turn;delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.attackUsed=false;p.normalEnergyAttached=false;
  return {g,p};
 }
 const pro=input=>e.chooseTeacherProCandidate(input,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}});
 const resource=setup(["ハイパーボール","ヒカリ","ドラパルトex","クラッシュハンマー","ポケパッド","クラッシュハンマー"],["ドラメシヤ"]);
 const {g,p}=resource;
 const names=ids=>ids?.map(id=>[...p.hand,...p.deck].find(c=>c.id===id)?.name);
 const legal=e.getLegalActions(g,"ai").actions;
 const ultra=legal.find(a=>a.type==="play_item"&&p.hand.find(c=>c.id===a.cardId)?.name==="ハイパーボール");
 check(names(ultra?.selections?.discard)?.every(x=>x==="クラッシュハンマー")&&ultra?.selections?.discard?.length===2,"protect Hikari and Dragapult from search costs");
 check(names(ultra?.selections?.cards)?.[0]==="ドロンチ","search needed evolution");
 const input=e.getAIPolicyOptions(g,"ai"),shown=input.legalActions.find(a=>a.cardId===ultra?.cardId);
 check(shown?.selections?.discard?.length===2&&!shown?.selections?.cards,"hidden search IDs excluded");
 const shuffled=copy(g);shuffled.players.forEach(p=>p.deck.reverse());
 check(JSON.stringify(input)===JSON.stringify(e.getAIPolicyOptions(shuffled,"ai")),"deck order invariant projected menu");
 let live=g;const port=e.createUIPort({getGame:()=>live,setGame:x=>live=x});
 check(port.loadGame(g).ok&&port.dispatch("ai",ultra,{origin:"AI"}).ok,"canonical search dispatch");
 const costly=setup(["ハイパーボール","ヒカリ","ドラパルトex"],["ドラメシヤ"]);
 const ci=e.getAIPolicyOptions(costly.g,"ai");
 for(const [label,choose] of [["standard",e.chooseTacticalCandidate],["pro entry",pro]]){
  const a=choose(ci);check(ci.legalActions.includes(a)&&costly.p.hand.find(c=>c.id===a.cardId)?.name==="ヒカリ",label+" chooses multi-stage search");
 }
 const development=setup(["基本超エネルギー","ドラパルトex"],["ドロンチ","ドロンチ"],"スボミー",6);
 const di=e.getAIPolicyOptions(development.g,"ai"),am={...di,legalActions:di.legalActions.filter(a=>["attach_energy","end_turn","attack_turn"].includes(a.type))};
 for(const [label,choose] of [["standard",e.chooseTacticalCandidate],["pro entry",pro]]){
  const a=choose(am);check(am.legalActions.includes(a)&&a.type==="attach_energy"&&a.target===0,label+" concentrates fire and psychic on one evolution line");
  const before=JSON.stringify(di);const full=choose(di);
  check(di.legalActions.includes(full)&&full.type==="use_ability",label+" recon before attachment");check(JSON.stringify(di)===before,label+" observation immutable");
 }
 return results;
}
const base='1bea18f46698c55283c63c39acdfbfc0de9dc52b';
try{git('git',['cat-file','-e',base]);}catch{git('git',['fetch','--depth=1','origin',base],{stdio:'inherit'});}
const baseline=engine(git('git',['show',base+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:128*1024*1024}));
const results=run(engine(fs.readFileSync('ui/engine.bundle.js','utf8')),baseline,JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8')));
console.log(JSON.stringify(results,null,2));if(results.some(r=>!r.pass))process.exitCode=1;
