'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync(process.argv[2]||'ui/engine.bundle.js','utf8'),ctx,{timeout:30000});
const E=ctx.window.Pokeca,S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
const all=E.getReferenceEffectCatalog({includeExtensions:true}).records;
const legal=all.filter(r=>r.category==='pokemon'&&r.attacks.every(a=>a.plan)&&r.abilities.every(a=>a.plan));
const latias=legal.filter(r=>r.name==='ラティアスex'&&r.abilities.some(a=>a.plan.mechanic==='SKYLINE'));
const mega=legal.filter(r=>r.name==='メガシャンデラex'&&r.abilities.some(a=>a.plan.mechanic==='PASSIVE_OPPONENT_RETREAT_INCREASE'));
assert(latias.length&&mega.length,'missing real prints');
const fixed=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
const port=g=>{let current=g;const p=E.createUIPort({getGame:()=>current,setGame:x=>current=x});assert(p.loadGame(g).ok);return p;};
let tested=0;
for(const a of mega)for(const d of latias){
 const i=a.attacks.findIndex(x=>x.plan?.metric==='opponentRetreat');
 assert(i>=0);const attack=a.attacks[i];
 assert.equal(attack.plan.base,130);assert.equal(attack.plan.unit,50);
 const filler=legal.find(r=>r.facts.basic&&!r.abilities.length&&r.name!==d.name&&r.facts.retreatCost>0);
 const energy=all.find(r=>r.category==='energy'&&r.name==='基本超エネルギー'&&r.mainPlan?.mechanic==='BASIC_ENERGY');
 assert(filler&&energy);
 const manifest=require('../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[a,d,filler,energy],{catalog:all});
 const row={cardName:a.deckName,officialCardId:a.officialCardId,category:'pokemon',kind:'attack',index:i,plan:attack.plan,cost:attack.cost,locations:[{deck:0}],defenderOfficialCardId:d.officialCardId,fixtureRequirements:[{side:1,zone:'active',printId:d.officialCardId},{side:1,zone:'bench',printId:filler.officialCardId}],exactOpponentBench:true};
 const frame=S.create(E,manifest,row);assert(!frame.blocked,JSON.stringify(frame));
 const p=port(frame.game),before=p.getSnapshot(),[own,other]=before.players;
 assert.equal(E.getReferenceEffectRecord(own.active).officialCardId,a.officialCardId);
 assert.equal(E.getReferenceEffectRecord(other.active).officialCardId,d.officialCardId);
 assert.equal(other.active.retreatCost,0);
 const option=p.getPokemonActions('you',own.active.id).find(o=>o.kind==='attack'&&o.action?.attackIndex===i);
 assert(option&&(option.ok??option.enabled),JSON.stringify(option));
 const result=p.dispatch('you',option.action);assert(result.ok,JSON.stringify(result));
 const after=p.getSnapshot();
 // The official FAQ says the extra damage is zero. These exact prints must
 // have neither weakness nor resistance to the attacking type for raw 130.
 assert(!d.facts.weakness?.types?.some(t=>a.facts.types.includes(t)));
 assert(!d.facts.resistance?.types?.some(t=>a.facts.types.includes(t)));
 assert.equal(after.players[1].active?.damage,130,'actual attack damage');
 assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
 assert(p.restoreSession(p.getResumeSnapshot()).ok);
 assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
 console.log('PUBLISHED_SKYLINE_ATTACK_PASS',a.officialCardId,d.officialCardId,130);
 tested++;
}
assert.equal(tested,mega.length*latias.length);
console.log('PUBLISHED_SKYLINE_PAIR_TOTAL',tested);
