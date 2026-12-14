'use strict';
// EARLY-MXN33-002: research-only candidate, not release-ready.
// Baseline b9a09435cee5f3fb7b27da6b9f8b784f76ef0778. Run from root: node research/teacher-ai/early-mxn33-002.cjs
const fs=require('node:fs');
function patchStrategy(src){
const needle="  const information=chooseFreeDrawBeforeSpend(input,normal,runtime);";
const patch=`  // Evaluate free development searches before a non-winning attack or pass.
  const g=input.observation,actor=g.turnPlayer;
  if(!g.pendingReferenceChoice&&!g.pendingPrizeSelection&&!Object.hasOwn(g,'referenceRngState')&&
     !g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile))&&
     ['attack_turn','end_turn'].includes(normal?.type)){
    const own=g.players.find(p=>p.id===actor),rival=g.players.find(p=>p.id!==actor);
    const plan=runtime.record(g.stadium)?.mainPlan;
    const search=input.legalActions.find(a=>a.type==='use_stadium'&&a.sourceInstanceId===id(g.stadium));
    if(search&&own?.active&&rival?.active&&own.prizes>2&&rival.prizes>2&&own.deckCount>2&&
       plan?.mechanic==='STADIUM_ACTIVE'&&plan.mode==='marnieSearch'&&!plan.endTurn&&
       plan.commands?.every(c=>['SEARCH_DECK','REVEAL','ADD_TO_HAND','SHUFFLE_DECK'].includes(c))&&
       field(own).some(c=>c.stage<2&&own.strategyDeckProfile?.evolutionLines?.[c.species||c.name]>own.discard.filter(d=>d.evolvesFrom===(c.species||c.name)).length&&
         !own.hand.some(h=>h.evolvesFrom===(c.species||c.name)))){
      const hit=normal.type==='attack_turn'?runtime.previewAIAttack(g,actor,normal,{evaluateKnockout:true}):null;
      if(!expired()&&(!hit||hit.exact&&!hit.win)){
        onProgress(search,{reason:'free_stadium_development',transitions:0,depth:0});
        return search;
      }
    }
  }
`;
if(!src.includes(needle))throw Error("STRATEGY_ANCHOR_MISSING");return src.replace(needle,patch+needle);
}
function patchRuntime(src){
const needle="   const candidates=r.unorderedDeckSearch?[...r.candidates].sort((a,b)=>{const x=String(id(a)),y=String(id(b));return x<y?-1:x>y?1:0;}):r.candidates;";
const replace=`   let candidates=r.unorderedDeckSearch?[...r.candidates].sort((a,b)=>{const x=String(id(a)),y=String(id(b));return x<y?-1:x>y?1:0;}):r.candidates;
   // The resolver already receives the eligible own-deck search pool.
   // Do not expose identities or shuffled positions to the policy.
   if(action.type==='use_stadium'&&stadiumActivePlan(g)?.mode==='marnieSearch'&&r.key==='cards'){
    const roster=field(p);
    const rank=c=>{
     const facts=record(c)?.facts||{},name=c.species||c.name;
     const copies=p.hand.filter(h=>(h.species||h.name)===name).length;
     const targets=roster.filter(h=>(h.species||h.name)===facts.evolvesFrom);
     if(targets.length>copies){
      const ready=targets.filter(h=>g.turnNumber>2&&h.enteredTurn<g.turnNumber&&h.evolvedTurn!==g.turnNumber).length;
      return (ready>copies?100:70)+(facts.stage||0)*10;
     }
     if(facts.basic&&p.bench.length<benchLimit(g,p)){
      const inPlay=roster.filter(h=>(h.species||h.name)===name).length;
      const lines=p.strategyDeckProfile?.evolutionLines?.[name]||0;
      return Math.max(0,35+Math.min(lines,4)*3-inPlay*12-copies*15);
     }
     return 0;
    };
    candidates=[...r.candidates].sort((a,b)=>rank(b)-rank(a)||(String(id(a))<String(id(b))?-1:String(id(a))>String(id(b))?1:0));
   }`;
if(!src.includes(needle))throw Error("RUNTIME_ANCHOR_MISSING");return src.replace(needle,replace);
}
function make(source){const box={};new Function("window","self","globalThis","performance",source)(box,box,box,{now:()=>Date.now()});return box.Pokeca}
async function run(e,mode,evaluate){
const rec=e.getReferenceEffectCatalog({includeExtensions:true}).records;
const cards=[["47257",4],["47258",3],["47259",3],["45746",3],["45722",2],["45724",2],["46662",1],["47271",3],["47487",4],["48253",4],["49465",31]].map(([id,count])=>{const r=rec.find(r=>r.officialCardId===id);return {name:r.deckName,category:r.category,count,referenceOfficialCardId:id}});
let n=123;let g=e.createReferenceValidationMatch({decks:[{id:"a",name:"a",cards},{id:"b",name:"b",cards}]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296},firstPlayer:"you",firstDeck:0}).game;
const p=()=>g.players.find(x=>x.id==="ai"),q=()=>g.players.find(x=>x.id==="you");
const take=(p,i)=>{for(const zone of [p.hand,p.deck]){const idx=zone.findIndex(c=>c.validationReference?.officialCardId===i);if(idx>=0)return zone.splice(idx,1)[0]}throw Error("no card "+i)};
const port=e.createUIPort({getGame:()=>g,setGame:v=>{g=v}});
const act=(id,f)=>{const a=e.getLegalActions(g,id).actions.find(f);if(!a)throw Error("no legal "+id);const z=port.dispatch(id,a);if(!z.ok)throw Error(JSON.stringify(z.errors));return a};
const turn=(id,t)=>{g.turnPlayer=id;g.turnNumber=t;g.pendingReferenceChoice=null;g.attackUsed=false;g.retreatUsed=false;const x=g.players.find(p=>p.id===id);x.turnLimits={supporterUsed:false,abilityUses:{}};x.normalEnergyAttached=false};
turn("ai",4);act("ai",a=>a.type==="attach_energy"&&a.target==="active");turn("ai",6);const ev=take(p(),"47258");p().hand.push(ev);act("ai",a=>a.type==="evolve"&&a.cardId===ev.id);act("ai",a=>a.type==="attach_energy"&&a.target==="active");turn("you",7);
if(mode!=="win"){const ben=take(q(),"47257");q().hand.push(ben);act("you",a=>a.type==="bench_basic"&&a.cardId===ben.id);if(!q().hand.some(c=>c.kind==="energy"))q().hand.push(take(q(),"49465"));act("you",a=>a.type==="attach_energy"&&a.target==="active");act("you",a=>a.type==="retreat");}
const st=take(q(),"47271");q().hand.push(st);act("you",a=>a.type==="play_stadium"&&a.cardId===st.id);turn("ai",8);p().deck.push(...p().hand.splice(0));p().normalEnergyAttached=true;
if(mode==="used")p().turnLimits.abilityUses["stadium:"+g.stadium.id]=true;
if(mode==="reorder"){p().deck.reverse();q().deck.reverse();q().hand.reverse();}
if(mode==="haveEvo")p().hand.push(take(p(),"47259"));
if(mode==="win")q().active.damage=q().active.hp-1;
if(["hiddenDeck","hiddenPrize"].includes(mode)){const last=p().deck.find(c=>c.name==="マリィのオーロンゲex");p().discard.push(...p().deck.filter(c=>c!==last&&c.kind==="pokemon"&&c.name.startsWith("マリィ")));p().deck=p().deck.filter(c=>c===last||!(c.kind==="pokemon"&&c.name.startsWith("マリィ")));if(mode==="hiddenPrize"){const j=p().prizeCards.findIndex(c=>c.kind==="energy"),i=p().deck.indexOf(last);[p().prizeCards[j],p().deck[i]]=[p().deck[i],p().prizeCards[j]];}}
if(mode==="noTarget"){p().discard.push(...p().deck.filter(c=>c.kind==="pokemon"&&c.name.startsWith("マリィ")));p().deck=p().deck.filter(c=>!(c.kind==="pokemon"&&c.name.startsWith("マリィ")));}
const pol=e.getAIPolicyOptions(g,"ai"),before=JSON.stringify(g);let start=Date.now();
const choose=pol=>e.chooseTeacherProCandidate(pol,{expired:()=>Date.now()-start>950,evaluate,onProgress:()=>{}});
const action=choose(pol),ms=Date.now()-start;
const row={mode,action,ms,intact:before===JSON.stringify(g),legal:pol.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(action)),concealed:!Object.hasOwn(pol.observation,"referenceRngState")&&!pol.observation.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!=="ai"&&(p.hand?.length||p.strategyDeckProfile))};
if(action.type==="use_stadium"){const z=await e.chooseAndDispatch(port,"ai",()=>action);row.dispatch=z.ok;row.hand=p().hand.map(c=>c.name);row.stadiumUsed=g.history.some(h=>h.type==="stadium_used");row.nextLegal=e.getAIPolicyOptions(g,"ai").legalActions.map(a=>a.type);row.audit=z.transitionAudit?.ok??null;
if(["base","reorder"].includes(mode)&&row.hand.includes("マリィのオーロンゲex")){start=Date.now();const after=choose(e.getAIPolicyOptions(g,"ai"));row.nextChoice=after.type;if(after.type==="evolve"){const res=await e.chooseAndDispatch(port,"ai",()=>after);row.evolution={ok:res.ok,active:p().active.name,energy:p().active.energyCards.length,actions:e.getLegalActions(g,"ai").actions.map(a=>a.type)};if(res.ok){const atk=e.getLegalActions(g,"ai").actions.find(a=>a.type==="attack_turn");if(atk){const out=await e.chooseAndDispatch(port,"ai",()=>atk);row.followup={ok:out.ok,audit:out.transitionAudit?.ok??null,status:g.status,turn:g.turnNumber,turnPlayer:g.turnPlayer,pending:!!g.pendingReferenceChoice};}}}}}
if(mode==="win"&&action.type==="attack_turn"){const out=await e.chooseAndDispatch(port,"ai",()=>action);row.win={ok:out.ok,audit:out.transitionAudit?.ok??null,status:g.status,winner:g.winner??g.winnerId??null};}
return row;
}
function passes(rows){return rows.every(({a,c})=>a.intact&&c.intact&&a.legal&&c.legal&&a.concealed&&c.concealed&&(!c.dispatch||c.audit)&&(!["base","reorder"].includes(c.mode)||c.action.type==="use_stadium"&&c.evolution?.ok&&c.evolution.active==="マリィのオーロンゲex"&&c.evolution.energy===2&&c.followup?.ok&&c.followup.audit&&c.followup.turn===9&&!c.followup.pending)&&(!["win","used"].includes(c.mode)||c.action.type==="attack_turn")&&(c.mode!=="haveEvo"||c.action.type==="evolve")&&(c.mode!=="noTarget"||c.action.type==="attack_turn")&&(!["hiddenDeck","hiddenPrize"].includes(c.mode)||c.action.type==="use_stadium"&&c.dispatch)&&(c.mode!=="win"||c.win?.ok&&c.win.audit&&c.win.status!=="active"))}
const {evaluateTeacherBoard}=require('./teacher-board-value.cjs');
const evaluate=(s,id)=>{try{return evaluateTeacherBoard(s,id).value}catch{return 0}};
(async()=>{const strategy=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),runtime=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'),bundle=fs.readFileSync('ui/engine.bundle.js','utf8');if(!bundle.includes(strategy)||!bundle.includes(runtime))throw Error('BUNDLE_PARITY');const orig=make(bundle),mod=make(bundle.replace(strategy,patchStrategy(strategy)).replace(runtime,patchRuntime(runtime)));const rows=[];for(const mode of ['base','win','used','reorder','haveEvo','noTarget','hiddenDeck','hiddenPrize'])rows.push({a:await run(orig,mode,evaluate),c:await run(mod,mode,evaluate)});console.log(JSON.stringify(rows,null,2));if(!passes(rows))throw Error('CANDIDATE_REGRESSION');})().catch(e=>{console.error(e);process.exitCode=1});


// Re-executed canonical bundle synthetic fixtures, 2026-12-14. Not actual match replay or Android timing.
// Public discard count, not hidden deck availability, gates the search. Hidden prize/deck cases may legally fail search.
// {"baseline":"b9a09435cee5f3fb7b27da6b9f8b784f76ef0778","previous":"57a3a0c71f8e6c04d7d3b55824ab38f6eaadf712","passed":true,"rows":[{"a":{"mode":"base","action":{"type":"attack_turn","attackIndex":0},"ms":9,"intact":true,"legal":true,"concealed":true},"c":{"mode":"base","action":{"type":"use_stadium","sourceInstanceId":"reference-0-20"},"ms":6,"intact":true,"legal":true,"concealed":true,"dispatch":true,"hand":["マリィのオーロンゲex"],"stadiumUsed":true,"nextLegal":["evolve","attack_turn","end_turn"],"audit":true,"nextChoice":"evolve","evolution":{"ok":true,"active":"マリィのオーロンゲex","energy":2,"actions":["use_ability","attack_turn","end_turn"]},"followup":{"ok":true,"audit":true,"status":"active","turn":9,"turnPlayer":"you","pending":false}}},{"a":{"mode":"win","action":{"type":"attack_turn","attackIndex":0},"ms":1,"intact":true,"legal":true,"concealed":true,"win":{"ok":true,"audit":true,"status":"finished","winner":"ai"}},"c":{"mode":"win","action":{"type":"attack_turn","attackIndex":0},"ms":2,"intact":true,"legal":true,"concealed":true,"win":{"ok":true,"audit":true,"status":"finished","winner":"ai"}}},{"a":{"mode":"used","action":{"type":"attack_turn","attackIndex":0},"ms":4,"intact":true,"legal":true,"concealed":true},"c":{"mode":"used","action":{"type":"attack_turn","attackIndex":0},"ms":4,"intact":true,"legal":true,"concealed":true}},{"a":{"mode":"reorder","action":{"type":"attack_turn","attackIndex":0},"ms":4,"intact":true,"legal":true,"concealed":true},"c":{"mode":"reorder","action":{"type":"use_stadium","sourceInstanceId":"reference-0-20"},"ms":3,"intact":true,"legal":true,"concealed":true,"dispatch":true,"hand":["マリィのオーロンゲex"],"stadiumUsed":true,"nextLegal":["evolve","attack_turn","end_turn"],"audit":true,"nextChoice":"evolve","evolution":{"ok":true,"active":"マリィのオーロンゲex","energy":2,"actions":["use_ability","attack_turn","end_turn"]},"followup":{"ok":true,"audit":true,"status":"active","turn":9,"turnPlayer":"you","pending":false}}},{"a":{"mode":"haveEvo","action":{"type":"evolve","cardId":"reference-1-67","targetInstanceId":"reference-1-61"},"ms":10,"intact":true,"legal":true,"concealed":true},"c":{"mode":"haveEvo","action":{"type":"evolve","cardId":"reference-1-67","targetInstanceId":"reference-1-61"},"ms":13,"intact":true,"legal":true,"concealed":true}},{"a":{"mode":"noTarget","action":{"type":"attack_turn","attackIndex":0},"ms":4,"intact":true,"legal":true,"concealed":true},"c":{"mode":"noTarget","action":{"type":"attack_turn","attackIndex":0},"ms":5,"intact":true,"legal":true,"concealed":true}},{"a":{"mode":"hiddenDeck","action":{"type":"attack_turn","attackIndex":0},"ms":6,"intact":true,"legal":true,"concealed":true},"c":{"mode":"hiddenDeck","action":{"type":"use_stadium","sourceInstanceId":"reference-0-20"},"ms":3,"intact":true,"legal":true,"concealed":true,"dispatch":true,"hand":["マリィのオーロンゲex"],"stadiumUsed":true,"nextLegal":["evolve","attack_turn","end_turn"],"audit":true}},{"a":{"mode":"hiddenPrize","action":{"type":"attack_turn","attackIndex":0},"ms":4,"intact":true,"legal":true,"concealed":true},"c":{"mode":"hiddenPrize","action":{"type":"use_stadium","sourceInstanceId":"reference-0-20","selections":{"cards":[]}},"ms":3,"intact":true,"legal":true,"concealed":true,"dispatch":true,"hand":[],"stadiumUsed":true,"nextLegal":["attack_turn","end_turn"],"audit":true}}]}
