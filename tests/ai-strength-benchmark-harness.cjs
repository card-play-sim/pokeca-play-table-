'use strict';
async function runStrengthBenchmark({engine,decks,seeds,pairOffset=0,candidate=engine.choosePreparationCandidate,control=engine.chooseBaseline,progress=()=>{},cancelled=()=>false,yieldNow=()=>Promise.resolve()}){
    if(decks.length!==4||!seeds.length||!Number.isSafeInteger(pairOffset)||pairOffset<0||typeof candidate!=='function'||typeof control!=='function')throw Error('4デッキ・比較用シード・改善AIが必要です');
    const pairs=[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]];
    const result={wins:0,losses:0,unfinished:0,attempted:0,first:{wins:0,losses:0,unfinished:0},second:{wins:0,losses:0,unfinished:0},changes:{},pairs:{},decks:{},errors:[],lossSamples:[],seedWins:[]};
    const check=()=>{if(cancelled())throw Error('AI_BENCHMARK_CANCELLED');};
    const rnd=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const decisionTimes=[],baselineTimes=[],candidateTimes=[];
    for(let n=0;n<seeds.length;n++){
      const winsBefore=result.wins;
      const [a,b]=pairs[(pairOffset+n)%pairs.length],key=a+'-'+b,pair=[decks[a],decks[b]];
      const tally=result.pairs[key]||=( {wins:0,losses:0,unfinished:0} );
      for(const firstPlayer of ['you','ai'])for(const trial of ['you','ai']){
        check();let outcome='unfinished',changes={},decisions=[];
        try{
          const built=engine.createReferenceValidationMatch({decks:pair},{rng:rnd(seeds[n]),firstPlayer,firstDeck:0});
          if(!built.ok)throw Error('開始失敗：'+built.stage);
          let game=built.game;
          const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
          if(!port.loadGame(game).ok)throw Error('盤面検証失敗');
          for(let step=0;step<=400;step++){
            check();const state=port.getSnapshot();
            if(state.status==='finished'){
              if(!['you','ai'].includes(state.winner))throw Error('勝者未確定');
              outcome=state.winner===trial?'wins':'losses';break;
            }
            if(step===400)throw Error('手数上限');
            const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
            const dispatched=await engine.chooseAndDispatch(port,actor,input=>{
              const legalActions=input.legalActions.filter(x=>x.type!=='draw');
              if(!legalActions.length)throw Error('合法手なし');
              const q={...input,legalActions},started=performance.now();
              const base=control(q);
              if(actor!==trial){
                baselineTimes.push(performance.now()-started);
                return base;
              }
              const candidateStarted=performance.now();
              const choice=candidate(q);
              candidateTimes.push(performance.now()-candidateStarted);
              if(!same(choice,base)){const k=choice?.type||'unknown';changes[k]=(changes[k]||0)+1;if(decisions.length<12)decisions.push({step,baseline:base?.type,candidate:k});}
              return choice;
            });
            if(!dispatched.ok||dispatched.aiDiagnostic?.truncated)throw Error('対戦処理失敗・探索上限');
            if(actor===trial&&Number.isFinite(dispatched.aiDiagnostic?.decisionMs))decisionTimes.push(dispatched.aiDiagnostic.decisionMs);
            await yieldNow();
          }
        }catch(e){
          if(e.message==='AI_BENCHMARK_CANCELLED')throw e;
          if(result.errors.length<10)result.errors.push({seed:seeds[n],pair:key,firstPlayer,trial,message:String(e.message)});
        }
        check();result[outcome]++;tally[outcome]++;result[trial===firstPlayer?'first':'second'][outcome]++;
        const deckTally=result.decks[trial==='you'?a:b]||={wins:0,losses:0,unfinished:0};
        deckTally[outcome]++;
        if(outcome==='losses'&&decisions.length&&result.lossSamples.length<20)result.lossSamples.push({seed:seeds[n],pair:key,firstPlayer,trial,decisions});
        if(outcome!=='unfinished')for(const [k,v] of Object.entries(changes))result.changes[k]=(result.changes[k]||0)+v;
        result.attempted++;progress(result);await yieldNow();
      }
      result.seedWins.push(result.wins-winsBefore);
    }
    const timing=times=>{
      times.sort((a,b)=>a-b);
      const percentile=p=>times[Math.ceil(times.length*p)-1]??null;
      return {decisions:times.length,meanMs:times.length?times.reduce((a,b)=>a+b,0)/times.length:null,p95Ms:percentile(.95),maxMs:percentile(1)};
    };
    result.timing=timing(decisionTimes);
    result.policyTiming={baseline:timing(baselineTimes),candidate:timing(candidateTimes)};
    return result;
  }
module.exports={runStrengthBenchmark};
