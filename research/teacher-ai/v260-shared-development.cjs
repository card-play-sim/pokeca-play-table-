'use strict';
// Research descriptor only: jointly allocate known hand resources to distinct
// holders. No hidden draws, legal-action claims or future-turn guarantees.
const {rolePayment,roleInformation}=require('./v260-dynamic-roles.cjs');
const jid=c=>c?.id||c?.cardId||c?.instanceId;
const types=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
function planSharedDevelopment(g,actor,runtime,{expired=()=>false,maxRoutes=96,maxPairs=12000,maxEnergy=8,describeAttack=null}={}){
 if(expired()||!g?.referenceEffectValidation||g.status!=='active'||g.turnPlayer!==actor||g.pendingReferenceChoice||g.pendingPrizeSelection||
 Object.hasOwn(g,'referenceRngState')||!Array.isArray(g.players)||g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))return null;
 const p=g.players.find(x=>x.id===actor),o=g.players.find(x=>x.id!==actor);
 if(!p?.active||!o?.active||!Array.isArray(p.hand)||!Array.isArray(p.bench))return null;
 const field=[p.active,...p.bench].filter(c=>c&&c.hp>c.damage);
 if(new Set(field.map(jid)).size!==field.length||field.some(c=>!jid(c)))return null;
 const visibleEnergy=p.hand.map((c,i)=>({c,i})).filter(({c})=>c.kind==='energy'&&
  (describeAttack||!c.isSpecial&&!c.special&&c.cardType!=='SPECIAL_ENERGY'&&types.has(c.energyType)));
 if(!describeAttack&&(visibleEnergy.length>maxEnergy||visibleEnergy.length>10))return null;
 // Keep a bounded set of physical cards for joint allocation, preferring
 // type diversity before copies so that a large hand still yields plans.
 const usedTypes=new Set(), byType=visibleEnergy.filter(({c})=>{
  const type=c.energyType||runtime.record(c)?.mainPlan?.mechanic;
  if(usedTypes.has(type))return false;usedTypes.add(type);return true;
 });
 const energy=(describeAttack?[...byType,...visibleEnergy.filter(e=>!byType.includes(e))]:visibleEnergy).slice(0,Math.min(10,maxEnergy));
 const routes=[],support=[],unknown=[];
 for(const c of field){
  if(expired())return null;
  const print=runtime.record(c);
  if(roleInformation(print))support.push({holder:jid(c),kind:'information'});
  if(print?.abilities?.some(a=>a.plan?.commands?.includes('MOVE_DAMAGE_COUNTERS')&&!a.plan.selfKnockout))support.push({holder:jid(c),kind:'counterControl'});
  if(print?.attacks?.some(a=>a.plan?.mechanic==='ITEM_LOCK'))support.push({holder:jid(c),kind:'itemLock'});
  const chains=[{card:c,indices:[]}];
  for(let j=0;j<chains.length;j++){
   if(expired()||chains.length>maxRoutes)return null;
   const route=chains[j];if(route.indices.length>=2)continue;
   for(let k=0;k<p.hand.length;k++){
    const h=p.hand[k];
    if(h.kind==='pokemon'&&h.evolvesFrom&&h.evolvesFrom===(route.card.species||route.card.name)&&!route.indices.includes(k))chains.push({card:h,indices:[...route.indices,k]});
   }
  }
  for(const route of chains){
   const mon=route.indices.length?{...route.card,energyCards:c.energyCards||[],damage:c.damage}:c;
   if(!Number.isFinite(mon.hp)||mon.hp<=c.damage)continue;
   const r=runtime.record(mon),units=runtime.energyUnits(mon);
   if(!Array.isArray(units)||!units.every(Array.isArray))continue;
   for(const attack of r?.attacks||[]){
    if(expired())return null;
    if(attack.plan?.mechanic==='ITEM_LOCK')continue;
    const model=describeAttack?.(g,p,o,mon,attack,runtime,route.indices.length,c);
    const power=describeAttack?model?.potential??null:/^\d+$/.test(String(attack.damage))?Number(attack.damage):null;
    const cost=model?.cost??attack.cost,initial=rolePayment(cost,units);
    if((!describeAttack&&(!['VANILLA_DAMAGE','PHANTOM'].includes(attack.plan?.mechanic)||attack.plan?.costOverride))||power===null||!initial){
     unknown.push({holder:jid(c),attacker:r?.name,attack:attack.name});continue;
    }
    if(power<(describeAttack?12:90))continue;
    const lostInfo=route.indices.length>0&&roleInformation(print)&&!roleInformation(r);
    const prep=Math.max(route.indices.length,initial.total);
    const hits=Math.ceil((o.active.hp-o.active.damage)/power);
    if(!Number.isFinite(hits)||hits<1)continue;
    const allocations=[];
    for(let mask=0;mask<(1<<energy.length);mask++){
     if(expired())return null;
     const selected=energy.filter((e,i)=>mask&(1<<i));
     if(selected.length>initial.total)continue;
     const added=selected.flatMap(e=>describeAttack?runtime.energyUnits({...mon,energyCards:[e.c]}):[[e.c.energyType]]);
     const pay=rolePayment(cost,[...units,...added]);
     if(!pay||(describeAttack?initial.total-pay.total<selected.length:initial.total-pay.total!==selected.length))continue;
     const value=Math.min(300,power)/(1+prep+pay.total*1.2)/(1+.2*(hits-1))*(lostInfo?.65:1);
     allocations.push({mask,energyIndices:selected.map(e=>e.i),unfunded:pay.total,coloredUnfunded:pay.colored,value});
    }
    if(allocations.length){routes.push({holder:jid(c),holderName:c.name,attacker:r.name,attack:attack.name,depth:route.indices.length,evolutionIndices:route.indices,initialDeficit:initial.total,nominalDamage:power,nominalHits:hits,losesInformation:lostInfo,model,allocations});if(routes.length>maxRoutes)return null;}
   }
  }
 }
 const view=(r,a)=>({holder:r.holder,holderName:r.holderName,attacker:r.attacker,attack:r.attack,depth:r.depth,evolutionIndices:r.evolutionIndices,energyIndices:a.energyIndices,initialDeficit:r.initialDeficit,unfunded:a.unfunded,coloredUnfunded:a.coloredUnfunded,nominalDamage:r.nominalDamage,nominalHits:r.nominalHits,losesInformation:r.losesInformation,model:r.model,value:a.value});
 let best=null,pairs=0;
 const consider=(r,a,s,b)=>{
  const total=a.value+.45*(b?.value||0);
  const key=JSON.stringify([r.holder,r.attacker,r.attack,r.evolutionIndices,a.energyIndices,s?.holder,s?.attacker,s?.attack,s?.evolutionIndices,b?.energyIndices]);
  if(!best||total>best.value+1e-9||Math.abs(total-best.value)<=1e-9&&key<best.key)best={primary:view(r,a),reserve:s?view(s,b):null,value:total,key};
 };
 outer: for(const r of routes)for(const a of r.allocations){
  if(expired())return null;
  if(++pairs>maxPairs){if(!describeAttack)return null;break outer;}
  consider(r,a);
  for(const s of routes){
   if(s.holder===r.holder||s.evolutionIndices.some(i=>r.evolutionIndices.includes(i)))continue;
   for(const b of s.allocations){
    if(expired())return null;
    if(++pairs>maxPairs){if(!describeAttack)return null;break outer;}
    if(a.mask&b.mask)continue;consider(r,a,s,b);
   }
  }
 }
 if(expired())return null;
 return {scope:describeAttack?'visible allocation and attack utility estimates':'visible resource allocation only; nominal printed cost and damage; no legal or future-turn proof',primary:best?.primary||null,reserve:best?.reserve||null,support,unknown,benchCount:p.bench.length,visibleEnergy:energy.length,routes:routes.length,comparisons:pairs};
}
module.exports={planSharedDevelopment};

