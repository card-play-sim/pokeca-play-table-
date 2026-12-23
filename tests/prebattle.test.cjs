const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {decks}=require('../research/prebattle-input.json');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const E=ctx.window.Pokeca;
const plans=decks.map(d=>E.previewDeck(d.cards));
assert.equal(plans[0].primary.name,'ドラパルトex');
assert.equal(plans[1].primary.name,'タケルライコex');
assert(plans[1].routes.some(r=>r.name==='ラティアスex'));
const noPsi=structuredClone(decks[1]);
const psi=noPsi.cards.find(c=>c.name==='基本超エネルギー');
noPsi.cards.find(c=>c.name==='基本草エネルギー').count+=psi.count;
noPsi.cards=noPsi.cards.filter(c=>c!==psi);
assert(!E.previewDeck(noPsi.cards).routes.some(r=>r.name==='ラティアスex'));
const g=E.createReferenceValidationMatch({decks:[decks[0],noPsi]}).game;
assert(g.players[1].strategyDeckProfile.prebattle.noAttack.includes(noPsi.cards.find(c=>c.name==='ラティアスex').referenceOfficialCardId));
console.log(JSON.stringify(plans));
assert(!plans.some(a=>a.roles.some(x=>x.energy&&x.roles.includes('加速'))));
assert(plans[1].links.some(x=>x.includes('きょくらいごう')));
assert(plans[1].excluded.some(x=>x.includes('アイシクルループ')));
assert(plans[1].routes.some(x=>x.name==='ファイアローex'));
const catalog=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const entry=(r,count)=>({name:r.deckName,category:r.category,referenceOfficialCardId:r.officialCardId,count});
const flexible=catalog.find(r=>r.mainPlan?.mechanic==='ENERGY_LEGACY_PRIZE_REDUCTION');
const base=noPsi.cards.find(c=>c.name==='基本草エネルギー');
const sample=structuredClone(noPsi.cards);
sample.find(c=>c.name===base.name).count--;
sample.push(entry(flexible,1));
assert(!E.previewDeck(sample).routes.some(r=>r.name==='ラティアスex'),'one flexible unit cannot pay two symbols');
sample.find(c=>c.name===base.name).count--;
sample.push({...psi,count:1});
assert(E.previewDeck(sample).routes.some(r=>r.name==='ラティアスex'),'one basic plus one flexible unit');
const copy=catalog.find(r=>r.facts?.basic&&r.attacks?.some(a=>a.plan?.scope==='ownTopPokemon'));
if(copy){
 const source=copy.attacks.find(a=>a.plan?.scope==='ownTopPokemon');
 const fixture=structuredClone(decks[1].cards);
 fixture.find(c=>c.name===base.name).count--;
 fixture.push(entry(copy,1));
 for(const type of source.cost.filter(t=>t!=='無色')){
  const basic=catalog.find(r=>r.facts?.basicEnergyType===type);
  fixture.find(c=>c.name===base.name).count--;
  fixture.push(entry(basic,1));
 }
 assert(E.previewDeck(fixture).routes.some(x=>x.move===source.name&&x.condition.includes('山札上')));
}


// Restrict an opening menu to the two alternatives being tested.
// Use the canonical public observation, energy card and bench slot.
let tested=false;
for(let seed=1;seed<=128&&!tested;seed++){
 let x=seed;
 const rng=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
 const game=E.createReferenceValidationMatch({decks:[decks[0],noPsi]},{firstPlayer:'ai',rng}).game;
 const side=game.players.find(p=>p.id==='ai');
 if(!side.bench.some(c=>c.name==='ラティアスex')&&side.bench.length<5){
   const index=side.deck.findIndex(c=>c.name==='ラティアスex');
   if(index>=0){
     const [card]=side.deck.splice(index,1);
     side.bench.push({...card,cardId:card.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});
   }
 }
 const slot=side.bench.findIndex(c=>c.name==='ラティアスex');
 if(slot<0)continue;
 const input=E.getAIPolicyOptions(game,'ai');
 assert(!input.observation.players.find(p=>p.id==='you').strategyDeckProfile);
 const bad=input.legalActions.find(a=>a.type==='attach_energy'&&a.target===slot);
 const pass=input.legalActions.find(a=>a.type==='end_turn');
 if(!bad||!pass)continue;
 const q={...input,legalActions:[bad,pass]};
 assert.equal(E.chooseTacticalCandidate(q).type,'end_turn');
 assert.equal(E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}}).type,'end_turn');
 assert.equal(q.legalActions.length,2);
 tested=true;
}
assert(tested,'expected an opening with a bench attachment candidate');

