'use strict';
// Restore only the immutable compiler baseline after stage-card-auto-connect
// narrows the candidate intake. Never bypass the compiler's immutable guard.
const fs=require('node:fs'),cp=require('node:child_process'),assert=require('node:assert/strict');
const compiled='data/effect-extensions/compiled.json';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function index(records,label){
  assert(Array.isArray(records),label+':INVALID_RECORDS');
  const out=new Map();
  for(const row of records){
    const id=String(row.officialCardId);
    assert(/^[1-9][0-9]{0,7}$/.test(id),label+':INVALID_ID:'+id);
    assert(!out.has(id),label+':DUPLICATE:'+id);
    out.set(id,row);
  }
  return out;
}
function ids(values,label){
  assert(Array.isArray(values),label+':INVALID_LIST');
  const result=new Set(values.map(String));
  assert.equal(result.size,values.length,label+':DUPLICATE');
  for(const id of result)assert(/^[1-9][0-9]{0,7}$/.test(id),label+':INVALID_ID:'+id);
  return result;
}
const sorted=x=>[...x].sort();
function verify(base,pre,proof,intake,targets,baseCommit){
  assert.equal(proof.baseCommit,baseCommit,'BASE_RECEIPT_MISMATCH');
  assert.equal(proof.state,'PREPUBLICATION','INVALID_RECEIPT_STATE');
  assert.deepEqual(proof.publicBattleVerified,[],'UNEXPECTED_PUBLIC_RECEIPT');
  const old=index(base.records,'BASE'),now=index(pre.records,'PRESTAGE'),raw=index(intake.records,'INTAKE');
  const expected=ids(targets,'TARGETS'),qualified=ids(proof.qualified,'QUALIFIED');
  const blocked=ids(proof.blockers.map(x=>x.id),'BLOCKED');
  assert(expected.size>0&&qualified.size>0,'EMPTY_TARGET_OR_QUALIFIED');
  for(const [id,row] of old){assert.deepEqual(now.get(id),row,'BASE_RECORD_CHANGED:'+id);assert(raw.has(id),'BASE_INTAKE_MISSING:'+id);}
  assert.deepEqual(sorted([...now.keys()].filter(x=>!old.has(x))),sorted(expected),'UNEXPECTED_PRESTAGE_ADDITIONS');
  for(const id of qualified){assert(expected.has(id)&&!blocked.has(id),'INVALID_QUALIFIED:'+id);assert(raw.has(id),'QUALIFIED_INTAKE_MISSING:'+id);}
  for(const id of blocked){assert(expected.has(id)&&!qualified.has(id),'INVALID_BLOCKER:'+id);assert(!raw.has(id),'BLOCKED_INTAKE_REMAINS:'+id);}
  assert.deepEqual(sorted(new Set([...qualified,...blocked])),sorted(expected),'INCOMPLETE_GATE_COVERAGE');
  return sorted(qualified);
}
function run(){
  const baseCommit=process.env.POKECA_INTAKE_RELEASE_BASE;
  assert(/^[a-f0-9]{40}$/.test(baseCommit||''),'INVALID_BASE_COMMIT');
  const targets=(process.env.POKECA_INTAKE_EXACT_TARGETS||'').split(',');
  const bytes=cp.execFileSync('git',['show',baseCommit+':'+compiled],{maxBuffer:32*1024*1024});
  const qualified=verify(JSON.parse(bytes.toString('utf8')),read(compiled),read('work/card-auto-connect/candidate.json'),read('data/effect-extensions/intake.json'),targets,baseCommit);
  const temp=compiled+'.baseline-'+process.pid;
  fs.writeFileSync(temp,bytes,{flag:'wx'});
  fs.renameSync(temp,compiled);
  assert(fs.readFileSync(compiled).equals(bytes),'BASELINE_BYTE_MISMATCH');
  console.log('RESTORED_IMMUTABLE_BASELINE; QUALIFIED='+qualified.join(','));
}
if(require.main===module)run();
module.exports={verify};
