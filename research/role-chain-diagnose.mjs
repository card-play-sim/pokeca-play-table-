import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auditChangedActions} from './shared-learning/pro-action-quality.mjs';
import {replayPolicyOptions} from '../ui/human-exact-review.mjs';
import board from './teacher-ai/teacher-board-value.cjs';
const read=p=>fs.readFileSync(p,'utf8');
function load(bundle,worker){
 const src=read(bundle).replace('window.Pokeca={',"window.strategy=req('pokeca_ai_strategy');window.Pokeca={");
 const w=Function('window',src+';return window;')({});
 return {E:w.Pokeca,strategy:w.strategy,privateChoice:Function('self',read(worker)+';return proPrivateChoice;')({})};
}
const old=load('/tmp/base-engine.js','/tmp/base-worker.js'),next=load('ui/engine.bundle.js','ui/teacher-pro-worker.js');
const all=[JSON.parse(read('research/prebattle-input.json')).decks,JSON.parse(read('tests/fixtures/pro-private-tournament-decks.json'))];
const fp=d=>createHash('sha256').update(JSON.stringify(d.cards.map(c=>[c.referenceOfficialCardId,c.count]).sort())).digest('hex');
assert.equal(new Set(all.flat().map(fp)).size,4);
assert(all.flat().every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
const [mode,pair,shard]=process.argv.slice(2);assert(['standard','pro'].includes(mode));
const decks=all[+pair],E=next.E,evaluate=(g,id)=>{try{return board.evaluateTeacherBoard(g,id).value;}catch{return 0;}};
function opening(g,seat,firstPlayer){
 for(const p of g.players){
  const policy=p.id===seat?next:old;
  const draws=new Set(g.history.filter(h=>h.type==='draw'&&h.details?.playerId===p.id).flatMap(h=>h.details.cardIds||[]));
  const seven=[p.active,...p.hand.filter(c=>!draws.has(c.id))],drawn=p.hand.filter(c=>draws.has(c.id));
  const allowed=c=>c.kind==='pokemon'&&(c.basic||c.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_OPENING_ACTIVE_EXCEPTION'));
  const choice=policy.strategy.chooseOpeningPlacement(seven,p.strategyDeckProfile,firstPlayer===p.id,allowed);
  const active=seven.find(c=>c.id===choice?.activeId),bench=(choice?.benchIds||[]).map(id=>seven.find(c=>c.id===id));
  assert(active&&allowed(active)&&bench.every(c=>c?.basic)&&bench.length<=5);
  const ids=new Set([active.id,...bench.map(c=>c.id)]);assert.equal(ids.size,bench.length+1);
  const field=c=>({...c,cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[]});
  p.active=field(active);p.bench=bench.map(field);p.hand=[...seven.filter(c=>!ids.has(c.id)),...drawn];
 }
}
async function select(policy,q,root,actor,prior,seq,budget){
 const t=performance.now(),menu=q.legalActions;
 let action=menu.find(a=>a.type==='attack_turn')||menu.find(a=>a.type==='end_turn')||menu[0],receipt={},latest=action;
 if(mode==='standard'){action=policy.E.chooseTacticalCandidate(q);receipt.strategy=policy.E.getStrategicDecisionReceipt(action);}
 else if(menu.length>1&&budget>0){
  const a=policy.E.chooseTeacherProCandidate(q,{expired:()=>performance.now()-t>=budget-Math.min(500,budget*.55),evaluate,onProgress:(a,d)=>{if(performance.now()-t<budget&&menu.includes(a)){latest=a;receipt=d;}}});
  action=menu.includes(a)?a:latest;
  if(!['public_terminal_win','public_next_turn_loss_avoidance','free_acceleration_before_closing'].includes(receipt.reason)){
   const alt=await policy.privateChoice(root,menu,action,t+budget,seq,policy.E,actor);
   if(alt){action=alt.action;receipt=alt;}
  }
 }
 const ms=performance.now()-t,timedOut=mode==='pro'&&menu.length>1&&(budget<=0||ms>=budget);
 if(timedOut)action=latest;
 assert(menu.includes(action),'illegal candidate');
 return {action,receipt,ms,timedOut};
}
async function describeBranch(root,id,chosen,seed){
 const mapped=await replayPolicyOptions(E,root,id);
 const idx=mapped.legalActions.findIndex(a=>JSON.stringify(a)===JSON.stringify(chosen));
 const raw=mapped.representatives[idx];if(!raw)return {error:'unmapped'};
 let g=JSON.parse(JSON.stringify(root));g.referenceRngState=seed;
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
 if(!port.loadGame(g).ok||!port.dispatch(id,raw).ok)return {error:'dispatch'};
 const info=()=>({turn:g.turnNumber,status:g.status,winner:g.winner,players:g.players.map(p=>({id:p.id,active:p.active?.name,prizes:p.prizes,energy:p.active?.energyCards?.map(e=>e.energyType),hp:p.active?.hp-(p.active?.damage||0),bench:p.bench.map(c=>[c.name,c.hp-(c.damage||0),c.energyCards?.map(e=>e.energyType)])}))});
 let trace=[{first:chosen,...info()}];
 for(let step=1;g.status==='active'&&step<36&&g.turnNumber<root.turnNumber+3;step++){
  const who=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  let action,label;
  const r=await E.chooseAndDispatch(port,who,q=>{
   action=E.chooseStrategicCandidate(q,false);
   const own=q.observation.players.find(p=>p.id===who);
   label=action.cardId?own.hand.find(c=>c.id===action.cardId)?.name:action.type==='attach_energy'?own.hand[action.cardIndex]?.name:action.type==='attack_turn'?own.active?.attacks?.[action.attackIndex]?.name:undefined;
   return action;
  });
  trace.push({who,action,label,...info()});
  if(!r.ok||r.aiDiagnostic?.truncated)return {error:'continuation',trace};
 }
 return {trace};
}
async function gameOne(seed,seat){
 let n=seed;const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
 const firstPlayer=seed%2?'ai':'you';
 let b=E.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0,startingBench:{ai:[],you:[]}});
 assert(b.ok);let game=b.game;game.manualPrizeSelection=false;
 // Both contestants receive the same original opening cards and own registered deck.
 opening(game,seat,firstPlayer);
 const port=E.createUIPort({getGame:()=>game,setGame:g=>game=g});assert(port.loadGame(game).ok);
 const ms=[[],[]],timeouts=[0,0],plans=new Map(),spent=new Map(),captures=[];let steps=0,compared=0,changed=0;
 while(game.status==='active'){
  assert(++steps<=600,'game not finished');
  const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const trial=actor===seat,policy=trial?next:old,index=+trial,key=game.turnNumber+actor;
  const r=await policy.E.chooseAndDispatch(port,actor,async input=>{
   const o=input.observation;
   assert(!Object.hasOwn(o,'referenceRngState')&&o.players.every(p=>!p.deck?.length&&!p.prizeCards?.length&&(p.id===actor||(!p.hand?.length&&!p.strategyDeckProfile))));
   const safeStart=performance.now(),safe=policy.E.publicTerminalSafety(o,actor,input.legalActions,{expired:()=>performance.now()-safeStart>=120});
   const q={observation:o,legalActions:safe.actions,priorStrategy:plans.get(actor)};
   const prior=spent.get(key)||0,budget=Math.min(950,Math.max(0,10000-prior-input.menuMs));
   // Standard never receives a private root in its policy function.
   const root=mode==='pro'?port.getSnapshot():null;if(root)delete root.referenceRngState;
   const res=safe.win?{action:safe.win,receipt:{reason:'public_terminal_win'},ms:0,timedOut:false}:await select(policy,q,root,actor,prior,steps,budget);
   ms[index].push(res.ms+input.menuMs);timeouts[index]+=+res.timedOut;spent.set(key,prior+res.ms+input.menuMs);
   const dest=res.receipt.strategy?.plan?.primary?.destination;if(dest)plans.set(actor,{destination:dest});else plans.delete(actor);
   if(trial&&process.env.ROLE_TURN==String(game.turnNumber)&&q.legalActions.some(a=>a.type==='attach_energy')){
    const alt=await select(old,q,root,actor,prior,steps,budget);
    const own=o.players.find(p=>p.id===actor),enemy=o.players.find(p=>p.id!==actor);
    const mon=c=>({id:c.id,name:c.name,hp:c.hp,damage:c.damage,energy:c.energyCards?.map(e=>e.energyType||e.name),attacks:c.attacks?.map(x=>[x.name,x.cost,x.damage])});
    const describe=(r)=>({action:r.action,card:own.hand[r.action.cardIndex]?.name,target:r.action.type==='attach_energy'?(r.action.target==='active'?own.active?.name:own.bench[r.action.target]?.name):undefined,reason:r.receipt.reason,plan:r.receipt.strategy?.plan,receipt:r.receipt.strategy});
    if(alt.action.type==='attach_energy'&&res.action.type==='attach_energy'&&JSON.stringify(alt.action)!==JSON.stringify(res.action)){
     const snapshot=port.getSnapshot();delete snapshot.referenceRngState;
     for(const seed of [173,941])console.log('ATTACH_PATH '+JSON.stringify({seed,old:await describeBranch(snapshot,actor,alt.action,seed),next:await describeBranch(snapshot,actor,res.action,seed)}));
    }
    if(res.action.type==='attach_energy'||alt.action.type==='attach_energy')console.log('ATTACH_DIAG '+JSON.stringify({seed,seat,turn:game.turnNumber,steps,prior:q.priorStrategy,old:describe(alt),next:describe(res),hand:own.hand.map(c=>({id:c.id,name:c.name,type:c.energyType})),own:{active:mon(own.active),bench:own.bench.map(mon),prizes:own.prizes},enemy:{active:mon(enemy.active),bench:enemy.bench.map(mon),prizes:enemy.prizes},legal:q.legalActions.filter(a=>a.type==='attach_energy')}));
   }
   // Compare a bounded sample of actual changed decisions. The comparison
   // budget is outside play timing, and unpublished/noncandidate actions
   // are never counted as proof of improvement.
   if(trial&&!res.timedOut&&q.legalActions.length>1&&captures.length<2&&['attach_energy','play_item','play_supporter','retreat','bench_basic','attack_turn','evolve'].includes(res.action.type)){
    const alt=await select(old,q,root,actor,prior,steps,budget);
    compared++;
    if(!alt.timedOut&&JSON.stringify(alt.action)!==JSON.stringify(res.action)){
     changed++;const snapshot=port.getSnapshot();delete snapshot.referenceRngState;
     captures.push({root:snapshot,actor,seq:steps,before:alt.action,after:res.action,rules:['role-chain']});
    }
   }
   return res.action;
  });
  assert(r.ok&&!r.aiDiagnostic?.truncated,JSON.stringify(r.errors));
 }
 const quality=await auditChangedActions(E,captures,changed);
 return {seed,seat,mode,pair:+pair,result:game.winner==null?'D':game.winner===seat?'W':'L',steps,ms,timeouts,compared,changed,quality,illegal:0};
}
console.log(JSON.stringify(await gameOne(+process.env.ROLE_SEED,process.env.ROLE_SEAT)));
