'use strict';
// Read the immutable shard reports produced by the full tree qualification.
// Never modifies the runtime, the seed selection, or the promotion threshold.
const assert=require('node:assert/strict');
function summarize(reports){
  const total={wins:0,losses:0,unfinished:0};
  const seats={first:{...total},second:{...total}};
  const decks={},pairs={},changes={};
  const seeds=new Set();
  let attempted=0,privacyChecks=0,legalChecks=0;
  const errors=[],privacyFailures=[],lossSamples=[];
  const timing={baseline:{decisions:0,totalMs:0,maxMs:0},candidate:{decisions:0,totalMs:0,maxMs:0}};
  const add=(out,row)=>{for(const k of Object.keys(total)){assert(Number.isSafeInteger(row[k])&&row[k]>=0);out[k]+=row[k];}};
  for(const report of reports){
    assert.equal(report.candidate,'tactical');
    assert.equal(report.controlCommit,'0ee3c1cb949d2f0001038b52f027ef2c911a3266');
    const r=report.result;
    assert.equal(r.attempted,report.seeds.length*4);
    assert.equal(r.wins+r.losses+r.unfinished,r.attempted);
    for(const seed of report.seeds){assert(!seeds.has(seed),'duplicate seed');seeds.add(seed);}
    attempted+=r.attempted;add(total,r);
    for(const seat of ['first','second']){
      add(seats[seat],r[seat]);
      assert.equal(r[seat].wins+r[seat].losses+r[seat].unfinished,r.attempted/2);
    }
    for(const key of Object.keys(total))assert.equal(r.first[key]+r.second[key],r[key]);
    for(const [target,rows] of [[decks,r.decks],[pairs,r.pairs]])for(const [key,row] of Object.entries(rows||{}))add(target[key]||=( {...total,wins:0,losses:0,unfinished:0} ),row);
    for(const [key,n] of Object.entries(r.changes||{}))changes[key]=(changes[key]||0)+n;
    for(const name of Object.keys(timing)){
      const t=r.policyTiming?.[name];if(!t?.decisions)continue;
      timing[name].decisions+=t.decisions;
      timing[name].totalMs+=t.meanMs*t.decisions;
      timing[name].maxMs=Math.max(timing[name].maxMs,t.maxMs);
    }
    assert.equal(report.privacy.checked,16);assert.equal(report.privacy.legalChecked,16);
    privacyChecks+=report.privacy.checked;legalChecks+=report.privacy.legalChecked;
    errors.push(...r.errors);privacyFailures.push(...report.privacy.failures);lossSamples.push(...(r.lossSamples||[]));
  }
  const rate=row=>({...row,winRate:row.wins/(row.wins+row.losses+row.unfinished)||0});
  const group=rows=>Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,rate(v)]));
  return {attempted,privacyChecks,legalChecks,uniqueSeeds:seeds.size,...rate(total),seats:group(seats),decks:group(decks),pairs:group(pairs),changes,
    timing:Object.fromEntries(Object.entries(timing).map(([k,t])=>[k,{decisions:t.decisions,meanMs:t.decisions?t.totalMs/t.decisions:null,maxMs:t.decisions?t.maxMs:null}])),
    errors,privacyFailures,lossSamples};
}
module.exports={summarize};
if(require.main===module){
  const fs=require('node:fs'),path=require('node:path');
  const dir=process.argv[2]||'artifacts';
  const files=fs.readdirSync(dir).filter(f=>/^ai-strength-block-\d+\.json$/.test(f));
  assert(files.length,'No shard reports found');
  const summary=summarize(files.map(f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))));
  console.log(JSON.stringify(summary,null,2));
}
