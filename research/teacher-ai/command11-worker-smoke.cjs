'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const vm = require('node:vm');
const {Worker} = require('node:worker_threads');
const {instrumentStrategy} = require('./command11-strategy.cjs');
const {recoveredTournamentDecks} = require('./command10-benchmark.cjs');

function sources() {
  const mobile = fs.readFileSync('ui/mobile.js','utf8');
  const worker = fs.readFileSync('ui/teacher-pro-worker.js','utf8');
  const start = mobile.indexOf('  let proConfig=');
  const end = mobile.indexOf('  let store=null',start);
  assert(start>=0 && end>start);
  assert(worker.split('   onProgress\n').length===2);
  const productionPolicy = mobile.slice(start,end);
  const evaluator = worker.slice(worker.indexOf('const evaluateTeacherBoard='),worker.indexOf('let loadedBuild;'));
  return {
    '/': ['text/html','<!doctype html><script src="/ui/engine.bundle.js"></script><script src="/harness.js"></script>'],
    '/ui/engine.bundle.js': ['text/javascript',instrumentStrategy(fs.readFileSync('ui/engine.bundle.js','utf8'))],
    '/ui/teacher-pro-worker.js': ['text/javascript',worker.replace('   onProgress\n','   onProgress, order:true, developmentMargin:6\n')],
    '/harness.js': ['text/javascript',`
      ${evaluator}
      window.PokecaMobileBuild='259';
      window.runStrategyMatch=async ({decks,seed,firstPlayer})=>{
        let game,port;
        ${productionPolicy}
        const rng=()=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
        const E=window.Pokeca;
        const created=E.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0});
        if(!created.ok)throw Error('Opening failed: '+created.stage);
        game=created.game;
        port=E.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
        if(!port.loadGame(game).ok)throw Error('Opening snapshot failed');
        proConfig={version:proVersion,turnNumber:null,thinkMs:0};
        proSession=port.getSessionId();
        let actions=0;
        try{
          while(game.status==='active'&&actions<600){
            const actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
            const result=await E.chooseAndDispatch(port,actor,q=>{
              const noDraw=q.legalActions.filter(a=>a.type!=='draw');
              const legalActions=noDraw.length?noDraw:q.legalActions;
              if(actor==='ai')return chooseProAction(q.observation,legalActions,proSession,q.menuMs);
              const deadline=performance.now()+Math.max(0,950-q.menuMs);
              return E.chooseTeacherProCandidate({...q,legalActions},{
                evaluate:(state,id)=>{try{return evaluateTeacherBoard(state,id).value;}catch{return 0;}},
                expired:()=>performance.now()>=deadline,onProgress:()=>{}
              });
            });
            if(!result.ok||result.aiDiagnostic?.truncated)throw Error(JSON.stringify(result.errors));
            actions++;
          }
          return {finished:game.status==='finished',winner:game.winner??null,actions,receipts:proReceipts};
        }finally{stopProWorker();}
      };
    `],
  };
}

async function runWithThreads(files,input) {
  const workerSource = files['/ui/teacher-pro-worker.js'][1];
  const engine = files['/ui/engine.bundle.js'][1];
  const entry = `
    const {parentPort,workerData}=require('node:worker_threads');
    const vm=require('node:vm');
    global.self=global;
    global.postMessage=value=>parentPort.postMessage(value);
    global.importScripts=()=>vm.runInThisContext(workerData.engine);
    vm.runInThisContext(workerData.workerSource);
    parentPort.on('message',data=>global.onmessage({data}));
  `;
  class WebWorker {
    constructor() {
      this.worker=new Worker(entry,{eval:true,workerData:{engine,workerSource}});
      this.worker.on('message',data=>this.onmessage?.({data}));
      this.worker.on('error',error=>this.onerror?.(error));
    }
    postMessage(value) {this.worker.postMessage(value);}
    terminate() {return this.worker.terminate();}
  }
  const window={};
  const context=vm.createContext({window,Worker:WebWorker,performance,setTimeout,clearTimeout});
  vm.runInContext(engine,context);
  vm.runInContext(files['/harness.js'][1],context);
  return window.runStrategyMatch(input);
}

async function main() {
  const args=process.argv.slice(2);
  const threads=args.includes('--threads');
  const [evidence,output] = args.filter(value=>value!=='--threads');
  const decks=[recoveredTournamentDecks(evidence,true)[1],recoveredTournamentDecks(evidence,false)[0]];
  const files=sources();
  const server=http.createServer((req,res)=>{
    const file=files[new URL(req.url,'http://127.0.0.1').pathname];
    if(!file){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',file[0]);
    res.end(file[1]);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    const pageErrors=[];
    const input={decks,seed:2162176339,firstPlayer:'you'};
    let report;
    if(threads)report=await runWithThreads(files,input);
    else{
      const {chromium}=require('playwright');
      browser=await chromium.launch({executablePath:process.env.CHROMIUM,
        headless:true,args:['--no-sandbox']});
      const page=await browser.newPage();
      page.on('pageerror',err=>pageErrors.push(err.message));
      await page.goto('http://127.0.0.1:'+server.address().port);
      report=await page.evaluate(data=>window.runStrategyMatch(data),input);
    }
    const result={environment:threads?'node-worker-threads':'chromium',decks:decks.map(d=>d.id),...report,pageErrors};
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
    assert(report.finished,'Battle did not finish');
    assert.equal(pageErrors.length,0);
    assert(report.receipts.length>0 && report.receipts.every(r=>r.thinkMs<=5000&&r.turnThinkMs<=10000));
    console.log(JSON.stringify({finished:report.finished,winner:report.winner,actions:report.actions,
      candidateDecisions:report.receipts.length,maxActionMs:Math.max(...report.receipts.map(x=>x.thinkMs)),
      maxTurnMs:Math.max(...report.receipts.map(x=>x.turnThinkMs))}));
  }finally{
    if(browser)await browser.close();
    server.close();
  }
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
