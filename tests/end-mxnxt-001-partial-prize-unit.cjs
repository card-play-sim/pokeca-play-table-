'use strict';
// Source-function regression with mocked canonical dependencies. Not engine/Worker integration evidence.
const fs=require('node:fs');
const src=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const extract=s=>s.slice(s.indexOf('function previewAITerminal('),s.indexOf('function previewAITransition('));
const eq=(a,b,label)=>{if(a!==b)throw Error(label+': expected '+b+' got '+a)};
function run(source,opts={}){
 const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c?.id||c?.cardId;
 const player=(g,a)=>g.players.find(p=>p.id===a),opponent=(g,a)=>g.players.find(p=>p.id!==a),field=p=>[p.active,...p.bench].filter(Boolean);
 const g={referenceEffectValidation:true,turnPlayer:'you',turnNumber:8,status:'active',history:[],players:[
 {id:'you',active:{id:'a'},bench:[],hand:[{id:'own'}],handCount:1,deckCount:5,prizes:3,prizeSlots:[true,null,true,true],deck:[],prizeCards:[],...(opts.faceUp?{faceUpPrizes:[{},null,null,null]}:{})},
 {id:'ai',active:{id:'b'},bench:[],hand:[],handCount:4,deckCount:7,prizes:2,prizeSlots:[true,true],deck:[],prizeCards:[]}]};
 const before=JSON.stringify(g),calls=[];
 const execute=n=>{
 n.pendingPrizeSelection={playerId:opts.wrongOwner?'ai':'you',count:opts.count??1};
 n.referenceAttackTurnPending=opts.noAttackPending?'ai':'you';
 if(opts.pendingChoice)n.pendingReferenceChoice={kind:'PROMOTE'};
 if(opts.handReset)n.referenceHandResetAfterPrize={actor:'you'};
 if(opts.badSlots)n.players[0].prizeSlots[2]=n.players[0].prizeSlots[0];
 n.history.push({type:'knockout'});
 };
 const afterAction=(n,b,a,act)=>{
 if(act.type!=='take_prizes')return;
 if(opts.coin)n.history.push({details:{command:'CHECKUP_COIN_FLIP'}});
 if(opts.hidden)n.history.push({details:{command:'REVEAL'}});
 if(n.players[0].prizes===0){n.status='finished';n.winner='you';return}
 if(opts.lateChoice){n.pendingReferenceChoice={kind:'PROMOTE'};return}
 n.turnPlayer='ai';n.turnNumber++;delete n.referenceAttackTurnPending;
 };
 const functions=()=>({Core:{takeSelectedPrizes(n,a,slots){
 calls.push([...slots]);const p=player(n,a);
 eq(slots.length,n.pendingPrizeSelection.count,'slot count');
 const ids=slots.map(i=>p.prizeSlots[i]);
 p.hand.push(...p.prizeCards.filter(c=>ids.includes(id(c))));
 p.prizeCards=p.prizeCards.filter(c=>!ids.includes(id(c)));
 for(const i of slots)p.prizeSlots[i]=null;
 p.prizes=p.prizeCards.length;delete n.pendingPrizeSelection;
 }}});
 const names=['copy','id','player','opponent','field','record','attackForAction','previewAIAttack','publicAIPreviewGames','execute','afterAction','functions','privateAIPreviewCommands'];
 const f=new Function(...names,extract(source)+'\nreturn previewAITerminal;')(copy,id,player,opponent,field,()=>null,()=>({plan:{commands:['DAMAGE']}}),()=>({exact:true}),new WeakSet(),execute,afterAction,functions,new Set(['DRAW','REVEAL','SEARCH_DECK','SHUFFLE_DECK','COIN_FLIP']));
 const result=f(g,'you',{type:'attack_turn',attackIndex:0},{includeReply:opts.includeReply!==false});
 eq(JSON.stringify(g),before,'live observation unchanged');
 return {result,calls};
}
function checks(source){
 const rows=[];
 for(const [label,opts,reply,calls] of [
 ['partial opaque prize',{},true,1],
 ['two partial prizes',{count:2},true,1],
 ['full prize win',{count:3},false,1],
 ['nonreply path unchanged',{includeReply:false},false,0],
 ['faceup prize refused',{faceUp:true},false,0],
 ['pending promotion refused',{pendingChoice:true},false,0],
 ['hand reset refused',{handReset:true},false,0],
 ['wrong prize owner refused',{wrongOwner:true},false,0],
 ['no attack continuation refused',{noAttackPending:true},false,0],
 ['bad slot mapping refused',{badSlots:true},false,0],
 ['invalid count refused',{count:0},false,0],
 ['later choice not guessed',{lateChoice:true},false,1],
 ['checkup coin not guessed',{coin:true},false,1],
 ['private effect not guessed',{hidden:true},false,1]
 ]){
 const x=run(source,opts);
 eq(Boolean(x.result?.reply),reply,label+' reply');eq(x.calls.length,calls,label+' calls');
 if(reply){eq(x.result.taken,opts.count??1,label+' taken');eq(x.result.reply.players[0].handCount,1+(opts.count??1),label+' hand count');eq(x.result.reply.players[0].hand.length,0,label+' hand redacted');eq(x.result.reply.players[0].prizeCards.length,0,label+' prizes redacted');eq(x.result.reply.turnPlayer,'ai',label+' turn');}
 if(opts.count===3)eq(x.result.outcome,'win',label);
 if(opts.coin||opts.hidden)eq(x.result,null,label+' unknown');
 rows.push({label,reply,calls});
 }
 return rows;
}
console.log(JSON.stringify(checks(src)));
