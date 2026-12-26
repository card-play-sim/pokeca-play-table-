'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
// git show a8d6198:ui/engine.bundle.js > /tmp/main.js
// node research/pro-search-paired.cjs /tmp/main.js 0 1 > results.jsonl
// Optional args: zero-based shard, shard count, total pairs. For baseline
// run with the checkout's bundle also set to main. Decks from PR #498.
// rows: variant (0 main, 1 checkout), final reason, selected depth,
// max onEvaluate depth, policy ms, menu+policy ms, fallback, action type.
// Same public gateway as the PWA. No Worker scheduling/serialization:
// Baseline gets 950ms, teacher rollouts get one window per turn within the same turn cap.
// Extra columns: route, changed vs public incumbent, opponent simulated,
// investment tag, repeated investment, comparison window, gain, margin, turn.
const seats=['ai','you'];
const shard=Number(process.argv[3]??0),count=Number(process.argv[4]??1);
assert(Number.isInteger(shard)&&Number.isInteger(count)&&shard>=0&&shard<count);
function engine(dir){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync(dir,'utf8'),ctx);
 return {e:ctx.window.Pokeca,math};
}
const current=engine('ui/engine.bundle.js'),policyVM=current,base=engine(process.argv[2]);
const engineAPI=current.e;

const records = engineAPI.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'mega', cards: [
  entry(byName('メガレックウザex'), 3), entry(byName('メガガルーラex'), 2), entry(byName('ラティアスex'), 2),
  entry(byName('ヒビキのホウオウex'), 2), entry(byName('キチキギスex'), 1),
  entry(energyId('炎'), 10), entry(energyId('雷'), 10), entry(energyId('超'), 8),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('エネルギーつけかえ'), 4), entry(byName('ふしぎなアメ'), 4),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
]};
function start(decks,seed,firstPlayer,startingBench={}){
 const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 current.math.random=rng;
 const e=current.e,b=e.createReferenceValidationMatch({decks},{rng,firstPlayer,startingBench,firstDeck:0});
 assert(b.ok);let game=b.game;
 const port=e.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.loadGame(game).ok);
 return {port,state:()=>game};
}
async function step(m,id,policy,fn){
 // Each contestant uses its own gateway, including search completion.
 const result=await policy.e.chooseAndDispatch(m.port,id,fn);
 assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors));
 return result.aiDiagnostic.decisionMs;
}

(async()=>{
 // Optional tournament snapshot from loadTournamentDecks(), plus policy mode.
 const decks=process.argv[6]?JSON.parse(fs.readFileSync(process.argv[6],'utf8')):[aiDeck,oppDeck];
 const standard=process.argv[7]==='standard';
 const limit=+(process.argv[5]||24);
 const rows=[];
 for(let i=shard;i<limit;i+=count)for(const seat of seats){
  const seed=730011+i*7919;
  const m=start(decks,seed,seats[i%2]);
  const prior=[undefined,undefined];
  for(const vm of [base,policyVM]){
   let x=seed^0x41bc67;
   vm.math.random=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
  }
  let turn,spent,lastComparison;
  for(let j=0;j<600&&m.state().status==='active';j++){
   const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   const n=Number(id===seat),policy=n?policyVM:base;

   if(turn!==g.turnNumber){turn=g.turnNumber;spent={};}
   await step(m,id,policy,q=>{
    const start=performance.now(),used=(spent[id]||0)+q.menuMs;
    const window=n&&!standard?policy.e.chooseTeacherProCandidate.windowFor(g,q.legalActions,used,q.menuMs,lastComparison):null;
    if(window?.compare)lastComparison=turn;
    const deadline=start+(window?.ms??Math.min(950,Math.max(0,10000-used)));
    let choice=q.legalActions.find(a=>a.type==='attack_turn')||q.legalActions.find(a=>a.type==='end_turn')||q.legalActions[0];
    let receipt={reason:'safe_legal_action',depth:0},evaluated=0,why=q.legalActions.length===1?'single':'deadline';
    if(standard){
      choice=policy.e.chooseTacticalCandidate({...q,priorStrategy:prior[n]});
      receipt={strategy:policy.e.getStrategicDecisionReceipt(choice),reason:'standard'};
      why='';
    }else if(q.legalActions.length>1&&performance.now()<deadline){
      policy.e.chooseTeacherProCandidate({...q,priorStrategy:prior[n]},{
        expired:()=>performance.now()>=deadline,
        onEvaluate:(a,v,s,d)=>{evaluated=Math.max(evaluated,d);},
        onProgress:(a,r)=>{if(performance.now()<deadline&&q.legalActions.includes(a)){choice=a;receipt=r;why='';}}
      });
    }
    let changed=false;
    if(window?.compare&&!why&&!['public_terminal_win','public_next_turn_loss_avoidance'].includes(receipt.reason)){
      const race=policy.e.chooseTeacherProCandidate.compareLines(g,{...q,priorStrategy:prior[n]},choice,()=>performance.now()>=deadline-100);
      if(race){changed=choice!==race.action;choice=race.action;receipt=race;}
    }
    const ms=performance.now()-start, destination=receipt.strategy?.plan?.primary?.destination;
    const memory=window?policy.e.chooseTeacherProCandidate.remember(q.observation,choice,receipt,prior[n]):null;
    prior[n]=memory?memory.intent:destination?{destination,route:receipt.route,...(standard&&receipt.strategy?.line?{line:receipt.strategy.line}:{})}:undefined;
    spent[id]=(spent[id]||0)+ms+q.menuMs;
    rows.push([n,receipt.reason,receipt.depth,evaluated,+ms.toFixed(3),+(ms+q.menuMs).toFixed(3),why,choice.type,receipt.route,changed,!!receipt.opponentPlayed,memory?.investment,memory?.reinvested,window?.compare,receipt.gain,receipt.margin,turn]);
    return choice;
   });
  }
  assert.equal(m.state().status,'finished');
  const w=m.state().winner;
  console.log(JSON.stringify({seed,seat,result:w==null?'D':w===seat?'W':'L',rows:rows.splice(0)}));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
