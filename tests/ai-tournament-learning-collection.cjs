'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const sources=read('tests/fixtures/ai-tournament-deck-sources-20261207.json');
const ctx={};vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js','utf8'),ctx);
const api=ctx.PokecaDeckCodeImport;
const catalog=api.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),read('data/deck-building/official-import-verified-extension.json'));
const effects=new Map([...read('data/effect-extensions/compiled.json').records,...read('data/reference-effects/plans.json').records].map(r=>[String(r.officialCardId),r]));
const keys=['saveDeckID','deck_pke','deck_gds','deck_tool','deck_tech','deck_sup','deck_sta','deck_ene'];
function fields(html){
 const result={};
 for(const tag of html.match(/<input\b[^>]*>/gi)||[]){
  const a={};for(const m of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))a[m[1].toLowerCase()]=m[2]??m[3]??m[4];
  if(a.type?.toLowerCase()!=='hidden'||!keys.includes(a.name))continue;
  assert(!Object.hasOwn(result,a.name),'Duplicate official field '+a.name);
  result[a.name]=a.value??'';
 }
 return result;
}

const {run}=require('../scripts/collect-standard-learning.cjs');
(async()=>{
 const split=process.env.LEARNING_SPLIT;
 assert(['development','holdout'].includes(split),'invalid split');
 const selected=sources.decks.filter(d=>d.split===split);
 assert.equal(selected.length,4);
 const out='artifacts/standard-learning/'+split;
 fs.mkdirSync(out,{recursive:true});
 const decks=[],intake=[];
 for(const d of selected){
  const url='https://www.pokemon-card.com/deck/deck.html?deckID='+encodeURIComponent(d.deckCode);
  const row={deckCode:d.deckCode,archetype:d.archetype,url,status:'BLOCKED'};
  try{
   const res=await fetch(url,{signal:AbortSignal.timeout(30000),redirect:'error'});
   assert(res.ok,'HTTP '+res.status);
   const html=await res.text();assert(html.length<=3000000,'oversized response');
   row.htmlSha256=crypto.createHash('sha256').update(html).digest('hex');
   const exact=api.parseFields(fields(html),d.deckCode),matched=api.matchCatalog(exact,catalog);
   row.blocked=matched.cards.filter(c=>c.identityStatus!=='CONFIRMED'||!effects.has(String(c.officialCardId))).map(c=>({officialCardId:c.officialCardId,count:c.count,reason:c.reason||'EFFECT_RECORD_MISSING'}));
   assert.equal(matched.total,60);assert.equal(row.blocked.length,0,'unresolved official prints');
   const cards=matched.cards.map(c=>{const r=effects.get(String(c.officialCardId));assert(r?.deckName&&r.category);return {name:r.deckName,category:r.category,count:c.count,referenceOfficialCardId:String(c.officialCardId)};});
   assert.equal(cards.reduce((n,c)=>n+c.count,0),60);
   decks.push({id:d.deckCode,name:d.archetype,cards});
   row.status='EXACT_PRINTS_READY';
  }catch(e){row.error=String(e.message);}
  intake.push(row);console.log('DECK_INTAKE',JSON.stringify(row));
 }
 fs.writeFileSync(out+'/intake.json',JSON.stringify(intake,null,2));
 const matches=[],pairGroups={};
 for(let i=0;i<decks.length;i++)for(let j=i+1;j<decks.length;j++){
  const seed=Math.imul(73001+i*4+j+(split==='holdout'?100:0),2654435761)>>>0;
  for(const deckIds of [[decks[i].id,decks[j].id],[decks[j].id,decks[i].id]])for(const firstPlayer of ['ai','you']){
   matches.push({deckIds,firstPlayer,seed});
  }
  pairGroups[[decks[i].id,decks[j].id].sort().join('|')]=[decks[i].name,decks[j].name].sort().join('|');
 }
 if(!matches.length){
  fs.writeFileSync(out+'/coverage.json',JSON.stringify({split,planned:24,attempted:0,finished:0,blockedDecks:intake.filter(r=>r.status==='BLOCKED').length},null,2));
  throw Error('not enough exact decks to collect');
 }
 const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),mobile=fs.readFileSync('ui/mobile.js','utf8');
 const result=await run({decks,matches,maxActions:400},bundle,mobile,out);
 const trainingManifest=[];
 for(const file of fs.readdirSync(out).filter(x=>/^[a-f0-9]{64}\.json$/.test(x))){
  const log=read(out+'/'+file);
  const match=result.summary.find(m=>m.seed===log.seed&&m.firstPlayer===log.firstPlayer&&m.coverage&&
    // Stable ID is derived from the exact ordered deck list.
    crypto.createHash('sha256').update(JSON.stringify({build:log.policyBundleSha256,seed:m.seed,firstPlayer:m.firstPlayer,decks:m.deckIds.map(id=>decks.find(d=>d.id===id))})).digest('hex')===log.matchId);
  assert(match,'missing match identity');
  trainingManifest.push({path:out+'/'+file,split:split==='development'?'tuning':'holdout',deckGroup:pairGroups[match.deckIds.slice().sort().join('|')]});
 }
 fs.writeFileSync(out+'/manifest.json',JSON.stringify(trainingManifest,null,2));
 const summary={split,planned:24,attempted:result.attempted,finished:result.finished,decisions:result.decisions,linked:result.linked,reasons:result.reasons,verified:0,blockedDecks:intake.filter(r=>r.status==='BLOCKED').length,errors:result.summary.filter(r=>r.failure)};
 fs.writeFileSync(out+'/coverage.json',JSON.stringify(summary,null,2));
 console.log('TOURNAMENT_LEARNING_COLLECTION',JSON.stringify(summary));
 assert.equal(result.finished,result.attempted,'unfinished matches excluded');
 assert.equal(result.decisions,result.linked,'decision links missing');
 assert.equal(result.decisions,result.reasons,'decision reasons missing');
 assert.equal(decks.length,4,'blocked decks not replaced');
 assert.equal(result.attempted,24);
})().catch(e=>{console.error(e);process.exitCode=1;});
