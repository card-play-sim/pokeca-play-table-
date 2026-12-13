'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const archive='reports/v260-human-strategy-20261213/pre-attack-ten-archive';
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helper=fs.readFileSync('research/teacher-ai/v260-prize-plan-exact.cjs','utf8').replace('module.exports={exactCurrentAttackLines};','');
assert.equal(source.split(needle).length,2);
const ctx={window:{},console,performance,setTimeout};
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+"\nglobalThis.__exact=(input)=>exactCurrentAttackLines(input,require('./pokeca_reference_effect_runtime'));\n})();\n"+needle),ctx);
const json=JSON.stringify;
let all=0,eligible=0,attackPositions=0,actions=0,exact=0,proofOnly=0,unknown=0,variable=0,variableExact=0,variableProofOnly=0,variableUnknown=0,checks=0,chosenAttacks=0,observedPrizeComparable=0,observedPrizeMatches=0;
const counts={},examples=[],mismatches=[];
for(const f of fs.readdirSync(archive).filter(p=>/^v260-pre-attack-paired-\d+\.json\.br$/.test(p))){
 const r=JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(archive,f))));
 for(let ix=0;ix<r.rows.length;ix++){
  const row=r.rows[ix];all++;const g=row.observation,actor=row.actor;
  if(g.turnPlayer!==actor||g.pendingReferenceChoice||g.pendingPrizeSelection||g.status!=='active'||!g.players.every(p=>p.active))continue;
  const i={observation:g,legalActions:row.legalActions},before=json(i),result=ctx.__exact(i);assert(result);
  assert.equal(json(i),before);checks++;eligible++;
  const expected=i.legalActions.filter(a=>a.type==='attack_turn');
  const found=[...result.rows,...result.proofOnly,...result.unknown];
  assert.deepEqual(found.map(x=>json(x.action)).sort(),expected.map(a=>json(a)).sort());checks++;
  if(expected.length)attackPositions++;
  actions+=expected.length;
  for(const [category,items] of [['exact',result.rows],['proofOnly',result.proofOnly],['unknown',result.unknown]]){
   for(const item of items){
    const k=item.mechanic??'unidentified';
    counts[k]??={exact:0,proofOnly:0,unknown:0,variable:0};
    counts[k][category]++;
    if(category==='exact'){exact++;assert(Number.isFinite(item.damage)&&item.damage>=0);}
    if(category==='proofOnly'){proofOnly++;assert.equal(item.damage,null);}
    if(category==='unknown'){unknown++;assert(!Object.hasOwn(item,'damage')&&!Object.hasOwn(item,'prizes'));}
    if(category!=='unknown'){assert(Number.isInteger(item.prizes)&&item.prizes>=0&&item.prizes<=g.players.find(p=>p.id===actor).prizes);assert(Number.isInteger(item.knockouts)&&item.knockouts>=0);}
    checks++;
    if(item.variable){
     variable++;counts[k].variable++;
     if(category==='exact')variableExact++;
     else if(category==='proofOnly')variableProofOnly++;
     else variableUnknown++;
     if(category==='exact'&&examples.length<12&&!examples.some(e=>e.attack===item.attack&&e.mechanic===item.mechanic))
      examples.push({match:r.spec.index,step:row.step,active:g.players.find(p=>p.id===actor).active.name,attack:item.attack,printed:item.printed,damage:item.damage,prizes:item.prizes,mechanic:k});
    }
   }
  }
  if(row.chosen.type==='attack_turn'){
   chosenAttacks++;const chosen=found.find(x=>json(x.action)===json(row.chosen));assert(chosen);checks++;
   if(Object.hasOwn(chosen,'prizes')){
    // Compare only the immediate recorded effect and directly following
    // prize selections. Skip other choices, since they may change outcomes.
    let after=row.after,j=ix+1,ambiguous=false;
    while(j<r.rows.length&&['take_prizes','resolve_reference_choice'].includes(r.rows[j].chosen.type)){
     if(r.rows[j].chosen.type!=='take_prizes'){ambiguous=true;break;}
     after=r.rows[j].after;j++;
    }
    if(!ambiguous&&after){
     const taken=g.players.find(p=>p.id===actor).prizes-after.find(p=>p.id===actor).prizes;
     observedPrizeComparable++;
     if(taken===chosen.prizes)observedPrizeMatches++;
     else mismatches.push({match:r.spec.index,step:row.step,turn:row.turn,attack:chosen.attack,expected:chosen.prizes,observed:taken});
    }
   }
  }
  if(eligible%17===0){
   const v=JSON.parse(before);v.observation.referenceRngState=1;assert.equal(ctx.__exact(v),null);
   delete v.observation.referenceRngState;v.observation.players.find(p=>p.id!==actor).hand=[{id:'private'}];assert.equal(ctx.__exact(v),null);checks+=2;
  }
 }
}
assert.equal(all,934);assert.equal(eligible,828);assert.equal(actions,exact+proofOnly+unknown);assert.equal(variable,variableExact+variableProofOnly+variableUnknown);
const report={sourceRun:49114941310,scope:'recorded legal menus and canonical public previews; prize comparison skips discretionary choices; no action changes or timing benchmark',all,eligible,attackPositions,actions,exact,proofOnly,unknown,variable,variableExact,variableProofOnly,variableUnknown,checks,chosenAttacks,observedPrizeComparable,observedPrizeMatches,mismatches,counts,examples};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-prize-plan-exact-audit.json',JSON.stringify(report,null,2));console.log(json(report));
