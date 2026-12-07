'use strict';
const assert=require('node:assert/strict');
const {chooseBaseline}=require('../engine/pokeca_ai_baseline_policy.cjs');
const attack=i=>({type:'attack_turn',attackIndex:i}),end={type:'end_turn'};
const make=()=>({turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:1,active:{id:'a',hp:150,types:['雷'],attacks:[{damage:30,cost:[]},{damage:60,cost:[]}],energyCards:[]},bench:[{id:'b',hp:90,attacks:[{damage:50,cost:['雷']}],energyCards:[]}],hand:[]},{id:'you',active:{id:'x',hp:120,damage:0,prizeCount:1,weakness:{types:['雷'],value:'×2'}},bench:[{id:'y'}],hand:[],handCount:4}]});
function choose(o,actions){const before=JSON.stringify(o);const choice=chooseBaseline({observation:o,legalActions:actions});assert.equal(JSON.stringify(o),before);assert.equal(actions.includes(choice),true);return choice;}
let o=make(),e={type:'evolve',targetInstanceId:'b',cardId:'ev'};
assert.equal(choose(o,[attack(0),e,attack(1)]).attackIndex,1,'winning weakness hit before evolution');
o=make();o.players[0].prizes=3;o.players[1].active.resistance={types:['雷'],value:'－30'};
assert.equal(choose(o,[attack(0),attack(1)]).attackIndex,1,'resistance is reflected');
assert.equal(choose(o,[attack(0),e,attack(1)]),e,'bench evolution before nonwinning attack');
o=make();o.players[1].active.referenceProtection={opponentTurn:4};assert.equal(choose(o,[attack(0),attack(1),end]),end,'no wasted pure hit');
o=make();o.players[0].prizes=3;o.players[0].hand=[{energyType:'雷'}];const attach={type:'attach_energy',cardIndex:0,target:0};
assert.equal(choose(o,[attack(0),attach]),attach,'prepare reserve before attack');
o.players[0].bench[0].energyCards=[{energyType:'雷'}];const retreat={type:'retreat',benchInstanceId:'b',energyIds:[]};
assert.equal(choose(o,[end,retreat]),retreat,'ready successor instead of passing');
assert.equal(choose(o,[end,{...retreat,energyIds:['1','2','3']}]),end,'avoid costly retreat');
o=make();const hidden=JSON.parse(JSON.stringify(o));hidden.players[1].hand=[{id:'secret'}];hidden.players[1].deck=[{id:'secret2'}];
assert.deepEqual(choose(o,[attack(0),attack(1)]),choose(hidden,[attack(0),attack(1)]),'hidden identities irrelevant');
console.log('PASS AI decision replay fixtures');

 // Opt-in preparation candidate: baseline remains unchanged for paired matches.
const {choosePreparationCandidate}=require('../engine/pokeca_ai_baseline_policy.cjs');
const draw={type:'use_ability',sourceInstanceId:'a',abilityId:'draw'},item={type:'play_item',cardId:'i'},supporter={type:'play_supporter',cardId:'s'},other={type:'play_supporter',cardId:'t'};
const drawPlan={mechanic:'ABILITY_DRAW_CARDS',commands:['DRAW'],amount:2};
function prepBoard(){
 const g=make(),p=g.players[0];p.prizes=3;p.deckCount=20;p.handCount=3;
 p.active.abilities=[{effectId:'draw',plan:{...drawPlan}}];
 p.hand=[{id:'i',mainPlan:{mechanic:'DRAW_CARDS',commands:['DRAW'],amount:2}},{id:'s',mainPlan:{mechanic:'DRAW_CARDS',commands:['DRAW'],amount:3}},{id:'t',mainPlan:{mechanic:'OTHER',commands:['DISCARD']}}];
 return g;
}
function prepCheck(g,actions,wanted,policy=choosePreparationCandidate){
 const before=JSON.stringify({g,actions});assert.equal(policy({observation:g,legalActions:actions}),wanted);assert.equal(JSON.stringify({g,actions}),before);
}
const hit=attack(0);
prepCheck(prepBoard(),[hit,draw],hit,chooseBaseline);
prepCheck(prepBoard(),[hit,draw],draw);
prepCheck(prepBoard(),[hit,item],item);
prepCheck(prepBoard(),[hit,supporter,draw],draw);
prepCheck(prepBoard(),[hit,supporter],supporter);
prepCheck(prepBoard(),[hit,supporter,other],hit);
o=prepBoard();o.players[1].active.hp=60;o.players[0].prizes=1;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].deckCount=3;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].handCount=10;prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].active.abilities[0].plan={...drawPlan,commands:['DRAW','DISCARD']};prepCheck(o,[hit,draw],hit);
o=prepBoard();o.players[0].active.abilities[0].plan={mechanic:'DASH',commands:['DRAW']};prepCheck(o,[hit,draw],draw);
o=prepBoard();o.players[0].active.abilities[0].plan={mechanic:'RECON',commands:['SEARCH_DECK','ADD_TO_HAND','RETURN_TO_DECK']};prepCheck(o,[hit,draw],hit);
const recon={...draw,selections:{cards:['visible-option']}};
prepCheck(o,[hit,recon],recon);
o=prepBoard();prepCheck(o,[hit,{...item,referenceTrainerCoinStart:true}],hit);
console.log('PASS 14 opt-in AI preparation fixtures');

