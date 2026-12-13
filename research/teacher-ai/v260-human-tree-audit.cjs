'use strict';
// Research only: instrument the pinned shipped bundle, never change policy scores.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
const start=source.indexOf('function chooseTreeCandidate(input,normal,runtime,{');
const end=source.indexOf('function repeatedEnergyMoveGain(',start);
assert(start>=0&&end>start,'tree source boundaries');
let tree=source.slice(start,end);
function insert(old,replacement){assert.equal(tree.split(old).length,2,'unique instrumentation point: '+old);tree=tree.replace(old,replacement);}
insert('  const pro=typeof evaluate', '  globalThis.__trace.entered++;\n  const pro=typeof evaluate');
insert('    used++;','    used++;globalThis.__trace.attempted++;');
insert('    const cost=parent.cost+8','    globalThis.__trace.successful++;\n    const cost=parent.cost+8');
insert('    if(original&&leaf.committed&&!leaf.win)return;', '    if(original&&leaf.committed&&!leaf.win){globalThis.__trace.committedVeto++;return;}');
insert('  if(pro)return choice;', '  if(pro){globalThis.__trace.finished++;return choice;}');
const instrumented=source.slice(0,start)+tree+source.slice(end);
const empty=()=>({entered:0,attempted:0,successful:0,committedVeto:0,finished:0});
function load(bundle){const c={window:{},console,performance,setTimeout,__trace:empty()};vm.runInNewContext(bundle,c);return c;}
const base=load(source),trace=load(instrumented),e=base.window.Pokeca;
const clone=v=>JSON.parse(JSON.stringify(v));
function decision(context,input){
  context.__trace=empty();
  let receipt=null,updates=0,evaluated=0;
  const before=JSON.stringify(input);
  const action=context.window.Pokeca.chooseTeacherProCandidate(input,{
    expired:()=>false, // deterministic diagnosis, not a speed benchmark
    evaluate:(g,id)=>{try{return evaluateTeacherBoard(g,id).value}catch{return 0}},
    onProgress:(a,r)=>{receipt=r;updates++},
    onEvaluate:()=>{evaluated++}
  });
  assert.equal(JSON.stringify(input),before,'public input mutation');
  assert(input.legalActions.includes(action),'non-menu decision');
  return {action,receipt,updates,evaluated,trace:{...context.__trace}};
}
function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};}
function actor(g){return g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;}
const rows=[];
for(let i=0;i<4;i++){
  const decks=[data.decks[i],data.decks[(i+1)%data.decks.length]];
  assert(decks.every(d=>d.source==='tournament'&&d.cards.reduce((n,c)=>n+c.count,0)===60));
  const built=e.createReferenceValidationMatch({decks},{rng:rng(8100+i),firstPlayer:i%2?'ai':'you',firstDeck:i%2});
  assert(built.ok,JSON.stringify(built.errors));
  let g=built.game;
  const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
  // Small initial canonical sample; no win-rate or speed claim.
  for(let t=0;t<8&&g.status==='active';t++){
    const who=actor(g),q=e.getAIPolicyOptions(g,who);
    const gate=e.publicTerminalSafety(q.observation,who,q.legalActions);
    assert(gate.actions.length,'empty legal actions');
    const input={observation:q.observation,legalActions:gate.actions};
    assert(!Object.hasOwn(input.observation,'referenceRngState'));
    for(const p of input.observation.players){assert(!p.deck?.length&&!p.prizeCards?.length);if(p.id!==who)assert(!p.hand?.length&&!p.strategyDeckProfile);}
    const a=gate.win?{action:gate.win,receipt:{reason:'terminal_gate'},updates:0,evaluated:0,trace:empty()}:decision(base,input);
    const b=gate.win?{...a}:decision(trace,input);
    assert.equal(JSON.stringify(a.action),JSON.stringify(b.action),'instrumentation changed decision');
    assert.equal(a.receipt?.reason,b.receipt?.reason,'instrumentation changed receipt');
    assert.equal(a.evaluated,b.evaluated,'instrumentation changed evaluation callbacks');
    const result=port.dispatch(who,a.action);assert(result.ok,JSON.stringify(result.errors));
    rows.push({case:i,turn:g.turnNumber,actor:who,action:a.action.type,selectedReason:a.receipt?.reason??null,evaluated:b.evaluated,...b.trace});
  }
}
assert(rows.length>0);
const totals=rows.reduce((s,r)=>{for(const k of ['entered','attempted','successful','committedVeto','finished','evaluated'])s[k]+=r[k];s.treeSelected+=Number(r.selectedReason==='teacher_tree');s.exploredWithoutTreeSelection+=Number(r.attempted>0&&r.selectedReason!=='teacher_tree');return s;},{...empty(),evaluated:0,treeSelected:0,exploredWithoutTreeSelection:0});
const report={baseline:data.baseline,mode:'canonical early positions; deterministic diagnostic, not speed or win rate',decisions:rows.length,unchanged:rows.length,legalDispatch:rows.length,totals,rows};
fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-human-tree-audit.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