if(require.main===module){
 const assert=require('node:assert/strict');
 function setup(){
  const mon=(id,name,extra={})=>({id,name,kind:'pokemon',hp:100,damage:0,energyCards:[],...extra});
  const a=mon('a','主力'),b=mon('b','後続'),lock=mon('l','ロック'),info=mon('i','補助');
  const e=(type,extra={})=>({kind:'energy',energyType:type,...extra});
  const g={referenceEffectValidation:true,status:'active',turnPlayer:'you',players:[{id:'you',active:lock,bench:[a,b,info],hand:[e('超')],prizes:4},{id:'ai',active:mon('o','相手',{hp:200}),prizes:4}]};
  const attack=(name,cost,damage,mechanic='VANILLA_DAMAGE')=>({name,cost,damage:String(damage),plan:{mechanic}});
  const prints={'主力':{name:'主力',attacks:[attack('主力攻撃',['超'],200)]},'後続':{name:'後続',attacks:[attack('後続攻撃',['超'],150)]},'ロック':{name:'ロック',attacks:[attack('妨害',[],10,'ITEM_LOCK')]},'補助':{name:'補助',abilities:[{plan:{mechanic:'DASH',commands:['DRAW']}}]}};
  const runtime={record:c=>prints[c?.name],energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType])};
  return {g,a,b,info,p:g.players[0],o:g.players[1],runtime,prints,e,mon,attack,opt:{}};
 }
 const allocation=r=>[r.primary,r.reserve].filter(Boolean).flatMap(x=>x.energyIndices);
 const evo=r=>[r.primary,r.reserve].filter(Boolean).flatMap(x=>x.evolutionIndices);
 const cases=[
 ['one energy not duplicated',x=>{},r=>r.primary.holder==='a'&&r.reserve.holder==='b'&&allocation(r).length===1&&r.reserve.unfunded===1],
 ['two energy cards fund both',x=>x.p.hand.push(x.e('超')),r=>allocation(r).length===2&&r.primary.unfunded===0&&r.reserve.unfunded===0],
 ['wrong typed energy not allocated',x=>x.p.hand=[x.e('炎')],r=>allocation(r).length===0],
 ['special energy not guessed',x=>x.p.hand=[x.e('超',{isSpecial:true})],r=>r.visibleEnergy===0],
 ['already funded primary leaves hand for reserve',x=>x.a.energyCards=[x.e('超')],r=>r.primary.energyIndices.length===0&&r.reserve.energyIndices.length===1],
 ['colorless can use visible basic',x=>{x.prints['主力'].attacks[0].cost=['無色'];x.p.hand=[x.e('炎')];},r=>r.primary.unfunded===0],
 ['support and lock distinct from attacker',x=>{},r=>r.support.some(s=>s.holder==='i'&&s.kind==='information')&&r.support.some(s=>s.holder==='l'&&s.kind==='itemLock')&&![r.primary.holder,r.reserve.holder].includes('l')],
 ['counter control tracked',x=>x.prints['補助'].abilities.push({plan:{commands:['MOVE_DAMAGE_COUNTERS']}}),r=>r.support.some(s=>s.kind==='counterControl')],
 ['shared evolution cannot be used twice',x=>{x.a.name=x.b.name='種';x.prints['種']={name:'種',attacks:[]};x.prints['進化']={name:'進化',attacks:[x.attack('攻撃',['超'],200)]};x.p.hand.push(x.mon('h','進化',{evolvesFrom:'種'}));},r=>r.primary.depth===1&&r.reserve===null&&evo(r).length===1],
 ['two copies enable two evolution routes',x=>{x.a.name=x.b.name='種';x.prints['種']={name:'種',attacks:[]};x.prints['進化']={name:'進化',attacks:[x.attack('攻撃',['超'],200)]};x.p.hand.push(x.mon('h','進化',{evolvesFrom:'種'}),x.mon('h2','進化',{evolvesFrom:'種'}));},r=>r.primary.depth===1&&r.reserve.depth===1&&evo(r).length===2],
 ['two-stage chain uses two hand positions',x=>{x.a.name='種';x.prints['種']={name:'種',attacks:[]};x.prints['進化']={name:'進化',attacks:[]};x.prints['最終']={name:'最終',attacks:[x.attack('攻撃',['超'],300)]};x.p.hand.push(x.mon('h','進化',{evolvesFrom:'種'}),x.mon('h2','最終',{evolvesFrom:'進化'}));},r=>[r.primary,r.reserve].some(a=>a.depth===2&&a.evolutionIndices.length===2)],
 ['variable attack excluded',x=>x.prints['主力'].attacks[0].damage='200+',r=>r.unknown.length===1&&r.primary.holder==='b'],
 ['cost override not guessed',x=>x.prints['主力'].attacks[0].plan.costOverride=true,r=>r.unknown.length===1&&r.primary.holder==='b'],
 ['fainted holder excluded',x=>x.a.damage=100,r=>r.primary.holder==='b'],
 ['private enemy hand rejected',x=>x.o.hand=[{id:'secret'}],r=>r===null],
 ['private deck rejected',x=>x.p.deck=[{id:'secret'}],r=>r===null],
 ['private prizes rejected',x=>x.o.prizeCards=[{id:'secret'}],r=>r===null],
 ['rng rejected',x=>x.g.referenceRngState=2,r=>r===null],
 ['deadline respected',x=>x.opt.expired=()=>true,r=>r===null],
 ['mid-computation deadline',x=>{let n=0;x.opt.expired=()=>++n>12;},r=>r===null],
 ['pair cap',x=>x.opt.maxPairs=1,r=>r===null],
 ['energy cap',x=>x.opt.maxEnergy=0,r=>r===null],
 ['pending choice',x=>x.g.pendingReferenceChoice={},r=>r===null],
 ['other turn rejected',x=>x.g.turnPlayer='ai',r=>r===null],
 ['duplicate holder identity rejected',x=>x.b.id=x.a.id,r=>r===null],
 ['bench order invariant',x=>x.p.bench.reverse(),r=>r.primary.holder==='a'&&r.reserve.holder==='b'],
 ['no attack routes',x=>{x.prints['主力'].attacks=[];x.prints['後続'].attacks=[];},r=>r.primary===null&&r.reserve===null]
 ];
 const results=cases.map(([name,edit,expect])=>{const x=setup();edit(x);const before=JSON.stringify(x.g);const r=planSharedDevelopment(x.g,'you',x.runtime,x.opt);assert(expect(r),name+': '+JSON.stringify(r));assert.equal(JSON.stringify(x.g),before,name+' mutation');if(r){assert.equal(new Set(allocation(r)).size,allocation(r).length,name+' duplicated energy');assert.equal(new Set(evo(r)).size,evo(r).length,name+' duplicated evolution');}return {name,pass:true};});
 console.log(JSON.stringify({scope:'synthetic observations and mock runtime only',checks:results.length,results},null,2));
}
