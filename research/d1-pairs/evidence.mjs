import fs from 'node:fs'
import assert from 'node:assert/strict'
import {evaluate} from '../shared-learning/adoption-gate.mjs'
import {hash} from './analyze.mjs'
import {validModel} from '../../ui/learning-policy-runtime.mjs'
export function identity(deck){
 const counts=new Map()
 for(const c of deck.cards){
  assert(c.name&&Number.isInteger(c.count)&&c.count>0)
  counts.set(c.name,(counts.get(c.name)||0)+c.count)
 }
 return hash(JSON.stringify([...counts].sort()))
}
export function collect(dir,meta,pairs,training,checks={}){
 const read=name=>JSON.parse(fs.readFileSync(dir+'/'+name+'.json'))
 const model=read('model')
 assert(validModel(model,meta)&&model.rules.length)
 const holdoutMatchups=pairs.map(pair=>{
  const decks=pair.map(identity).sort()
  return {pair:hash(JSON.stringify(decks)),decks}
 })
 const games=[],summary=[]
 for(const mode of ['standard','pro']){
  const times=[[],[]]
  let changes=0
  for(let i=0;i<24;i++)for(const seat of ['ai','you']){
   const row=read(mode+i+seat)
   assert(row.seed===110003+i*7919&&row.seat===seat&&row.mode===mode)
   assert(Number.isInteger(row.changes)&&row.changes>=0)
   changes+=row.changes
   for(const n of [0,1]){
    assert(row.times[n].length&&row.times[n].every(x=>Number.isFinite(x)&&x>=0))
    times[n].push(...row.times[n])
   }
   // A row is committed only after every gateway check and a finished game.
   games.push({mode,seed:row.seed,candidateSeat:seat,result:row.result,decisionMs:row.times[1],
    deckPairFingerprint:holdoutMatchups[i%pairs.length].pair,executionErrors:0,illegalActions:0,privacyViolations:0})
  }
  const p95=times.map(a=>a.sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1])
  summary.push({mode,changes,decisions:times.map(a=>a.length),baselineMs:p95[0],candidateMs:p95[1]})
 }
 const current={...meta,policyVersion:meta.basePolicy}
 const evidence={baseEngine:meta.engineVersion,basePolicy:meta.basePolicy,regulation:meta.regulation,
  candidatePolicy:hash(JSON.stringify(model)),verifiedByLocalHarness:checks.verified===true,
  correctnessPassed:checks.correct===true,regressionsPassed:checks.regression===true,
  trainingDeckFingerprints:training,holdoutDeckPairFingerprints:holdoutMatchups.map(m=>m.pair),holdoutMatchups,games}
 const decision=evaluate(evidence,current)
 if(summary.some(s=>!s.changes||s.candidateMs>s.baselineMs*1.1)){
  decision.adopt=false;decision.failures.push('no intervention or p95 regression above 10%')
 }
 return {summary,decision,evidence,current,model}
}
