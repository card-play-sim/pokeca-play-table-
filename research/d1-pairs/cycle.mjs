import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {decode,hash,sql,mine} from './analyze.mjs'
import {collect,identity} from './evidence.mjs'
import {meta} from './play.cjs'
import {registerApprovedProfile} from '../shared-learning/register-approved-profile.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const version=()=>hash(['cycle.mjs','play.cjs','shard.cjs','analyze.mjs','evidence.mjs',
 'test.mjs','../shared-learning/validate-summary.mjs','../shared-learning/adoption-gate.mjs','../../ui/learning-policy-runtime.mjs'].map(f=>fs.readFileSync(here+f,'utf8')).join('\n'))
function save(file,value){
 fs.writeFileSync(file+'.tmp',JSON.stringify(value),{mode:0o600})
 fs.renameSync(file+'.tmp',file)
}
function remote(cursor){
 assert(Number.isSafeInteger(cursor)&&cursor>=0)
 const out=execFileSync('wrangler',['d1','execute','pokeca-learning','--remote','--json',
  '--command',sql.replace('?',String(cursor))],{maxBuffer:8*1024*1024,timeout:60000})
 const [page]=JSON.parse(out)
 assert(page.success&&page.meta.rows_written===0&&page.meta.rows_read<=64)
 return page.results
}
export function ingest(state,read,now=new Date()){
 const day=now.toISOString().slice(0,10)
 if(state.day!==day){state.day=day;state.calls=0}
 if(state.calls>=8)return 'limit'
 state.calls++
 const rows=read(state.cursor)
 assert(Array.isArray(rows)&&rows.length<=32)
 const seen=new Set(state.records.map(r=>r.id))
 for(const {cursor,payload} of rows){
  assert(Number.isSafeInteger(cursor)&&cursor>state.cursor)
  const row=decode(payload,meta)
  if(row&&!seen.has(row.id)){state.records.push(row);seen.add(row.id)}
  else if(!row)state.excluded++
  state.cursor=cursor
 }
 state.records=state.records.slice(-1000)
 return rows.length
}
export function trainingIds(records,manifest){
 const entries=records.map(r=>manifest[r.id])
 if(!entries.length||entries.some(pair=>!Array.isArray(pair)||pair.length!==2||
  !pair.every(k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k))))return []
 return [...new Set(entries.flat())].sort()
}
function verify(){
 for(const test of ['tests/online-learning.test.mjs','tests/shared-learning-gate.test.cjs','tests/shared-learning-research.test.cjs',
 'tests/learning-client-integration.test.mjs','research/d1-pairs/test.mjs']){
  execFileSync(process.execPath,[test],{timeout:180000})
 }
 return {verified:true,correct:true,regression:true}
}
export function cycle(root,read,pairs,manifest={}){
 fs.mkdirSync(root,{recursive:true,mode:0o700})
 const lock=new DatabaseSync(path.join(root,'lock.sqlite'))
 try{
  lock.exec('BEGIN EXCLUSIVE')
  const file=path.join(root,'state.json'),stop=path.join(root,'stop')
  if(fs.existsSync(stop))return 'paused'
  const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{cursor:0,records:[],excluded:0,engine:meta.engineVersion}
  assert.equal(state.engine,meta.engineVersion,'use a separate state directory per engine')
  const config=hash(JSON.stringify([version(),pairs,manifest]))
  if(!state.pending){
   const before=state.cursor
   const count=ingest(state,cursor=>{save(file,state);return read(cursor)})
   state.pending=before!==state.cursor||state.config!==config;state.config=config
   save(file,state)
   if(!state.pending)return {count,cursor:state.cursor}
  }
  const {model,...stats}=mine(state.records,meta)
  // Only the most recent successful evaluation can be proposed to an admin.
  save(root+'/current.json',{eligible:false})
  save(root+'/analysis.json',stats)
  const finish=status=>{state.pending=false;save(file,state);return {status,stats,excluded:state.excluded}}
  if(!model.rules.length)return finish('insufficient evidence')
  const training=trainingIds(state.records,manifest)
  const key=hash(JSON.stringify([version(),model,pairs]))
  const dir=path.join(root,key)
  fs.mkdirSync(dir,{recursive:true})
  save(dir+'/model.json',model);save(dir+'/pairs.json',pairs)
  const priorFile=dir+'/decision.json'
  if(fs.existsSync(priorFile)){
   const cached=JSON.parse(fs.readFileSync(priorFile))
   if(cached.training===hash(JSON.stringify(training))){
    save(root+'/current.json',{key,eligible:cached.decision.adopt})
    return finish('cached')
   }
  }
  if(!pairs.length||pairs.length>24||pairs.flat().some(d=>training.includes(identity(d))))
   return finish('candidate saved, independent decks required')
  const checks=verify()
  execFileSync(process.execPath,[here+'shard.cjs',dir,'0','1'],{stdio:'inherit'})
  if(fs.existsSync(stop))return 'paused'
  const result=collect(dir,meta,pairs,training,checks)
  save(dir+'/evidence.json',result.evidence)
  if(result.decision.adopt)save(dir+'/eligible.json',{key,sha:hash(JSON.stringify(result.evidence))})
  save(dir+'/decision.json',{training:hash(JSON.stringify(training)),summary:result.summary,decision:result.decision})
  save(root+'/current.json',{key,eligible:result.decision.adopt})
  return finish(result.decision.adopt?'eligible, approval required':'rejected')
 }finally{lock.close()}
}
// Admin integration only. Never called by cycle or CLI. Recompute from trusted local files.
export async function approve(dir,db,authorization=false){
 assert(authorization===true)
 const read=f=>JSON.parse(fs.readFileSync(dir+'/'+f+'.json'))
 const {key,sha}=read('eligible'),pairs=read('pairs')
 assert(!read('../state').pending)
 const latest=read('../current')
 assert(latest.eligible&&latest.key===key&&!fs.existsSync(path.join(dir,'..','stop')))
 assert(key===hash(JSON.stringify([version(),read('model'),pairs])))
 const result=collect(dir,meta,pairs,read('evidence').trainingDeckFingerprints,verify())
 assert(result.decision.adopt&&hash(JSON.stringify(result.evidence))===sha)
 const prior=await db.prepare('SELECT policy_version FROM approved_learning_policy WHERE regulation=? AND engine_version=? AND approved=1').bind(meta.regulation,meta.engineVersion).first()
 assert(!prior,'existing learned policy requires a new baseline comparison')
 return registerApprovedProfile({...result,db,allowWrite:true})
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [, ,root,source,deckFile,manifestFile]=process.argv
 assert(root&&source)
 const read=source==='--remote'?remote:cursor=>{
  const db=new DatabaseSync(source,{readOnly:true})
  try{return db.prepare(sql).all(cursor)}finally{db.close()}
 }
 const pairs=deckFile?JSON.parse(fs.readFileSync(deckFile)):[requireDefaults()]
 const manifest=manifestFile?JSON.parse(fs.readFileSync(manifestFile)):{}
 do{
  const result=cycle(path.resolve(root),read,pairs,manifest)
  console.log(JSON.stringify(result))
  if(result==='paused'||process.env.LEARNING_WATCH!=='1')break
  await new Promise(resolve=>setTimeout(resolve,10800000))
 }while(true)
}
function requireDefaults(){return JSON.parse(fs.readFileSync(here+'../prebattle-input.json')).decks}
