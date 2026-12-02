'use strict';
// Legal evolution, normal energy attachment, copy selection via the existing gateway.
// No direct state mutation or forced RNG. Run after normal provenance compilation.
function select(configs,ids){
 if(ids===undefined)return configs;
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('INVALID_FIXTURE_ID_SELECTION');
 const key=c=>Array.isArray(c)?c[0]:c;
 if(ids.some(id=>!configs.some(c=>key(c)===id)))throw Error('UNKNOWN_FIXTURE_ID:'+ids.join(','));
 return configs.filter(c=>ids.includes(key(c)));
}
function run(E,ids,capture){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_COMPILED_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:undefined, physical=c=>c.id||c.cardId;
 const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 const reports=[];
 const configs=[['47472','47471','opponentTop10'],['47522','47471','opponentTop10'],['49276','47471','opponentTop10'],['45978','45977','ownTopPokemon'],['47744','47743','ownTopSupporter']];
 for(const [id,base,scope] of select(configs,ids)){
  for(const skip of scope==='opponentTop10'?[false,true]:[false]){
   const row=map.get(id);assert(row,'MISSING_COMPILED_PRINT:'+id);
   const index=row.attacks.findIndex(a=>a.plan?.mechanic==='ATTACK_DEFERRED_COPY'&&a.plan.scope===scope);
   assert(index>=0,'MISSING_ATTACK_PLAN:'+id);
   const cost=row.attacks[index].cost;
   const energy=cost.find(t=>t!=='無色'),energyId=energy?cat.records.find(r=>r.name===`基本${energy}エネルギー`&&r.mainPlan?.mechanic==='BASIC_ENERGY')?.officialCardId:'49463';
   assert(energyId,'MISSING_ENERGY:'+id);
   const extra=scope==='ownTopPokemon'?'45770':scope==='ownTopSupporter'?'44513':null;
   const manifest={decks:[{id:'source-'+id,cards:[entry(id,4),entry(base,4),...(extra?[entry(extra,4)]:[]),entry(energyId,extra?48:52)]},{id:'target-'+id,cards:[entry('45770',4),entry('49463',56)]}]};
   let chosen=null;
   // Search only for a legal shuffle/opening with the required source, not for
   // successful execution. Any failure once the qualifying opening is found fails the test.
   for(let seed=1;seed<=400&&!chosen;seed++){
    const q=E.createReferenceValidationMatch(manifest,{rng:rng(seed),firstPlayer:'you',startingBench:{you:[],ai:[]}});
    if(!q.ok||cid(q.game.players[0].active)!==base)continue;
    let g=q.game,actions=0;const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
    assert(port.loadGame(g).ok,'INITIAL_AUDIT:'+id);
    const send=(actor,a)=>{const z=port.dispatch(actor,a);assert(z.ok,'GATEWAY:'+id+':'+JSON.stringify({a,stage:z.stage,errors:z.errors}));actions++;};
    for(let n=0;n<18;n++){
     if(g.pendingReferenceChoice){assert(g.pendingReferenceChoice.kind==='MULLIGAN','UNEXPECTED_SETUP_CHOICE');send(g.pendingReferenceChoice.playerId,{type:'resolve_reference_choice',drawCount:0});continue;}
     const actor=g.turnPlayer;let p=g.players[0],o=g.players[1];
     if(actor==='you'){
      const legal=E.getLegalActions(g,actor).actions;
      const evo=legal.find(a=>a.type==='evolve');
      if(evo&&cid(p.active)===base){send(actor,evo);p=g.players[0];o=g.players[1];}
      if(!p.normalEnergyAttached){const k=p.hand.findIndex(c=>c.kind==='energy');if(k>=0){send(actor,{type:'attach_energy',cardIndex:k,target:'active'});p=g.players[0];o=g.players[1];}}
      if(cid(p.active)===id&&p.active.energyCards.length>=cost.length&&g.turnNumber>1){
       const ready=scope==='opponentTop10'?o.deck.slice(0,10).some(c=>cid(c)==='45770'):cid(p.deck[0])===extra;
       if(ready){chosen={seed,port,get:()=>g,send,getActions:()=>actions};}break;
      }
     }
     send(actor,{type:'end_turn'});
    }
   }
   assert(chosen,'LEGAL_OPENING_NOT_FOUND:'+id+':'+skip);
   const {seed,port,get,send,getActions}=chosen;let g=get(),p=g.players[0],o=g.players[1];
   const turn=g.turnNumber,oldDamage=o.active.damage,oldHand=p.hand.length,oldOpponentDeck=o.deck.map(physical),top=p.deck[0]&&physical(p.deck[0]),oldSupporter=!!p.turnLimits.supporterUsed;
   const expectedSource=scope==='ownTopSupporter'?'44513':'45770',effectId=scope==='ownTopSupporter'?'supporter:44513':'reference-45770-attack-0';
   if(capture&&scope==='opponentTop10'&&!skip){
    const option=port.getPokemonActions('you',p.active.id).find(o=>o.kind==='attack'&&o.action.attackIndex===index&&(o.ok??o.enabled));
    assert(option,'EXACT_COPY_BROWSER_OPTION_MISSING:'+id);
    capture({id,game:JSON.parse(JSON.stringify(g)),sourceId:p.active.id,option:JSON.parse(JSON.stringify(option))});
   }
   send('you',{type:'attack_turn',attackIndex:index});
   let restores=0;
   for(let n=0;n<5&&get().pendingReferenceChoice;n++){
    g=get();const ch=g.pendingReferenceChoice;
    assert(ch.kind==='ATTACK_DEFERRED_COPY_CHOICE'&&ch.playerId==='you','WRONG_CHOICE:'+id);
    const snapshot=port.getResumeSnapshot();const restore=port.restoreSession(snapshot);assert(restore.ok,'RESUME:'+id+':'+JSON.stringify(restore));restores++;
    g=get();const view=port.getView('ai');assert(!view.referenceLateCopyWindow&&!view.referenceLateCopyResolved&&!view.pendingReferenceChoice.options&&!view.pendingReferenceChoice.requests&&!view.pendingReferenceChoice.entries,'PRIVATE_SELECTION_LEAK:'+id);
    if(scope==='opponentTop10')assert(g.referenceLateCopyWindow.cards.length===10&&same(g.referenceLateCopyWindow.cards.map(physical),oldOpponentDeck.slice(0,10)),'WRONG_REVEAL_WINDOW');
    const legal=E.getLegalActions(g,'you').actions;
    const action=ch.stage==='pick'?(skip?legal.find(a=>a.copyChoice===null):legal.find(a=>{if(typeof a.copyChoice!=='string')return false;const e=ch.entries.find(x=>x.key===a.copyChoice);return e?.officialCardId===expectedSource&&JSON.parse(a.copyChoice)[1]===effectId;})):legal[0];
    assert(action,'AI_LEGAL_COPY_MISSING:'+id+':'+ch.stage);send('you',action);
   }
   g=get();p=g.players[0];o=g.players[1];
   assert(!g.pendingReferenceChoice&&!g.referenceLateCopyWindow&&!g.referenceLateCopyResolved&&g.turnNumber>turn,'ATTACK_NOT_COMPLETED:'+id);
   const h=g.history.filter(x=>x.turnNumber===turn);
   assert(restores===(skip?1:2),'COPY_STAGE_RESTORE:'+id);
   if(scope==='opponentTop10'){
    assert(same([...o.deck.map(physical),physical(o.hand.at(-1))],oldOpponentDeck),'WINDOW_CARD_LOSS_OR_DUPLICATION');
    assert(h.some(x=>x.details?.mechanic==='ATTACK_DEFERRED_COPY'&&x.details?.command==='RETURN_TO_DECK'),'WINDOW_RETURN_PROOF_MISSING');
   }else assert(p.discard.some(c=>physical(c)===top),'TOP_DISCARD_MISSING');
   if(skip){assert(o.active.damage===oldDamage&&!h.some(x=>x.details?.sourceEffectId===effectId),'SKIP_COPIED_ATTACK');}
   else {
    assert(h.some(x=>x.details?.sourceOfficialCardId===expectedSource&&x.details?.sourceEffectId===effectId),'COPY_SOURCE_PROOF');
    if(scope==='ownTopSupporter')assert(p.hand.length===oldHand+3&&!!p.turnLimits.supporterUsed===oldSupporter&&!h.some(x=>x.type==='supporter_used'),'COPIED_SUPPORTER_NOT_USED');
    else assert(o.active.damage===oldDamage+10,'COPIED_DAMAGE');
   }
   reports.push({officialCardId:id,scope,skip,seed,actions:getActions(),restores,result:'PASS'});
  }
 }
 return reports;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