{
 const {attackPotential,deckProfile,publicExchange,choosePublicReplacement,strategyFor,developmentContext,developmentBonus,reserveBeforeAttack}=require('../engine/pokeca_ai_strategy.cjs');
 const energy=type=>({kind:'energy',energyType:type});
 const mon=(id,hp,damage,cost=[])=>({id,kind:'pokemon',basic:true,hp,damage:0,prizeCount:1,
  energyCards:[],attacks:[{damage,cost}]});
 const basic=mon('basic',70,20,['超']);
 const evolved={...mon('evo',150,90,['超','炎']),basic:false,evolvesFrom:'basic'};
 const trainer={kind:'trainer'};
 const evolutionDeck=deckProfile([...Array(8).fill(basic),...Array(8).fill(evolved),
  ...Array(12).fill(energy('超')),...Array(4).fill(energy('炎')),...Array(28).fill(trainer)]);
 const fastDeck=deckProfile([...Array(16).fill(basic),...Array(15).fill(energy('超')),...Array(29).fill(trainer)]);
 assert.equal(evolutionDeck.size,60);
 assert.equal(evolutionDeck.energy.炎,4);
 assert.equal(evolutionDeck.evolutionLines.basic,8);
 const own={id:'you',prizes:6,active:mon('attacker',100,60),bench:[mon('backup',80,80)],hand:[],discard:[],strategyDeckProfile:evolutionDeck};
 const rival={id:'ai',prizes:6,active:mon('danger',100,100),bench:[mon('weak',60,10)],hand:[],discard:[]};
 assert.equal(strategyFor({turnNumber:2},own,rival).phase,'setup');
 assert.equal(strategyFor({turnNumber:8},own,rival).phase,'exchange');
 assert.equal(strategyFor({turnNumber:8},{...own,prizes:2},rival).phase,'finish');
 assert.equal(strategyFor({turnNumber:2},own,rival).deck,'evolution');
 assert.equal(strategyFor({turnNumber:2},{...own,strategyDeckProfile:fastDeck},rival).deck,'pressure');
 assert(attackPotential(evolved,['超','炎'],evolutionDeck.energy)>attackPotential(evolved,['超','超'],evolutionDeck.energy));
 assert.equal(attackPotential(evolved,[],evolutionDeck.energy,[['炎','超'],['超']]),90);
 assert(attackPotential(evolved,[],evolutionDeck.energy,[['炎','超']])<90,'one flexible energy unit cannot pay twice');
 const calls=[];
 const runtime={
  previewAIOptions(state,actor){calls.push([actor,state.turnNumber]);return {moves:[attack(0)]};},
  previewAIAttack(state,actor){return {damage:state.players.find(p=>p.id===actor).active.attacks[0].damage,exact:true};}
 };
 const observation={turnPlayer:'you',turnNumber:8,players:[own,rival]};
 const pristine=JSON.stringify(observation);
 const danger=publicExchange(observation,'you',{damage:40,exact:true},runtime,{probes:18});
 const removeThreat=publicExchange(observation,'you',{damage:100,exact:true,prizes:1},runtime,{probes:18});
 assert(removeThreat>danger,'value the public retaliation and the next reserve attack');
 const lastPrizeReply={...runtime,previewAIAttack:(_state,actor)=>actor==='ai'?
  {damage:120,exact:true,win:true}:{damage:40,exact:true}};
 assert(publicExchange(observation,'you',{damage:40,exact:true},lastPrizeReply,{probes:18,terminalThreats:true})<-900,
  'a publicly available last-prize counterattack outranks ordinary damage');
 assert(calls.some(([actor,turn])=>actor==='ai'&&turn===9));
 assert(calls.some(([actor,turn])=>actor==='you'&&turn===10));
 assert.equal(JSON.stringify(observation),pristine);
 const promotionBoard={...observation,turnPlayer:'ai',pendingReferenceChoice:{kind:'PROMOTE',playerId:'you'},
  players:[{...own,active:null,bench:[mon('small',60,10),mon('powered',100,90)]},rival]};
 const promote=id=>({type:'resolve_reference_choice',benchInstanceId:id});
 const choices=[promote('small'),promote('powered')];
 const promotionRuntime={...runtime,energyUnits:card=>card.energyCards.map(e=>[e.energyType])};
 assert.equal(choosePublicReplacement(promotionBoard,'you',choices,promotionRuntime),choices[1]);
 assert.equal(promotionBoard.players[0].active,null);
 const exposedRuntime={
  ...promotionRuntime,
  previewAIOptions:(_state,actor)=>({moves:actor==='ai'?[attack(0)]:[]}),
  previewAIAttack:()=>({damage:120,exact:true})
 };
 assert.equal(choosePublicReplacement(promotionBoard,'you',choices,exposedRuntime),choices[0],
  'save the stronger reserve when neither candidate can attack and both are exposed to the same knockout');
 const drawAction={type:'play_supporter',cardId:'recovery'};
 const drawCard={id:'recovery',kind:'trainer',mainPlan:{commands:['DRAW']}};
 const stalled={...own,active:basic,bench:[],hand:[drawCard],deckCount:20};
 const reads={...promotionRuntime,record:card=>card};
 const recovery=developmentContext({turnNumber:2,players:[stalled,rival]},stalled,rival,
  strategyFor({turnNumber:2},stalled,rival),[drawAction],reads);
 assert(recovery.stalled);
 assert(developmentBonus(drawAction,recovery,reads)>0,'recover without using hidden deck identities');
 const incoming={...stalled,hand:[drawCard,evolved],bench:[]};
 const ready={type:'evolve',cardId:evolved.id,targetInstanceId:basic.id};
 const setupContext=developmentContext({turnNumber:2,players:[incoming,rival]},incoming,rival,
  strategyFor({turnNumber:2},incoming,rival),[drawAction,ready],reads);
 assert(developmentBonus(ready,setupContext,reads)>0,'prepare a visible compatible evolution early');
 const strike=attack(0),reserve={type:'attach_energy',cardIndex:0,target:0};
 const before={hit:{damage:60,exact:true,prizes:1}},after={hit:{...before.hit}};
 const publicPlan={
  previewAIAttack:state=>state.hit,
  previewAITransition:()=>after,
  previewAIOptions:()=>({moves:[strike]})
 };
 assert.equal(reserveBeforeAttack(before,'you',strike,[{action:reserve,preparation:50}],publicPlan),reserve);
 after.hit.damage=30;
 assert.equal(reserveBeforeAttack(before,'you',strike,[{action:reserve,preparation:50}],publicPlan),strike);
 before.hit.win=true;
 assert.equal(reserveBeforeAttack(before,'you',strike,[{action:reserve,preparation:50}],publicPlan),strike);
 console.log('PASS strategic phase, submitted deck, mixed energy and two-turn prize exchange');
}

