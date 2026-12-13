'use strict';

const fs=require('node:fs');
const z=require('node:zlib');
const assert=require('node:assert/strict');
const {makeEngine}=require('./work-public-race-match-20261213.cjs');
const {attackChoice,developmentChoice}=require('./work-attack-tempo-20261213.cjs');

const report=require('../../reports/v259-work-board-evaluation-20261213/regression.json');
const prefix='reports/v259-work-public-race-20261213/hundred-';
const key=JSON.stringify;
const games=new Map(), rows=[];
const engine=makeEngine(1,true,true);
for(const item of report.lossEvidence){
 if(!games.has(item.index)){
  games.set(item.index,JSON.parse(z.brotliDecompressSync(fs.readFileSync(prefix+item.index+'.json.br'))));
 }
 const row=games.get(item.index).log[item.step];
 const terminal=new Map();
 for(const action of row.legalActions){
  const value=engine.runtime.previewAITerminal(row.observation,row.actor,action);
  if(value)terminal.set(action,value);
 }
 if([...terminal.values()].some(value=>value.outcome==='win'))continue;
 const legalActions=row.legalActions.filter(action=>terminal.get(action)?.outcome!=='loss');
 const chosen=legalActions.find(action=>key(action)===key(item.variants.evaluation.action));
 if(!chosen)continue;
 const input={observation:row.observation,legalActions};
 const state=input.observation;
 if(state.attackUsed||state.phase!=='main'||!state.players.every(side=>side.active))continue;
 const before=key(input), attackDiagnostics={}, prepDiagnostics={};
 const exchange=attackChoice(input,chosen,engine.runtime,terminal,()=>false,attackDiagnostics);
 const preparation=developmentChoice(input,chosen,engine.runtime,()=>false,prepDiagnostics);
 assert.equal(key(input),before);
 for(const alternative of [exchange,preparation].filter(Boolean))assert(legalActions.includes(alternative.action));
 rows.push({game:item.index,step:item.step,incumbent:chosen,exchange,preparation,attackDiagnostics,prepDiagnostics});
}
const summary={scope:'Independent decision comparisons on archived positions. Alternatives were legal; this does not establish match win rate.',
 evaluated:rows.length,exchangeChanges:rows.filter(r=>r.exchange).length,
 preparationChanges:rows.filter(r=>r.preparation).length,rows};
fs.writeFileSync(process.argv[2],JSON.stringify(summary,null,2)+'\n');
const {rows:_,...stats}=summary;
console.log(key(stats));
