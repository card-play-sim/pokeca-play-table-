'use strict';
// Legal matches, normal evolution/energy attachment and seeded fair RNG.
// All coin sequences required; no direct mutation of match state.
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
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:undefined,physical=c=>c.id||c.cardId;
 const out=[];
 const configs=[['49699','ATTACK_BLIND_HAND_CHOICE',0],['50288','ATTACK_COIN_DECK_SELECT',2],['48584','ATTACK_DIRECT_KNOCKOUT',3],['47742','ATTACK_BENCH_STACK_RETURN',1],['50682','ATTACK_TRAINER_COIN_GATE',1]];
 for(const [id,mechanic,flips] of select(configs,ids)){
  const passes=new Map();
  try{
   const row=map.get(id);assert(row,'MISSING_COMPILED_PRINT:'+id);
   const idx=row.attacks.findIndex(a=>a.plan?.mechanic===mechanic),cost=row.attacks[idx].cost;
   let family=[row];while(family[0].facts.evolvesFrom){const r=cat.records.find(x=>x.name===family[0].facts.evolvesFrom&&x.facts.stage===family[0].facts.stage-1&&[...x.attacks,...x.abilities].every(a=>a.plan));assert(r,'PREDECESSOR_MISSING:'+id);family.unshift(r);}
   const type=cost.find(x=>x!=='無色'),energyId=type?cat.records.find(r=>r.name===`基本${type}エネルギー`&&r.mainPlan?.mechanic==='BASIC_ENERGY')?.officialCardId:'49463';
   assert(energyId,'MISSING_ENERGY');
   const extra=id==='50288'?['45770']:[],opponentBench=['48584','47742'].includes(id),trainer=id==='50682';
   const manifest={decks:[{id:'source-'+id,cards:[...family.map(r=>entry(r.officialCardId,4)),...extra.map(i=>entry(i,4)),entry(energyId,60-4*(family.length+extra.length))]},{id:'target-'+id,cards:[entry('45770',4),...(trainer?[entry('44513',4)]:[]),entry('49463',trainer?52:56)]}]};
   for(let seed=1;seed<=650&&passes.size<2**flips;seed++){
    const q=E.createReferenceValidationMatch(manifest,{rng:rng(seed),firstPlayer:'you',startingBench:{you:[],ai:[]}});
    if(!q.ok||cid(q.game.players[0].active)!==family[0].officialCardId)continue;
    let g=q.game,actions=0,restores=0;const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
    assert(port.loadGame(g).ok,'INITIAL_AUDIT:'+id);
    const send=(actor,a)=>{const r=port.dispatch(actor,a);assert(r.ok,'GATEWAY:'+id+':'+JSON.stringify({a,stage:r.stage,errors:r.errors}));actions++;};
    const resume=()=>{const before=JSON.stringify(g),snap=port.getResumeSnapshot(),r=port.restoreSession(snap);assert(r.ok,'RESUME:'+id+':'+JSON.stringify(r));assert(JSON.stringify(g)===before,'RESUME_STATE_MISMATCH:'+id);restores++;};
    let ready=false;
    for(let n=0;n<30;n++){
     if(g.pendingReferenceChoice){assert(g.pendingReferenceChoice.kind==='MULLIGAN','UNEXPECTED_SETUP_CHOICE');send(g.pendingReferenceChoice.playerId,{type:'resolve_reference_choice',drawCount:0});continue;}
     const actor=g.turnPlayer;let p=g.players[0],o=g.players[1];
     if(actor==='you'){
      const evo=E.getLegalActions(g,actor).actions.find(a=>a.type==='evolve'&&a.targetInstanceId===physical(p.active));
      if(evo){send(actor,evo);p=g.players[0];o=g.players[1];}
      if(!p.normalEnergyAttached){const k=p.hand.findIndex(c=>c.kind==='energy');if(k>=0){send(actor,{type:'attach_energy',cardIndex:k,target:'active'});p=g.players[0];o=g.players[1];}}
      if(cid(p.active)===id&&p.active.energyCards.length>=cost.length&&g.turnNumber>1){
       if((!opponentBench||o.bench.length>0)&&(!trainer||o.hand.some(c=>cid(c)==='44513'))&&(id!=='50288'||p.deck.some(c=>cid(c)==='45770'))&&(id!=='49699'||o.hand.length>5)){ready=true;break;}
       if(id==='49699'||id==='50288')break;
      }
     }else if(opponentBench&&!o.bench.length){
      const bench=E.getLegalActions(g,actor).actions.find(a=>a.type==='bench_basic');
      if(bench)send(actor,bench);
     }
     send(actor,{type:'end_turn'});
    }
    if(!ready)continue;
    const turn=g.turnNumber,p=g.players[0],o=g.players[1],opponentHand=o.hand.length,opponentDiscard=o.discard.length,oldBench=p.bench.length,oldPrizes=p.prizes;
    const chosenTarget=opponentBench?physical(o.bench[0]):null;
    const attack=E.getLegalActions(g,'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===idx);
    assert(attack,'AI_ATTACK_MISSING:'+id);
    if(id==='49699'){
     const slots=attack.selections?.blindHand||[];
     assert(slots.length===opponentHand-5&&slots.every(s=>/^hand-slot-\d+$/.test(s)),'BLIND_SLOT_COUNT_OR_PRIVATE_ID');
    }
    send('you',attack);
    if(trainer){
     assert(g.turnPlayer==='ai'&&g.referenceTrainerCoinGate?.target==='ai','TRAINER_GATE_NOT_ACTIVE');
     const action=E.getLegalActions(g,'ai').actions.find(a=>a.type==='play_supporter'&&g.players[1].hand.some(c=>physical(c)===a.cardId&&cid(c)==='44513'));
     if(!action)throw Error('AI_SUPPORTER_MISSING:'+id);
     const trainerId=action.cardId,beforeHand=g.players[1].hand.length;
     assert(!g.players[1].turnLimits.supporterUsed,'SUPPORTER_ALREADY_USED');
     send('ai',action);
     const h=g.history.filter(x=>x.turnNumber===turn+1&&x.details?.command==='COIN_FLIP'&&x.details?.mechanic===mechanic);
     assert(h.length===1,'TRAINER_COIN_COUNT');const heads=h[0].details.heads;
     if(heads){
      assert(g.pendingReferenceChoice?.kind==='ATTACK_TRAINER_COIN_CHOICE','HEADS_SELECTION_MISSING');
      resume();const other=port.getView('you').pendingReferenceChoice;assert(!other.requests&&!other.base&&!other.options,'TRAINER_CHOICE_PRIVATE_LEAK');
      const resolve=E.getLegalActions(g,'ai').actions.find(a=>a.type==='resolve_reference_choice');
      assert(resolve,'AI_TRAINER_RESOLVE_MISSING');send('ai',resolve);
      assert(g.players[1].hand.length===beforeHand+2&&g.players[1].turnLimits.supporterUsed,'HEADS_SUPPORTER_EFFECT_OR_LIMIT');
     }else{
      assert(!g.pendingReferenceChoice&&g.players[1].hand.length===beforeHand-1&&!g.players[1].turnLimits.supporterUsed,'TAILS_USED_OR_EFFECT_APPLIED');
     }
     assert(g.players[1].discard.some(c=>physical(c)===trainerId),'TRAINER_PHYSICAL_DISCARD');
     const key=heads?'H':'T';if(!passes.has(key))passes.set(key,{seed,actions,restores,key});
     continue;
    }
    const rolls=g.history.filter(x=>x.turnNumber===turn&&x.details?.command==='COIN_FLIP'&&typeof x.details.heads==='boolean').map(x=>x.details.heads);
    assert(rolls.length===flips,'COIN_COUNT:'+id+':'+rolls.length);const key=rolls.map(x=>x?'H':'T').join('')||'blind';
    if(id==='49699'){
     assert(!g.pendingReferenceChoice&&g.players[1].hand.length===6&&g.players[1].discard.length===opponentDiscard+opponentHand-5,'BLIND_DISCARD_RESULT');
    }else if(rolls.every(Boolean)){
     const kind=id==='50288'?'DECK_POKEMON_SEARCH':id==='48584'?'ATTACK_COIN_BENCH_KNOCKOUT':'ATTACK_COIN_BENCH_RETURN';
     assert(g.pendingReferenceChoice?.kind===kind,'HEADS_CHOICE_MISSING:'+id);resume();
     const legal=E.getLegalActions(g,'you').actions;
     let action,selected;
     if(id==='50288'){
      const view=port.getView('ai').pendingReferenceChoice;assert(!view.options,'DECK_PRIVATE_LEAK');
      action=legal.find(a=>a.deckCardId&&g.players[0].deck.some(c=>physical(c)===a.deckCardId&&cid(c)==='45770'));
      selected=action?.deckCardId;
     }else{action=legal.find(a=>a.benchInstanceId===chosenTarget);selected=chosenTarget;}
     assert(action,'AI_CHOICE_MISSING:'+id);send('you',action);
     for(let n=0;n<8&&(g.pendingReferenceChoice||g.pendingPrizeSelection);n++){const actor=(g.pendingReferenceChoice||g.pendingPrizeSelection).playerId;resume();const next=E.getLegalActions(g,actor).actions[0];assert(next,'FOLLOWUP_CHOICE_MISSING');send(actor,next);}
     if(id==='50288')assert(g.players[0].bench.length===oldBench+1&&g.players[0].bench.some(c=>physical(c)===selected),'BENCH_SEARCH_EFFECT');
     if(id==='48584')assert(g.players[1].discard.some(c=>physical(c)===selected)&&g.players[0].prizes===oldPrizes-1,'KNOCKOUT_PRIZE_EFFECT');
     if(id==='47742')assert([...g.players[1].deck,...g.players[1].hand].some(c=>physical(c)===selected)&&!g.players[1].bench.some(c=>physical(c)===selected),'RETURN_STACK_EFFECT');
    }else{
     assert(!g.pendingReferenceChoice,'NON_ALL_HEADS_CHOICE:'+id);
     assert(g.players[0].bench.length===oldBench&&g.players[0].prizes===oldPrizes,'NON_ALL_HEADS_EFFECT');
     if(opponentBench)assert(g.players[1].bench.some(c=>physical(c)===chosenTarget),'NON_ALL_HEADS_TARGET_CHANGED');
    }
    assert(g.turnNumber>turn&&!g.pendingReferenceChoice,'TURN_NOT_COMPLETED:'+id);
    if(!passes.has(key))passes.set(key,{seed,actions,restores,key});
   }
   assert(passes.size===2**flips,'MISSING_COIN_COMBINATIONS:'+id+':'+passes.size);
   out.push({officialCardId:id,result:'PASS',scenarios:[...passes.values()]});
  }catch(e){out.push({officialCardId:id,result:'FAIL',error:String(e),scenarios:[...passes.values()]});}
 }
 return out;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);const reports=run(ctx.window.Pokeca);console.log(JSON.stringify(reports,null,2));if(reports.some(x=>x.result!=='PASS'))process.exitCode=1;}
