'use strict';
// Replay through the existing public engine gateway only. No direct mutation of
// game state, forced coin outcome, synthetic print, or relaxation of audits.
// Run after these exact prints have passed the normal provenance compilation:
//   node tests/fixtures/attack-final-20261202.cjs
function select(configs,ids){
 if(ids===undefined)return configs;
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('INVALID_FIXTURE_ID_SELECTION');
 const key=c=>Array.isArray(c)?c[0]:c;
 if(ids.some(id=>!configs.some(c=>key(c)===id)))throw Error('UNKNOWN_FIXTURE_ID:'+ids.join(','));
 return configs.filter(c=>ids.includes(key(c)));
}
function run(E,ids){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_COMPILED_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};}
 const reports=[];
 const configs=['50705','50102','47336','45248'];
 for(const id of select(configs,ids)){
  const row=map.get(id);assert(row,'MISSING_COMPILED_PRINT:'+id);
  const index=row.attacks.findIndex(a=>['ATTACK_COIN_SELF_SWAP','ATTACK_BOTH_HAND_ENERGY','ATTACK_DEFERRED_COPY'].includes(a.plan?.mechanic));
  assert(index>=0,'MISSING_ATTACK_PLAN:'+id);
  const cost=row.attacks[index].cost.length;
  const energyId=row.attacks[index].cost.includes('闘')?cat.records.find(r=>r.name==='基本闘エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY').officialCardId:'49463';
  const manifest={decks:[{id:'source-'+id,cards:[entry(id,4),entry('45770',4),entry(energyId,52)]},{id:'target-'+id,cards:id==='50705'?[entry('45770',4),entry('49463',56)]:[entry('45770',4),entry('44513',4),entry('49463',52)]}]};
  let current=null,seed=0;
  for(let i=1;i<300;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you',startingBench:{you:[],ai:[]}});if(q.ok&&q.game.players[0].active.name===row.name&&(id!=='45248'||q.game.players[1].hand.some(c=>c.cardType==='SUPPORTER'))&&(id!=='50705'||q.game.players[0].deck.some(c=>c.name==='ドラメシヤ'))){current=q.game;seed=i;break;}}
  assert(current,'OPENING_NOT_FOUND:'+id);
  const port=E.createUIPort({getGame:()=>current,setGame:g=>{current=g}});
  assert(port.loadGame(current).ok,'INITIAL_AUDIT:'+id);
  let actions=0,restores=0,attackTurn=0,attackCount=0,heads=false,oldEnergyCount=0,oldSupporterUsed=false,opponentHand=0,ownHand=0,oldDamage=0;
  const dispatch=(actor,action)=>{const q=port.dispatch(actor,action);assert(q.ok,'GATEWAY:'+id+':'+JSON.stringify({action,errors:q.errors,stage:q.stage}));actions++;};
  for(let n=0;n<40;n++){
   if(current.pendingReferenceChoice){
    const ch=current.pendingReferenceChoice,actor=ch.playerId;
    if(ch.kind==='MULLIGAN'){dispatch(actor,{type:'resolve_reference_choice',drawCount:0});continue;}
    const saved=port.getResumeSnapshot(),restored=port.restoreSession(saved);
    assert(restored.ok,'RESUME:'+id+':'+JSON.stringify(restored));restores++;
    const legal=E.getLegalActions(current,actor);
    assert(legal.actions.length,'NO_LEGAL_CHOICE:'+id);
    const other=actor==='you'?'ai':'you',otherView=port.getView(other);
    if(['ATTACK_BOTH_HAND_ENERGY','ATTACK_COIN_SELF_SWAP'].includes(ch.kind))assert(!otherView.pendingReferenceChoice.options,'PRIVATE_CHOICE_LEAK:'+id);
    if(id==='45248')assert(!otherView.pendingReferenceChoice.requests&&!otherView.pendingReferenceChoice.revealed,'PRIVATE_HAND_LEAK');
    let action;
    if(id==='50705'){
     const target=current.players[0].deck.find(c=>c.name==='ドラメシヤ'&&ch.options.includes(c.id));
     assert(target,'SWAP_TARGET_MISSING');action=legal.actions.find(a=>a.deckCardId===target.id);
    }else action=legal.actions.find(a=>a.copyChoice!==null&&a.routeChoice!==null)||legal.actions[0];
    assert(action,'LEGAL_TARGET_MISSING:'+id);dispatch(actor,action);
    if(!current.pendingReferenceChoice){heads=true;break;}
    continue;
   }
   const actor=current.turnPlayer,p=current.players.find(x=>x.id===actor);
   if(actor==='you'&&!p.normalEnergyAttached){const i=p.hand.findIndex(c=>c.kind==='energy');if(i>=0)dispatch(actor,{type:'attach_energy',cardIndex:i,target:'active'});}
   if(actor==='you'&&current.turnNumber>1&&p.active.energyCards.length>=cost){
    attackTurn=current.turnNumber;attackCount++;oldEnergyCount=p.active.energyCards.length;oldSupporterUsed=!!p.turnLimits.supporterUsed;opponentHand=current.players[1].hand.length;ownHand=p.hand.length;oldDamage=current.players[1].active.damage;
    dispatch(actor,{type:'attack_turn',attackIndex:index});
    if(!current.pendingReferenceChoice&&['50102','45248'].includes(id))throw Error('EXPECTED_CHOICE:'+id);
    continue;
   }
   dispatch(actor,{type:'end_turn'});
  }
  assert(heads&&restores>0&&current.turnNumber>attackTurn,'RESOLUTION_INCOMPLETE:'+id);
  const p=current.players[0],o=current.players[1],history=current.history.filter(h=>h.turnNumber===attackTurn);
  if(id==='50705'){
   assert(attackCount>1,'TAILS_BRANCH_MISSING');assert(p.active.name==='ドラメシヤ'&&p.active.energyCards.length===oldEnergyCount,'SWAP_STATE');
   assert(current.history.some(h=>h.details?.mechanic==='ATTACK_COIN_SELF_SWAP'&&h.details?.heads===false)&&history.some(h=>h.details?.mechanic==='ATTACK_COIN_SELF_SWAP'&&h.details?.heads===true),'COIN_BOTH_BRANCHES');
  }
  if(id==='50102'){
   const done=history.filter(h=>h.details?.mechanic==='ATTACK_BOTH_HAND_ENERGY'&&h.details.completedPlayer).map(h=>[h.details.completedPlayer,h.details.count]);
   assert(JSON.stringify(done)===JSON.stringify([['ai',3],['you',3]]),'BILATERAL_ORDER');
  }
  if(id==='47336'){
   assert(attackCount>1&&o.active.damage===oldDamage+10,'COPY_DAMAGE_OR_TAILS');
   assert(history.some(h=>h.details?.sourceEffectId==='reference-45770-attack-0'),'COPIED_MOVE_PROOF');
  }
  if(id==='45248'){
   assert(p.hand.length===ownHand+3&&o.hand.length===opponentHand+1,'COPIED_DRAW_OR_SOURCE_MOVED'); // opponent's next-turn draw
   assert(!!p.turnLimits.supporterUsed===oldSupporterUsed&&!history.some(h=>h.type==='supporter_used'),'SUPPORTER_NOT_PLAYED');
  }
  reports.push({officialCardId:id,seed,actions,restores,attackCount,result:'PASS'});
 }
 return reports;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
