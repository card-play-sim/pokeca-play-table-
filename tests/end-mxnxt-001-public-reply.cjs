'use strict';
// Research-only canonical fixture. The generated bundle supplies setup and
// dispatch; the source modules supply the candidate policy. No live state.
const fs=require('node:fs'),vm=require('node:vm');
const context={window:{},performance:{now:()=>Date.now()},console,setTimeout:()=>{}};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),context);
const e=context.window.Pokeca;
const r=require('../engine/pokeca_reference_effect_runtime.cjs');
const s=require('../engine/pokeca_ai_strategy.cjs');
const rs=e.getReferenceEffectCatalog({includeExtensions:true}).records,by=i=>rs.find(r=>r.officialCardId===i),entry=(i,count)=>({name:by(i).deckName,category:by(i).category,count,referenceOfficialCardId:i});
const id=c=>c.id||c.cardId;
function fixture(damages=[10],remaining=2){
 let n=123;let built=e.createReferenceValidationMatch({decks:[{id:"d",name:"d",cards:[entry("45770",4),entry("45771",4),entry("45772",4),entry("44965",24),entry("44962",24)]},{id:"o",name:"o",cards:[entry("45770",4),entry("45430",4),entry("44962",52)]}]},{rng:()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;},firstPlayer:"you",firstDeck:0});let g=built.game;g.pendingReferenceChoice=null;
 const port=e.createUIPort({getGame:()=>g,setGame:v=>g=v});
 const pull=(p,i)=>{for(const z of [p.hand,p.deck]){const j=z.findIndex(c=>c.validationReference?.officialCardId===i);if(j>=0)return z.splice(j,1)[0]}throw Error("no card "+i)};
 const act=(actor,a)=>{if(!a)throw Error("no action");const q=port.dispatch(actor,a);if(!q.ok)throw Error(JSON.stringify(q.errors));};
 for(const [turn,card] of [[3,"45771"],[5,"45772"]]){g.turnNumber=turn;g.turnPlayer="you";g.referenceTurnOwner="you";g.phase="main";const p=g.players[0],c=pull(p,card);p.hand.push(c);act("you",e.getLegalActions(g,"you").actions.find(a=>a.type==="evolve"&&a.cardId===id(c)));}
 let p=g.players[0];for(const [i,turn] of [["44965",5],["44962",7]]){g.turnNumber=turn;p.normalEnergyAttached=false;const c=pull(p,i);p.hand.push(c);act("you",e.getLegalActions(g,"you").actions.find(a=>a.type==="attach_energy"&&a.target==="active"&&a.cardIndex===p.hand.indexOf(c)));p=g.players[0];}
 g.turnPlayer="ai";g.referenceTurnOwner="ai";g.turnNumber=8;let q=g.players[1];
 for(const dmg of damages){const c=pull(q,"45770");q.hand.push(c);act("ai",e.getLegalActions(g,"ai").actions.find(a=>a.type==="bench_basic"&&a.cardId===id(c)));q=g.players[1];q.bench.at(-1).damage=dmg;}
 const heal=pull(q,"45430");q.hand.push(heal);
 p=g.players[0];const rest=p.prizeCards.splice(remaining);p.hand.push(...rest);p.prizes=remaining;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(s=>p.prizeCards.some(c=>id(c)===s)?s:null);
 return {get:()=>g,act};
}
const rows=[];function test(label,fn){const t=Date.now();try{const data=fn();rows.push({label,ok:true,ms:Date.now()-t,data})}catch(e){rows.push({label,ok:false,ms:Date.now()-t,error:String(e)})}}
const eq=(actual,expected)=>{if(actual!==expected)throw Error("expected "+JSON.stringify(expected)+" got "+JSON.stringify(actual))};
function forecast(f){const g=f.get(),q=e.getAIPolicyOptions(g,"ai"),pass=q.legalActions.find(a=>a.type==="end_turn"),hit=r.previewAITerminal(q.observation,"ai",pass,{includeReply:true});if(!hit?.reply)throw Error("missing reply");return {q,pass,reply:hit.reply,threat:r.previewAIReplyThreat(hit.reply,"you")}}
test("two knockouts, canonical loss",()=>{const f=fixture(),x=forecast(f);eq(x.threat,"win");f.act("ai",x.pass);const a=e.getLegalActions(f.get(),"you").actions.find(a=>a.type==="attack_turn"&&a.attackIndex===1);f.act("you",a);eq(f.get().winner,"you");return {knockouts:f.get().history.filter(x=>x.type==="knockout").length}});
test("heal changes selection",()=>{const f=fixture(),g=f.get(),before=JSON.stringify(g),x=forecast(f);const ms=Date.now();const a=s.choosePublicNextTurnSafety(x.q,x.pass,r);const decisionMs=Date.now()-ms;eq(JSON.stringify(g),before);eq(a.type,"play_item");f.act("ai",a);eq(forecast(f).threat,"no_direct_win_found");f.act("ai",{type:"end_turn"});const attack=e.getLegalActions(f.get(),"you").actions.find(a=>a.type==="attack_turn"&&a.attackIndex===1);f.act("you",attack);eq(f.get().status,"active");return {choice:a.type,decisionMs,knockouts:f.get().history.filter(x=>x.type==="knockout").length}});
test("split 3+3 counters",()=>{const f=fixture([40,40],3),x=forecast(f);eq(x.threat,"win");f.act("ai",x.pass);const g=f.get(),bench=g.players.find(p=>p.id==="ai").bench;const action={type:"attack_turn",attackIndex:1,selections:{allocation:Object.fromEntries(bench.map(c=>[id(c),3]))}};f.act("you",action);eq(f.get().winner,"you");return {knockouts:f.get().history.filter(x=>x.type==="knockout").length}});
test("cannot split 4+4",()=>{const f=fixture([30,30],3),x=forecast(f);eq(x.threat,"no_direct_win_found");eq(s.choosePublicNextTurnSafety(x.q,x.pass,r),x.pass)});
test("not enough energy",()=>{const f=fixture(),g=f.get(),p=g.players[0];p.discard.push(p.active.energyCards.pop());p.active.energies=p.active.energyCards.map(c=>c.energyType);eq(forecast(f).threat,"no_direct_win_found")});
test("private state refused",()=>{const f=fixture(),x=forecast(f);eq(r.previewAIReplyThreat({...x.reply,referenceRngState:1},"you"),"unknown");const h=JSON.parse(JSON.stringify(x.reply));h.players.find(p=>p.id==="ai").hand=[{id:"secret"}];eq(r.previewAIReplyThreat(h,"you"),"unknown");eq(r.previewAIReplyThreat(x.reply,"you",{limit:0}),"unknown");});
test("private order and deadline",()=>{const f=fixture(),g=f.get(),x=forecast(f);for(const p of g.players){p.deck.reverse();p.prizeCards.reverse();if(p.id==="you")p.hand.reverse()}eq(forecast(f).threat,x.threat);eq(s.choosePublicNextTurnSafety(x.q,x.pass,r,()=>true),x.pass)});
test("known own terminal win preserved",()=>{const f=fixture(),x=forecast(f);f.act("ai",x.pass);const q=e.getAIPolicyOptions(f.get(),"you"),win=q.legalActions.find(a=>a.type==="attack_turn"&&a.attackIndex===1);eq(r.previewAITerminal(q.observation,"you",win).outcome,"win");eq(s.choosePublicNextTurnSafety(q,win,r),win);});
console.log(JSON.stringify(rows));
if(rows.some(x=>!x.ok))throw Error("END-MXNXT-001 regression failed");
