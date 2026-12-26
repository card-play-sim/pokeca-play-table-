'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
// git show a8d6198:ui/engine.bundle.js > /tmp/main.js
// node research/pro-search-paired.cjs /tmp/main.js 0 1 > results.jsonl
// Optional args: zero-based shard, shard count, total pairs. For baseline
// run with the checkout's bundle also set to main. Decks from PR #498.
// rows: variant (0 main, 1 checkout), final reason, selected depth,
// max onEvaluate depth, policy ms, menu+policy ms, fallback, action type.
// Same public gateway as the PWA. No Worker scheduling/serialization:
// synchronous JS can finish after 950ms but late results are discarded.
const seats=['ai','you'];
const shard=Number(process.argv[3]??0),count=Number(process.argv[4]??1);
assert(Number.isInteger(shard)&&Number.isInteger(count)&&shard>=0&&shard<count);
function engine(dir){
 const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout};
 vm.runInNewContext(fs.readFileSync(dir,'utf8'),ctx);
 return {e:ctx.window.Pokeca,math};
}
const current=engine('ui/engine.bundle.js'),policyVM=current,base=engine(process.argv[2]);
const privateMode=process.env.PRO_FULL_COMPARE==='1';
function privatePolicy(file){
 const source=fs.readFileSync(file,'utf8');
 return Function('self',source+';return typeof proPrivateReview==="function"?proPrivateReview:proPrivateChoice;')({});
}
const privatePolicies=privateMode?[privatePolicy(process.env.PRO_BASE_WORKER),privatePolicy('ui/teacher-pro-worker.js')]:[];
async function decide(policy,index,q,root,id,prior,budget,seed){
 const start=performance.now(),deadline=start+budget;
 let choice=q.legalActions.find(a=>a.type==='attack_turn')||q.legalActions.find(a=>a.type==='end_turn')||q.legalActions[0];
 let receipt={reason:'safe_legal_action',depth:0},evaluated=0,why=q.legalActions.length===1?'single':'deadline';
 if(q.legalActions.length>1&&performance.now()<deadline){
  const returned=policy.e.chooseTeacherProCandidate({...q,priorStrategy:prior},{
   expired:()=>performance.now()>=deadline-(privateMode?Math.min(500,budget*.55):0),
   onEvaluate:(a,v,s,d)=>{evaluated=Math.max(evaluated,d);},
   onProgress:(a,r)=>{if(performance.now()<deadline&&q.legalActions.includes(a)){choice=a;receipt=r;why='';}}
  });
  if(privateMode&&!['public_terminal_win','public_next_turn_loss_avoidance'].includes(receipt.reason)&&performance.now()<deadline){
   const incumbent=q.legalActions.includes(returned)?returned:choice;
   const review=await privatePolicies[index](root,q.legalActions,incumbent,deadline,seed,policy.e,id);
   if(review&&q.legalActions.includes(review.action)&&performance.now()<deadline){
    const {action,...details}=review;choice=action;receipt={...(action===incumbent?receipt:{search:receipt.search}),...details,reason:details.reason||receipt.reason};
   }
  }
 }
 return {choice,receipt,evaluated,why,ms:performance.now()-start};
}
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
  let turn,spent;
  for(let j=0;j<600&&m.state().status==='active';j++){
   const g=m.state(),id=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
   const n=Number(id===seat),policy=n?policyVM:base;

   if(turn!==g.turnNumber){turn=g.turnNumber;spent={};}
   await step(m,id,policy,async q=>{
    const start=performance.now(),budget=Math.min(950,Math.max(0,10000-(spent[id]||0)-q.menuMs)),deadline=start+budget;
    if(privateMode&&!standard){
      const root=m.port.getSnapshot();delete root.referenceRngState;
      const result=await decide(policy,n,q,root,id,prior[n],budget,j+1);
      const {choice,receipt,evaluated,why,ms}=result;
      const destination=receipt.strategy?.plan?.primary?.destination;
      const oldPrior=prior[n];
      prior[n]=destination?{destination}:undefined;
      spent[id]=(spent[id]||0)+ms+q.menuMs;
      // Shadow evaluation on the same board (excluded from decision latency).
      const shadow=n&&q.legalActions.length>1?await decide(base,0,q,root,id,oldPrior,budget,j+1):null;
      rows.push([n,receipt.reason,receipt.depth||0,Math.max(evaluated,receipt.search?.maxDepth||0),+ms.toFixed(3),+(ms+q.menuMs).toFixed(3),why,choice.type,receipt.search||null,!!receipt.privateEvaluated,!!receipt.privateChanged,shadow?JSON.stringify(choice)!==JSON.stringify(shadow.choice):null]);
      return choice;
    }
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
    const ms=performance.now()-start, destination=receipt.strategy?.plan?.primary?.destination;
    prior[n]=destination?{destination,...(standard&&receipt.strategy?.line?{line:receipt.strategy.line}:{})}:undefined;
    spent[id]=(spent[id]||0)+ms+q.menuMs;
    rows.push([n,receipt.reason,receipt.depth,evaluated,+ms.toFixed(3),+(ms+q.menuMs).toFixed(3),why,choice.type]);
    return choice;
   });
  }
  assert.equal(m.state().status,'finished');
  const w=m.state().winner;
  console.log(JSON.stringify({seed,seat,result:w==null?'D':w===seat?'W':'L',rows:rows.splice(0)}));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
