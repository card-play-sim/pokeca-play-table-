// Independent counterfactual search on real tournament-deck positions. A
// checkpoint is evidence of a public configuration, not the historical
// private state. Only current engine simulations can vote; never old scores.
import {readFileSync} from 'node:fs';
import {boardSide,decisionIds,comparePublicMoves} from '../../ui/learning-client.mjs';
import {verdict} from './pro-analysis.mjs';
import {validProModel} from '../../ui/learning-policy-runtime.mjs';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const changeable=new Set(['attach_energy','evolve','bench_basic','play_item','play_supporter','play_stadium','attach_tool']);
const supported=new Set([...changeable,'attack_turn','retreat','use_ability']);
// Require complete recorded turn-start public board and a uniquely
// identifiable action. No use of recorded hands, prize IDs or deck order.
export function findHumanAction(input,observation){
 const f=observation.facts;
 if(!f.checkpoint||!f.card||!supported.has(f.action)||observation.missing.some(m=>['public_effect_coverage','legacy_five_slot_checkpoint_ambiguous','target_outside_checkpoint'].includes(m)))return null;
 const me=input.observation.players.find(p=>p.id==='ai'),op=input.observation.players.find(p=>p.id==='you');
 if(!me||!op||!eq([boardSide(me),boardSide(op)],f.checkpoint))return null;
 const desired=f.targets.map(([side,pos,print])=>[1-side,pos,print]);
 // A row with multiple targets or a hidden selection cannot identify one
 // legal action uniquely. Do not pick the first matching alternative.
 if(desired.length>1)return null;
 const targetRequired=['attach_energy','attach_tool','evolve'].includes(f.action);
 if(targetRequired&&desired.length!==1)return null;
 const matches=input.legalActions.filter(a=>{
  if(a.type!==f.action)return false;
  if(a.type==='attack_turn'&&(f.move===null||a.attackIndex!==f.move))return false;
  if(a.type==='use_ability'&&(f.move===null||me.active?.id!==a.sourceInstanceId&& !me.bench.some(c=>c.id===a.sourceInstanceId)))return false;
  if(a.type==='use_ability'){const source=[me.active,...me.bench].find(c=>c?.id===a.sourceInstanceId);if((source?.abilities||[]).findIndex(x=>(x.effectId??x.id)===a.abilityId)!==f.move)return false;}
  const [card,target]=decisionIds(input.observation,'ai',a,{});
  return card===f.card&&(desired.length?eq(target,desired[0]):target===null);
 });
 return matches.length===1?matches[0]:null;
}
export function compareHumanPosition(E,input,item){
 const human=findHumanAction(input,item);
 if(!human)return {status:'held',reason:'no_unique_matching_legal_action'};
 const safe=E.publicTerminalSafety(input.observation,'ai',input.legalActions,{expired:()=>false});
 const q={...input,legalActions:safe.actions};
 const base=safe.win||E.chooseTacticalCandidate(q);
 const eligible=!safe.win&&safe.actions.includes(human)&&!safe.actions.some(a=>a.type==='attack_turn')&&item.context[0]>2&&item.context[1]>2&&changeable.has(human.type)&&changeable.has(base?.type);
 if(base===human)return {status:'held',reason:'ai_already_agrees'};
 if(!supported.has(base?.type)||!safe.actions.includes(base))return {status:'held',reason:'unsupported_baseline'};
 const result=comparePublicMoves({actor:'ai',observation:q.observation,selected:human,legal:[human,base],reason:E.getStrategicDecisionReceipt(base)},E,base);
 if(!result?.paths?.[1]||!result.profiles)return {status:'held',reason:'incomplete_engine_continuation'};
 const direction=verdict(...result.paths);
 return {status:direction?'compared':'held',reason:direction?'independent_current_engine_scenario':'no_robust_advantage',direction,eligible,paths:result.paths,profiles:result.profiles};
}
export async function replayHuman(observations,compat,{seeds=[730011,737930,745849],maxSteps=100}={}){
 const report={attempted:0,positions:0,comparisons:[],held:{},candidate:null};
 const usable=observations.filter(o=>o.context&&o.facts.card&&supported.has(o.facts.action));
 if(new Set(usable.map(o=>o.matchId)).size<2)return report;
 const E=Function('window',readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
 const {decks}=JSON.parse(readFileSync('research/prebattle-input.json','utf8'));
 if(!decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60))throw Error('tournament evidence required');
 const rules=new Map(),seen=new Set();
 for(const seed of seeds){
  let n=seed;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
  const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer:seed%2?'ai':'you',firstDeck:(seed>>1)&1});
  if(!created.ok)throw Error('replay setup failed');
  let g=created.game;g.manualPrizeSelection=false;
  const port=E.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
  if(!port.loadGame(g).ok)throw Error('replay load failed');
  for(let step=0;step<maxSteps&&g.status==='active';step++){
   const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   const res=await E.chooseAndDispatch(port,actor,input=>{
    const base=E.chooseTacticalCandidate(input);
    if(actor!=='ai'||g.pendingPrizeSelection||g.pendingReferenceChoice)return base;
    report.positions++;
    const me=input.observation.players.find(p=>p.id==='ai'),op=input.observation.players.find(p=>p.id==='you');
    const pool=usable.filter(o=>eq(o.context,[me.prizes,op.prizes,me.bench.length,op.bench.length]));
    for(const item of pool){
     const key=item.matchId+':'+item.facts.seq+':'+seed;if(seen.has(key)||!findHumanAction(input,item))continue;
     seen.add(key);report.attempted++;
     const result=compareHumanPosition(E,input,item);
     if(result.status!=='compared'){report.held[result.reason]=(report.held[result.reason]||0)+1;continue;}
     report.comparisons.push({seed,step,...result});
     if(!result.eligible)continue;
     const [h,b]=result.profiles,from=result.direction>0?b:h,to=result.direction>0?h:b;
     // Features, not printed identities. Two independent originating matches
     // and two distinct simulated positions are required; reverse votes veto.
     for(let axis=0;axis<8;axis++)for(let context=8;context<12;context++){
      if(from[axis]===to[axis]||from[context]!==to[context]||!from[0]||!to[0])continue;
      const rule={axis,from:from[axis],to:to[axis],context,when:from[context]};
      const k=JSON.stringify(rule),v=rules.get(k)||{rule,matches:new Set(),positions:new Set()};
      v.matches.add(item.matchId);v.positions.add(seed+':'+step);rules.set(k,v);
     }
    }
    return base;
   });
   if(!res.ok)throw Error('replay illegal dispatch');
  }
 }
 const ranked=[...rules.values()].filter(v=>v.matches.size>=2&&v.positions.size>=2&&!rules.has(JSON.stringify({...v.rule,from:v.rule.to,to:v.rule.from}))).sort((a,b)=>b.matches.size-a.matches.size);
 const candidate={schema:5,...compat,approved:false,rules:ranked.slice(0,16).map(v=>({...v.rule,weight:Math.min(48,v.matches.size)}))};
 if(validProModel(candidate,compat))report.candidate=candidate;
 return report;
}
