import assert from 'node:assert/strict';
import {extractHumanPublic,summarize} from '../ui/learning-client.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
const card=(id,n,extras={})=>({id,validationReference:{officialCardId:String(n)},...extras});
const secret=card('SECRET_HAND',9999998),prize=card('SECRET_PRIZE',9999997),deck=card('SECRET_DECK',9999996);
const source=card('human-active',12345,{damage:30,abilities:[{effectId:'public-ability'}]});
const target=card('ai-active',34567,{damage:0}),energy=card('energy-hand',45678);
const before={players:[{id:'you',active:source,bench:[],hand:[secret,energy],deck:[deck],prizeCards:[prize],discard:[]},{id:'ai',active:target,bench:[],hand:[secret],deck:[deck],prizeCards:[prize],discard:[]}],referenceRngState:567890};
const after=structuredClone(before);after.players[0].active.energyCards=[energy];after.players[0].hand=[secret];
const step=(a,events=[],seq=1)=>({sequence:seq,turnNumber:2,playerId:'you',result:{ok:true},legality:'LEGAL',action:a,beforeState:before,afterState:after,events});
const event=(command,details)=>({player:'you',type:'effect_command',details:{command,...details}});
const log={steps:[
 step({type:'attach_energy',cardIndex:1,target:'active',selections:{hidden:[secret.id]},secret:secret.id},[event('ATTACH_ENERGY',{energyId:energy.id,targetInstanceId:source.id})]),
 step({type:'use_ability',sourceInstanceId:source.id,abilityId:'public-ability',selections:{source:[source.id],target:[target.id],search:[deck.id]}},[
 event('MOVE_DAMAGE_COUNTERS',{sourceInstanceId:source.id,targetInstanceId:target.id,counterCount:3}),
 event('DAMAGE',{targetInstanceId:target.id,amount:9999,privateTo:'you'}),
 event('REVEAL',{cardIds:[secret.id]})
 ],2),
 step({type:'resolve_reference_choice',cardId:prize.id,slots:[2]},[],3),
 {...step({type:'play_item',cardId:secret.id},[],4),result:{ok:false},legality:'ILLEGAL'},
 {...step({type:'play_item',cardId:secret.id},[],5),playerId:'ai'}
]};
log.steps[0].usedCard={instanceId:energy.id};
const h=extractHumanPublic(log);
assert.equal(h.totalActions,3);
assert.equal(h.actions[0].card,45678);assert.deepEqual(h.actions[0].targets,[[0,0,12345]]);
assert.deepEqual(h.actions[1].effects,[['MOVE_DAMAGE_COUNTERS',[0,0,12345],[1,0,34567],3,0]]);
assert.equal(h.actions[1].move,0);assert.equal(h.actions[2].card,0);
for(const prohibited of ['SECRET','9999998','9999997','9999996','567890','cardIndex','slots','referenceRngState','9999'])assert(!JSON.stringify(h).includes(prohibited),prohibited);
const record={schema:1,matchId:'test-long-game',regulation:'H/I/J',engineVersion:'a'.repeat(64),aiVersion:'standard:fixture',winner:'you',decisions:[],humanPublic:h};
const normal=await summarize(record);assert(validate(normal));assert.equal(normal.humanPublic.actions.length,3);
const actions=Array.from({length:1000},(_,i)=>({...h.actions[1],seq:i+1,turn:Math.floor(i/2)+1,effectCount:64,effects:Array(64).fill(h.actions[1].effects[0])}));
const long=await summarize({...record,humanPublic:{totalActions:1000,actions}});
assert(validate(long));assert(long.humanPublic.actions.length<1000);assert.equal(long.humanPublic.actions[0].seq,1);assert.equal(long.humanPublic.actions.at(-1).seq,1000);
assert.equal(long.humanPublic.totalActions,1000);const size=Buffer.byteLength(JSON.stringify(long));assert(size<=32768);
for(const mutate of [p=>p.humanPublic.privateDeck=[],p=>p.humanPublic.actions[0].hand=[],p=>p.humanPublic.actions.find(a=>a.effects.length).effects[0].push('secret'),p=>p.humanPublic.actions[0].card='secret',p=>p.humanPublic.actions[0].targets=[[0,9,12345]],p=>p.humanPublic.actions[0].move='raw-id',p=>p.humanPublic.actions.reverse()]){
 const copy=structuredClone(long);mutate(copy);assert(!validate(copy));
}
console.log(JSON.stringify({status:'PASS',normalBytes:Buffer.byteLength(JSON.stringify(normal)),longBytes:size,longActions:1000,retained:long.humanPublic.actions.length,privacyRejects:7}));
