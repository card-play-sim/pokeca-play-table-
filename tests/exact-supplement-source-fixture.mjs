// Controlled transport fixture, not a full game or a claim about AI strength.
// Shared by Chromium and Node, so the gate's real schema is checked before CI.
export async function finishSource(client,store,setIdle){
 const cards=off=>Array.from({length:60},(_,i)=>({officialCardId:off+Math.floor(i/3),kind:'energy'}));
 const P=(id,off)=>{const c=cards(off);return {id,prizes:6,bench:[],hand:c.slice(6,13),deck:c.slice(13),prizeCards:c.slice(0,6),deckCount:47};};
 const state={status:'active',referenceEffectValidation:true,turnPlayer:'ai',turnNumber:2,players:[P('you',1000),P('ai',2000)]};
 const a={type:'end_turn'},log={matchId:'source-test',initialState:state,steps:[{sequence:1,turnNumber:2,playerId:'ai',beforeState:state,afterState:state,action:a,result:{ok:true},legality:'LEGAL'}]};
 if(!client.begin(log.matchId,'c'.repeat(64),'pro:'+'c'.repeat(64)))throw Error('begin');
 const observation={...state,players:state.players.map(p=>({...p,deck:[],prizeCards:[],hand:p.id==='ai'?p.hand:[]}))};
 setIdle(false);client.capture(log.matchId,{observation,legalActions:[a]},a,{phase:'exchange',reason:'unknown'});
 client.confirmed(log.matchId,a,{ok:true},observation);
 if((await client.flush()).status!=='paused')throw Error('battle upload');
 await client.finish(log.matchId,{status:'finished',winner:'ai',history:[{type:'concede'}]},()=>log);
 setIdle(true);return (await store.pending()).length===1;
}
