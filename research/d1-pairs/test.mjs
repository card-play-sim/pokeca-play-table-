import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {decode,mine,hash,sql} from './analyze.mjs'
import {cycle,ingest,trainingIds,approve} from './cycle.mjs'
import {meta} from './play.cjs'
import {validModel} from '../../ui/learning-policy-runtime.mjs'
import {collect,identity} from './evidence.mjs'
import {createRequire} from 'node:module'
const {decks}=createRequire(import.meta.url)('../prebattle-input.json')
const root=fs.mkdtempSync(os.tmpdir()+'/learning-')
const db=new DatabaseSync(':memory:')
db.exec(fs.readFileSync('worker/learning-schema.sql','utf8'))
const mon=[12,0,80],before=[[6,mon,mon],[6,mon]],after=[[6,mon,[...mon,11]],[6,mon]]
const move={seq:1,actor:'guest',turn:2,chosenType:'attach_energy',selection:[11,[1,1]],before:[...before].reverse(),after:[...after].reverse()}
const human={schema:3,source:'human_online',consent:true,completed:true,matchId:hash('human'),regulation:meta.regulation,
 engineVersion:hash('online'),aiVersion:hash('human-online-v1'),ending:'loss',winner:'guest',totalActions:2,
 decisions:[move,{...move,seq:2,chosenType:'attack',selection:[12,null],before:move.after}]}
const from={role:'other',position:'active',energyCount:0},to={role:'primary',position:'bench',energyCount:0}
const ai={schema:2,consent:true,completed:true,matchId:hash('ai'),regulation:meta.regulation,engineVersion:meta.engineVersion,
 aiVersion:hash('standard:'+meta.engineVersion),ending:'loss',decisions:[{phase:'setup',turn:2,ownPrizes:6,opponentPrizes:6,
 ownBench:1,opponentBench:0,legalTypes:['attach_energy','end_turn'],chosenType:'attach_energy',nextOwnPrizes:6,nextOpponentPrizes:6,
 resultWindow:'immediate',reasonCode:'develop_attack',attachment:{chosen:from,alternatives:[to]}}]}
const parse=o=>decode(JSON.stringify(o),meta)
try{
 const step=parse(human).steps[0]
 assert.equal(step.reason,null);assert.equal(step.ending,'win')
 assert.equal(step.inference,'possible_attack_setup');assert.equal(step.legal,null)
 assert.equal(parse({...human,totalActions:3,decisions:[move,{...human.decisions[1],seq:3}]}).steps[0].inference,'unknown')
 for(const bad of [{...human,source:'standard'},{...ai,hand:[]},{...ai,aiVersion:hash('pro')},{...human,ending:'concession'},
  {...ai,consent:false},{...ai,completed:false},{...ai,engineVersion:hash('other')},{...human,decisions:[{...move,deck:[]}]}])assert.equal(parse(bad),undefined)
 const insert=db.prepare('INSERT INTO learning_matches VALUES(?,?,?,?,?,?,?,?,?)')
 for(const record of [human,ai])for(let i=0;i<3;i++){
  const matchId=hash(record.matchId+i),raw=JSON.stringify({...record,matchId})
  insert.run('local',matchId,hash(raw),record.regulation,record.engineVersion,record.aiVersion,raw,Buffer.byteLength(raw),'test')
 }
 const read=c=>db.prepare(sql).all(c),state={cursor:0,records:[],excluded:0}
 const usage=()=>db.prepare('SELECT bytes FROM learning_usage').get().bytes
 const initial=usage()
 assert.equal(ingest(state,read),6)
 const result=mine([...state.records,...state.records],meta)
 assert.deepEqual([result.standard,result.humans,result.compared,result.paths],[3,3,1,3])
 assert(validModel(result.model,meta));assert.equal(result.model.rules.length,1)
 assert.equal(mine(state.records.slice(1),meta).model.rules.length,0)
 assert.equal(mine(state.records.map(r=>({...r,steps:r.steps.map(d=>({...d,ending:'draw'}))})),meta).model.rules.length,0)
 for(let i=0;i<7;i++)assert.equal(ingest(state,read),0)
 assert.equal(ingest(state,()=>assert.fail()),'limit')
 assert.equal(usage(),initial);assert.equal(trainingIds(state.records,{}).length,0)
 fs.writeFileSync(root+'/stop','')
 assert.equal(cycle(root,()=>assert.fail(),[]),'paused')
 fs.unlinkSync(root+'/stop')
 assert.match(cycle(root,read,[]).status,/independent/)
 assert.equal(cycle(root,read,[]).count,0)
 await assert.rejects(approve(root,db,false))
 assert.equal(db.prepare('SELECT COUNT(*) n FROM approved_learning_policy').get().n,0)
 fs.writeFileSync(root+'/model.json',JSON.stringify(result.model))
 for(const mode of ['standard','pro'])for(let i=0;i<24;i++)for(const seat of ['ai','you']){
  fs.writeFileSync(root+'/'+mode+i+seat+'.json',JSON.stringify({mode,seat,seed:110003+i*7919,changes:1,result:'W',times:[[1],[1]]}))
 }
 const checks={verified:true,correct:true,regression:true}
 assert(!collect(root,meta,[decks],[],checks).decision.adopt)
 const pairs=[decks,[decks[0],decks[0]]]
 assert(!collect(root,meta,pairs,[identity(decks[1])],checks).decision.adopt)
 assert(collect(root,meta,pairs,[hash('independent')],checks).decision.adopt)
 for(let i=0;i<24;i++)for(const seat of ['ai','you']){
  const f=root+'/pro'+i+seat+'.json',row=JSON.parse(fs.readFileSync(f))
  fs.writeFileSync(f,JSON.stringify({...row,result:'L'}))
 }
 assert(!collect(root,meta,pairs,[hash('independent')],checks).decision.adopt)
 const missing=root+'/standard0ai.json'
 const row=JSON.parse(fs.readFileSync(missing))
 fs.writeFileSync(missing,JSON.stringify({...row,seat:'you'}))
 assert.throws(()=>collect(root,meta,pairs,[],checks))
 fs.unlinkSync(missing)
 assert.throws(()=>collect(root,meta,pairs,[],checks))
 const versions=state.records.map((r,i)=>i===0?{...r,version:hash('unknown')}:r)
 assert.equal(mine(versions,meta).model.rules.length,0)
 assert.equal(mine(state.records.map(r=>({...r,steps:r.steps.map(d=>({...d,options:[]}))})),meta).model.rules.length,0)
 assert.equal(parse({...ai,decisions:[ai.decisions[0],{...ai.decisions[0],chosenType:'attack_turn',legalTypes:['attack_turn'],attachment:null}]}).steps[0].route[0],'attack_turn')
 const failed={cursor:0,records:[],excluded:0}
 assert.throws(()=>ingest(failed,()=>{throw Error('offline')}))
 assert.equal(failed.calls,1);assert.equal(failed.cursor,0)
 console.log('PASS schema 2/3, seat, privacy, gaps, support, dedup, budget, pause/resume, holdout, regression, no write')
}finally{db.close();fs.rmSync(root,{recursive:true,force:true})}
