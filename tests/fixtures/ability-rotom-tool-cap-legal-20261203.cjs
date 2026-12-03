'use strict';
// Normal generated bundle legal gateway fixture. No direct game-state writes.
function run(E,ids=['48369','48502','48518']){
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:null;
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const results=[];
 for(const id of ids){
  const base='46377',tool='48485',enemy='45179',energy='49461';
  assert(map.get(id)?.abilities.some(a=>a.plan?.mechanic==='PASSIVE_ROTOM_TOOL_CAP'),'MISSING_PLAN:'+id);
  const manifest={decks:[{id:'you',cards:[entry(id,4),entry(base,4),entry(tool,4),entry(energy,48)]},{id:'opponent',cards:[entry(enemy,4),entry(energy,56)]}]};
  let g,seed,actions=0,restores=0,checks=0;
  for(let i=1;i<=10000;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you'});if(!q.ok)continue;const a=q.game.players[0];if(cid(a.active)===base&&a.bench.filter(c=>cid(c)===id).length===1&&a.hand.filter(c=>cid(c)===tool).length>=3){g=q.game;seed=i;break;}}
  assert(g,'NO_OPENING:'+id);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok,'INITIAL_AUDIT');
  const check=(v,m)=>{assert(v,id+':'+m);checks++;};
  const legal=(type,p=()=>true,actor=g.turnPlayer)=>E.getLegalActions(g,actor).actions.find(a=>a.type===type&&p(a));
  const send=(a,actor=g.turnPlayer)=>{assert(a,'MISSING_ACTION:'+id);const z=port.dispatch(actor,a);assert(z.ok,'GATEWAY:'+JSON.stringify({id,a,stage:z.stage,errors:z.errors}));actions++;};
  const resume=()=>{const before=JSON.stringify(g),z=port.restoreSession(port.getResumeSnapshot());check(z.ok&&JSON.stringify(g)===before,'RESUME');restores++;};
  while(g.pendingReferenceChoice){const a=g.pendingReferenceChoice.playerId;send(legal('resolve_reference_choice',x=>x.drawCount===0,a),a);}
  const own=()=>g.players[0],target=own().active.id,ex=own().bench.find(c=>cid(c)===id).id,tools=own().hand.filter(c=>cid(c)===tool).map(c=>c.id);
  resume();
  for(const t of tools.slice(0,2)){const a=legal('attach_tool',a=>a.cardId===t&&a.targetInstanceId===target);assert(a,'ATTACH_LEGAL_MISSING:'+id+':'+t+':'+(own().active.tools||[]).length);send(a);}
  check(JSON.stringify(own().active.tools.map(c=>c.id))===JSON.stringify(tools.slice(0,2)),'TWO_PHYSICAL_TOOLS');resume();
  check(!legal('attach_tool',a=>a.cardId===tools[2]&&a.targetInstanceId===target),'THIRD_TOOL_FORBIDDEN');
  const before=JSON.stringify(g),bad=(port.rejectAction??port.dispatch)('you',{type:'attach_tool',cardId:tools[2],targetInstanceId:target});check(!bad.ok&&JSON.stringify(g)===before,'REJECT_AND_ROLLBACK');
  send(legal('retreat',a=>a.benchInstanceId===ex)||legal('retreat'));
  check(own().active.id===ex,'EX_ACTIVE');check(g.pendingReferenceChoice?.kind==='ROTOM_EXCESS_TOOL'&&g.pendingReferenceChoice.targetInstanceId===target,'SUPPRESSION_CHOICE');
  check(g.pendingReferenceChoice.playerId==='you'&&JSON.stringify(g.pendingReferenceChoice.options)===JSON.stringify(tools.slice(0,2)),'OWNER_CHOOSES_PHYSICAL_ID');resume();
  const pick=tools[1];send(legal('resolve_reference_choice',a=>a.toolId===pick,'you'),'you');
  check(own().bench.find(c=>c.id===target).tools.length===1&&own().bench.find(c=>c.id===target).tools[0].id===tools[0]&&own().discard.some(c=>c.id===pick),'EXACT_DISCARD');
  check(!g.pendingReferenceChoice,'CHOICE_CLEARED');check(!legal('attach_tool',a=>a.cardId===tools[2]&&a.targetInstanceId===target),'SUPPRESSED_LIMIT_ONE');resume();
  results.push({id,seed,actions,restores,checks,result:'PASS'});
 }
 return results;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