{
 const {chooseBenchSearchOrder}=require('../engine/pokeca_ai_strategy.cjs');
 const hit={type:'attack_turn',attackIndex:0}, search={type:'play_item',cardId:'item'};
 const own={id:'you',deckCount:30,hand:[{id:'item',mainPlan:{mechanic:'SEARCH_BASIC_TO_BENCH_ATTACK',trainer:true}}],bench:[],active:{id:'a',attacks:[{plan:{mechanic:'BENCH_COUNT_DAMAGE',side:'own',unit:20}}]}};
 const rival={id:'ai',hand:[],bench:[],active:{hp:70}};
 const observation={referenceEffectValidation:true,turnPlayer:'you',players:[own,rival]};
 const input={observation,legalActions:[hit,search]};
 const runtime={benchLimit:()=>5,record:c=>c,previewAIAttack:()=>({damage:50,exact:true})};
 const before=JSON.stringify(input);
 assert.equal(chooseBenchSearchOrder(input,hit,runtime),search);
 assert.equal(JSON.stringify(input),before);
 assert.equal(chooseBenchSearchOrder(input,hit,{...runtime,previewAIAttack:()=>({damage:70,exact:true,win:true})}),hit);
 assert.equal(chooseBenchSearchOrder(input,hit,{...runtime,previewAIAttack:()=>({damage:50,exact:false})}),hit);
 assert.equal(chooseBenchSearchOrder({...input,legalActions:[hit]},hit,runtime),hit);
 assert.equal(chooseBenchSearchOrder({...input,observation:{...observation,referenceRngState:123}},hit,runtime),hit);
 console.log('PASS bench search order, immediate knockout and hidden-information guards');
}

