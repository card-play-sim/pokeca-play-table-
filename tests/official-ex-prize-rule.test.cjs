'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {parse} = require('../scripts/parse-official-pokemon-energy.cjs');
// Saved, hash-checked official HTML: this test never contacts the network.
for (const id of ['44369', '44391']) {
  const proof = JSON.parse(fs.readFileSync(`data/effect-extensions/evidence/${id}.json`, 'utf8'));
  const card = parse(proof.html);
  assert.equal(card.category, 'pokemon', id);
  assert.equal(card.facts.rulePokemon, true, id);
  assert.equal(card.facts.prizeCount, 2, id);
  assert.equal(card.facts.stage, 1, id);
  assert.equal(card.facts.basic, false, id);
  const altered = proof.html.replace('ポケモンexがきぜつしたとき、相手はサイドを2枚とる。', '未対応の特別なルール');
  assert.throws(() => parse(altered), /UNSUPPORTED_POKEMON_RULE_SECTION/, id);
}
// Fullwidth plus is printed in official damage headers; normalize its syntax only.
for (const id of ['44365', '44379', '44381', '44387']) {
  const proof = JSON.parse(fs.readFileSync(`data/effect-extensions/evidence/${id}.json`, 'utf8'));
  const card = parse(proof.html);
  assert.equal(card.category, 'pokemon', id);
  assert.ok(card.attacks.some(attack => /^\d+\+$/.test(attack.damage)), id);
}
// Official evolution chains may mix ev_on/ev_off and whitespace after the div tag.
// Only the direct chain is accepted; alternative evolution branches remain excluded.
for (const [id, evolvesFrom, stage] of [['44392','ガバイト',2], ['44401','ガバイト',2], ['49715','ラルトス',1], ['50557','タマタマ',1]]) {
  const proof = JSON.parse(fs.readFileSync(`data/effect-extensions/evidence/${id}.json`, 'utf8'));
  const card = parse(proof.html);
  assert.equal(card.facts.stage, stage, id);
  assert.equal(card.facts.evolvesFrom, evolvesFrom, id);
}
console.log('official ex prize rule and evolution chains: PASS');
// Missing official detail-page rule paragraphs must not turn ordinary ex
// into one-prize cards. These saved pages omit the universal printed rule.
const checkpoint=JSON.parse(fs.readFileSync('data/official-effect-intake/checkpoint.json')).records;
for (const id of ['47168','47495','48634']) {
  const proof=JSON.parse(fs.readFileSync(`data/effect-extensions/evidence/${id}.json`,'utf8'));
  assert(!proof.html.includes('特別なルール'),id);
  assert.equal(parse(proof.html).facts.prizeCount,2,id);
  assert.equal(parse(proof.html).facts.rulePokemon,true,id);
  const saved=checkpoint.find(r=>r.officialCardId===id);
  assert.deepEqual(saved.facts,parse(proof.html).facts,id+' intake checkpoint');
}
// Audit all runtime prints, and enforce consistency for alternate art.
const {window:EWindow}=(()=>{const ctx={window:{},performance,console,setTimeout};require('node:vm').runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);return ctx;})();
const E=EWindow.Pokeca,all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
for(const r of all.filter(x=>x.category==='pokemon'&&x.name.endsWith('ex'))){
 assert(r.facts.rulePokemon&&r.facts.prizeCount>=2,r.officialCardId+' '+r.name);
}
const clefairies=all.filter(r=>r.name==='リーリエのピッピex');
assert.equal(clefairies.length,7);
assert(clefairies.every(r=>r.facts.prizeCount===2&&r.facts.rulePokemon));
const row=all.find(r=>r.officialCardId==='50033');
const same=all.find(r=>r.officialCardId==='47041');
assert.deepEqual(Array.from(row.attacks,a=>a.name),Array.from(same.attacks,a=>a.name));
// Actual canonical match: printed IDs and physical cards, attack dispatch,
// manual two-prize selection + exact prize count after taking both slots.
function knockout(id,manual){
 const target=all.find(r=>r.officialCardId===id);
 const fixture=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
 const entries=fixture.decks[1].cards;
 const donor=entries.find(c=>c.name==='ドラメシヤ'&&c.count>1);
 assert(donor);donor.count--;
 entries.push({name:target.deckName,category:'pokemon',count:1,referenceOfficialCardId:id});
 let seed=2;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const match=E.createReferenceValidationMatch(fixture,{rng});
 assert(match.ok,JSON.stringify(match));let g=match.game;
 delete g.pendingReferenceChoice;delete g.pendingPrizeSelection;g.turnNumber=3;g.turnPlayer='you';g.history=[];g.effectStates=[];g.manualPrizeSelection=manual;
 const pools=g.players.map(p=>[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards].filter(Boolean));
 const take=(i,predicate)=>{const a=pools[i].findIndex(predicate);assert(a>=0,'fixture card missing '+id);return pools[i].splice(a,1)[0];};
 const mon=c=>Object.assign(c,{cardId:c.id,damage:0,enteredTurn:0,energies:[],energyCards:[]});
 const p=g.players[0],o=g.players[1];
 p.active=mon(take(0,c=>c.name==='ロケット団のニューラ'));
 p.active.energyCards=[take(0,c=>c.name==='基本悪エネルギー')];p.active.energies=p.active.energyCards.map(c=>c.energyType);
 o.active=mon(take(1,c=>c.validationReference?.officialCardId===id));o.active.damage=o.active.hp-10;
 assert.equal(o.active.prizeCount,2,id);
 o.bench=[mon(take(1,c=>c.name==='ドラメシヤ'))];p.bench=[];
 g.players.forEach((p,i)=>{p.hand=[];p.discard=[];p.prizes=6;p.turnLimits={supporterUsed:false,abilityUses:{}};p.normalEnergyAttached=false;p.prizeCards=pools[i].splice(0,6);p.prizeSlots=p.prizeCards.map(c=>c.id);p.deck=pools[i];});
 const port=E.createUIPort({getGame:()=>g,setGame:x=>g=x});const load=port.loadGame(g);assert(load.ok,JSON.stringify(load));
 const out=port.dispatch('you',{type:'attack_turn',attackIndex:0});assert(out.ok,JSON.stringify(out));
 assert(g.history.some(h=>h.type==='knockout'&&h.details?.prizeCount===2),id+' knockout');
 if(manual){assert.equal(g.pendingPrizeSelection.count,2,id);assert(port.dispatch('you',{type:'take_prizes',slots:[0,1]}).ok,id);}
 assert.equal(g.players[0].prizes,4,id);
}
for(const id of ['47041','47235','47246','48582','49003','50033','49521','47168','47495','48634']){
 knockout(id,true);knockout(id,false);
}
console.log('PASS 10 official ex prints, manual and automatic KO prize awards (20 cases)');
