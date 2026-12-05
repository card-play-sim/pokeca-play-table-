'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
function run(E,only,capture){
 const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
 const all=E.getReferenceEffectCatalog({includeExtensions:true}).records,record=c=>E.getReferenceEffectRecord(c);
 const basic=all.filter(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&!r.facts.teraBenchProtection);
 const energy=t=>all.find(r=>r.name==='基本'+t+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
 const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
 const clone=x=>JSON.parse(JSON.stringify(x)),results=[];
 for(const id of only?[only]:['49650','50246']){
  const target=all.find(r=>r.officialCardId===id),ability=target.abilities[0],route=id==='50246',mechanic=ability.plan.mechanic;
  const witness=basic.filter(r=>r.name!==target.name&&!target.facts.weakness?.types.some(t=>r.facts.types.includes(t))&&!target.facts.resistance?.types.some(t=>r.facts.types.includes(t))).flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).find(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&Number(a.damage)<target.facts.hp&&a.cost.length>=1&&a.cost.every(t=>t==='無色'));
  const filler=basic.find(r=>![witness?.r.name,target.name].includes(r.name));
  assert(witness&&filler&&trainers.every(Boolean));
  const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
  for(const [i,d] of manifest.decks.entries()){
   const rows=[[target,4],[witness.r,4],[filler,4],[energy('雷'),14],[energy('超'),10],...trainers.map(r=>[r,4])];
   assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
   d.id='exact-energy-reaction-'+id+'-'+i;d.name=d.id;
   d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
  }
  const frame=S.create(E,manifest,{cardName:witness.r.deckName,category:'pokemon',officialCardId:witness.r.officialCardId,kind:'attack',index:witness.i,plan:witness.a.plan,cost:witness.a.cost,locations:[{deck:0}],fixtureRequirements:[{side:1,zone:'active',printId:id},{side:1,zone:'bench',printId:filler.officialCardId},{side:1,zone:'bench',printId:filler.officialCardId},{side:1,zone:'deck',printId:energy('雷').officialCardId},{side:1,zone:'deck',printId:energy('雷').officialCardId},{side:1,zone:'deck',printId:energy('雷').officialCardId},{side:1,zone:'deck',printId:energy('超').officialCardId}]});
  assert(!frame.blocked,JSON.stringify(frame));
  const g=clone(frame.game);g.players.reverse();g.players[0].id='you';g.players[1].id='ai';g.turnPlayer='ai';if(g.firstPlayer)g.firstPlayer=g.firstPlayer==='you'?'ai':'you';const ids=Array.from(S.identities(g)),def=g.players[0],mon=def.active;
  assert.equal(new Set(ids).size,120);assert.equal(record(mon).officialCardId,id);
  const lightning=[];
  for(const [type,n] of [['雷',3],['超',1]])for(let i=0;i<n;i++){
   const k=def.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);assert(k>=0);
   const c=def.deck.splice(k,1)[0];mon.energyCards.push(c);if(type==='雷')lightning.push(c.id);
  }
  mon.energies=mon.energyCards.map(c=>c.energyType);
  const open=state=>{let game=clone(state);const p=E.createUIPort({getGame:()=>game,setGame:x=>game=x});const z=p.loadGame(game);assert(z.ok,JSON.stringify(z));return p;};
  const send=(p,actor,action)=>{const z=p.dispatch(actor,action);assert(z.ok,JSON.stringify({id,actor,action,z}));};
  for(const variant of route?['zero','one','two','nonlethal','shield']:['hit','ko','shield']){
   const initial=clone(g),lethal=route?variant!=='nonlethal'&&variant!=='shield':variant==='ko';
   if(lethal)initial.players[0].active.damage=mon.hp-10;
   if(variant==='shield')initial.players[0].active.referenceProtection={opponentTurn:initial.turnNumber};
   const p=open(initial),option=p.getPokemonActions('ai',initial.players[1].active.id).find(x=>x.kind==='attack'&&x.action.attackIndex===witness.i);assert(option,variant);
   assert(E.getLegalActions(initial,'ai').actions.some(a=>a.type===option.action.type&&a.attackIndex===option.action.attackIndex));
   send(p,'ai',option.action);
   let s=p.getSnapshot(),c=s.pendingReferenceChoice;
   const chosen=[],choices=[];const pending=clone(s);
   if(variant==='shield'||route&&variant==='nonlethal')assert(c?.kind!==mechanic,JSON.stringify(c));
   else{
    assert(c?.kind===mechanic&&c.playerId==='you'&&c.effectId===ability.effectId,JSON.stringify({id,variant,c}));
    const real=c.options.filter(o=>o.energyId!==null);assert(real.length>0);
    if(route)assert(real.every(o=>lightning.includes(o.energyId)));
    const before=JSON.stringify(s);
    assert(!p.dispatch('ai',{type:'resolve_reference_choice',...real[0]}).ok);assert.equal(JSON.stringify(p.getSnapshot()),before);
    assert(!p.dispatch('you',{type:'resolve_reference_choice',...real[0],energyId:'invalid-energy'}).ok);assert.equal(JSON.stringify(p.getSnapshot()),before);
    assert(p.restoreSession(p.getResumeSnapshot()).ok);assert.equal(JSON.stringify(p.getSnapshot()),before);
    const count=route?({zero:0,one:1,two:2})[variant]:1;
    let bench;
    for(let n=0;n<count;n++){
     c=p.getSnapshot().pendingReferenceChoice;const value=c.options.find(o=>o.energyId!==null);assert(value);
     if(route&&n===0)bench=value.benchInstanceId;
     if(route&&n>0)assert(c.options.filter(o=>o.energyId!==null).every(o=>o.benchInstanceId===bench));
     assert(E.getLegalActions(p.getSnapshot(),'you').actions.some(a=>a.type==='resolve_reference_choice'&&Object.keys(value).every(k=>a[k]===value[k])));
     send(p,'you',{type:'resolve_reference_choice',...value});chosen.push(value.energyId);choices.push(value);
     if(route&&n===0){assert(p.restoreSession(p.getResumeSnapshot()).ok);}
    }
    if(route&&count<2){const v={energyId:null,benchInstanceId:null};send(p,'you',{type:'resolve_reference_choice',...v});choices.push(v);}
    s=p.getSnapshot();assert(s.pendingReferenceChoice?.kind!==mechanic);
    if(route){
     for(const e of chosen)assert(s.players[0].bench.some(t=>t.id===bench&&t.energyCards.some(c=>c.id===e))||s.players[0].active?.id===bench&&s.players[0].active.energyCards.some(c=>c.id===e));
     for(const e of lightning.filter(e=>!chosen.includes(e)))assert(s.players[0].discard.some(c=>c.id===e));
     assert(s.players[0].discard.some(c=>c.id===mon.energyCards.find(e=>e.energyType==='超').id));
    }else assert(s.players[1].discard.some(e=>e.id===chosen[0]));
   }
   s=p.getSnapshot();assert.deepEqual(Array.from(S.identities(s)),ids);assert(p.restoreSession(p.getResumeSnapshot()).ok);
   if(capture&&choices.length)capture({id,variant,pending,choices,after:clone(s)});results.push({id,variant,chosen:chosen.length,identities:120,status:'SUCCEEDED'});
  }
 }
 return results;
}
module.exports=run;
if(require.main===module){const ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);const results=run(ctx.window.Pokeca);console.log(JSON.stringify(results));fs.writeFileSync('artifacts/final-two-results.json',JSON.stringify(results,null,2));}
