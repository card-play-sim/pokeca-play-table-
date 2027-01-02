'use strict';
// Two public tournament-print fixtures; no real player logs or card-name exception.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx={window:{},performance,console,process,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8').replace('window.Pokeca={',"window.strategy=req('pokeca_ai_strategy');window.runtime=req('pokeca_reference_effect_runtime');window.Pokeca={"),ctx);
const E=ctx.window.Pokeca;
const decks=JSON.parse(fs.readFileSync('tests/fixtures/pro-private-tournament-decks.json','utf8'));
const id=c=>String(c.validationReference?.officialCardId);
const take=(s,n)=>{const i=s.deck.findIndex(c=>id(c)===String(n));assert(i>=0,'missing print '+n);return s.deck.splice(i,1)[0];};
const energy=(s,t)=>{const i=s.deck.findIndex(c=>c.kind==='energy'&&c.energyType===t);assert(i>=0,'missing energy '+t);return s.deck.splice(i,1)[0];};
const mon=(c,e=[])=>({...c,damage:0,energyCards:e,energies:[],enteredTurn:0});
function fixture(ownPrizes,enemyPrizes,activeSacrifice=true){
 let seed=43991;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const b=E.createReferenceValidationMatch({decks:[decks[1],decks[0]]},{rng,firstPlayer:'ai',firstDeck:0});assert(b.ok);
 const g=b.game,p=g.players.find(x=>x.id==='ai'),o=g.players.find(x=>x.id==='you');
 for(const s of [p,o]){s.deck.push(...s.hand,s.active,...s.bench,...s.prizeCards);s.hand=[];s.bench=[];s.prizeCards=[];}
 const bomb=mon(take(p,48596)),snow=mon(take(p,48557)),frog=mon(take(p,50802),[energy(p,'水')]),lock=mon(take(p,48533));
 p.active=activeSacrifice?bomb:lock;p.bench=[snow,frog,activeSacrifice?lock:bomb];
 o.active=mon(take(o,47237),[energy(o,'悪')]);o.active.damage=40;
 o.bench=[mon(take(o,47140),[energy(o,'悪'),energy(o,'悪')])];
 for(const [s,n] of [[p,ownPrizes],[o,enemyPrizes]]){s.prizes=n;s.prizeCards=s.deck.splice(-n);s.prizeSlots=s.prizeCards.map(c=>c.id);s.turnLimits={};s.normalEnergyAttached=false;}
 g.turnNumber=11;g.turnPlayer='ai';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;
 return {g,p,o,bomb,snow};
}
for(const mode of ['standard','pro']){
 const {g,p,bomb}=fixture(6,6);
 p.hand=[energy(p,'水'),energy(p,'水')];
 const q=E.getAIPolicyOptions(g,'ai');
 const attachments=q.legalActions.filter(a=>a.type==='attach_energy');
 assert(attachments.some(a=>a.target==='active')&&attachments.some(a=>a.target!=='active'));
 const choice=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}});
 assert(q.legalActions.includes(choice));
 assert(!(choice.type==='attach_energy'&&choice.target==='active'),'do not spend an off-type unit on a self-sacrifice holder');
}
{
 const {g,p,o,bomb}=fixture(3,2,false);
 const q=E.getAIPolicyOptions(g,'ai');
 const use=q.legalActions.find(a=>a.type==='use_ability'&&a.sourceInstanceId===bomb.id);assert(use);
 const chosen=E.chooseStrategicCandidate(q,false);
 assert(!(chosen.type==='use_ability'&&chosen.sourceInstanceId===bomb.id),'nonlethal donation near opponent victory is held in the public continuation too');
 // A non-sacrifice action is not a fabricated win: if a real self-KO
 // trades for the final two Prizes, keep the exact winning selection.
 p.prizes=2;p.prizeCards=p.prizeCards.slice(0,2);p.prizeSlots=p.prizeCards.map(c=>c.id);
 o.active.damage=o.active.hp-120;
 const w=E.getAIPolicyOptions(g,'ai');
 const winner=E.chooseStrategicCandidate(w,false);
 assert(w.legalActions.includes(winner));
 assert.equal(winner.type,'use_ability');assert.equal(winner.sourceInstanceId,bomb.id);
}
console.log('PASS role-general sacrificial Energy conservation and continuation self-knockout safety');
// A one-Energy primary attack already payable: the more expensive
// secondary attack must not take the next unit from an underbuilt line.
for(const mode of ['standard','pro']){
 const {g,p,snow}=fixture(6,5,false);
 snow.energyCards=[energy(p,'水')];
 const frog=p.bench.find(c=>id(c)==='50802');
 p.deck.push(...frog.energyCards);frog.energyCards=[];
 p.hand=[energy(p,'水')];
 const q=E.getAIPolicyOptions(g,'ai');
 const a=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}});
 assert(q.legalActions.includes(a));
 assert(!(a.type==='attach_energy'&&p.bench[a.target]?.id===snow.id),'prioritize the underbuilt route over lower-power optional attack');
 console.log(JSON.stringify({mode,case:'already_ready_evolution',action:a.type,target:a.type==='attach_energy'?p.bench[a.target]?.name:null}));
}
// A public discard-acceleration effect has two matching types for a main
// attacker. Resolve the actual legal target rather than the first Stage 2.
for(const mode of ['standard','pro']){
 let seed=17422;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const decks=JSON.parse(fs.readFileSync('research/prebattle-input.json','utf8')).decks;
 const b=E.createReferenceValidationMatch({decks:[decks[1],decks[0]]},{rng,firstPlayer:'you',firstDeck:0});assert(b.ok);
 const g=b.game,p=g.players.find(x=>x.id==='ai'),o=g.players.find(x=>x.id==='you');
 for(const s of [p,o]){s.deck.push(...s.hand,s.active,...s.bench,...s.prizeCards);s.hand=[];s.bench=[];s.prizeCards=[];s.turnLimits={};s.normalEnergyAttached=false;}
 p.active=mon(take(p,49956));const bomb=mon(take(p,46047)),main=mon(take(p,47142)),backup=mon(take(p,47142),[energy(p,'超')]);backup.damage=210;p.bench=[bomb,main,backup,mon(take(p,49971))];
 p.hand=[take(p,50074),energy(p,'悪')];p.discard.push(energy(p,'超'),energy(p,'炎'));
 o.active=mon(take(o,45532),[energy(o,'闘')]);o.active.damage=30;
 for(const [side,n] of [[p,6],[o,4]]){side.prizes=n;side.prizeCards=side.deck.splice(-n);side.prizeSlots=side.prizeCards.map(c=>c.id);}
 g.turnNumber=20;g.turnPlayer='ai';g.pendingReferenceChoice=null;g.pendingPrizeSelection=null;
 const q=E.getAIPolicyOptions(g,'ai'),supporter=q.legalActions.find(a=>a.type==='play_supporter');assert(supporter);
 assert.equal(supporter.selections.attachTo[0],main.id);
 assert.deepEqual(Array.from(supporter.selections.cards).map(x=>p.discard.find(c=>c.id===x).energyType).sort(),['炎','超'].sort());
 const selected=mode==='standard'?E.chooseTacticalCandidate(q):E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}});
 assert.equal(selected.type,'play_supporter','real typed acceleration before attacking');
 const port=E.createUIPort({getGame:()=>g,setGame:x=>Object.assign(g,x)});assert(port.dispatch('ai',supporter).ok);
 const charged=g.players.find(s=>s.id==='ai').bench.find(c=>c.id===main.id);assert.deepEqual(Array.from(charged.energyCards).map(c=>c.energyType).sort(),['炎','超'].sort());
 console.log(JSON.stringify({mode,case:'discard_typed_acceleration',target:charged.name,energy:charged.energyCards.length}));
}
