'use strict';
const assert=require('node:assert/strict');
const {filterWastefulCommitments}=require('../engine/pokeca_ai_strategy.cjs');
const mon=(id,name,extra={})=>({id,name,kind:'pokemon',hp:100,damage:0,energyCards:[],attacks:[{cost:['超'],damage:40}],...extra});
const e={id:'energy',kind:'energy',energyType:'超'};
const active=mon('active','A',{energyCards:[{...e,id:'attached'}]});
const b1=mon('b1','B'),b2=mon('b2','B'),b3=mon('b3','C');
const duplicate=mon('duplicate','B');
const supporter={id:'support',name:'Boss',kind:'trainer',plan:{mechanic:'BOSS'}};
const enemy=mon('enemy','D'),target=mon('target','E');
const end={type:'end_turn'},attach={type:'attach_energy',cardIndex:0,target:'active'},benchAttach={type:'attach_energy',cardIndex:0,target:0};
const bench={type:'bench_basic',cardId:'duplicate'},boss={type:'play_supporter',cardId:'support',selections:{bench:['target']}};
const make=()=>({referenceEffectValidation:true,turnNumber:8,turnPlayer:'ai',players:[
 {id:'ai',active,bench:[b1,b2,b3],hand:[e,duplicate,supporter],prizes:6,strategyDeckProfile:{energy:{超:6},evolutionLines:{}}},
 {id:'you',active:enemy,bench:[target],hand:[],prizes:6}]});
const rt={
 record:c=>!c?null:c.kind==='pokemon'?{name:c.name,officialCardId:c.name,facts:{retreatCost:c.retreatCost??1},abilities:c.abilities||[],attacks:c.attacks.map(a=>({...a,plan:{mechanic:'VANILLA_DAMAGE'}}))}:{mainPlan:c.plan},
 energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),
 previewAITransition:(g,actor,a)=>({...g,preview:a.type}),
 previewAIOptions:()=>({moves:[],next:[]}),
 previewAIAttack:()=>({exact:true,win:false,damage:40})
};
const run=(g=make(),actions=[attach,benchAttach,bench,boss,end],runtime=rt)=>filterWastefulCommitments({observation:g,legalActions:actions},runtime).legalActions;
let g=make();const before=JSON.stringify(g);
assert.deepEqual(run(g),[benchAttach,end],'retain meaningful attachment, skip surplus energy, third duplicate, and no-payoff Boss');
assert.equal(JSON.stringify(g),before);
g=make();g.players[0].bench=[];assert.deepEqual(run(g,[bench,end]),[bench,end],'do not withhold a first reserve');
g=make();g.players[0].strategyDeckProfile.evolutionLines.B=3;assert.deepEqual(run(g,[bench,end]),[bench,end],'keep evolution base');
g=make();g.players[0].active={...active,retreatCost:2};assert.deepEqual(run(g,[attach,end]),[attach,end],'energy for retreat is meaningful');
g=make();g.players[0].active={...active,abilities:[{plan:{mechanic:'UNKNOWN'}}]};assert.deepEqual(run(g,[attach,end]),[attach,end],'do not suppress unmodeled synergy');
g=make();g.players[1].bench=[{...target,retreatCost:3}];assert.deepEqual(run(g,[boss,end]),[boss,end],'stall value keeps Boss');
g=make();assert.deepEqual(run(g,[boss,end],{...rt,previewAIOptions:()=>({moves:[{}],next:[]})}),[boss,end],'attack route keeps Boss');
g=make();g.players[0].hand=[...Array.from({length:7},(_,i)=>({id:'h'+i,kind:'trainer'})),{...supporter,plan:{mechanic:'SUPPORTER_DISCARD_ONE_DRAW_TO_SIX'}}];
assert.deepEqual(run(g,[boss,end]),[end],'do not discard a card for zero draw');
g=make();g.players[1].hand=[{id:'secret'}];assert.deepEqual(run(g,[attach,bench,boss,end]),[attach,bench,boss,end],'never evaluate unprojected input');
assert.deepEqual(run(make(),[attach]),[attach],'preserve mandatory menus');
assert.deepEqual(run(make(),[attach,end],{...rt,previewAIOptions:()=>({moves:[{}]}),previewAIAttack:()=>({exact:true,win:true})}),[attach,end],'keep proved winning attachment');
console.log('SELECTIVE_COMMITMENTS_PASS');
