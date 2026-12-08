'use strict';
async function runStrengthBenchmark({engine,decks,seeds,pairOffset=0,candidate=engine.choosePreparationCandidate,control=engine.chooseBaseline,alternateDecks,progress=()=>{},onGame=()=>{},onStep=()=>{},cancelled=()=>false,yieldNow=()=>Promise.resolve()}){
    if(decks.length!==4||!seeds.length||!Number.isSafeInteger(pairOffset)||pairOffset<0||typeof candidate!=='function'||typeof control!=='function'||alternateDecks&&alternateDecks.length!==4)throw Error('4デッキ・比較用シード・改善AIが必要です');
    const pairs=[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]];
    const result={wins:0,losses:0,unfinished:0,attempted:0,first:{wins:0,losses:0,unfinished:0},second:{wins:0,losses:0,unfinished:0},changes:{},pairs:{},decks:{},errors:[],lossSamples:[],seedWins:[]};
    const check=()=>{if(cancelled())throw Error('AI_BENCHMARK_CANCELLED');};
    const rnd=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const decisionTimes=[],baselineTimes=[],candidateTimes=[];
    for(let n=0;n<seeds.length;n++){
      const winsBefore=result.wins;
      const seedIndex=pairOffset+n;
      const [a,b]=pairs[seedIndex%pairs.length];
      const alternate=alternateDecks&&seedIndex%5===4;
      const cards=alternate?alternateDecks:decks;
      const key=(alternate?'diverse-':'')+a+'-'+b,pair=[cards[a],cards[b]];
      const tally=result.pairs[key]||=( {wins:0,losses:0,unfinished:0} );
      for(const firstPlayer of ['you','ai'])for(const trial of ['you','ai']){
        check();let outcome='unfinished',changes={},decisions=[],lastStep=-1,lastTurn=-1,lastAction=null,lastAbility=null,tail=[],gameError=null;const startedAt=performance.now();
        try{
          const built=engine.createReferenceValidationMatch({decks:pair},{rng:rnd(seeds[n]),firstPlayer,firstDeck:0});
          if(!built.ok)throw Error('開始失敗：'+built.stage);
          let game=built.game;
          const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
          if(!port.loadGame(game).ok)throw Error('盤面検証失敗');
          for(let step=0;step<=400;step++){
            check();const state=port.getSnapshot();lastStep=step;lastTurn=state.turnNumber;
            if(state.status==='finished'){
              if(!['you','ai'].includes(state.winner))throw Error('勝者未確定');
              outcome=state.winner===trial?'wins':'losses';break;
            }
            if(step===400)throw Error('手数上限');
            const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
            lastAction=null;lastAbility=null;
            const dispatched=await engine.chooseAndDispatch(port,actor,input=>{
              const legalActions=input.legalActions.filter(x=>x.type!=='draw');
              if(!legalActions.length)throw Error('合法手なし');
              const q={...input,legalActions},started=performance.now();
              const base=control(q);
              if(actor!==trial){
                baselineTimes.push(performance.now()-started);
                lastAction=base?.type||'unknown';if(base?.type==='use_ability')lastAbility={id:base.abilityId,source:q.observation.players.find(p=>p.id===actor)?.bench?.find(c=>c.id===base.sourceInstanceId)?.name||q.observation.players.find(p=>p.id===actor)?.active?.name};return base;
              }
              const candidateStarted=performance.now();
              const choice=candidate(q);
              candidateTimes.push(performance.now()-candidateStarted);
              if(!same(choice,base)){const k=choice?.type||'unknown';changes[k]=(changes[k]||0)+1;if(decisions.length<24){
                const own=q.observation.players?.find(p=>p.id===actor),other=q.observation.players?.find(p=>p.id!==actor);
                decisions.push({step,turn:q.observation.turnNumber,baseline:base?.type,candidate:k,
                  active:own?.active?.name,bench:own?.bench.length,opponent:other?.active?.name,
                  prizes:[own?.prizes,other?.prizes]});
              }}
              lastAction=choice?.type||'unknown';if(choice?.type==='use_ability')lastAbility={id:choice.abilityId,source:[q.observation.players.find(p=>p.id===actor)?.active,...(q.observation.players.find(p=>p.id===actor)?.bench||[])].find(c=>c?.id===choice.sourceInstanceId)?.name};return choice;
            });
            tail.push({step,turn:lastTurn,actor,action:lastAction,ability:lastAbility,pending:state.pendingReferenceChoice?.kind||null,field:state.players?.map(p=>({id:p.id,active:p.active?.name||p.active?.card?.name||null,benchCount:p.bench?.length,activeDamage:p.active?.damage,activeEnergyCount:p.active?.energyCards?.length,prizes:p.prizes,deckCount:p.deckCount??p.deck?.length,handCount:p.handCount??p.hand?.length}))});if(tail.length>16)tail.shift();
            if((step+1)%10===0)onStep({seed:seeds[n],pair:key,firstPlayer,trial,step:step+1,turn:lastTurn,tail:tail.slice(-4)});
            if(!dispatched.ok||dispatched.aiDiagnostic?.truncated)throw Error('対戦処理失敗・探索上限');
            if(actor===trial&&Number.isFinite(dispatched.aiDiagnostic?.decisionMs))decisionTimes.push(dispatched.aiDiagnostic.decisionMs);
            await yieldNow();
          }
        }catch(e){
          if(e.message==='AI_BENCHMARK_CANCELLED')throw e;
          gameError={seed:seeds[n],pair:key,firstPlayer,trial,message:String(e.message),step:lastStep,turn:lastTurn,tail};
          if(result.errors.length<10)result.errors.push(gameError);
        }
        check();result[outcome]++;tally[outcome]++;result[trial===firstPlayer?'first':'second'][outcome]++;
        const deckTally=result.decks[(alternate?'diverse-':'')+(trial==='you'?a:b)]||={wins:0,losses:0,unfinished:0};
        deckTally[outcome]++;
        if(outcome==='losses'&&decisions.length&&result.lossSamples.length<20)result.lossSamples.push({seed:seeds[n],pair:key,firstPlayer,trial,decisions});
        if(outcome!=='unfinished')for(const [k,v] of Object.entries(changes))result.changes[k]=(result.changes[k]||0)+v;
        result.attempted++;progress(result);onGame({seed:seeds[n],pair:key,firstPlayer,trial,outcome,steps:lastStep,turn:lastTurn,elapsedMs:Math.round(performance.now()-startedAt),changes,errors:gameError?[gameError]:[]});await yieldNow();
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
