'use strict';
// Real reference-identified physical halves through the battle UI renderer.
// CSS geometry, menu and long-press interactions are separately covered in
// test_g_base_008_browser.py (Chromium).
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('ui/mobile.js','utf8');
const engine=Function('window',fs.readFileSync('ui/engine.bundle.js','utf8')+';return window.Pokeca;')({});
const manifest=JSON.parse(fs.readFileSync('data/fixed-test-decks.json','utf8'));
const rows=manifest.decks[0].cards,at=rows.findIndex(c=>c.name==='メガガルーラex');
rows.splice(at,1,...['left','right'].map(referenceCombinedHalf=>({name:'伝説の溶岩洞',category:'stadium',count:2,referenceOfficialCardId:'50411',referenceCombinedHalf})));
let seed=2;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const created=engine.createReferenceValidationMatch(manifest,{rng,firstDeck:0});
assert(created.ok);
let game=created.game;
const me=game.players.find(x=>x.id==='you');
for(const half of ['left','right']){
 if(me.hand.some(c=>c.validationReference?.combinedHalf===half))continue;
 const zone=[me.deck,me.prizeCards].find(x=>x.some(c=>c.validationReference?.combinedHalf===half));
 assert(zone);const idx=zone.findIndex(c=>c.validationReference?.combinedHalf===half);
 // A fixture rearrangement only; keep every physical card and the prize count.
 me.hand.push(zone.splice(idx,1)[0]);if(zone===me.prizeCards)zone.push(me.deck.shift());
}
const port=engine.createUIPort({getGame:()=>game,setGame:g=>game=g});
assert(port.loadGame(game).ok);
const view=port.getView('you'),owner=view.players.find(p=>p.id==='you');
const fn=new Function('selected','cardArt','legalMarks','attachedEnergyHTML','damageBadge','badges',
 src.slice(src.indexOf('  const idOf='),src.indexOf('  // Public play'))+src.slice(src.indexOf('  const halfLabel='),src.indexOf('  const symbols='))+'\n'+src.slice(src.indexOf('  function cardHTML('),src.indexOf('  function zoneHTML('))+';return cardHTML;');
const render=fn(null,()=>'<img>',()=>'',()=>'',()=>'',()=>'');
for(const [half,suffix] of [['left','左'],['right','右']]){
 const c=owner.hand.find(x=>x.validationReference?.combinedHalf===half);assert(c);
 const html=render(c,view,owner,true);
 assert(html.includes('data-card-name="伝説の溶岩洞"'));
 assert(html.includes('data-card-half="'+half+'"'));
 assert(html.includes('data-card-display-name="伝説の溶岩洞（'+suffix+'）"'));
 assert(html.includes('aria-label="伝説の溶岩洞（'+suffix+'）・手札"'));
 assert(html.includes('class="stadium-half-badge" aria-hidden="true">'+suffix+'</span>'));
}
const plain=owner.hand.find(x=>!x.validationReference?.combinedHalf);assert(plain);
assert(!render(plain,view,owner,true).includes('stadium-half-badge'));
const css=fs.readFileSync('ui/mobile.css','utf8');
assert.match(css,/#self-hand \.card\[data-card-half\]>\.stadium-half-badge\{\s*position:absolute;/);
assert.match(css,/z-index:8;pointer-events:none/);
assert.match(fs.readFileSync('ui/table-components.js','utf8'),/el\.dataset\.cardDisplayName\|\|el\.dataset\.cardName/);
console.log('PASS real left/right printed identities, distinct visible markup only in hand, normal cards unchanged, zoom title contract');
