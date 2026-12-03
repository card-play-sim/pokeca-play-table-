'use strict';
// Real gateway regression; no direct state writes, no forced coins.
// Tool-required dual type is not certified if the required tool is absent from the catalog.
function run(E,ids=['46363','46643','48863','45268','46777','49116','50020']){
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const cat=E.getReferenceEffectCatalog({includeExtensions:true}),map=new Map(cat.records.map(r=>[r.officialCardId,r]));
 const cid=c=>c?E.getReferenceEffectRecord(c)?.officialCardId:null;
 const entry=(id,count)=>{const r=map.get(id);assert(r,'MISSING_PRINT:'+id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id};};
 const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const result=[];
 for(const id of ids){
  const r=map.get(id),plan=r?.abilities.find(a=>a.plan?.mechanic==='PASSIVE_FIELD_DUAL_TYPE')?.plan;assert(plan,'MISSING_DUAL_PLAN:'+id);
  const evolved=r.facts.stage===1,tool=plan.requiresTool,base=evolved?cat.records.find(x=>x.name===r.facts.evolvesFrom&&x.facts.basic&&x.attacks.every(a=>a.plan)):r;
  assert(base,'MISSING_BASE');
  const energy=cat.records.find(x=>x.name==='基本'+r.attacks[0].cost[0]+'エネルギー'&&x.mainPlan?.mechanic==='BASIC_ENERGY');
  assert(energy,'MISSING_ENERGY');
  const other=tool?cat.records.find(x=>x.officialCardId==='46347'):null;
  const matchingTool=tool?cat.records.find(x=>x.name===tool&&x.mainPlan):null;
  const cards=[entry(id,4)];if(evolved)cards.push(entry(base.officialCardId,4));if(other)cards.push(entry(other.officialCardId,4));if(matchingTool)cards.push(entry(matchingTool.officialCardId,4));cards.push(entry(energy.officialCardId,60-cards.reduce((n,c)=>n+c.count,0)));
  const manifest={decks:[{id,cards},{id:'opponent',cards:[entry('46548',4),entry('49463',56)]}]};
  let g,seed;for(let i=1;i<=2000;i++){const q=E.createReferenceValidationMatch(manifest,{rng:rng(i),firstPlayer:'you'});if(!q.ok)continue;const a=q.game.players[0];if(cid(a.active)===base.officialCardId&&(!evolved||a.hand.some(c=>cid(c)===id))&&(!other||a.bench.some(c=>cid(c)===other.officialCardId))&&(!matchingTool||a.hand.some(c=>cid(c)===matchingTool.officialCardId))){g=q.game;seed=i;break;}}
  assert(g,'OPENING_NOT_FOUND:'+id);const port=E.createUIPort({getGame:()=>g,setGame:v=>g=v});assert(port.loadGame(g).ok,'INITIAL_AUDIT');
  let actions=0,restores=0,checks=0;
  const send=(actor,a)=>{assert(a,'MISSING_ACTION:'+id);const z=port.dispatch(actor,a);assert(z.ok,'GATEWAY:'+JSON.stringify({id,a,stage:z.stage,errors:z.errors}));actions++;};
  const legal=(actor,type,filter=()=>true)=>E.getLegalActions(g,actor).actions.find(a=>a.type===type&&filter(a));
  const resume=()=>{const before=JSON.stringify(g),z=port.restoreSession(port.getResumeSnapshot());assert(z.ok&&JSON.stringify(g)===before,'RESUME_MISMATCH');restores++;};
  const check=(types)=>{const own=g.players[0];assert(JSON.stringify([...own.active.types].sort())===JSON.stringify([...types].sort()),'FIELD_TYPES:'+id+':'+JSON.stringify(own.active.types));for(const c of [...own.hand,...own.deck,...(own.prizeCards||[])])if(cid(c)===id)assert(JSON.stringify(c.types)===JSON.stringify(r.facts.types),'PRINT_TYPE_CHANGED:'+id);checks++;};
  while(g.pendingReferenceChoice){const actor=g.pendingReferenceChoice.playerId;send(actor,legal(actor,'resolve_reference_choice',a=>a.drawCount===0));}
  check(evolved?base.facts.types:tool?r.facts.types:plan.types);resume();
  for(let n=0;n<12;n++){
   if(g.turnPlayer==='you'){
    const own=g.players[0];
    if(evolved&&cid(own.active)!==id){const card=own.hand.find(c=>cid(c)===id),a=card&&legal('you','evolve',x=>x.cardId===card.id&&x.targetInstanceId===own.active.id);if(a){send('you',a);check(plan.types);resume();}}
    if(matchingTool&&!own.active.tools?.length){const card=own.hand.find(c=>cid(c)===matchingTool.officialCardId),a=card&&legal('you','attach_tool',x=>x.cardId===card.id&&x.targetInstanceId===own.active.id);if(a){send('you',a);check(plan.types);resume();}}
    if(!own.normalEnergyAttached){const index=own.hand.findIndex(c=>cid(c)===energy.officialCardId);if(index>=0)send('you',{type:'attach_energy',cardIndex:index,target:'active'});}
    const attack=cid(g.players[0].active)===id&&legal('you','attack_turn',a=>a.attackIndex===0);
    if(attack){const expected=evolved?10:tool?(matchingTool?120:60):140;send('you',attack);assert(g.players[1].active.damage===expected,'DAMAGE:'+id+':'+g.players[1].active.damage+' expected '+expected);while(g.pendingReferenceChoice){const actor=g.pendingReferenceChoice.playerId;resume();send(actor,E.getLegalActions(g,actor).actions[0]);}
     check(tool&&!matchingTool?r.facts.types:plan.types);resume();result.push({id,seed,actions,restores,checks,damage:expected,toolCondition:tool&&!matchingTool?'NOT_TESTED_REQUIRED_TOOL_ABSENT':'PASS',result:tool&&!matchingTool?'PARTIAL':'PASS'});break;}
   }
   send(g.turnPlayer,legal(g.turnPlayer,'end_turn'));
  }
  assert(result.some(x=>x.id===id),'ATTACK_NOT_REACHED:'+id);
 }
 return result;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);console.log(JSON.stringify(run(ctx.window.Pokeca),null,2));}
