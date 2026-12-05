'use strict';
// Recreate each previously qualified legal scenario against the actual current bundle.
const assert=require('node:assert/strict');
function capture47462(){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca,S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const exact=all.find(r=>r.officialCardId==='47462');
const mechanic='PASSIVE_HIT_NAMED_BENCH',ability=exact.abilities.find(a=>a.plan.mechanic===mechanic);
assert(exact.facts.basic&&ability);
const witness=all.filter(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&r.name!==exact.name&&!exact.facts.weakness?.types.some(t=>r.facts.types.includes(t))&&!exact.facts.resistance?.types.some(t=>r.facts.types.includes(t))).flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).find(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<exact.facts.hp&&a.cost.length>0&&a.cost.every(t=>t==='無色'));
assert(witness,'NO_AUTHENTIC_ATTACK_WITNESS');
const energy=all.find(r=>r.category==='energy'&&r.name==='基本超エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const filler=all.find(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&r.name!==exact.name&&r.name!==witness.r.name);
const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
assert(energy&&filler&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[exact,4],[witness.r,4],[filler,4],[energy,24],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  d.id='exact-koffing-'+i;d.name='Exact Koffing qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const frame=S.create(E,manifest,{cardName:witness.r.deckName,category:'pokemon',officialCardId:witness.r.officialCardId,kind:'attack',index:witness.i,plan:witness.a.plan,cost:witness.a.cost,locations:[{deck:0}],fixtureRequirements:[{side:1,zone:'active',printId:exact.officialCardId},{side:1,zone:'deck',printId:exact.officialCardId},{side:1,zone:'deck',printId:exact.officialCardId}]});
assert(!frame.blocked,JSON.stringify(frame));
const open=g=>{let state=JSON.parse(JSON.stringify(g));const p=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(p.loadGame(state).ok);return p;};
const original=frame.game,ids=Array.from(S.identities(original));
const action=S.option(E,open(original),frame).action;
const legal=E.getLegalActions(original,'you').actions;
assert(legal.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
// Mirror the two symmetric legal decks to exercise the human's choice.
const g=JSON.parse(JSON.stringify(original));g.players.reverse();g.players[0].id='you';g.players[1].id='ai';g.turnPlayer='ai';
if(g.firstPlayer)g.firstPlayer=g.firstPlayer==='you'?'ai':'you';
const p=open(g);
const hit=p.getPokemonActions('ai',g.players[1].active.id).find(x=>x.kind==='attack'&&x.action.attackIndex===witness.i);
assert(hit?.ok??hit?.enabled);
assert(E.getLegalActions(g,'ai').actions.some(a=>a.type===hit.action.type&&a.attackIndex===hit.action.attackIndex));
assert(p.dispatch('ai',hit.action).ok);
const pending=p.getSnapshot(),choice=pending.pendingReferenceChoice;
assert(choice?.kind===mechanic&&choice.playerId==='you'&&choice.effectId===ability.effectId);
const chosen=[];
for(let n=0;n<2;n++){
  const id=p.getSnapshot().pendingReferenceChoice.options.find(x=>x!==null);assert(id);
  const a={type:'resolve_reference_choice',deckCardId:id};assert(p.canDispatch('you',a));assert(E.getLegalActions(p.getSnapshot(),'you').actions.some(x=>x.type===a.type&&x.deckCardId===id));assert(p.dispatch('you',a).ok);chosen.push(id);
}
const after=p.getSnapshot();
assert.deepEqual(Array.from(S.identities(after)),ids);
return {pending,after,chosen};
}

function capture47846(){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca,S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records,record=c=>E.getReferenceEffectRecord(c);
const target=all.find(r=>r.officialCardId==='47846'),ability=target.abilities.find(a=>a.plan.origin==='namedActiveEntry');
const mega=all.find(r=>r.name===ability.plan.entryName&&r.facts.basic&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const basic=all.find(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.attacks.every(a=>a.plan)&&![target.name,mega?.name].includes(r.name));
const energy=all.find(r=>r.name==='基本超エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
const swap=trainers.find(r=>r?.mainPlan?.mechanic==='SWITCH');
assert(target.facts.basic&&mega&&basic&&energy&&swap&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[target,4],[mega,4],[basic,4],[energy,24],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  d.id='exact-latios-'+i;d.name='Exact Latios qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const frame=S.create(E,manifest,{cardName:target.deckName,category:'pokemon',officialCardId:target.officialCardId,kind:'ability',index:0,plan:ability.plan,locations:[{deck:0}],fixtureRequirements:[{side:0,zone:'bench',printId:mega.officialCardId},{side:0,zone:'bench',printId:basic.officialCardId},{side:0,zone:'hand',printId:swap.officialCardId}]});
assert(!frame.blocked,JSON.stringify(frame));
const open=g=>{let state=JSON.parse(JSON.stringify(g));const p=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(p.loadGame(state).ok);return p;};
const g=JSON.parse(JSON.stringify(frame.game)),own=g.players[0],source=own.active;
const named=own.bench.find(c=>record(c).officialCardId===mega.officialCardId),wrong=own.bench.find(c=>record(c).officialCardId===basic.officialCardId);
const item=own.hand.find(c=>record(c).officialCardId===swap.officialCardId);
assert(named&&wrong&&item&&record(source).officialCardId==='47846');
const moved=[];
for(const holder of [source,wrong]){
  const i=own.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial);
  assert(i>=0);const card=own.deck.splice(i,1)[0];holder.energyCards.push(card);holder.energies=holder.energyCards.map(c=>c.energyType);moved.push(card.id);
}
const ids=Array.from(S.identities(g)),use={type:'use_ability',sourceInstanceId:source.id,abilityId:ability.effectId,selections:{energy:moved}};
const p=open(g),opt=p.getHandOptions('you',item.id).find(x=>x.action.type==='play_item');
assert(opt);
const switchAction={...opt.action,selections:{...opt.action.selections,bench:[named.id]}};
assert(p.canDispatch('you',switchAction));assert(E.getLegalActions(g,'you').actions.some(x=>x.type===switchAction.type&&x.cardId===switchAction.cardId));assert(p.dispatch('you',switchAction).ok);
const switched=p.getSnapshot(),abilityOption=p.getPokemonActions('you',source.id).find(x=>x.kind==='ability'&&x.action.abilityId===ability.effectId);
assert(abilityOption);
assert(p.canDispatch('you',use));assert(E.getLegalActions(switched,'you').actions.some(x=>x.type==='use_ability'&&x.abilityId===ability.effectId));assert(p.dispatch('you',use).ok);
const after=p.getSnapshot();
assert.deepEqual(Array.from(S.identities(after)),ids);
return {before:g,switched,after,source:source.id,item:item.id,switchOption:{...opt,action:switchAction},abilityOption:{...abilityOption,action:use},moved};
}

function capture47750(){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca,all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const target=all.find(r=>r.officialCardId==='47750');
const legal=all.filter(r=>r.category==='pokemon'&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const basic=legal.find(r=>r.facts.basic&&r.name==='ヒバニー');
const stage1=legal.find(r=>r.name===target.facts.evolvesFrom&&r.facts.stage===1);
const energy=all.find(r=>r.name==='基本炎エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
assert(target&&basic&&stage1&&energy&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[target,4],[stage1,4],[energy,24],[basic,4],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  d.id='exact-opening-'+i;d.name='Exact opening qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
let selected;
for(let seed=1;seed<=1000;seed++){
  const res=E.createReferenceValidationMatch(manifest,{rng:rng(seed),startingBench:{you:[]}});
  if(!res.ok||res.mulligans.you!==0||res.mulligans.ai!==0)continue;
  const p=res.game.players[0],hand=[p.active,...p.hand];
  const find=id=>hand.find(c=>E.getReferenceEffectRecord(c)?.officialCardId===id);
  if(find(target.officialCardId)&&find(stage1.officialCardId)&&find(basic.officialCardId)){
    selected={seed,target:find(target.officialCardId).id,stage1:find(stage1.officialCardId).id,basic:find(basic.officialCardId).id};break;
  }
}
assert(selected,'NO_EXACT_OPENING_FIXTURE');
const opened=E.createReferenceValidationMatch(manifest,{rng:rng(selected.seed),startingActive:{you:selected.target},startingBench:{you:[selected.basic]}});
assert(opened.ok);assert.equal(opened.game.players[0].active.id,selected.target);assert.equal(opened.game.players[0].bench[0].id,selected.basic);assert(opened.game.players[1].active);
return {manifest,selected,game:opened.game};
}

function capture47417(){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca,S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records,record=c=>E.getReferenceEffectRecord(c);
const target=all.find(r=>r.officialCardId==='47417'),ability=target.abilities.find(a=>a.plan.mechanic==='PASSIVE_TEAM_KO_ENERGY_RETURN');
assert(ability&&ability.plan.type==='水');
const basics=all.filter(r=>r.category==='pokemon'&&r.facts.basic&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const parent=basics.find(r=>r.name===target.facts.evolvesFrom);
const defender=basics.find(r=>r.name!==parent?.name&&!r.abilities.length&&r.facts.types.includes('水')&&r.facts.hp>=60&&!r.facts.teraBenchProtection);
const witness=basics.filter(r=>!r.abilities.length&&![parent?.name,defender?.name].includes(r.name)&&!defender.facts.weakness?.types.some(t=>r.facts.types.includes(t))&&!defender.facts.resistance?.types.some(t=>r.facts.types.includes(t))).flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).find(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>=20&&Number(a.damage)<defender.facts.hp&&a.cost.length>0&&a.cost.every(t=>t==='無色'));
const energy=t=>all.find(r=>r.name==='基本'+t+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const water=energy('水'),otherEnergy=energy('超'),trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
assert(parent&&defender&&witness&&water&&otherEnergy&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[target,4],[parent,4],[defender,4],[witness.r,4],[water,14],[otherEnergy,6],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  d.id='exact-huntail-'+i;d.name='Exact Huntail qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const frame=S.create(E,manifest,{cardName:witness.r.deckName,category:'pokemon',officialCardId:witness.r.officialCardId,kind:'attack',index:witness.i,plan:witness.a.plan,cost:witness.a.cost,locations:[{deck:0}],fixtureRequirements:[{side:1,zone:'active',printId:defender.officialCardId},{side:1,zone:'bench',printId:parent.officialCardId},{side:1,zone:'hand',printId:target.officialCardId},{side:1,zone:'deck',printId:water.officialCardId},{side:1,zone:'deck',printId:water.officialCardId},{side:1,zone:'deck',printId:otherEnergy.officialCardId}]});
assert(!frame.blocked,JSON.stringify(frame));
const open=g=>{let state=JSON.parse(JSON.stringify(g));const p=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(p.loadGame(state).ok);return p;};
let g=JSON.parse(JSON.stringify(frame.game));
g.players.reverse();g.players[0].id='you';g.players[1].id='ai';g.turnPlayer='ai';if(g.firstPlayer)g.firstPlayer=g.firstPlayer==='you'?'ai':'you';
const ids=Array.from(S.identities(g));
const side=g.players[0],holder=side.bench.find(c=>record(c).officialCardId===parent.officialCardId),child=side.hand.find(c=>record(c).officialCardId===target.officialCardId);
assert(holder&&child);
const prep=open(g);
assert(prep.dispatch('ai',{type:'end_turn'}).ok);
assert(prep.dispatch('you',{type:'evolve',cardId:child.id,targetInstanceId:holder.id}).ok);
assert(prep.dispatch('you',{type:'end_turn'}).ok);
g=JSON.parse(JSON.stringify(prep.getSnapshot()));
const defenderSide=g.players[0],mon=defenderSide.active;
const recovered=[];
for(const [type,count] of [['水',2],['超',1]])for(let i=0;i<count;i++){
  const index=defenderSide.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
  assert(index>=0);const card=defenderSide.deck.splice(index,1)[0];mon.energyCards.push(card);if(type==='水')recovered.push(card.id);
}
mon.energies=mon.energyCards.map(c=>c.energyType);
assert(record(defenderSide.bench.find(c=>c.id===holder.id)).officialCardId==='47417');
g.players[0].active.damage=g.players[0].active.hp-10;
const p=open(g),opt=p.getPokemonActions('ai',g.players[1].active.id).find(x=>x.kind==='attack'&&x.action.attackIndex===witness.i);
assert(opt?.ok??opt?.enabled);
assert(p.dispatch('ai',opt.action).ok);
const pending=p.getSnapshot();
assert(pending.pendingReferenceChoice?.kind===ability.plan.mechanic&&pending.pendingReferenceChoice.playerId==='you');
const cases=[];
for(const decision of ['use','skip']){
  const q=open(pending),a={type:'resolve_reference_choice',recoveryDecision:decision};assert(q.canDispatch('you',a));assert(E.getLegalActions(pending,'you').actions.some(x=>x.type===a.type&&x.recoveryDecision===decision));assert(q.dispatch('you',a).ok);
  const after=q.getSnapshot();
  for(const id of recovered)assert(after.players[0][decision==='use'?'hand':'discard'].some(c=>c.id===id));
  assert.deepEqual(Array.from(S.identities(after)),ids);
  cases.push({decision,after});
}
return {pending,cases,recovered};
}

function capture50145(){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx={window:{},console,performance,Math,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca,S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records,record=c=>E.getReferenceEffectRecord(c);
const exact=all.find(r=>r.officialCardId==='50145'),ability=exact.abilities.find(a=>a.plan.mechanic==='PASSIVE_DECK_DISCARD_REACTION');
assert(ability&&ability.plan.amount===8);
const legal=all.filter(r=>r.category==='pokemon'&&r.facts.basic&&!r.abilities.length&&r.attacks.every(a=>a.plan));
const witness=legal.flatMap(r=>r.attacks.map((a,i)=>({r,a,i}))).find(({a})=>a.plan.mechanic==='ATTACK_DISCARD_OPPONENT_DECK_TOP'&&a.plan.amount>0&&!a.plan.supporterName&&!a.plan.supporterPrism&&a.cost.filter(t=>t!=='無色').every(t=>t===a.cost.find(v=>v!=='無色')));
assert(witness,'NO_AUTHENTIC_BASIC_MILL_WITNESS');
const parent=all.find(r=>r.category==='pokemon'&&r.facts.basic&&r.name===exact.facts.evolvesFrom&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const defender=legal.find(r=>r.name!==witness.r.name&&r.name!==parent?.name&&r.facts.hp>2*Number(witness.a.damage||0)&&!r.facts.weakness?.types.some(t=>witness.r.facts.types.includes(t)));
const type=witness.a.cost.find(t=>t!=='無色')||'鋼';
const energy=all.find(r=>r.name==='基本'+type+'エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
assert(parent&&defender&&energy&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[exact,4],[parent,4],[witness.r,4],[defender,4],[energy,20],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  assert.equal(new Set(rows.map(([r])=>r.name)).size,rows.length);
  d.id='exact-ferrothorn-'+i;d.name='Exact Ferrothorn qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const frame=S.create(E,manifest,{cardName:witness.r.deckName,category:'pokemon',officialCardId:witness.r.officialCardId,kind:'attack',index:witness.i,plan:witness.a.plan,cost:witness.a.cost,locations:[{deck:0}],fixtureRequirements:[{side:1,zone:'active',printId:defender.officialCardId},{side:1,zone:'deck',printId:exact.officialCardId}]});
assert(!frame.blocked,JSON.stringify(frame));
const open=g=>{let state=JSON.parse(JSON.stringify(g));const p=E.createUIPort({getGame:()=>state,setGame:x=>state=x});assert(p.loadGame(state).ok);return p;};
const original=frame.game,ids=Array.from(S.identities(original));
const g=JSON.parse(JSON.stringify(original)),[own,other]=g.players;
const targets=other.deck.filter(c=>record(c).officialCardId==='50145'),normal=other.deck.filter(c=>record(c).officialCardId!=='50145');
assert(targets.length&&normal.length>=witness.a.plan.amount&&own.deck.length>=8);
other.deck=[targets[0],...normal,...targets.slice(1)];
const expected=own.deck.slice(0,8).map(c=>c.id),p=open(g),option=S.option(E,p,frame);
assert(option?.ok??option?.enabled);assert(E.getLegalActions(g,'you').actions.some(x=>x.type===option.action.type&&x.attackIndex===option.action.attackIndex));assert(p.dispatch('you',option.action).ok);
const after=p.getSnapshot(),events=after.history.filter(h=>h.details?.mechanic===ability.plan.mechanic&&h.details?.effectId===ability.effectId);
assert.equal(events.length,1);assert.deepEqual(Array.from(events[0].details.cardIds),expected);assert.deepEqual(Array.from(S.identities(after)),ids);
return {before:g,after,option,expected,source:g.players[0].active.id,effectId:ability.effectId};
}
const entries={'47462':{mechanic:'PASSIVE_HIT_NAMED_BENCH',run:capture47462},'47846':{mechanic:'MASS_ATTACHED_ENERGY_MOVE',run:capture47846},'47750':{mechanic:'PASSIVE_OPENING_ACTIVE_EXCEPTION',run:capture47750},'47417':{mechanic:'PASSIVE_TEAM_KO_ENERGY_RETURN',run:capture47417},'50145':{mechanic:'PASSIVE_DECK_DISCARD_REACTION',run:capture50145}};
function capture(r,kind,e){
 const id=String(r.officialCardId),entry=entries[id];
 if(kind!=='ability'||!entry)return null;
 assert.equal(e.plan.mechanic,entry.mechanic);
 const proof=entry.run();
 assert(proof);
 return {r,kind,e,sourceId:id,game:proof.pending||proof.before||proof.game,finalSix:{id,proof}};
}
module.exports={capture};
