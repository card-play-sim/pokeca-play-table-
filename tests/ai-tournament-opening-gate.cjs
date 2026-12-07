'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const sources=read('tests/fixtures/ai-tournament-deck-sources-20261207.json');
const reports=read('artifacts/tournament/report.json');
const ctx={};vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js','utf8'),ctx);
const api=ctx.PokecaDeckCodeImport;
const catalog=api.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),read('data/deck-building/official-import-verified-extension.json'));
const effects=new Map([...read('data/effect-extensions/compiled.json').records,...read('data/reference-effects/plans.json').records].map(r=>[String(r.officialCardId),r]));
const decks=sources.decks.map(d=>{
 const evidence=read('artifacts/tournament/'+d.deckCode+'.json');
 assert.match(evidence.sha256,/^[0-9a-f]{64}$/);
 assert.equal(reports.find(r=>r.deckCode===d.deckCode)?.htmlSha256,evidence.sha256);
 assert.equal(reports.find(r=>r.deckCode===d.deckCode)?.status,'EXACT_PRINT_AND_EFFECT_RECORD_PRESENT');
 const exact=api.parseFields(evidence.fields,d.deckCode);
 const matched=api.matchCatalog(exact,catalog);
 assert.equal(matched.blockedCount,0);
 const cards=matched.cards.map(c=>{
  const r=effects.get(String(c.officialCardId));assert(r?.deckName&&r.category,'Missing effect record '+c.officialCardId);
  assert.equal(String(r.officialCardId),c.officialCardId);
  return {name:r.deckName,category:r.category,count:c.count,referenceOfficialCardId:c.officialCardId};
 });
 assert.equal(cards.reduce((a,c)=>a+c.count,0),60);
 return {id:d.deckCode,name:d.archetype,cards};
});
assert.equal(decks.length,8);
const engineContext={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),engineContext);
const engine=engineContext.window.Pokeca;
const results=[];
for(let i=0;i<decks.length;i++){
 const deck=decks[i],other=decks[(i+1)%decks.length];
 for(const firstPlayer of ['you','ai']){
  let seed=(0x53163+i*17)>>>0;
  const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const built=engine.createReferenceValidationMatch({decks:[deck,other]},{rng,firstPlayer,firstDeck:0});
  assert(built.ok,'Opening failed '+deck.id+' '+built.stage);
  const game=built.game,actor=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
  const view=engine.createUIPort({getGame:()=>game,setGame:()=>{}}).getView(actor);
  const own=view.players.find(p=>p.id===actor),opp=view.players.find(p=>p.id!==actor);
  assert.equal(own.deck.length,0);assert.equal(own.prizeCards.length,0);
  assert.equal(opp.hand.length,0);assert.equal(opp.deck.length,0);assert.equal(opp.prizeCards.length,0);
  const actions=engine.getLegalActions(game,actor);
  assert(actions.actions.length&&!actions.truncated,'No complete legal actions '+deck.id);
  results.push({deckId:deck.id,firstPlayer,opening:true,hiddenZonesRedacted:true,legalActions:actions.actions.length});
 }
}
fs.mkdirSync('artifacts/tournament-opening',{recursive:true});
fs.writeFileSync('artifacts/tournament-opening/report.json',JSON.stringify({scope:'opening and privacy readiness only, no holdout policy evaluation',results},null,2));
assert.equal(results.length,16);
console.log('TOURNAMENT_OPENING_PASS '+results.length);
