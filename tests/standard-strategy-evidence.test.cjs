'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');

// Isolate the two strategic scoring decisions from baseline tie-breaking.
function run({missingPlan=false, disableBonus=false}={}) {
  const pokemon = id => ({id,name:id,species:id,kind:'pokemon',hp:100,attacks:[],energyCards:[]});
  const side = id => ({id,active:pokemon(id),bench:[],hand:[],discard:[],prizes:6});
  const own = side('ai');
  own.hand = [pokemon('a'),pokemon('b'),{...pokemon('c'),evolvesFrom:'b'}];
  // The profile is shaped like deckProfile() output. deckProfile() is the
  // only profile builder (stored 60-card profile and the visible-cards
  // fallback alike) and it always registers evolutionLines from the actual
  // cards, so a profile with empty evolutionLines for a deck holding 'c'
  // cannot occur in production. Registering b's line here instead would
  // make localPreparation itself prefer 'b' and destroy this scene's
  // isolation of developmentBonus, so both Basics carry the deck plan's
  // attacker job (prebattle primary/second, also a real deckProfile
  // field), which is score-neutral in bench evaluation: the a->b flip
  // below is then driven by developmentBonus alone, as intended.
  own.strategyDeckProfile = {size:60,energy:{},evolutionLines:{},evolutions:0,basics:10,fastBasics:0,prebattle:{primary:'a',second:'b',noAttack:[],moves:{}}};
  const end = {type:'end_turn'};
  const input = {
    observation:{turnPlayer:'ai',turnNumber:5,referenceEffectValidation:true,players:[own,side('you')]},
    legalActions:[...['a','b'].map(cardId=>({type:'bench_basic',cardId})),end]
  };
  const baseline = () => end;
  const modules = {
    './pokeca_ai_baseline_policy':{chooseStandardCandidate:baseline,chooseBaseline:baseline},
    './pokeca_reference_effect_runtime':{record:c=>c,energyUnits:()=>[],previewAIOptions:()=>({moves:[],next:[]}),previewAITransition:()=>null},
    './pokeca_ai_port':{publicTerminalSafety:(g,id,actions)=>({actions})}
  };
  const mod = {exports:{}}, trace = {bonuses:{},reserve:0,plans:0};
  new Function('module','require','trace','missing','disabled',source+`
    if(missing) strategicRoutePlan=()=>{trace.plans++;return undefined;};
    const bonusFn=developmentBonus, reserveFn=reserveBeforeAttack;
    developmentBonus=(action,...args)=>{
      const value=bonusFn(action,...args);
      trace.bonuses[action.cardId]=value;
      return disabled?0:value;
    };
    reserveBeforeAttack=(...args)=>{trace.reserve++;return reserveFn(...args);};
  `)(mod,key=>modules[key],trace,missingPlan,disableBonus);
  const action = mod.exports.chooseTacticalCandidate(input);
  return {action,receipt:mod.exports.getStrategicDecisionReceipt(action),trace};
}

const absent = run({missingPlan:true});
assert(absent.trace.plans>0);
assert.equal(absent.receipt.schema,2);
assert.equal(absent.receipt.action,absent.action.type);
assert.equal(absent.receipt.plan.primary,null);
assert.equal(absent.receipt.plan.backup,null);
console.log('PASS missing plan retains receipt',absent.receipt.action);

const control = run({disableBonus:true}), standard = run();
assert.equal(control.action.cardId,'a');
assert.equal(standard.action.cardId,'b');
assert(standard.trace.bonuses.b>standard.trace.bonuses.a);
assert(standard.trace.reserve>0);
console.log('PASS standard development bonus',control.action,standard.action,standard.trace);

// Same catalog-backed deck and seed as v260-ai-terminal-safety.
const vm = require('node:vm');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca;
const records=engine.getReferenceEffectCatalog({includeExtensions:true}).records;
const bombRecords=records.filter(r=>r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout===true));
assert(bombRecords.some(r=>r.name==='サマヨール'));
assert(bombRecords.some(r=>r.name==='ヨノワール'));
{
 const mid=bombRecords.find(r=>r.name==='サマヨール');
 const base=records.find(r=>r.name==='ヨマワル'&&r.facts?.basic&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));
 const byId=id=>records.find(r=>String(r.officialCardId)===id);
 const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
 const decks=[{id:'bomb',name:'bomb',cards:[entry(base,4),entry(mid,4),entry(byId('49463'),52)]},
  {id:'other',name:'other',cards:[entry(byId('45202'),4),entry(byId('46559'),4),entry(byId('49463'),52)]}];
 let n=123;
 const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
 const built=engine.createReferenceValidationMatch({decks},{rng,firstPlayer:'you',firstDeck:0});
 assert(built.ok,JSON.stringify(built.errors));
 let game=built.game;
 const own=game.players.find(p=>p.id==='you');
 assert.equal(own.active.validationReference.officialCardId,base.officialCardId);
 assert.equal(own.bench.length,0,'sole active fixture');
 
 const index=own.deck.findIndex(c=>c.validationReference.officialCardId===base.officialCardId);
 assert(index>=0);
 const [basic]=own.deck.splice(index,1);
 own.deck.push(...own.hand);
 own.hand=[basic];
 game.turnNumber=5;
 game.pendingReferenceChoice=null;
 const policy=engine.getAIPolicyOptions(game,'you');
 assert.equal(policy.observation.turnNumber,5);
 const types=policy.legalActions.map(a=>a.type);
 assert(types.includes('bench_basic') && types.includes('end_turn'));
 assert(!types.includes('attack_turn'));
 const selected=engine.chooseTacticalCandidate(policy);
 assert(policy.legalActions.includes(selected));
 assert.equal(selected.type,'bench_basic');
 const port=engine.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 assert(port.dispatch('you',selected).ok);
 assert.equal(game.players.find(p=>p.id==='you').bench.length,1);
 console.log('PASS turn 5 unfinished attacker',types,selected);
}
