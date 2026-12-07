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
(async()=>{
 assert.equal(sources.decks.length,8);
 assert.equal(new Set(sources.decks.map(d=>d.deckCode)).size,8);
 fs.mkdirSync('artifacts/tournament',{recursive:true});
 const report=[];
 for(const d of sources.decks){
  const url='https://www.pokemon-card.com/deck/deck.html?deckID='+encodeURIComponent(d.deckCode);
  const row={...d,officialUrl:url,status:'BLOCKED'};
  try{
   const res=await fetch(url,{signal:AbortSignal.timeout(30000),redirect:'error'});
   assert(res.ok,'HTTP '+res.status);
   const html=await res.text();assert(html.length<=3000000,'Oversized official response');
   row.htmlSha256=crypto.createHash('sha256').update(html).digest('hex');
   const values=fields(html);
   const exact=api.parseFields(values,d.deckCode);
   fs.writeFileSync('artifacts/tournament/'+d.deckCode+'.json',JSON.stringify({url,sha256:row.htmlSha256,fields:values,exact},null,2));
   const matched=api.matchCatalog(exact,catalog);
   row.total=matched.total;
   row.blocked=matched.cards.filter(c=>c.identityStatus!=='CONFIRMED'||!effects.has(String(c.officialCardId))).map(c=>({...c,reason:c.reason||'EFFECT_RECORD_MISSING'}));
   row.status=row.blocked.length?'BLOCKED':'EXACT_PRINT_AND_EFFECT_RECORD_PRESENT';
   // This is only intake evidence. Legality and executable effect tests remain mandatory.
  }catch(e){row.error=String(e.message||e);}
  report.push(row);console.log(d.deckCode,row.status,row.error||JSON.stringify(row.blocked));
 }
 fs.writeFileSync('artifacts/tournament/report.json',JSON.stringify(report,null,2));
 assert(report.every(r=>r.status==='EXACT_PRINT_AND_EFFECT_RECORD_PRESENT'),'One or more official recipes remain blocked; no substitute cards permitted');
})().catch(e=>{console.error(e);process.exitCode=1;});
