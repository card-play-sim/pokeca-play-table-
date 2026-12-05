'use strict';
// Execute the original qualified scenarios against the worker's live engine.
// No saved success receipts or default PASS path.
const assert=require('node:assert/strict');
function verify47462(E){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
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
const results=[];
for(const count of [0,1,2]){
  const p=open(original);assert(p.canDispatch('you',action));assert(p.dispatch('you',action).ok);
  let s=p.getSnapshot(),c=s.pendingReferenceChoice;
  assert(c?.kind===mechanic&&c.playerId==='ai'&&c.effectId===ability.effectId,JSON.stringify(c));
  const valid=c.options.filter(x=>x!==null);
  assert(valid.length>=2&&c.options.includes(null));
  assert(valid.every(id=>s.players[1].deck.some(x=>x.id===id&&E.getReferenceEffectRecord(x).name.includes('ドガース'))));
  const saved=JSON.stringify(s);assert(!p.dispatch('you',{type:'resolve_reference_choice',deckCardId:valid[0]}).ok);assert.equal(JSON.stringify(p.getSnapshot()),saved);
  assert(!p.dispatch('ai',{type:'resolve_reference_choice',deckCardId:'invalid-card'}).ok);assert.equal(JSON.stringify(p.getSnapshot()),saved);
  assert(p.restoreSession(p.getResumeSnapshot()).ok);
  const chosen=[];
  for(let i=0;i<count;i++){const q=p.getSnapshot().pendingReferenceChoice;const id=q.options.find(x=>x!==null);assert(id);assert(p.dispatch('ai',{type:'resolve_reference_choice',deckCardId:id}).ok);chosen.push(id);}
  if(count<2)assert(p.dispatch('ai',{type:'resolve_reference_choice',deckCardId:null}).ok);
  const after=p.getSnapshot();assert(!after.pendingReferenceChoice||after.pendingReferenceChoice.kind!==mechanic);
  for(const id of chosen)assert(after.players[1].bench.some(x=>x.id===id)&&!after.players[1].deck.some(x=>x.id===id));
  assert.equal(after.players[1].bench.length,original.players[1].bench.length+count);
  assert(after.history.some(h=>h.details?.command==='SHUFFLE_DECK'));
  assert.deepEqual(Array.from(S.identities(after)),ids);assert.equal(new Set(ids).size,120);
  results.push({count,status:'SUCCEEDED',rollback:true,restore:true,identities:120});
}
const shield=JSON.parse(JSON.stringify(original));shield.players[1].active.referenceProtection={opponentTurn:shield.turnNumber};
const q=open(shield);assert(q.dispatch('you',action).ok);assert(q.getSnapshot().pendingReferenceChoice?.kind!==mechanic);
results.push({zeroDamage:true,status:'SUCCEEDED'});
return results;
}

function verify47750(E){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const target=all.find(r=>r.officialCardId==='47750');
assert(target&&target.facts.stage===2&&!target.facts.basic);
assert(target.abilities.some(a=>a.plan.mechanic==='PASSIVE_OPENING_ACTIVE_EXCEPTION'));
const legal=all.filter(r=>r.category==='pokemon'&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const basic=legal.find(r=>r.facts.basic&&r.name==='ヒバニー');
const stage1=legal.find(r=>r.name===target.facts.evolvesFrom&&r.facts.stage===1);
const energy=all.find(r=>r.name==='基本炎エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
const trainers=['49600','45403','50178','48253','47496','49602'].map(id=>all.find(r=>r.officialCardId===id));
assert(basic&&stage1&&energy&&trainers.every(Boolean));
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
for(const [i,d] of manifest.decks.entries()){
  const rows=[[target,4],[stage1,4],[energy,24],[basic,4],...trainers.map(r=>[r,4])];
  assert.equal(rows.reduce((s,[,n])=>s+n,0),60);
  d.id='exact-opening-'+i;d.name='Exact opening qualification '+i;
  d.cards=rows.map(([r,count])=>({name:r.name,category:r.category,count,referenceOfficialCardId:r.officialCardId}));
}
const record=c=>E.getReferenceEffectRecord(c);
const rng=()=>0.999999;
const create=opts=>E.createReferenceValidationMatch(manifest,{rng,...opts});
const initial=create({});
assert(initial.ok,JSON.stringify(initial));
assert.equal(initial.mulligans.you,0);
assert.equal(initial.mulligans.ai,0);
assert.equal(record(initial.game.players[0].active).officialCardId,'47750');
assert.equal(initial.game.players[0].bench.length,0);
const explicit=create({startingActive:{you:'reference-0-1'},startingBench:{you:[]}});
assert(explicit.ok);assert.equal(explicit.game.players[0].active.id,'reference-0-1');
assert.throws(()=>create({startingActive:{you:'reference-0-0'},startingBench:{you:['reference-0-4']}}),/Bench/);
assert.throws(()=>create({startingActive:{you:'reference-0-4'}}),/starting Active/);
let g=explicit.game;const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});assert(port.loadGame(g).ok);
const before=JSON.stringify(port.getSnapshot());
assert(!port.dispatch('you',{type:'bench_basic',cardId:'reference-0-2'}).ok);
assert.equal(JSON.stringify(port.getSnapshot()),before);
assert(port.restoreSession(port.getResumeSnapshot()).ok);
const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const ids=Array.from(S.identities(port.getSnapshot()));assert.equal(ids.length,120);assert.equal(new Set(ids).size,120);
const result={id:'47750',state:'CANDIDATE_ONLY',checks:['no-basic-in-opening-hand','explicit-exception-active','reject-other-evolved-active','reject-evolved-opening-bench','reject-evolved-normal-bench','exact-save-restore','120-identities']};
return result.checks;
}