{
 const {chooseTreeCandidate}=require('../engine/pokeca_ai_strategy.cjs');
 const attack={type:'attack_turn',attackIndex:0},evolve={type:'evolve',cardId:'evo',targetInstanceId:'a'},attach={type:'attach_energy',cardIndex:0,target:'active'},boost={type:'play_item',cardId:'boost'},bad={type:'play_item',cardId:'bad'};
 const own={id:'you',prizes:1,active:{id:'a',kind:'pokemon',hp:100,damage:0,energyCards:[],attacks:[]},bench:[],hand:[{id:'e',kind:'energy',energyType:'超'},{id:'evo',kind:'pokemon',hp:150,attacks:[]},{id:'boost',kind:'trainer'},{id:'bad',kind:'trainer'}],discard:[],deckCount:20};
 const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:8,stage:0,players:[own,{id:'ai',prizes:4,active:{id:'b',hp:100,damage:0},bench:[],hand:[],discard:[]}]};
 const input={observation:g,legalActions:[attack,bad,evolve]};
 let calls=0;
 const runtime={record:c=>c,energyUnits:()=>[],previewAIAttack:(s,actor)=>actor!=='you'||s.turnNumber!==8?{damage:0,exact:true}:{damage:s.stage===3?100:10,exact:true,prizes:s.stage===3?1:0,win:s.stage===3},
 previewAITransition:(s,actor,move)=>{calls++;return [evolve,attach,boost][s.stage]===move?{...s,stage:s.stage+1}:null;},
 previewAIOptions:s=>({moves:[attack],next:s.stage===1?[attach]:s.stage===2?[boost]:[]})};
 const before=JSON.stringify(input);
 assert.equal(chooseTreeCandidate(input,attack,runtime),evolve,'find a legal three-action winning route by sampled tree search');
 assert(calls<=48,'bounded preview budget');
 assert.equal(JSON.stringify(input),before);
 calls=0;
 assert.equal(chooseTreeCandidate({...input,observation:{...g,referenceRngState:123}},attack,runtime),attack);
 assert.equal(calls,0);
 assert.equal(chooseTreeCandidate(input,attack,{...runtime,previewAIAttack:()=>({damage:100,exact:true,win:true})}),attack);
 assert.equal(chooseTreeCandidate(input,attack,{...runtime,previewAITransition:()=>null}),attack);
 console.log('PASS bounded Monte Carlo tree selection, sampled legal continuation, immutable public state and privacy guard');
}
