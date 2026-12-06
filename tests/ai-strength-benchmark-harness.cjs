'use strict';
async function runStrengthBenchmark({engine,decks,seeds,progress=()=>{},cancelled=()=>false,yieldNow=()=>Promise.resolve()}){
    if(decks.length!==4||seeds.length!==25||typeof engine.choosePreparationCandidate!=='function')throw Error('4デッキ・25乱数・改善AIが必要です');
    const pairs=[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]];
    const result={wins:0,losses:0,unfinished:0,attempted:0,first:{wins:0,losses:0,unfinished:0},second:{wins:0,losses:0,unfinished:0},changes:{},pairs:{},errors:[]};
    const check=()=>{if(cancelled())throw Error('AI_BENCHMARK_CANCELLED');};
    const rnd=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    for(let n=0;n<25;n++){
      const [a,b]=pairs[n%pairs.length],key=a+'-'+b,pair=[decks[a],decks[b]];
      const tally=result.pairs[key]||=( {wins:0,losses:0,unfinished:0} );
      for(const firstPlayer of ['you','ai'])for(const trial of ['you','ai']){
        check();let outcome='unfinished',changes={};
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
              const q={...input,legalActions},base=engine.chooseBaseline(q);
              if(actor!==trial)return base;
              const choice=engine.choosePreparationCandidate(q);
              if(!same(choice,base)){const k=choice?.type||'unknown';changes[k]=(changes[k]||0)+1;}
              return choice;
            });
            if(!dispatched.ok||dispatched.aiDiagnostic?.truncated)throw Error('対戦処理失敗・探索上限');
            await yieldNow();
          }
        }catch(e){
          if(e.message==='AI_BENCHMARK_CANCELLED')throw e;
          if(result.errors.length<10)result.errors.push(String(e.message));
        }
        check();result[outcome]++;tally[outcome]++;result[trial===firstPlayer?'first':'second'][outcome]++;
        if(outcome!=='unfinished')for(const [k,v] of Object.entries(changes))result.changes[k]=(result.changes[k]||0)+v;
        result.attempted++;progress(result);await yieldNow();
      }
    }
    return result;
  }
module.exports={runStrengthBenchmark};
