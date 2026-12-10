'use strict';
// Offline research prototype. Not connected to the live policy or game engine.
// Adapter must return legal actions, immutable successors and correct chance
// probabilities; all terminal rewards are from the fixed teacher perspective.
const assert = require('node:assert/strict');
function searchTeacher(adapter, root, {depth=5, maxNodes=20000}={}) {
  assert(Number.isInteger(depth)&&depth>=1&&depth<=30,'invalid depth');
  assert(Number.isSafeInteger(maxNodes)&&maxNodes>=1&&maxNodes<=1000000,'invalid node budget');
  for(const k of ['terminal','actor','actions','outcomes']) assert(typeof adapter[k]==='function','missing adapter '+k);
  let nodes=0, cutoffs=0;
  const exhausted=Symbol('node budget');
  const reward=v=>{assert(typeof v==='number'&&Number.isFinite(v)&&v>=-1&&v<=1,'invalid reward');return v;};
  function actions(s) {
    const a=adapter.actions(s);
    assert(Array.isArray(a)&&a.length>0,'missing legal actions');
    assert(new Set(a.map(x=>JSON.stringify(x))).size===a.length,'duplicate legal actions');
    return a;
  }
  function visit(s,d) {
    if(nodes>=maxNodes) throw exhausted;
    nodes++;
    const t=adapter.terminal(s);
    if(t!==null) {assert([-1,0,1].includes(t),'invalid terminal reward');return {value:t,exact:true};}
    if(d===0) {cutoffs++;return {value:typeof adapter.evaluate==='function'?reward(adapter.evaluate(s)):0,exact:false};}
    const actor=adapter.actor(s);
    assert(actor==='teacher'||actor==='opponent','unknown actor');
    const values=actions(s).map(a=>branch(s,a,d));
    return {value:(actor==='teacher'?Math.max:Math.min)(...values.map(v=>v.value)),exact:values.every(v=>v.exact)};
  }
  function branch(s,a,d) {
    const outcomes=adapter.outcomes(s,a);
    assert(Array.isArray(outcomes)&&outcomes.length>0,'missing chance outcomes');
    let total=0,value=0,exact=true;
    for(const o of outcomes){assert(o&&Number.isFinite(o.p)&&o.p>0&&o.p<=1&&Object.hasOwn(o,'state'),'invalid chance outcome');total+=o.p;}
    assert(Math.abs(total-1)<1e-9,'chance probabilities must sum to one');
    for(const o of outcomes){const v=visit(o.state,d-1);value+=o.p*v.value;exact=exact&&v.exact;}
    return {value,exact};
  }
  assert(adapter.terminal(root)===null&&adapter.actor(root)==='teacher','teacher decision required');
  const legal=actions(root),results=[];
  try {for(let i=0;i<legal.length;i++)results.push({index:i,...branch(root,legal[i],depth)});}
  catch(e){if(e!==exhausted)throw e;return {status:'budget_exhausted',preferredIndex:null,nodes,cutoffs,results,annotationApproved:false,adoptionApproved:false};}
  const rank=results.slice().sort((a,b)=>b.value-a.value||a.index-b.index);
  const exact=results.every(r=>r.exact),unique=rank.length===1||rank[0].value-rank[1].value>1e-9;
  return {status:!exact?'depth_limited':!unique?'ambiguous':'solved_world',preferredIndex:exact&&unique?rank[0].index:null,
    exploratoryIndex:unique?rank[0].index:null,nodes,cutoffs,results,annotationApproved:false,adoptionApproved:false};
}
module.exports={searchTeacher};
