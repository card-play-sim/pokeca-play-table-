'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {runMatch}=require('./teacher-match-benchmark.cjs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const expectedSha256=crypto.createHash('sha256').update(bundle).digest('hex');
const ctx={window:{},Math,performance,console,setTimeout};vm.runInNewContext(bundle,ctx);
const E=ctx.window.Pokeca,importCtx={};vm.runInNewContext(fs.readFileSync('ui/deck-code-import.js','utf8'),importCtx);
const api=importCtx.PokecaDeckCodeImport;
const catalog=api.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),read('data/deck-building/official-import-verified-extension.json'));
const effects=new Map([...read('data/effect-extensions/compiled.json').records,...read('data/reference-effects/plans.json').records].map(r=>[String(r.officialCardId),r]));
const sources=[{id:'FkVVb5-MGYuvf-5bkFFk',name:'ドラパルトex／ヨノワール',sourceRef:'https://hashimu.com/official-events/2927'},{id:'YD4JG8-MvnmEi-x8xccx',name:'タケルライコex／ファイアローex',sourceRef:'https://hashimu.com/official-events/2910'}];
const keys=['saveDeckID','deck_pke','deck_gds','deck_tool','deck_tech','deck_sup','deck_sta','deck_ene'];
function fields(html){
 const result={};
 for(const tag of html.match(/<input\b[^>]*>/gi)||[]){
  const a={};for(const m of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))a[m[1].toLowerCase()]=m[2]??m[3]??m[4];
  if(a.type?.toLowerCase()!=='hidden'||!keys.includes(a.name))continue;
  assert(!Object.hasOwn(result,a.name),'duplicate official field '+a.name);result[a.name]=a.value??'';
 }
 return result;
}
function counts(cards){const m={};for(const c of cards){const k=String(c.validationReference?.officialCardId??'');assert(/^\d+$/.test(k),'unresolved physical card');m[k]=(m[k]||0)+1;}return Object.entries(m).sort();}
async function loadTournamentDecks(deckSources=sources){
 const decks=[];
 for(const d of deckSources){
  const res=await fetch('https://www.pokemon-card.com/deck/deck.html?deckID='+encodeURIComponent(d.id),{signal:AbortSignal.timeout(30000),redirect:'error'});assert(res.ok,'official deck HTTP '+res.status);
  const html=await res.text();assert(html.length<=3000000);
  const matched=api.matchCatalog(api.parseFields(fields(html),d.id),catalog);
  assert.equal(matched.total,60);assert(matched.cards.every(c=>c.identityStatus==='CONFIRMED'&&effects.has(String(c.officialCardId))),'unresolved exact print in '+d.id);
  const cards=matched.cards.map(c=>{const r=effects.get(String(c.officialCardId));return {name:r.deckName,category:r.category,count:c.count,referenceOfficialCardId:String(c.officialCardId)};});
  decks.push({...d,source:'tournament',cards,htmlSha256:crypto.createHash('sha256').update(html).digest('hex')});
 }
 return decks;
}
async function main(){
 const teacherId=process.env.TEACHER_SEAT,firstPlayer=process.env.FIRST_PLAYER;assert(['ai','you'].includes(teacherId)&&['ai','you'].includes(firstPlayer));
 const decks=await loadTournamentDecks();
 let seed=730011;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const init=E.createReferenceValidationMatch({decks},{rng,firstPlayer,firstDeck:0});assert(init.ok,'canonical deck validation: '+JSON.stringify(init));
 // Compare entire physical initial deck composition; no assumed seat mapping.
 for(let i=0;i<2;i++){
  const d=decks[i],p=init.game.players.find(p=>p.id===(i===0?'you':'ai'));assert(p);
  const physical=[p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean);
  assert.equal(physical.length,60,'initial deck zone count');
  const expected=Array.from(d.cards,c=>[c.referenceOfficialCardId,c.count]).sort();const actual=counts(physical);assert.deepEqual(actual,expected,'seat/print mismatch: '+JSON.stringify({seat:p.id,actual,expected}));
  d.entries=d.cards.map(c=>{const card=physical.find(x=>String(x.validationReference?.officialCardId)===c.referenceOfficialCardId);assert(card);return {referenceOfficialCardId:c.referenceOfficialCardId,count:c.count,card,record:effects.get(c.referenceOfficialCardId)};});
 }
 const report=await runMatch({bundle,expectedSha256,decks,teacherId,firstPlayer,seed:730011,analysisSeed:71337,depth:1,maxNodes:64,sampleCount:2,maxActions:500});
 fs.mkdirSync('artifacts/teacher-pro',{recursive:true});fs.writeFileSync('artifacts/teacher-pro/'+teacherId+'-'+firstPlayer+'.json',JSON.stringify({scope:'full-information development smoke',expectedSha256,deckSources:decks.map(({id,sourceRef,htmlSha256})=>({id,sourceRef,htmlSha256})),...report},null,2));
 console.log('TEACHER_REAL_MATCH',JSON.stringify({...report,decisions:undefined}));
 assert.equal(report.failure,null,'unfinished match: '+report.failure);
 assert(report.teacherTurns>0&&report.explored>0,'teacher never evaluated a complete root');
}
module.exports={loadTournamentDecks};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
