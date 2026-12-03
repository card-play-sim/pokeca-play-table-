'use strict';
// Candidate/normal generated bundle fixture. All mutations through legal gateway.
function run(E){
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:null;
 const watch=cat.records.find(r=>r.mainPlan?.mechanic==='WATCHTOWER'),replacement=cat.records.find(r=>r.mainPlan?.mechanic==='NIGHT_MINE'),steel=cat.records.find(r=>r.name==='基本鋼エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
 assert(watch&&replacement&&steel,'REQUIRED_STADIUM_OR_ENERGY');
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const manifest={decks:[{id:'sync',cards:[entry('50926',4),entry('50914',4),entry(watch.officialCardId,4),entry(replacement.officialCardId,4),entry(steel.officialCardId,44)]},{id:'opponent',cards:[entry('46548',4),entry('49463',56)]}]};
 let g,seed;for(let i=1;i<=3000;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you'});if(!q.ok)continue;const a=q.game.players[0];if(cid(a.active)==='50926'&&a.bench.length===1&&cid(a.bench[0])==='50914'&&[watch.officialCardId,replacement.officialCardId,steel.officialCardId].every(id=>a.hand.some(c=>cid(c)===id))){g=q.game;seed=i;break;}}
 assert(g,'OPENING_NOT_FOUND');const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok,'INITIAL_AUDIT');let actions=0,restores=0,checks=0;
 const send=(actor,a)=>{assert(a,'MISSING_ACTION');const z=port.dispatch(actor,a);assert(z.ok,'GATEWAY:'+JSON.stringify({a,stage:z.stage,errors:z.errors}));actions++;};
 const resume=()=>{const before=JSON.stringify(g),z=port.restoreSession(port.getResumeSnapshot());assert(z.ok&&JSON.stringify(g)===before,'RESUME_MISMATCH');restores++;};
 const state=(expected,label)=>{const a=g.players[0],k=[a.active,...a.bench].find(c=>cid(c)==='50926'),t=[a.active,...a.bench].find(c=>cid(c)==='50914');assert(k&&t,'MISSING_FIELD_CARD');assert(JSON.stringify([...k.types].sort())===JSON.stringify([...expected].sort()),label+':'+JSON.stringify(k.types));assert(JSON.stringify([...t.types].sort())===JSON.stringify(['雷','鋼'].sort()),'BENCH_DUAL_CHANGED');for(const c of [...a.hand,...a.deck,...(a.prizeCards||[])])if(cid(c)==='50926')assert(JSON.stringify(c.types)===JSON.stringify(['無色']),'OFF_FIELD_SYNC_CHANGED');checks++;};
 const legal=(actor,type,filter=()=>true)=>E.getLegalActions(g,actor).actions.find(a=>a.type===type&&filter(a));
 const play=id=>{const c=g.players[0].hand.find(c=>cid(c)===id);assert(c,'STADIUM_NOT_IN_HAND');send('you',legal('you','play_stadium',a=>a.cardId===c.id));};
 while(g.pendingReferenceChoice){const actor=g.pendingReferenceChoice.playerId;send(actor,legal(actor,'resolve_reference_choice',a=>a.drawCount===0));}
 state(['無色','雷','鋼'],'INITIAL_SYNC');resume();state(['無色','雷','鋼'],'RESTORED_SYNC');
 play(watch.officialCardId);state(['無色'],'WATCHTOWER_SUPPRESSION');resume();state(['無色'],'RESTORED_SUPPRESSION');
 send('you',legal('you','end_turn'));send('ai',legal('ai','end_turn'));
 play(replacement.officialCardId);state(['無色','雷','鋼'],'STADIUM_REPLACEMENT');resume();state(['無色','雷','鋼'],'RESTORED_REPLACEMENT');
 const index=g.players[0].hand.findIndex(c=>cid(c)===steel.officialCardId);assert(index>=0,'NO_ENERGY');send('you',{type:'attach_energy',cardIndex:index,target:'active'});
 const retreat=legal('you','retreat');assert(retreat,'RETREAT_NOT_LEGAL');send('you',retreat);assert(cid(g.players[0].active)==='50914','WRONG_RETREAT_TARGET');state(['無色'],'BENCH_SET_CHANGED');resume();state(['無色'],'RESTORED_BENCH_SET');
 return {officialCardId:'50926',seed,actions,restores,checks,result:'PASS'};
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
