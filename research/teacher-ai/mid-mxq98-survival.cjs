'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/engine.bundle.js','utf8');
function once(s,from,to){assert.equal(s.split(from).length,2,'test hook anchor '+from);return s.replace(from,to)}
let code=once(source,'module.exports = { supportDeploymentNeeded,','module.exports = { futureCounterReadyAfterPublicReply, roleAttachmentGain, preservePublicSplashRoleAttachment, choosePublicCounterEngine, holdCounterEvolution, choosePublicControlExit, supportDeploymentNeeded,');
code=once(code,'window.Pokeca={','window.__midTest={runtime:req("pokeca_reference_effect_runtime"),strategy:req("pokeca_ai_strategy")};window.Pokeca={');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(code,ctx,{timeout:30000});
const P=ctx.window.Pokeca,{runtime,strategy}=ctx.window.__midTest;
const copy=x=>JSON.parse(JSON.stringify(x)),id=c=>c.id||c.cardId;
const catalog=P.getReferenceEffectCatalog({includeExtensions:true});
const byId=i=>{const r=catalog.records.find(r=>String(r.officialCardId)===i);assert(r,'print '+i);return r};
const y=byId('47773'),f=byId('45724'),m=byId('45746'),grim=byId('47259');
const dark=catalog.records.find(r=>r.category==='energy'&&r.mainPlan?.mechanic==='BASIC_ENERGY'&&(r.facts?.basicEnergyType==='悪'||r.name==='基本悪エネルギー'));
assert(dark,'basic dark');
const cards=[y,f,m,grim,dark].map((r,i)=>({name:r.deckName,category:r.category,count:i===4?44:4,referenceOfficialCardId:r.officialCardId}));
const referenceIds=Object.fromEntries([y,f,m,grim,dark].map(r=>[r.deckName,String(r.officialCardId)]));
function fixture(kind){
 let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const built=P.createReferenceValidationMatch({decks:[{id:'a',cards},{id:'b',cards}]},{rng,firstPlayer:'ai',referenceIds});
 assert(built.ok,JSON.stringify(built.errors));const g=built.game;
 delete g.pendingReferenceChoice;g.turnNumber=17;g.turnPlayer='ai';g.referenceTurnOwner='ai';g.attackUsed=false;
 for(const p of g.players){
  const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean).map(c=>{const a=copy(c);for(const k of ['cardId','enteredTurn','damage','energyCards','energies','evolutionStack'])delete a[k];return a});
  const take=r=>{const i=pool.findIndex(c=>String(c.validationReference?.officialCardId)===String(r.officialCardId));assert(i>=0,r.name);return pool.splice(i,1)[0]};
  const field=(r,n=0,damage=0)=>{const c=take(r),energyCards=Array.from({length:n},()=>take(dark));return {...c,cardId:id(c),damage,enteredTurn:3,energyCards,energies:energyCards.map(e=>e.energyType)}};
  const own=p.id==='ai';
  if(kind.startsWith('splash')){
   p.active=field(grim,own?(kind==='splashUnready'?1:2):(kind==='splashPayableReply'?2:0),own&&kind==='splashCurrent'?30:0);
   p.bench=own?[...(kind==='splashNoCheckup'?[]:[field(f)]),field(m),field(y,1)]:[field(y)];
  }else{
   p.active=field(y,own?1:kind==='lethal'?1:0,own&&kind==='lethal'?y.facts.hp-10:0);
   p.bench=own?[field(m,0),...(kind==='noCheckup'?[]:[field(f)])]:[field(y)];
  }
  p.hand=own?[take(dark)]:[];p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];p.deck=pool;p.normalEnergyAttached=false;
  p.turnLimits={supporterUsed:false,abilityUses:{}};
  if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(id);
 }
 return g;
}
function mxq98Survival(nF,nM){
 const g=fixture('checkup'),p=g.players.find(x=>x.id==='ai');
 const take=r=>{const i=p.deck.findIndex(c=>String(c.validationReference?.officialCardId)===String(r.officialCardId));assert(i>=0,r.name);return p.deck.splice(i,1)[0]};
 const make=(r,energy=0,damage=0)=>{const c=take(r);return {...c,cardId:id(c),enteredTurn:3,damage,energyCards:Array.from({length:energy},()=>take(dark)),energies:Array(energy).fill('悪')}};
 const holder=p.bench.find(c=>c.name===m.name);holder.energyCards=[take(dark)];holder.energies=['悪'];holder.damage=m.facts.hp-10;
 for(let i=1;i<nF;i++)p.bench.push(make(f));
 for(let i=1;i<nM;i++)p.bench.push(make(m,1));
 const input=P.getAIPolicyOptions(g,'ai'),o=input.observation,pass=input.legalActions.find(a=>a.type==='end_turn');
 assert(pass,'legal pass');
 const moves=input.legalActions.filter(a=>a.type==='use_ability'&&a.selections?.source?.[0]===id(holder));
 assert(moves.length,'legal rescue menu');
 const frozen=JSON.stringify(g),start=performance.now();
 const chosen=strategy.choosePublicCounterEngine(input,pass,pass,runtime,()=>false);
 assert(input.legalActions.includes(chosen),'legal selection');
 assert.equal(chosen.selections?.source?.[0],id(holder),'MXQ98 endangered holder priority');
 const next=runtime.previewAITransition(o,'ai',chosen,{tactical:true});
 assert(next,'canonical rescue transition');
 assert.equal(JSON.stringify(g),frozen,'live state unchanged');
 assert.equal(strategy.choosePublicCounterEngine(input,pass,pass,runtime,()=>true),pass,'timeout');
 return {nF,nM,ms:performance.now()-start};
}
console.log('MID_MXQ98_SURVIVAL',JSON.stringify([1,2].flatMap(f=>[1,2,3].map(m=>mxq98Survival(f,m)))));
