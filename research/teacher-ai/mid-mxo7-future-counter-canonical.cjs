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
function test(kind,expected){
 const g=fixture(kind),pristine=JSON.stringify(g);
 const input=P.getAIPolicyOptions(g,'ai'),o=input.observation,own=o.players.find(p=>p.id==='ai'),foe=o.players.find(p=>p.id!=='ai');
 const holder=own.bench.find(c=>c.name===m.name),a=input.legalActions.find(x=>x.type==='attach_energy'&&x.target===own.bench.indexOf(holder));
 assert(a,kind+' legal attachment');
 const next=runtime.previewAITransition(o,'ai',a,{tactical:true});
 assert(next,kind+' canonical attachment');
 // The lethal fixture intentionally starts with damage on the active Pokemon.
 const readyNow=runtime.publicCounterTransferReady(next,'ai',id(holder));
 assert.equal(readyNow,kind==='lethal',kind+' current readiness');
 const end=runtime.previewAITerminal(next,'ai',{type:'end_turn'},{includeReply:true});
 assert(end?.reply,kind+' canonical checkup/reply');
 const frozen=JSON.stringify(end.reply),start=performance.now();
 const actual=strategy.futureCounterReadyAfterPublicReply(end.reply,'ai',id(holder),runtime,()=>false);
 const ms=performance.now()-start;
 assert.equal(actual,expected,kind+' next-turn readiness');
 const gain=strategy.roleAttachmentGain(o,own,foe,a,holder,own.hand[a.cardIndex],runtime,()=>false);
 // Current main gives the early counter-development guard priority (95); readiness assertions above remain mandatory.
 if(kind==='checkup')assert.equal(gain,95,kind+' current main role score');else assert.equal(gain,kind==='lethal'?100:expected?90:0,kind+' role score');
 assert.equal(strategy.futureCounterReadyAfterPublicReply(end.reply,'ai',id(holder),runtime,()=>true),false,kind+' expired');
 assert.equal(JSON.stringify(end.reply),frozen,kind+' reply unchanged');
 assert.equal(JSON.stringify(g),pristine,kind+' live state unchanged');
 return {kind,expected,actual,readyNow,gain,ms};
}
function splash(kind,expected){
 const g=fixture(kind),pristine=JSON.stringify(g),input=P.getAIPolicyOptions(g,'ai'),own=input.observation.players.find(p=>p.id==='ai');
 const old=own.bench.findIndex(c=>c.name===y.name),target=own.bench.findIndex(c=>c.name===m.name);
 const normal=input.legalActions.find(a=>a.type==='attach_energy'&&a.target===old);
 assert(normal,kind+' legal original');
 const start=performance.now(),chosen=strategy.preservePublicSplashRoleAttachment(input,normal,runtime,()=>false),ms=performance.now()-start;
 assert(input.legalActions.includes(chosen),kind+' legal choice');
 if(chosen.target!==(expected?target:old)){
  const o=input.observation,foe=o.players.find(p=>p.id!=='ai');
  const a=input.legalActions.find(a=>a.type==='attach_energy'&&a.target===target);
  const n=runtime.previewAITransition(o,'ai',a,{tactical:true});
  const end=n&&runtime.previewAITerminal(n,'ai',{type:'end_turn'},{includeReply:true});
  const gain=strategy.roleAttachmentGain(o,own,foe,a,own.bench[target],own.hand[a.cardIndex],runtime,()=>false);
  const replyDiagnostics=r=>r?.reply?{threat:runtime.previewAIReplyThreat(r.reply,foe.id,{expired:()=>false}),future:strategy.futureCounterReadyAfterPublicReply(r.reply,'ai',id(own.bench[target]),runtime,()=>false),options:runtime.pokemonActions(r.reply,foe.id,id(r.reply.players.find(p=>p.id===foe.id).active)).filter(x=>x.kind==='attack').map(x=>({requests:x.requests?.length,preflight:runtime.preflight(r.reply,foe.id,x.action)}))}:null;
  console.error(JSON.stringify({kind,gain,end:replyDiagnostics(end),attacks:input.legalActions.filter(x=>x.type==='attack_turn').map(x=>({action:x,preview:runtime.previewAIAttack(o,'ai',x,{evaluateKnockout:true,publicEnergyMove:true}),reply:replyDiagnostics(n&&runtime.previewAITerminal(n,'ai',x,{includeReply:true}))}))}));
 }
 assert.equal(chosen.target,expected?target:old,kind+' actual splash guard target');
 assert.equal(strategy.preservePublicSplashRoleAttachment(input,normal,runtime,()=>true),normal,kind+' timeout fallback');
 assert.equal(JSON.stringify(g),pristine,kind+' live state unchanged');
 const next=runtime.previewAITransition(input.observation,'ai',chosen,{tactical:true});
 assert(next,kind+' canonical attachment');
 const attacks=input.legalActions.filter(a=>a.type==='attack_turn');
 if(kind==='splashFuture'||kind==='splashPayableReply'){
  const hit=runtime.previewAITerminal(next,'ai',attacks[0],{includeReply:true});
  assert(hit?.reply,kind+' reply projection');
  const foe=hit.reply.turnPlayer;
  assert.equal(runtime.previewAIReplyThreat(hit.reply,foe,{expired:()=>false}),kind==='splashFuture'?'no_direct_win_found':'unknown',kind+' conservative reply forecast');
 }
 if(kind!=='splashUnready'){
  assert(attacks.length,kind+' attacks exist');
  assert(attacks.some(a=>{const pre=runtime.preflight(next,'ai',a);return pre.handled&&!pre.errors.length&&runtime.previewAITerminal(next,'ai',a)}),kind+' retained payable canonical attack');
 }
 return {kind,expected,chosen:chosen.target,original:old,ms};
}
const rows=[test('checkup',true),test('noCheckup',false),test('lethal',false)];
const splashRows=[splash('splashFuture',true),splash('splashNoCheckup',false),splash('splashCurrent',true),splash('splashUnready',false),splash('splashPayableReply',false)];
console.log(JSON.stringify({rows,splashRows,scope:'canonical runtime with isolated test-only exports, constructed fixtures; not native Android'},null,2));


