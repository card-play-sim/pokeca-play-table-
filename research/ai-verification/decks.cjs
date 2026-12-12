'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const {loadTournamentDecks}=require('../teacher-ai/teacher-real-match-smoke.cjs');
const sources=[
 {id:'FkVVb5-MGYuvf-5bkFFk',name:'ドラパルトex／ヨノワール',sourceRef:'https://hashimu.com/official-events/2927'},
 {id:'YD4JG8-MvnmEi-x8xccx',name:'タケルライコex／ファイアローex',sourceRef:'https://hashimu.com/official-events/2910'},
 {id:'XRSpyM-EaOki6-XRypyR',name:'シロナのガブリアスex',sourceRef:'https://hashimu.com/official-events/2927'},
 {id:'FVFVFv-5ipW9F-bdkvfk',name:'メガドリュウズex／メガエアームドex',sourceRef:'https://hashimu.com/official-events/2910'},
 {id:'LnL9Lg-MqTaUu-nHNLLN',name:'フーディン／ドデカバシ',sourceRef:'https://hashimu.com/official-events/2910'}
];
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const sha=data=>createHash('sha256').update(data).digest('hex');
function loadSavedDecks(file){
 const bytes=fs.readFileSync(file),data=JSON.parse(bytes);
 const context={};context.window=context;
 for(const file of ['ui/deck-code-import.js','ui/saved-decks.js']){
  vm.runInNewContext(fs.readFileSync(file,'utf8'),context,{filename:file});
 }
 const {PokecaDeckCodeImport:importer,PokecaSavedDecks:saved}=context;
 const catalog=importer.catalogFrom(read('data/official-image-registry.json'),read('data/reference-effects/catalog.json'),
  read('data/deck-building/catalog.json'),read('data/deck-building/m7-official-image-extension.json'),
  read('data/deck-building/official-import-verified-extension.json'));
 const plans=saved.plansFrom(read('data/reference-effects/plans.json'),read('data/effect-extensions/compiled.json'));
 const payload=data.schemaVersion===1&&data.deck?{decks:[data.deck]}:data;
 const {decks}=saved.read({getItem:()=>JSON.stringify(payload)});
 assert(decks.length,'Saved-deck export is empty');
 return decks.map(deck=>{
  assert(typeof deck.id==='string'&&typeof deck.name==='string','Saved deck has no ID or name');
  return {id:'saved:'+deck.id,name:deck.name,source:'saved',cards:saved.matchEntries(deck,catalog,plans),exportSha256:sha(bytes)};
 });
}
async function roster(savedFile){
 const decks=await loadTournamentDecks(sources);
 if(savedFile)decks.push(...loadSavedDecks(savedFile));
 assert.equal(new Set(decks.map(d=>d.id)).size,decks.length,'Duplicate deck ID');
 return decks;
}
function pairedPlan(count,size,seed){
 assert(Number.isSafeInteger(count)&&count>0&&(count===10||count%4===0),'Match count must be 10 or a positive multiple of four');
 assert(Number.isInteger(size)&&size>=2&&Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff);
 const pairs=[];
 for(let a=0;a<size;a++)for(let b=a;b<size;b++)pairs.push([a,b]);
 return Array.from({length:count},(_,i)=>{
  const group=Math.floor(i/4);
  return {i,seed:(seed+Math.imul(group,2654435761))>>>0,pair:pairs[group%pairs.length],
   firstPlayer:i%4<2?'you':'ai',candidateSeat:i%2?'ai':'you'};
 });
}
module.exports={roster,loadSavedDecks,pairedPlan,sha};
