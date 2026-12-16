'use strict';
const fs=require('node:fs'),git=require('node:child_process').execFileSync,assert=require('node:assert/strict');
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

 // Deliberate opening-role regression, independent of the two legacy fixture decks.
 const {chooseOpeningPlacement,deckProfile}=require('../../engine/pokeca_ai_strategy.cjs');
 const mon=(id,species,extra={})=>({id,species,name:species,kind:'pokemon',basic:true,hp:70,attacks:[],abilities:[],...extra});
 const wall=mon('wall','wall',{hp:30,attacks:[{cost:[],damage:10,plan:{mechanic:'ITEM_LOCK'}}]});
 const a=mon('a','main'),b=mon('b','main');
 const entry=mon('entry','entry',{hp:120,abilities:[{plan:{mechanic:'ABILITY_ENTRY_DRAW',fromHand:true}}]});
 const filler=mon('filler','filler');
 const energy={id:'energy',kind:'energy',energyType:'炎'};
 const trainer={id:'trainer',kind:'trainer'};
 const stages=[mon('stage1','stage1',{basic:false,stage:1,evolvesFrom:'main'}),mon('stage1b','stage1',{basic:false,stage:1,evolvesFrom:'main'}),mon('stage2','stage2',{basic:false,stage:2,evolvesFrom:'stage1',attacks:[{cost:['炎','超'],damage:200}]})];
 const hand=[entry,filler,a,b,wall,energy,trainer],profile=deckProfile([...hand,...stages]);
 const before=JSON.stringify({hand,profile});
 const second=chooseOpeningPlacement(hand,profile,false);
 const first=chooseOpeningPlacement(hand,profile,true);
 const add=(label,pass)=>results.push({label,pass:!!pass});
 add('opening second: lock wall active, two main lines prepared',second.activeId==='wall'&&second.benchIds.includes('a')&&second.benchIds.includes('b'));
 add('opening: reserve entry ability and unneeded filler',!second.benchIds.includes('entry')&&!second.benchIds.includes('filler')&&second.benchIds.length===2);
 add('opening first: preserve hand-entry role when alternative exists',first.activeId!=='entry'&&!first.benchIds.includes('entry'));
 add('opening: single eligible basic is legal',chooseOpeningPlacement([entry,energy,trainer],profile,false).activeId==='entry');
 add('opening: reserve prevents lone active when another basic is available',chooseOpeningPlacement([a,filler,energy,trainer],profile,true).benchIds.length===1);
 add('opening: input unchanged',JSON.stringify({hand,profile})===before);

 // Role-rich counter/control deck: full bench can be strategically correct.
 const main2=mon('main2','other-main');
 const main2e=mon('main2e','other-evo',{basic:false,stage:1,evolvesFrom:'other-main',attacks:[{cost:['悪','悪'],damage:180}],abilities:[{plan:{mechanic:'PASSIVE_CHECKUP_COUNTERS'}}]});
 const brain=id=>mon(id,'counter',{abilities:[{plan:{mechanic:'ADRENA_BRAIN'}}]});
 const control=mon('control','control',{attacks:[{cost:['悪'],damage:30,plan:{mechanic:'RETREAT_LOCK_ATTACK'}}]});
 const roleHand=[wall,a,main2,brain('brain1'),brain('brain2'),control,trainer];
 const dark=[{id:'dark1',kind:'energy',energyType:'悪'},{id:'dark2',kind:'energy',energyType:'悪'}];
 const roleProfile=deckProfile([...roleHand,...stages,main2e,...dark]);
 const wide=chooseOpeningPlacement(roleHand,roleProfile,false);
 add('opening counter-control: all five necessary bench roles deployed',wide.activeId==='wall'&&wide.benchIds.length===5&&['a','main2','brain1','brain2','control'].every(x=>wide.benchIds.includes(x)));
 const entryHand=[wall,a,main2,brain('brain1'),brain('brain2'),control,entry];
 const held=chooseOpeningPlacement(entryHand,deckProfile([...entryHand,...stages,main2e,...dark]),false);
 add('opening counter-control: preserve entry effect and usable slot',held.benchIds.length===4&&!held.benchIds.includes('entry'));

 const {discardResourceCost}=require('../../engine/pokeca_ai_strategy.cjs');
 const final=stages[2], stretcher={id:'recover',name:'recover',kind:'trainer'}, search={id:'search',name:'search',kind:'trainer'};
 const rr={record:c=>c===stretcher?{mainPlan:{mechanic:'STRETCHER'}}:null};
 const baseOwn={active:a,bench:[],hand:[final,search],discard:[],strategyDeckProfile:{...profile,pokemonCopies:{stage2:3}}};
 const scarceOwn={...baseOwn,discard:[{...final,id:'lost1'},{...final,id:'lost2'}]};
 const recoveryOwn={...scarceOwn,hand:[...scarceOwn.hand,stretcher]};
 add('resource: known lost copies increase last evolution protection',discardResourceCost(scarceOwn,final,search,rr)>discardResourceCost(baseOwn,final,search,rr));
 add('resource: visible recovery moderately reduces cost without removing protection',discardResourceCost(recoveryOwn,final,search,rr)<discardResourceCost(scarceOwn,final,search,rr)&&discardResourceCost(recoveryOwn,final,search,rr)>80);




 // Explicit public counter-threat regressions, using the real catalog and
 // canonical preflight. The fixture is constructed, not a recovered match.
 const {earlyCounterExposure}=require('../../engine/pokeca_ai_strategy.cjs');
 const bundleForTest=fs.readFileSync('ui/engine.bundle.js','utf8');
 assert(bundleForTest.includes('window.Pokeca={'));
 const E=engine(bundleForTest.replace('window.Pokeca={','window.Pokeca={__testRuntime:req("pokeca_reference_effect_runtime"),'));
 const runtime=E.__testRuntime;
 const records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
 const find=(n,pred=()=>true)=>{const r=records.find(r=>r.name===n&&pred(r)&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));assert(r,'missing '+n);return r;};
 const dusk=find('ヨマワル'),clops=find('サマヨール',r=>r.abilities?.some(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.selfKnockout));
 const skull=find('ヨノワール',r=>r.abilities?.some(a=>a.plan?.mechanic==='MASS_PLACE_COUNTERS'&&a.plan.selfKnockout));
 const dragon=find('ドラメシヤ'),middle=find('ドロンチ'),boss=find('ドラパルトex');
 const basicFire=records.find(r=>r.officialCardId==='49460'),basicPsy=records.find(r=>r.officialCardId==='49463');
 const entries=[[dusk,4],[clops,3],[skull,2],[dragon,4],[middle,4],[boss,3],[basicFire,20],[basicPsy,20]].map(([r,count])=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
 let threatSeed=123;const match=E.createReferenceValidationMatch({decks:[{id:'t1',name:'constructed',cards:entries},{id:'t2',name:'constructed',cards:entries}]},{rng:()=>((threatSeed=(Math.imul(threatSeed,1664525)+1013904223)>>>0)/4294967296),firstPlayer:'you',firstDeck:0});
 assert(match.ok,JSON.stringify(match.errors));const g=match.game;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const x={...c};for(const k of ['cardId','damage','enteredTurn','energyCards','energies','evolvedTurn'])delete x[k];return x});
  const take=r=>{const i=pool.findIndex(c=>c.validationReference?.officialCardId===r.officialCardId);assert(i>=0,r.name);return pool.splice(i,1)[0]};
  const field=r=>{const c=take(r);return {...c,cardId:c.id,damage:0,enteredTurn:0,energyCards:[],energies:[]}};
  p.active=field(boss);p.bench=p.id==='ai'?[field(dragon),field(middle)]:[field(clops),field(dragon)];p.hand=[];p.prizeCards=pool.splice(-6);p.deck=pool;p.discard=[];p.prizes=6;
  p.normalEnergyAttached=false;p.turnLimits={supporterUsed:false,abilityUses:{}};
 }
 g.turnPlayer='ai';g.turnNumber=6;g.attackUsed=false;delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;
 const observation=E.getAIPolicyOptions(g,'ai').observation,own=observation.players.find(p=>p.id==='ai'),foe=observation.players.find(p=>p.id==='you');
 const exposed=own.bench[0];exposed.damage=Math.max(0,exposed.hp-40);
 const clean=JSON.stringify(observation);
 add('public counter exposure: known legal Cursed Blast threatens damaged reserve',earlyCounterExposure(observation,own,foe,exposed,runtime,()=>false));
 add('public counter exposure: healthy reserve is not classified as a certain single-ability loss',!earlyCounterExposure(observation,own,foe,own.bench[1],runtime,()=>false));
 add('public counter exposure: deadline preserves original evaluation',!earlyCounterExposure(observation,own,foe,exposed,runtime,()=>true));
 add('public counter exposure: observation unchanged',JSON.stringify(observation)===clean);


 // Test a concrete preparation score for the known self-sacrifice evolution.
 // Verify that a useful multi-prize target makes the preparation more valuable;
 // evolution itself does not grant permission to sacrifice it.
 const {preparationRank,strategyFor}=require('../../engine/pokeca_ai_strategy.cjs');
 const p=g.players.find(p=>p.id==='ai'),q=g.players.find(p=>p.id==='you');
 const get=(side,r)=>{const index=side.deck.findIndex(c=>c.validationReference?.officialCardId===r.officialCardId);assert(index>=0,r.name);return side.deck.splice(index,1)[0];};
 const lower=get(p,dusk);Object.assign(lower,{cardId:lower.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});p.bench.push(lower);
 p.hand.push(get(p,clops));
 const evoInput=E.getAIPolicyOptions(g,'ai'),evo=evoInput.legalActions.find(a=>a.type==='evolve'&&a.targetInstanceId===lower.id);
 assert(evo,'legal sacrificial evolution must exist');
 const evoScore=(o)=>{const own=o.players.find(p=>p.id==='ai'),foe=o.players.find(p=>p.id==='you');return preparationRank(o,own,foe,evo,strategyFor(o,own,foe),runtime)};
 const targetState=JSON.parse(JSON.stringify(evoInput.observation)),target=targetState.players.find(p=>p.id==='you').active;
 target.damage=target.hp-40;
 add('counter evolution: visible multi-prize knockout increases legal preparation value',evoScore(targetState)>evoScore(evoInput.observation));

console.log(JSON.stringify(results,null,2));if(results.some(r=>!r.pass))process.exitCode=1;
