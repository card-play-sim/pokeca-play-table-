'use strict';
// EARLY-MXNXT-001 research only; canonical synthetic fixtures, not training or release.
const fs=require('node:fs'),assert=require('node:assert/strict');
function patch(source,helper){
 const once=(a,b)=>{assert.equal(source.split(a).length,2,'patch anchor: '+a);source=source.replace(a,()=>b)};
 const profile="energy: {}, evolutionLines: {} };";
 once(profile,"energy: {}, evolutionLines: {}, attackRoutes: [] };");
 const entry="    if (card.kind !== 'pokemon') continue;";
 once(entry,entry+`
    const route={name:card.species||card.name,from:card.evolvesFrom||null,stage:card.stage??(card.basic?0:1),
      tera:card.teraBenchProtection===true,attacks:(card.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=4&&Number(a.damage)>=120&&!a.plan?.costOverride).map(a=>({cost:[...a.cost],damage:Number(a.damage)}))};
    if(route.name&&!profile.attackRoutes.some(x=>JSON.stringify(x)===JSON.stringify(route)))profile.attackRoutes.push(route);`);
 const anchor="function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate}){";
 once(anchor,helper+'\n'+anchor);
 const tree="  return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});";
 once(tree,`  const prepared=chooseMainAttackAttachment(input,normal,runtime,expired);
  if(prepared!==normal)onProgress(prepared,{reason:'typed_main_attack_development',transitions:0,depth:0});
  return chooseTreeCandidate(input,prepared,runtime,{expired,evaluate,onProgress,onEvaluate});`);
 return source;
}
function make(src){const box={};new Function('window','self','globalThis','performance',src)(box,box,box,{now:()=>Date.now()});return box.Pokeca}
function choose(e,g){
 const input=e.getAIPolicyOptions(g,'ai'),before=JSON.stringify(g),start=Date.now(),receipts=[];
 const a=e.chooseTeacherProCandidate(input,{expired:()=>Date.now()-start>=950,evaluate:(s,id)=>{try{return evaluateTeacherBoard(s,id).value}catch{return 0}},onProgress:(a,r)=>receipts.push({a,r})});
 assert(input.legalActions.includes(a));assert.equal(JSON.stringify(g),before);
 assert(!Object.hasOwn(input.observation,'referenceRngState'));assert(!input.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=='ai'&&(p.hand?.length||p.strategyDeckProfile)));
 return {a,receipts,ms:Date.now()-start};
}
const browserCases=[];
async function fixture(e,mode){
 const rec=e.getReferenceEffectCatalog({includeExtensions:true}).records;
 const entries=[['45770',4],['45771',3],['45772',3],['45746',2],['49412',2],['46033',1],['49463',15],['49460',15],['49465',15]];
 const cards=entries.map(([id,count])=>{const r=rec.find(r=>r.officialCardId===id);assert(r,id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id}});
 let n=123;let g=e.createReferenceValidationMatch({decks:[{id:'a',name:'a',cards},{id:'b',name:'b',cards}]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296},firstPlayer:'ai',firstDeck:0}).game;
 assert(g);
 const p=()=>g.players.find(x=>x.id==='ai'),q=()=>g.players.find(x=>x.id==='you');
 const ident=c=>c.validationReference?.officialCardId;
 const take=(side,id)=>{for(const zone of [side.hand,side.deck]){const i=zone.findIndex(c=>ident(c)===id);if(i>=0)return zone.splice(i,1)[0]}throw Error('missing '+id)};
 const place=(side,id)=>{if(ident(side.active)===id)return;const i=side.bench.findIndex(c=>ident(c)===id);const c=i>=0?side.bench.splice(i,1)[0]:take(side,id);if(side.active)side.bench.push(side.active);Object.assign(c,{cardId:c.id,enteredTurn:0,damage:0,energyCards:[],energies:[],tools:[]});side.active=c};
 const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v}});
 const turn=(actor,t)=>{g.turnPlayer=actor;g.turnNumber=t;g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;g.attackUsed=false;g.retreatUsed=false;const s=g.players.find(x=>x.id===actor);s.turnLimits={supporterUsed:false,abilityUses:{}};s.normalEnergyAttached=false};
 const act=(actor,predicate)=>{const a=e.getLegalActions(g,actor).actions.find(predicate);assert(a,'missing legal action '+actor);const r=port.dispatch(actor,a);assert(r.ok,JSON.stringify(r.errors));return a};
 const evolve=(actor,id,t)=>{turn(actor,t);const s=g.players.find(x=>x.id===actor),c=take(s,id);s.hand.push(c);act(actor,a=>a.type==='evolve'&&a.cardId===c.id&&a.targetInstanceId===s.active.id)};
 place(p(),'45770');place(q(),'45770');evolve('you','45771',4);evolve('you','45772',6);
 turn('ai',3);p().hand.push(take(p(),'49463'));act('ai',a=>a.type==='attach_energy'&&a.target==='active'&&p().hand[a.cardIndex].energyType==='超');
 if(['stage1','stage2','crystal','win','benchKO','benchPressure'].includes(mode))evolve('ai','45771',5);
 if(['stage2','crystal','win','benchKO','benchPressure'].includes(mode))evolve('ai','45772',7);
 turn('ai',9);
 p().deck.push(...p().hand.splice(0));
 if(mode==='basic')for(const id of ['45771','45772'])p().hand.push(take(p(),id));
 if(mode==='stage1')p().hand.push(take(p(),'45772'));
 if(['crystal','benchKO','benchPressure'].includes(mode)){const c=take(p(),'46033');p().hand.push(c);act('ai',a=>a.type==='attach_tool'&&a.cardId===c.id&&a.targetInstanceId===p().active.id)}
 if(['benchKO','benchPressure'].includes(mode)){
   // A ready active attacker plus an unfinished reserve. The actual match
   // log does not expose the full state: this is a related synthetic fixture.
   let reserve=p().bench.find(c=>ident(c)==='45770');
   if(!reserve){const c=take(p(),'45770');p().hand.push(c);act('ai',a=>a.type==='bench_basic'&&a.cardId===c.id);reserve=p().bench.find(c=>ident(c)==='45770');}
   assert(reserve);
   const index=p().bench.findIndex(c=>c.id===reserve.id);
   p().hand.push(take(p(),'49463'));
   act('ai',a=>a.type==='attach_energy'&&a.target===index&&p().hand[a.cardIndex].energyType==='超');
   p().normalEnergyAttached=false; // next own turn after initial attachment
   turn('ai',11);
   if(mode==='benchKO'){
     if(!q().bench.length){turn('you',10);const c=take(q(),'45770');q().hand.push(c);act('you',a=>a.type==='bench_basic'&&a.cardId===c.id);turn('ai',11);}
     q().active.damage=q().active.hp-60;
   }
 }
 if(mode==='basicHiddenReverse'){p().hand.push(take(p(),'49460'));p().hand.push(take(p(),'49465'));}
 else{p().hand.push(take(p(),'49465'));if(mode!=='noFlame')p().hand.push(take(p(),'49460'));}
 if(mode==='win'){q().active.damage=q().active.hp-1;q().deck.push(...q().bench.splice(0));}
 if(mode==='basic'||mode==='stage1')p().active.enteredTurn=g.turnNumber;
 const sequence=[];
 // Resolve RECON through actual engine dispatch, then require the expected attachment.
 for(let step=0;step<8;step++){
   const row=choose(e,g);
   if(process.env.EARLY_BROWSER_FIXTURES&&step===0){
     const input=e.getAIPolicyOptions(g,'ai');
     browserCases.push({mode,input,expected:row.a});
   }
   // In the improved reserve cases, reorder both hidden decks/prizes and
   // replace one opponent hand card with one of their hidden deck cards.
   // The projected menu and selected action must remain identical.
   let hiddenInvariant=null;
   if(['benchKO','benchPressure'].includes(mode)&&step===0){
     const altered=JSON.parse(JSON.stringify(g));
     for(const side of altered.players){side.deck.reverse();side.prizeCards.reverse();}
     const foe=altered.players.find(x=>x.id==='you');
     if(foe.hand.length&&foe.deck.length)[foe.hand[0],foe.deck[0]]=[foe.deck[0],foe.hand[0]];
     assert.equal(JSON.stringify(e.getAIPolicyOptions(altered,'ai')),JSON.stringify(e.getAIPolicyOptions(g,'ai')));
     assert.equal(JSON.stringify(choose(e,altered).a),JSON.stringify(row.a));
     hiddenInvariant=true;
   }
   const selected=row.a.type==='attach_energy'?p().hand[row.a.cardIndex].energyType:null;
   const legal=e.getAIPolicyOptions(g,'ai').legalActions;
   const receipt={mode,hiddenInvariant,type:row.a.type,target:row.a.target??null,targetName:row.a.type==='attach_energy'?(row.a.target==='active'?p().active:p().bench[row.a.target])?.name:null,selected,ms:row.ms,progress:row.receipts.map(x=>x.r.reason),legal:legal.map(a=>({type:a.type,energy:a.type==='attach_energy'?p().hand[a.cardIndex].energyType:null,target:a.target}))};
   const wasPending=Boolean(g.pendingReferenceChoice);
   const result=await e.chooseAndDispatch(port,'ai',()=>row.a);assert(result.ok,JSON.stringify(result.errors));receipt.audit=result.transitionAudit?.ok??null;assert(receipt.audit===true);
   sequence.push(receipt);
   if(['benchKO','benchPressure'].includes(mode)&&row.a.type==='attach_energy'){
     const priorDamage=q().active.damage||0,priorTarget=q().active.id,priorHP=q().active.hp;
     const follow=choose(e,g);
     assert.equal(follow.a.type,'attack_turn',JSON.stringify({mode,follow:follow.a}));
     const dispatched=await e.chooseAndDispatch(port,'ai',()=>follow.a);
     assert(dispatched.ok&&dispatched.transitionAudit?.ok===true,JSON.stringify(dispatched.errors));
     const still=q().active?.id===priorTarget;
     const ko=!still||q().active.damage>=priorHP;
     const dealt=still?(q().active.damage||0)-priorDamage:priorHP-priorDamage;
     assert(mode==='benchKO'?ko:dealt===200,JSON.stringify({mode,ko,dealt,follow:follow.a}));
     receipt.followup={type:follow.a.type,attackIndex:follow.a.attackIndex,ms:follow.ms,ko,dealt,audit:true};
   }
   if(mode==='stage1'&&(row.a.type==='use_ability'||wasPending))continue;
   return {...receipt,sequence};
 }
 throw Error('RECON sequence did not resolve: '+JSON.stringify(sequence));
}
const helper="function chooseMainAttackAttachment(input,normal,runtime,expired){\n  const g=input.observation,actor=g?.turnPlayer;\n  if(!g?.referenceEffectValidation||g.pendingPrizeSelection||g.pendingReferenceChoice||\n     !['attach_energy','attach_tool','attack_turn','end_turn'].includes(normal?.type)||\n     !input.legalActions.includes(normal)||Object.hasOwn(g,'referenceRngState')||\n     g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return normal;\n  const own=g.players.find(p=>p.id===actor),enemy=g.players.find(p=>p.id!==actor);\n  if(!own?.active||!enemy?.active||own.prizes<=2||enemy.prizes<=2||expired())return normal;\n  const name=c=>c.species||c.name;\n  const visible=field(own).concat(own.hand.filter(c=>c.kind==='pokemon'));\n  const descriptor=c=>({name:name(c),from:c.evolvesFrom||null,stage:c.stage??(c.basic?0:1),\n    tera:runtime.record(c)?.facts?.teraBenchProtection===true,\n    attacks:(c.attacks||[]).filter(a=>Array.isArray(a.cost)&&a.cost.length<=4&&Number(a.damage)>=120&&!a.plan?.costOverride).map(a=>({cost:a.cost,damage:Number(a.damage)}))});\n  const routes=visible.map(descriptor).concat(own.strategyDeckProfile?.attackRoutes||[]);\n  const jam=runtime.record(g.stadium)?.mainPlan?.mechanic==='JAMMING';\n  const discount=tools=>jam?0:(tools||[]).reduce((n,t)=>{const p=runtime.record(t)?.mainPlan;return n+(p?.mechanic==='TOOL_TERA_ANY_COST_DISCOUNT'?p.amount:0)},0);\n  function missing(cost,units){\n    const typed=cost.filter(t=>!colorless(t));let best=cost.length;\n    function visit(i,pool,matched){\n      if(i===typed.length){best=Math.min(best,typed.length-matched+Math.max(0,cost.length-typed.length-pool.length));return}\n      visit(i+1,pool,matched);\n      pool.forEach((unit,j)=>{if(unit.includes(typed[i]))visit(i+1,pool.filter((_,k)=>j!==k),matched+1)});\n    }\n    visit(0,units,0);return best;\n  }\n  function distance(target,r){\n    if(r.name===name(target))return 0;\n    if(r.from===name(target)&&r.stage>(target.stage??0))return 1;\n    if(r.stage===2&&(target.stage??0)===0&&routes.some(m=>m.stage===1&&m.name===r.from&&m.from===name(target)))return 2;\n    return Infinity;\n  }\n  function score(a){\n    const energy=a.type==='attach_energy'?own.hand[a.cardIndex]:null;\n    const tool=a.type==='attach_tool'?own.hand.find(c=>id(c)===a.cardId):null;\n    const target=tool?field(own).find(c=>id(c)===a.targetInstanceId):a.target==='active'?own.active:own.bench[a.target];\n    if(!target||energy&&(!energy.energyType||energy.isSpecial||energy.special||energy.cardType==='SPECIAL_ENERGY')||\n       !energy&&!tool||tool&&runtime.record(tool)?.mainPlan?.mechanic!=='TOOL_TERA_ANY_COST_DISCOUNT')return 0;\n    let best=0;\n    for(const r of routes){\n      if(expired())return 0;\n      const steps=distance(target,r);if(!Number.isFinite(steps))continue;\n      if(steps&&(target.energyCards||[]).some(e=>e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY'))continue;\n      const before=runtime.energyUnits(target);\n      const after=energy?runtime.energyUnits({...target,energyCards:[...(target.energyCards||[]),energy]}):before;\n      for(const move of r.attacks){\n        if(!move.cost.every(t=>colorless(t)||['草','炎','水','雷','超','闘','悪','鋼'].includes(t)))continue;\n        const d=r.tera?discount(target.tools):0;\n        const nd=r.tera?discount(tool?[...(target.tools||[]),tool]:target.tools):0;\n        const old=Math.max(0,missing(move.cost,before)-d),next=Math.max(0,missing(move.cost,after)-nd);\n        if(next>=old)continue;\n        best=Math.max(best,Math.min(300,move.damage)*(1/(1+steps+next)-1/(1+steps+old))*(target===own.active?1.15:1));\n      }\n    }\n    return best;\n  }\n  const direct=input.legalActions.filter(a=>a.type==='attack_turn').slice(0,8);let damage=0;const knockouts=[];\n  for(const a of direct){\n    if(expired())return normal;\n    const h=runtime.previewAIAttack(g,actor,a,{evaluateKnockout:true,publicEnergyMove:true});\n    if(!h.exact||h.win)return normal;\n    if(h.damage>=hp(enemy.active))knockouts.push({move:a,hit:h});\n    damage=Math.max(damage,h.damage||0);\n  }\n  const ranked=input.legalActions.filter(a=>['attach_energy','attach_tool'].includes(a.type)).map(a=>({a,s:score(a)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s);\n  const top=ranked[0];if(!top||top.a===normal||top.s<=score(normal)+0.001||expired())return normal;\n  function immediate(a){\n    const next=runtime.previewAITransition(g,actor,a,{tactical:true});\n    if(!next)return null;\n    let best=0,win=false,keptKO=knockouts.length===0;\n    // previewAIOptions deliberately omits attacks requiring selection,\n    // including counter allocations. Revalidate the ORIGINAL public attack\n    // selections on the isolated successor through canonical preflight.\n    const moves=runtime.previewAIOptions(next,actor,{attacks:8,preparations:0,publicEnergyMove:true}).moves.slice();\n    for(const move of direct){\n      if(expired())return null;\n      const check=runtime.preflight(next,actor,move);\n      if(check.handled&&!check.errors.length&&!moves.some(m=>JSON.stringify(m)===JSON.stringify(move)))moves.push(move);\n    }\n    for(const move of moves){\n      if(expired())return null;\n      const h=runtime.previewAIAttack(next,actor,move,{evaluateKnockout:true,publicEnergyMove:true});\n      if(h.exact){best=Math.max(best,h.damage||0);win=win||h.win===true;\n        if(knockouts.some(k=>JSON.stringify(k.move)===JSON.stringify(move)&&h.damage>=k.hit.damage&&(h.prizes??0)>=(k.hit.prizes??0)))keptKO=true;}\n    }\n    return {damage:best,win,keptKO};\n  }\n  const next=immediate(top.a);\n  if(!next||!next.keptKO||next.damage<damage||expired())return normal;\n  if(['attach_energy','attach_tool'].includes(normal.type)){\n    const old=immediate(normal);\n    if(!old||old.win&&!next.win||old.damage>next.damage)return normal;\n  }\n  return top.a;\n}";
const git=require('node:child_process').execFileSync;
const base='212011e437259e4ef9f1b0e068b9091518717d26';
try{git('git',['cat-file','-e',base]);}catch{git('git',['fetch','--depth=1','origin',base],{stdio:'inherit'});}
const strategy=git('git',['show',base+':engine/pokeca_ai_strategy.cjs'],{encoding:'utf8'}),bundle=git('git',['show',base+':ui/engine.bundle.js'],{encoding:'utf8',maxBuffer:128*1024*1024});
const installed=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),generated=fs.readFileSync('ui/engine.bundle.js','utf8');
assert.equal(installed,patch(strategy,helper),'installed source must match the audited patch');
assert.equal(bundle.split(strategy).length,2);
assert.equal(generated,bundle.replace(strategy,()=>installed),'only the audited strategy may change in generated bundle');
const old=make(bundle),candidate=make(generated);
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
(async()=>{
 if(process.env.EARLY_BROWSER_FIXTURES){
   for(const mode of ['basic','stage1','win','benchKO','benchPressure'])await fixture(candidate,mode);
   fs.writeFileSync(process.env.EARLY_BROWSER_FIXTURES,JSON.stringify(browserCases));
   return;
 }
 const rows=[];for(const mode of ['basic','basicHidden','basicHiddenReverse','stage1','stage2','noFlame','crystal','win','benchKO','benchPressure'])rows.push({mode,baseline:await fixture(old,mode),candidate:await fixture(candidate,mode)});
 console.log(JSON.stringify(rows,null,2));
 for(const {mode,candidate:c} of rows){
   if(['basic','basicHidden','basicHiddenReverse','stage1','stage2'].includes(mode))assert(c.type==='attach_energy'&&c.selected==='炎'&&c.target==='active',JSON.stringify(c));
   if(['benchKO','benchPressure'].includes(mode))assert(c.type==='attach_energy'&&c.selected==='炎'&&c.target!=='active'&&c.targetName==='ドラメシヤ',JSON.stringify(c));
   if(mode==='stage1')assert(c.sequence[0].type==='use_ability'&&c.sequence.length>=2,JSON.stringify(c));
   if(mode==='noFlame')assert(c.selected!=='炎');
   if(mode==='crystal'||mode==='win')assert(c.type==='attack_turn',JSON.stringify(c));
   assert(c.sequence.every(step=>step.audit===true&&step.ms<=5000),JSON.stringify(c));
   if(['benchKO','benchPressure'].includes(mode))assert(c.hiddenInvariant===true&&c.followup?.audit===true&&c.followup.ms<=5000,JSON.stringify(c));
   assert(c.sequence.reduce((sum,step)=>sum+step.ms,0)+(c.followup?.ms||0)<=10000,JSON.stringify(c));
 }
 // A regression-only pass is not evidence that the new code improves play.
 assert(rows.some(({mode,baseline:b,candidate:c})=>['basic','basicHidden','basicHiddenReverse','stage1','stage2','benchKO','benchPressure'].includes(mode)&&c.selected==='炎'&&(b.selected!=='炎'||b.target!==c.target)),'No changed energy decision demonstrated');
 console.log('EARLY_MXNXT_001_RESEARCH_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
