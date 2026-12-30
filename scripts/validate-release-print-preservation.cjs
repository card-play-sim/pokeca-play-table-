'use strict';
// Preserve every previous release record exactly. A metadata correction for
// an ordinary Pokemon ex whose saved official detail page omitted the
// universal rule is allowed ONLY when the same hash-verified evidence
// reparses to the new prize facts, with every other field unchanged.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {parse}=require('./parse-official-pokemon-energy.cjs');
function verify(base,next,readEvidence=path=>JSON.parse(fs.readFileSync(path,'utf8'))){
 const index=new Map(next.records.map(row=>[row.officialCardId,row]));
 assert.equal(index.size,next.records.length,'DUPLICATE_NEXT_PRINT');
 const ids=new Set(base.records.map(r=>r.officialCardId)),corrected=[];
 for(const row of base.records){
  const updated=index.get(row.officialCardId);
  if(isDeepStrictEqual(updated,row))continue;
  const valid=updated&&row.category==='pokemon'&&row.name.endsWith('ex')&&row.facts?.prizeCount===1&&row.facts?.rulePokemon===false&&
   updated.facts?.prizeCount===2&&updated.facts?.rulePokemon===true&&row.source?.kind==='saved-official-extension'&&
   row.source.path==='data/effect-extensions/evidence/'+row.officialCardId+'.json';
  assert(valid,'PREVIOUS_RELEASE_CHANGED:'+row.officialCardId);
  const reverted={...updated,facts:{...updated.facts,prizeCount:1,rulePokemon:false}};
  assert.deepEqual(reverted,row,'PREVIOUS_RELEASE_CHANGED:'+row.officialCardId);
  const proof=readEvidence(row.source.path);
  const savedHash=crypto.createHash('sha256').update(proof.html).digest('hex');
  assert.equal(savedHash,row.source.htmlSha256,'OFFICIAL_EVIDENCE_MISMATCH:'+row.officialCardId);
  assert(!proof.html.includes('特別なルール'),'EXPLICIT_RULE_CANNOT_USE_OMISSION_CORRECTION:'+row.officialCardId);
  const reparsed=parse(proof.html);
  assert.equal(reparsed.facts.prizeCount,2,'PRIZE_RULE_MISMATCH:'+row.officialCardId);
  assert.equal(reparsed.facts.rulePokemon,true,'RULE_POKEMON_MISMATCH:'+row.officialCardId);
  corrected.push(row.officialCardId);
 }
 const added=next.records.filter(row=>!ids.has(row.officialCardId));
 return {state:'PRESERVED_RELEASE',prior:base.records.length,newPrints:added.length,ids:added.map(r=>r.officialCardId),correctedExPrizeMetadata:corrected};
}
if(require.main===module){
 const base=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),next=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
 console.log(JSON.stringify(verify(base,next)));
}
module.exports={verify};
