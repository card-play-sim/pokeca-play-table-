'use strict';
// Research-only. Calculate public deck consumption, not hidden card identities.
function deckEffect(input,action,runtime){
 const g=input.observation,own=g.players.find(p=>p.id===g.turnPlayer),enemy=g.players.find(p=>p.id!==g.turnPlayer);
 if(!own||!enemy||!Number.isInteger(own.deckCount)||own.deckCount<0||!Array.isArray(own.hand))return null;
 const id=c=>c?.id||c?.cardId;
 const ability=action.type==='use_ability';
 if(!ability&&!['play_supporter','play_item'].includes(action.type))return null;
 const c=ability?[own.active,...own.bench].find(c=>id(c)===action.sourceInstanceId):own.hand.find(c=>id(c)===action.cardId);
 if(!c)return null;
 const record=runtime.record(c),plan=ability?record?.abilities?.find(a=>a.effectId===action.abilityId)?.plan:record?.mainPlan;
 if(!plan||action.referenceTrainerCoinStart)return null;
 let draw=null,returned=0,category='mixed';
 const hand=own.hand.length-(ability?0:1),m=plan.mechanic;
 const pure=Array.isArray(plan.commands)&&plan.commands.length===1&&plan.commands[0]==='DRAW';
 if(['ABILITY_DRAW_CARDS','DRAW_CARDS'].includes(m)&&pure){draw=plan.amount;category='pure';}
 else if(m==='HAND_LIMIT_DRAW_ABILITY'&&pure){draw=Math.max(0,plan.limit-hand);category='pure';}
 else if(['DASH','REVERSAL_DRAW'].includes(m)&&pure){draw=m==='DASH'?2:3;category='pure';}
 else if(m==='ABILITY_ATTACH_SELF_DRAW'){draw=plan.amount;category='energy';}
 else if(['DISCARD_HAND_DRAW','SUPPORTER_FIRST_TURN_DISCARD_HAND_DRAW'].includes(m)){draw=plan.amount;category='discard-hand';}
 else if(m==='ABILITY_DISCARD_DRAW'&&!plan.bottom){draw=plan.amount;category='discard';}
 else if(['JUDGE','UNFAIR'].includes(m)){returned=hand;draw=m==='JUDGE'?4:5;category='reset';}
 else if(m==='RETURN_HAND_PRIZE_DRAW'){returned=hand;draw=enemy.prizes<=plan.threshold?plan.bonus:plan.normal;category='reset';}
 if(!Number.isInteger(draw)||draw<0||hand<0)return null;
 const remaining=Math.max(0,own.deckCount+returned-draw);
 return {category,draw,returned,remaining,net:own.deckCount-remaining};
}
function conserveOptionalDraw(input,runtime,expired=()=>false){
 const g=input?.observation,menu=input?.legalActions;
 if(!g?.referenceEffectValidation||g.status!=='active'||g.pendingPrizeSelection||g.pendingReferenceChoice||
 !Array.isArray(menu)||!menu.some(a=>a.type==='end_turn')||Object.hasOwn(g,'referenceRngState')||
 g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==g.turnPlayer&&p.hand?.length)||expired())return input;
 const own=g.players.find(p=>p.id===g.turnPlayer);
 if(!own?.active||own.hand.length<4||own.deckCount>8)return input;
 const risk=menu.filter(a=>{const x=deckEffect(input,a,runtime);return x?.category==='pure'&&x.net>0&&x.remaining<=1;});
 if(!risk.length||expired())return input;
 // An available exact KO gives a concrete alternative to gambling on hidden draws.
 // Do not suppress draw while stalled, or when attack consumes energy / has other costs.
 let safe=false;
 for(const a of menu){
  if(expired())return input;
  if(a.type!=='attack_turn')continue;
  const attack=runtime.record(own.active)?.attacks?.[a.attackIndex];
  if(!attack||!Array.isArray(attack.plan?.commands)||attack.plan.commands.join(',')!=='DAMAGE'||
     Object.keys(a.selections||{}).length)continue;
  const hit=runtime.previewAIAttack(g,g.turnPlayer,a,{evaluateKnockout:true,publicEnergyMove:true});
  if(hit?.exact&&(hit.win||hit.prizes>0)){safe=true;break;}
 }
 if(!safe||expired())return input;
 const excluded=new Set(risk);
 return {...input,legalActions:menu.filter(a=>!excluded.has(a))};
}
function wrapOptionalDrawPolicy(policy,runtime){
 return (input,options)=>policy(conserveOptionalDraw(input,runtime,options.expired),options);
}
module.exports={deckEffect,conserveOptionalDraw,wrapOptionalDrawPolicy};

// Unit verification: {"scope":"Synthetic public-observation unit fixtures; not canonical match replay. Narrow exact DAMAGE knockout, hand>=4 and post-draw deck<=1. Mixed/unknown effects preserved. Threshold provisional.","checks":[{"name":"ability and supporter consuming last cards suppressed","ok":true},{"name":"one-card reserve caution","ok":true},{"name":"two-card reserve preserves draw","ok":true},{"name":"energy acceleration preserved","ok":true},{"name":"discard-and-draw preserved","ok":true},{"name":"judge return-to-deck preserved","ok":true},{"name":"unfair stamp net depletion distinguished","ok":true},{"name":"hand-limit draw actual amount","ok":true},{"name":"empty deck effect is not mandatory draw defeat","ok":true},{"name":"stalled no attack retains draw","ok":true},{"name":"uncertain KO retains draw","ok":true},{"name":"non-KO attack retains draw","ok":true},{"name":"energy-discard attack does not force suppression","ok":true},{"name":"low hand retains draw","ok":true},{"name":"pending choice untouched","ok":true},{"name":"unprojected input untouched","ok":true},{"name":"expired untouched","ok":true},{"name":"input unchanged and choices original references","ok":true},{"name":"policy sees only retained menu","ok":true}]}