function itemLockFixture(kind){let seed=123;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);const cards=[["ドラメシヤ",4],["ドロンチ",4],["ドラパルトex",4],["スボミー",4],["マシマシラ",4],["基本炎エネルギー",14],["基本超エネルギー",14],["基本悪エネルギー",12]].map(([name,count])=>({name,count,category:name.includes("エネルギー")?"energy":"pokemon"}));const g=P.createReferenceValidationMatch({decks:[{id:"a",cards},{id:"b",cards}]},{rng,firstPlayer:"ai"}).game;delete g.pendingReferenceChoice;g.turnNumber=11;g.turnPlayer="ai";g.attackUsed=false;g.manualPrizeSelection=false;for(const p of g.players){const pool=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].map(c=>{const a=JSON.parse(JSON.stringify(c));for(const k of ["cardId","enteredTurn","damage","energyCards","energies","evolutionCards","validationBase"])delete a[k];return a});const take=n=>{const i=pool.findIndex(c=>c.name===n);if(i<0)throw Error(n);return pool.splice(i,1)[0]};function f(n,types=[],damage=0){const evo=n==="ドラパルトex",base=take(evo?"ドラメシヤ":n),stack=evo?[take("ドロンチ"),take(n)]:[],top=evo?stack.at(-1):base;return {...top,id:base.id,cardId:base.id,validationReference:base.validationReference,...(evo?{validationBase:base,evolutionCards:stack}:{}),damage,enteredTurn:1,energyCards:types.map(t=>take("基本"+t+"エネルギー")),energies:types,tools:[]}}const ai=p.id==="ai";p.active=ai?f("スボミー"):f("ドラパルトex",kind==="danger"?["炎","超"]:kind==="avoidableDanger"?["超"]:[],kind==="win"?310:0);p.bench=ai?[kind==="ready"?f("ドラパルトex",["炎","超"]):f("ドラメシヤ"),f("マシマシラ",["悪"])]:[f("ドラメシヤ"),f("スボミー")];p.hand=[];p.prizeCards=pool.splice(0,6);p.prizes=6;p.discard=[];if(ai&&kind==="win"){p.discard=p.prizeCards.splice(2);p.prizes=2;}if(!ai&&["danger","avoidableDanger"].includes(kind)){p.discard=p.prizeCards.splice(1);p.prizes=1;}p.deck=pool;p.normalEnergyAttached=true;if(Array.isArray(p.prizeSlots))p.prizeSlots=p.prizeCards.map(c=>c.id||c.cardId);}return g;}
function dangerProof(kind){
 const g=itemLockFixture(kind),input=P.getAIPolicyOptions(g,'ai'),o=input.observation,rows=[];
 const threat=(state,a)=>{
  const proof=runtime.previewAITerminal(state,'ai',a,{includeReply:true});
  if(proof?.outcome)return proof.outcome==='loss'?'win':proof.outcome==='win'?'own_win':'unknown';
  return proof?.reply?runtime.previewAIReplyThreat(proof.reply,'you',{limit:100}):'unknown';
 };
 for(const a of input.legalActions){
  if(a.type==='attack_turn'||a.type==='end_turn')rows.push({type:a.type,threat:threat(o,a)});
  else if(a.type==='retreat'){
   const next=runtime.previewAITransition(o,'ai',a,{tactical:true});
   assert(next,kind+' retreat projection');
   const own=next.players.find(p=>p.id==='ai');
   const moves=runtime.previewAIOptions(next,'ai',{attacks:8,preparations:0,publicEnergyMove:true}).moves;
   for(const m of [...moves,{type:'end_turn'}])rows.push({type:'retreat',target:own.active.name,ending:m.type,threat:threat(next,m)});
  }else throw Error(kind+' untested preparation '+JSON.stringify(a));
 }
 console.log('MID_MXO7_DANGER_PROOF',JSON.stringify({kind,rows}));
 if(kind==='danger')assert(rows.length>2&&rows.every(r=>r.threat==='win'),kind+' forced loss not proven '+JSON.stringify(rows));
 else {
  assert(rows.filter(r=>r.type!=='retreat').every(r=>r.threat==='win'),kind+' stay loss not proven '+JSON.stringify(rows));
  assert(rows.some(r=>r.target==='マシマシラ'&&r.threat==='no_direct_win_found'),kind+' safe public retreat not proven '+JSON.stringify(rows));
 }
}
dangerProof('danger');
dangerProof('avoidableDanger');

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
