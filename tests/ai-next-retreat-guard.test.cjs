'use strict';
const {guardRetreat}=require('../engine/pokeca_ai_strategy.cjs');
const attack={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'reserve',energyIds:[]};
const card=id=>({id,hp:100,damage:0,attacks:[],energyCards:[]});
const setup=()=>({referenceEffectValidation:true,turnPlayer:'you',turnNumber:7,players:[
{id:'you',active:card('active'),bench:[card('reserve')],hand:[],deck:[],prizeCards:[],prizes:3},
{id:'ai',active:card('enemy'),bench:[],hand:[],deck:[],prizeCards:[],prizes:3}]});
function run({direct={damage:100,exact:true,prizes:1},after={damage:20,exact:true},mutate=()=>{},transition=true,legalActions=[attack,retreat]}={}){
 const g=setup();mutate(g);
 const rt={previewAIAttack:(s,actor)=>s.players[0].active.id==='active'?direct:after,
 previewAITransition:s=>transition?{...s,players:[{...s.players[0],active:card('reserve'),bench:[card('active')]},s.players[1]]}:null,
 previewAIOptions:(s,actor)=>({moves:actor==='you'?[attack]:[],next:[]})};
 return guardRetreat({observation:g,legalActions},retreat,rt);
}
const tests=[
 ['inferior retreat replaced',{},attack],
 ['certain win preferred',{direct:{damage:100,exact:true,win:true}},attack],
 ['uncertain alternative retained',{after:{damage:20,exact:false}},retreat],
 ['winning alternative retained',{after:{damage:100,exact:true,win:true}},retreat],
 ['no exact knockout retained',{direct:{damage:50,exact:true}},retreat],
 ['no legal attack retained',{legalActions:[retreat]},retreat],
 ['unknown transition retained',{transition:false},retreat],
 ['hidden information never evaluated',{mutate:g=>{g.referenceRngState=123;}},retreat]
];
for(const [name,input,expected]of tests){if(run(input)!==expected)throw Error(name);}
console.log('PASS '+tests.length+' isolated retreat guard checks');
