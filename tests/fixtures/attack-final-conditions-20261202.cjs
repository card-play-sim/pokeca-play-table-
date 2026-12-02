'use strict';
// Legal matches for named energy, named supporter, discard threshold and turn guards.
// No state injection or validation relaxation. Run after normal provenance compilation.
function run(E){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_COMPILED_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:undefined,physical=c=>c.id||c.cardId;
 const research=cat.records.find(r=>r.name==='博士の研究'&&r.mainPlan?.commands?.includes('DRAW'));
 const out=[];
 for(const id of ['50244','45909','48619','50369','49672']){
  const results=[];
  try{
   const row=map.get(id);assert(row,'MISSING_COMPILED_PRINT:'+id);
   const idx=id==='50244'?1:0,cost=row.attacks[idx].cost;
   let family=[row];while(family[0].facts.evolvesFrom){const r=cat.records.find(x=>x.name===family[0].facts.evolvesFrom&&x.facts.stage===family[0].facts.stage-1&&[...x.attacks,...x.abilities].every(a=>a.plan));assert(r,'PREDECESSOR_MISSING:'+id);family.unshift(r);}
   const type=cost.find(x=>x!=='無色'),energyId=type?cat.records.find(r=>r.name===`基本${type}エネルギー`&&r.mainPlan?.mechanic==='BASIC_ENERGY')?.officialCardId:'49463';
   assert(energyId,'MISSING_ENERGY');
   for(const positive of id==='50369'?[true]:[false,true]){
    const extras=positive?(id==='50244'?['50299']:id==='45909'?['45937']:id==='48619'?[research?.officialCardId]:id==='49672'?[research?.officialCardId,'49706']:[]):[];
    assert(extras.every(Boolean),'MISSING_SUPPORTER');
    const opponentId=id==='50244'?'47847':id==='49672'||id==='48619'?'48330':'46548';
    const manifest={decks:[{id:'source-'+id,cards:[...family.map(r=>entry(r.officialCardId,4)),...extras.map(i=>entry(i,4)),entry(energyId,60-4*(family.length+extras.length))]},{id:'target-'+id,cards:[entry(opponentId,4),...(id==='45909'?[entry('45770',4)]:[]),entry('49463',id==='45909'?52:56)]}]};
    let chosen=null;
    for(let seed=1;seed<=400&&!chosen;seed++){
     const q=E.createReferenceValidationMatch(manifest,{rng:rng(seed),firstPlayer:'you',startingBench:{you:[],ai:[]}});
     if(!q.ok||cid(q.game.players[0].active)!==family[0].officialCardId||cid(q.game.players[1].active)!==opponentId)continue;
     let g=q.game,actions=0,restores=0;const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});
     assert(port.loadGame(g).ok,'INITIAL_AUDIT:'+id);
     const send=(actor,a)=>{const r=port.dispatch(actor,a);assert(r.ok,'GATEWAY:'+id+':'+JSON.stringify({a,stage:r.stage,errors:r.errors}));actions++;};
     const resume=()=>{const before=JSON.stringify(g),snap=port.getResumeSnapshot(),r=port.restoreSession(snap);assert(r.ok,'RESUME:'+id+':'+JSON.stringify(r));assert(JSON.stringify(g)===before,'RESUME_STATE_MISMATCH:'+id);restores++;};
     const drain=()=>{for(let n=0;n<20&&(g.pendingReferenceChoice||g.pendingPrizeSelection);n++){const ch=g.pendingReferenceChoice||g.pendingPrizeSelection;resume();const legal=E.getLegalActions(g,ch.playerId).actions;const action=ch.kind==='MULLIGAN'?{type:'resolve_reference_choice',drawCount:0}:legal[0];assert(action,'PENDING_LEGAL_ACTION_MISSING:'+id);send(ch.playerId,action);}};
     const play=(actor,print)=>{const p=g.players.find(x=>x.id===actor),action=E.getLegalActions(g,actor).actions.find(a=>a.type==='play_supporter'&&p.hand.some(c=>physical(c)===a.cardId&&cid(c)===print));if(!action)return false;send(actor,action);drain();return true;};
     const fightingDiscard=()=>g.players[0].discard.filter(c=>c.kind==='energy'&&cid(c)===energyId).length;
     for(let n=0;n<35;n++){
      if(g.pendingReferenceChoice||g.pendingPrizeSelection){drain();continue;}
      if(g.status!=='active')break;
      const actor=g.turnPlayer;let p=g.players[0],o=g.players[1];
      if(actor==='you'){
       const evo=E.getLegalActions(g,actor).actions.find(a=>a.type==='evolve'&&a.targetInstanceId===physical(p.active));
       if(evo){send(actor,evo);p=g.players[0];o=g.players[1];}
       if(!p.normalEnergyAttached){
        let k=id==='50244'&&positive&&!p.active.energyCards.some(c=>cid(c)==='50299')?p.hand.findIndex(c=>cid(c)==='50299'):-1;
        if(k<0)k=p.hand.findIndex(c=>cid(c)===energyId);
        if(k>=0){send(actor,{type:'attach_energy',cardIndex:k,target:'active'});p=g.players[0];o=g.players[1];}
       }
       if(positive&&id==='48619'&&cid(p.active)===id&&fightingDiscard()<10)play(actor,research.officialCardId);
       if(positive&&id==='49672'&&cid(p.active)===id&&fightingDiscard()===0)play(actor,research.officialCardId);
       p=g.players[0];o=g.players[1];
       if(cid(p.active)===id&&p.active.energyCards.length>=cost.length&&g.turnNumber>1){
        let ready=true;
        if(id==='50244'&&positive)ready=p.active.energyCards.some(c=>cid(c)==='50299');
        if(id==='45909'){ready=o.bench.some(c=>cid(c)===opponentId);if(ready&&positive)ready=play(actor,'45937');}
        if(id==='48619'&&positive)ready=fightingDiscard()>=10;
        if(id==='49672'&&positive)ready=fightingDiscard()>0&&play(actor,'49706');
        if(ready){chosen={seed,port,get:()=>g,send,resume,drain,getActions:()=>actions,getRestores:()=>restores,fightingDiscard};break;}
       }
      }else{
       if(id==='45909'&&!o.bench.some(c=>cid(c)===opponentId)){const bench=E.getLegalActions(g,actor).actions.find(a=>a.type==='bench_basic'&&o.hand.some(c=>cid(c)===opponentId&&(physical(c)===a.cardId||o.hand[a.cardIndex]===c)));if(bench)send(actor,bench);}
       o=g.players[1];
       if(id==='50369'&&!o.normalEnergyAttached){const k=o.hand.findIndex(c=>c.kind==='energy');if(k>=0)send(actor,{type:'attach_energy',cardIndex:k,target:'active'});}
      }
      send(actor,{type:'end_turn'});
     }
    }
    assert(chosen,'LEGAL_OPENING_NOT_FOUND:'+id+':'+positive);
    const {seed,get,send,resume,drain,getActions,getRestores,fightingDiscard}=chosen;
    let g=get(),p=g.players[0],o=g.players[1],turn=g.turnNumber;
    const oldDamage=o.active.damage,oldDeck=o.deck.length,oldDiscard=o.discard.length,oldActive=physical(o.active),oldOwnDamage=p.active.damage,oldBench=o.bench.map(c=>({id:physical(c),damage:c.damage}));
    const attackAction=()=>E.getLegalActions(get(),'you').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===idx);
    const attack=attackAction();assert(attack,'AI_ATTACK_MISSING:'+id+':'+positive);
    send('you',attack);drain();g=get();p=g.players[0];o=g.players[1];
    assert(g.turnNumber>turn||g.status==='finished','ATTACK_NOT_COMPLETED:'+id);
    if(id==='50244')assert(o.active.damage-oldDamage===(positive?280:0),'NAMED_ENERGY_DAMAGE:'+o.active.damage);
    if(id==='45909'){
     if(positive){const old=oldBench.find(x=>x.id===physical(o.active));assert(old&&physical(o.active)!==oldActive&&o.active.damage===old.damage+120,'SUPPORTER_SWITCH_DAMAGE');}
     else assert(physical(o.active)===oldActive&&o.active.damage===oldDamage,'MISSING_SUPPORTER_ATTACK_FAILED');
    }
    if(id==='48619')assert(o.active.damage-oldDamage===(positive?140:0),'DISCARD_THRESHOLD_DAMAGE:'+o.active.damage+':'+fightingDiscard());
    if(id==='49672'){
     assert(o.active.damage-oldDamage===80,'DAMAGE_ALWAYS_80');
     assert(o.deck.length===oldDeck-1-(positive?3:0)&&o.discard.length===oldDiscard+(positive?3:0),'SUPPORTER_MILL_COUNT');
    }
    if(id==='50369'){
     assert(o.active.damage===oldDamage+120,'FIRST_DAMAGE_120');resume();
     if(!o.normalEnergyAttached){const k=o.hand.findIndex(c=>c.kind==='energy');if(k>=0)send('ai',{type:'attach_energy',cardIndex:k,target:'active'});}
     const oppAttack=E.getLegalActions(get(),'ai').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===0);
     assert(oppAttack,'OPPONENT_ATTACK_MISSING');send('ai',oppAttack);drain();
     assert(get().players[0].active.damage===oldOwnDamage,'DAMAGE_GUARD_FAILED');
     assert(!attackAction(),'PREVIOUS_NAMED_ATTACK_NOT_BLOCKED');
     send('you',{type:'end_turn'});
     const second=E.getLegalActions(get(),'ai').actions.find(a=>a.type==='attack_turn'&&a.attackIndex===0);
     assert(second,'SECOND_OPPONENT_ATTACK_MISSING');send('ai',second);drain();
     assert(get().players[0].active.damage===oldOwnDamage+80,'GUARD_NOT_EXPIRED');
     assert(attackAction(),'NAMED_ATTACK_NOT_RESTORED');
    }
    results.push({positive,seed,actions:getActions(),restores:getRestores(),...(id==='48619'?{discardBasic:fightingDiscard()}:{}),result:'PASS'});
   }
   out.push({officialCardId:id,result:'PASS',scenarios:results});
  }catch(e){out.push({officialCardId:id,result:'FAIL',error:String(e),scenarios:results});}
 }
 return out;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);const reports=run(ctx.window.Pokeca);console.log(JSON.stringify(reports,null,2));if(reports.some(x=>x.result!=='PASS'))process.exitCode=1;}
