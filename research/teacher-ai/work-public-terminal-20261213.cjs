'use strict';

// The runtime loader installs this function in the canonical reference runtime's
// scope. Its rule calls and private-effect guards are the runtime's own.
// Resolve public terminal outcomes using the live rules. Hidden zones contain
// only anonymous count tokens. No card identity or live RNG is available.
function previewAITerminal(observation,actor,action){
 if(!observation?.referenceEffectValidation||Object.hasOwn(observation,'referenceRngState')||
    observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const own=player(observation,actor);
 const type=action.type;
 const ability=type==='use_ability'&&record(field(own).find(mon=>id(mon)===action.sourceInstanceId))
   ?.abilities.find(a=>a.effectId===action.abilityId)?.plan;
 const attack=type==='attack_turn'&&attackForAction(observation,own.active,action)?.plan;
 // Effects needing hidden identities or chance cannot prove an outcome.
 const publicCommands=['ADD_STATE','PLACE_DAMAGE_COUNTERS','DAMAGE','DISCARD','ATTACH_ENERGY','SWITCH'];
 const publicMultiAttack=attack?.commands?.some(command=>['DAMAGE','PLACE_DAMAGE_COUNTERS','KNOCKOUT'].includes(command))&&
  attack.commands.every(command=>publicCommands.includes(command)||command==='KNOCKOUT')&&
  !attack.mechanic?.includes('COIN')&&!action.referenceTrainerCoinStart;
 const eligible=type==='end_turn'||type==='discard_fossil'||
   ability?.selfKnockout&&ability.commands.every(command=>publicCommands.includes(command))||
   attack&&previewAIAttack(observation,actor,action,{evaluateKnockout:true,publicEnergyMove:true}).exact;
 if(!eligible&&!publicMultiAttack)return null;
 const next=copy(observation);
 const opaque=(side,zone,count)=>Array.from({length:count},(_,i)=>({id:'ai-preview:'+side.id+':'+zone+':'+i,kind:'unknown'}));
 for(const side of next.players){
  if(!Number.isSafeInteger(side.deckCount)||side.deckCount<0||!Number.isSafeInteger(side.handCount)||side.handCount<0)return null;
  side.deck=opaque(side,'deck',side.deckCount);
  side.prizeCards=opaque(side,'prize',side.prizes);
  if(side.id!==actor)side.hand=opaque(side,'hand',side.handCount);
  if(side.prizeSlots){
   let index=0;
   side.prizeSlots=side.prizeSlots.map(slot=>slot?side.prizeCards[index++]?.id:null);
  }
 }
 publicAIPreviewGames.add(next);
 try{
  execute(next,actor,action);
  afterAction(next,observation,actor,action);
  // Taking the entire remaining prize pile has no discretionary outcome.
  for(let i=0;i<2;i++){
   const pending=next.pendingPrizeSelection;
   if(!pending||pending.count!==player(next,pending.playerId).prizes)break;
   const recipient=player(next,pending.playerId);
   const slots=recipient.prizeSlots.flatMap((slot,i)=>slot?[i]:[]);
   const before=copy(next);
   functions().Core.takeSelectedPrizes(next,recipient.id,slots);
   afterAction(next,before,recipient.id,{type:'take_prizes',slots});
  }
  const outcome=next.status==='finished'?(next.winner===null?'draw':next.winner===actor?'win':'loss'):null;
  const pending=next.pendingPrizeSelection;
  const taken=own.prizes-player(next,actor).prizes+(pending?.playerId===actor?pending.count:0);
  const knockouts=next.history.slice(observation.history.length).filter(row=>row.type==='knockout');
  return {outcome,taken,knockouts:knockouts.length};
 }catch(_){/* The public projection could not resolve this action. */}
 finally{publicAIPreviewGames.delete(next);}
 return null;
}

module.exports = { previewAITerminal };
