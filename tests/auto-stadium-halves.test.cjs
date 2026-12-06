'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('ui/mobile.js','utf8').split('// AUTO_STADIUM_HALVES_BEGIN')[1].split('// AUTO_STADIUM_HALVES_END')[0];
const Pokeca={getReferenceEffectCatalog:()=>({records:[{officialCardId:50411,facts:{combinedStadium:{}}},{officialCardId:'2',facts:{combinedStadium:{}}},{officialCardId:'3',facts:{}}]})};
const resolve=new Function('Pokeca',source+';return resolveStadiumHalves;')(Pokeca);
const row=(count,half,id='50411')=>({name:'伝説の溶岩洞',category:'stadium',count,referenceOfficialCardId:id,...(half?{referenceCombinedHalf:half}:{})});
const manifest=(...cards)=>({id:'source',decks:[{id:'one',cards},{id:'two',cards:structuredClone(cards)}]});
const halves=(deck,id='50411')=>Object.fromEntries(['left','right'].map(h=>[h,deck.cards.filter(e=>String(e.referenceOfficialCardId)===id&&e.referenceCombinedHalf===h).reduce((n,e)=>n+e.count,0)]));
for(const count of [1,2,3,4]){
 const m=manifest(row(count),{name:'other',category:'pokemon',count:60-count,referenceOfficialCardId:'3'});
 const original=structuredClone(m),out=resolve(m);
 assert.deepEqual(m,original);for(const d of out.decks){assert.deepEqual(halves(d),{left:Math.ceil(count/2),right:Math.floor(count/2)});assert.equal(d.cards.reduce((n,e)=>n+e.count,0),60);}
 assert.deepEqual(resolve(out),out);
}
assert.deepEqual(resolve(manifest(row(3,'right'),row(1,'left'))).decks[0].cards,[row(3,'right'),row(1,'left')]);
assert.deepEqual(halves(resolve(manifest(row(1),row(1),row(1),row(1))).decks[0]),{left:2,right:2});
assert.deepEqual(halves(resolve(manifest(row(2,'right'),row(2))).decks[0]),{left:2,right:2});
const alias=resolve(manifest({name:'伝説の溶岩洞',category:'stadium',count:4}),{'伝説の溶岩洞':'50411'});
assert.deepEqual(alias.decks[0].cards.map(e=>[e.referenceCombinedHalf,e.count]),[['left',2],['right',2]]);
const normal=manifest(row(4,undefined,'3'));assert.deepEqual(resolve(normal),normal);
assert.throws(()=>resolve(manifest(row(0))),/枚数/);
assert(!fs.readFileSync('ui/mobile.js','utf8').includes('複合スタジアムの左右を確認'));
assert(!/unresolvedStadiumHalves|chooseStadiumHalves/.test(fs.readFileSync('ui/mobile.js','utf8')),'removed helper must have no call sites');
console.log('PASS automatic stadium halves, exact explicit halves, both decks, count conservation, no mutation, no prompt');