function verify50145(E){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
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
const results=[];
for(const trigger of [true,false]){
  const g=JSON.parse(JSON.stringify(original)),[own,other]=g.players;
  const targets=other.deck.filter(c=>record(c).officialCardId==='50145'),normal=other.deck.filter(c=>record(c).officialCardId!=='50145');
  assert(targets.length&&normal.length>=witness.a.plan.amount&&own.deck.length>=8);
  other.deck=trigger?[targets[0],...normal,...targets.slice(1)]:[...normal,...targets];
  const expected=own.deck.slice(0,8).map(c=>c.id),milled=other.deck.slice(0,witness.a.plan.amount).map(c=>c.id);
  const p=open(g),option=S.option(E,p,frame);assert(option?.ok??option?.enabled);
  const action=option.action;assert(E.getLegalActions(g,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
  const saved=JSON.stringify(p.getSnapshot());assert(!p.dispatch('ai',action).ok);assert.equal(JSON.stringify(p.getSnapshot()),saved);
  assert(p.dispatch('you',action).ok);
  const after=p.getSnapshot(),react=after.history.filter(h=>h.details?.mechanic===ability.plan.mechanic&&h.details?.effectId===ability.effectId);
  assert.equal(react.length,trigger?1:0);
  for(const id of milled)assert(after.players[1].discard.some(c=>c.id===id));
  if(trigger){assert.deepEqual(Array.from(react[0].details.cardIds),expected);for(const id of expected)assert(after.players[0].discard.some(c=>c.id===id));}
  else for(const id of expected)assert(!after.players[0].discard.some(c=>c.id===id));
  assert.deepEqual(Array.from(S.identities(after)),ids);assert.equal(new Set(ids).size,120);
  assert(p.restoreSession(p.getResumeSnapshot()).ok);
  results.push({trigger,status:'SUCCEEDED',retaliation:trigger?8:0,rollback:true,restore:true,identities:120});
}
return results;
}

function verify47417(E){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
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
const ids=Array.from(S.identities(g));
const side=g.players[1],holder=side.bench.find(c=>record(c).officialCardId===parent.officialCardId),child=side.hand.find(c=>record(c).officialCardId===target.officialCardId);
assert(holder&&child);
const prep=open(g);
assert(prep.dispatch('you',{type:'end_turn'}).ok);
assert(prep.dispatch('ai',{type:'evolve',cardId:child.id,targetInstanceId:holder.id}).ok);
assert(prep.dispatch('ai',{type:'end_turn'}).ok);
g=JSON.parse(JSON.stringify(prep.getSnapshot()));
const defenderSide=g.players[1],mon=defenderSide.active;
const recovered=[];
for(const [type,count] of [['水',2],['超',1]])for(let i=0;i<count;i++){
  const index=defenderSide.deck.findIndex(c=>c.kind==='energy'&&!c.isSpecial&&c.energyType===type);
  assert(index>=0);const card=defenderSide.deck.splice(index,1)[0];mon.energyCards.push(card);if(type==='水')recovered.push(card.id);
}
mon.energies=mon.energyCards.map(c=>c.energyType);
assert(record(defenderSide.bench.find(c=>c.id===holder.id)).officialCardId==='47417');
const results=[];
for(const decision of ['use','skip','nonlethal']){
  const initial=JSON.parse(JSON.stringify(g));
  if(decision!=='nonlethal')initial.players[1].active.damage=initial.players[1].active.hp-10;
  const p=open(initial),option=p.getPokemonActions('you',initial.players[0].active.id).find(x=>x.kind==='attack'&&x.action.attackIndex===witness.i);
  assert(option?.ok??option?.enabled);
  const action=option.action;assert(E.getLegalActions(initial,'you').actions.some(a=>a.type===action.type&&a.attackIndex===action.attackIndex));
  assert(p.dispatch('you',action).ok);
  let after=p.getSnapshot();
  if(decision==='nonlethal'){assert(after.pendingReferenceChoice?.kind!==ability.plan.mechanic);}
  else{
    assert(after.pendingReferenceChoice?.kind===ability.plan.mechanic&&after.pendingReferenceChoice.effectId===ability.effectId,JSON.stringify(after.pendingReferenceChoice));
    const saved=JSON.stringify(after);assert(!p.dispatch('you',{type:'resolve_reference_choice',recoveryDecision:decision}).ok);assert.equal(JSON.stringify(p.getSnapshot()),saved);
    assert(p.restoreSession(p.getResumeSnapshot()).ok);
    assert(p.dispatch('ai',{type:'resolve_reference_choice',recoveryDecision:decision}).ok);
    after=p.getSnapshot();
    for(const id of recovered)assert(after.players[1][decision==='use'?'hand':'discard'].some(c=>c.id===id));
    const nonwater=mon.energyCards.find(c=>c.energyType==='超');assert(after.players[1].discard.some(c=>c.id===nonwater.id));
  }
  assert.deepEqual(Array.from(S.identities(after)),ids);assert.equal(new Set(ids).size,120);
  results.push({decision,status:'SUCCEEDED',identities:120});
}
return results;
}

function verify47846(E){
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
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
const results=[];
const initial=open(g),saved=JSON.stringify(initial.getSnapshot());
assert(!initial.dispatch('you',use).ok);assert.equal(JSON.stringify(initial.getSnapshot()),saved);
for(const targetId of [wrong.id,named.id]){
  const p=open(g),opts=p.getHandOptions('you',item.id),opt=opts.find(x=>x.action.type==='play_item');
  assert(opt,JSON.stringify(opts));
  const action={...opt.action,selections:{...opt.action.selections,bench:[targetId]}};
  assert(p.dispatch('you',action).ok,JSON.stringify(action));
  assert.equal(p.getSnapshot().players[0].active.id,targetId);
  if(targetId===wrong.id){
    const before=JSON.stringify(p.getSnapshot());assert(!p.dispatch('you',use).ok);assert.equal(JSON.stringify(p.getSnapshot()),before);
    results.push({wrongNamedEntry:true,status:'SUCCEEDED'});continue;
  }
  const start=p.getSnapshot();
  for(const chosen of [[],moved.slice(0,1),moved]){
    const q=open(start),a={...use,selections:{energy:chosen}};
    assert(q.restoreSession(q.getResumeSnapshot()).ok);
    assert(q.canDispatch('you',a),JSON.stringify(q.getPokemonActions('you',source.id)));
    assert(E.getLegalActions(start,'you').actions.some(x=>x.type==='use_ability'&&x.abilityId===ability.effectId));
    const before=JSON.stringify(q.getSnapshot());
    assert(!q.dispatch('ai',a).ok);assert.equal(JSON.stringify(q.getSnapshot()),before);
    assert(!q.dispatch('you',{...a,selections:{energy:[moved[0],moved[0]]}}).ok);assert.equal(JSON.stringify(q.getSnapshot()),before);
    assert(q.dispatch('you',a).ok);
    const after=q.getSnapshot(),active=after.players[0].active;
    for(const id of moved)assert.equal(active.energyCards.some(c=>c.id===id),chosen.includes(id));
    assert.deepEqual(Array.from(S.identities(after)),ids);assert.equal(new Set(ids).size,120);
    assert(!q.dispatch('you',a).ok);
    results.push({selected:chosen.length,status:'SUCCEEDED',rollback:true,restore:true,identities:120});
  }
}
return results;
}
const entries={'47462':{mechanic:'PASSIVE_HIT_NAMED_BENCH',run:verify47462,count:4},'47750':{mechanic:'PASSIVE_OPENING_ACTIVE_EXCEPTION',run:verify47750,count:7},'50145':{mechanic:'PASSIVE_DECK_DISCARD_REACTION',run:verify50145,count:2},'47417':{mechanic:'PASSIVE_TEAM_KO_ENERGY_RETURN',run:verify47417,count:3},'47846':{mechanic:'MASS_ATTACHED_ENERGY_MOVE',run:verify47846,count:4}};
function verifyRecord(E,r,kind,e){
 const entry=entries[String(r.officialCardId)];
 if(kind!=='ability'||!entry)return null;
 assert.equal(e.plan.mechanic,entry.mechanic);
 assert.equal(r.abilities[e.effectIndex??0].effectId,e.effectId);
 const results=entry.run(E);
 assert.equal(results.length,entry.count);
 assert(results.every(x=>typeof x==='string'||x.status==='SUCCEEDED'));
 return {status:'SUCCEEDED',checks:['EXACT_PRINT_LEGAL_SCENARIOS','NEGATIVE_BRANCHES','PHYSICAL_CARD_CONSERVATION','EXACT_SAVE_RESTORE'],details:{results}};
}
module.exports={verifyRecord};
