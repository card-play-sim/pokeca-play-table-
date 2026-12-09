'use strict';
const assert=require('node:assert/strict');
const {analyze}=require('../scripts/diagnose-common-turn-outcomes.cjs');
function fixture(){
 const old={type:'bench_basic',cardId:'x'},next={type:'end_turn'};
 const ledger={split:'development',adoptionApproved:false,publicationApproved:false,sourceRun:48189794119,positions:104,rows:[]},replay=[];
 for(let i=0;i<104;i++){
  const identity={matchId:'m'+Math.floor(i/4),decisionId:'d'+i,old,next};
  const mode=i%4,base=Array(11).fill(0),better=base.slice();better[mode===0?10:mode===1?2:mode===2?6:4]=1;
  const status=['candidate_for_independent_validation','regression_or_tradeoff','incomplete','insufficient_advantage'][mode];
  ledger.rows.push({...identity,status,complete:mode!==2,better:mode===0?4:0,worse:mode===1?1:0,equal:mode===0?4:mode===1?7:mode===2?7:8});
  replay.push({...identity,changed:true,deckGroup:'test',reason:'better public reply / continuation / resource route',plans:[{first:old,vector:base,path:['bench_basic','end_turn']},{first:next,vector:better,path:['end_turn']}],unresolved:[]});
 }
 return {ledger,replay};
}
let passed=0;function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('join and four diagnostic routes',()=>{const {ledger,replay}=fixture(),a=analyze(ledger,replay);assert.equal(a.positions,104);assert.equal(a.hypotheses.length,4);assert.equal(a.rows[0].dimension,'resource_cost');assert.equal(a.rows[1].dimension,'net_prize_exchange');assert.equal(a.rows[2].dimension,'next_attack_ready');assert.equal(a.rows[3].dimension,'energy_preserved');assert.equal(new Set(a.hypotheses.map(g=>g.review)).size,4);assert.equal(a.adoptionApproved,false);assert.equal(a.publicationApproved,false);});
test('unresolved evidence remains unknown',()=>{const {ledger,replay}=fixture();replay[0].plans=[];replay[0].unresolved=[{why:'unknown'},{why:'unknown'}];const r=analyze(ledger,replay).rows[0];assert.equal(r.dimension,'unresolved_search_evidence');assert.deepEqual(r.unresolvedReasons,['unknown']);});
test('immediate win identified',()=>{const {ledger,replay}=fixture();replay[0].reason='proven immediate win';replay[0].plans=[];assert.equal(analyze(ledger,replay).rows[0].dimension,'terminal_win');});
test('first decisive criterion not largest numerical gain',()=>{const {ledger,replay}=fixture();replay[0].plans[1].vector[2]=1;replay[0].plans[1].vector[10]=999;assert.equal(analyze(ledger,replay).rows[0].dimension,'net_prize_exchange');});
for(const [name,mutate] of [['holdout rejected',x=>x.ledger.split='holdout'],['approved ledger rejected',x=>x.ledger.adoptionApproved=true],['wrong source rejected',x=>x.ledger.sourceRun=1],['missing row rejected',x=>x.replay.pop()],['duplicate search rejected',x=>x.replay[1]=x.replay[0]],['duplicate outcome rejected',x=>x.ledger.rows[1]=x.ledger.rows[0]],['action mismatch rejected',x=>x.replay[0].next={type:'attack_turn'}]])test(name,()=>{const x=fixture();mutate(x);assert.throws(()=>analyze(x.ledger,x.replay));});
console.log('TOTAL '+passed);
