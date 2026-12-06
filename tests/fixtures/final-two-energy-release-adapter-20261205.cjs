'use strict';
const assert=require('node:assert/strict');
const ids=new Set(['49650','50246']);
function verifyRecord(E,r,kind,e){
 if(kind!=='ability'||!ids.has(String(r.officialCardId)))return null;
 assert.equal(e.effectId,r.abilities[e.effectIndex??0].effectId);
 const results=require('./final-four-energy-legal-20261205.cjs')(E,String(r.officialCardId));
 assert.equal(results.length,String(r.officialCardId)==='49650'?3:5);
 assert(results.every(x=>x.id===String(r.officialCardId)&&x.status==='SUCCEEDED'&&x.identities===120));
 return {status:'SUCCEEDED',checks:['EXACT_PRINT_LEGAL_SCENARIOS','NEGATIVE_BRANCHES','PHYSICAL_CARD_CONSERVATION','EXACT_SAVE_RESTORE'],details:{results}};
}
function capture(r,kind,e){
 if(kind!=='ability'||!ids.has(String(r.officialCardId)))return null;
 const fs=require('fs'),vm=require('vm'),ctx={window:{},console,Math,performance,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
 const E=ctx.window.Pokeca,cases=[],id=String(r.officialCardId);
 const results=require('./final-four-energy-browser-capture-20261205.cjs')(E,id,c=>cases.push(c));
 assert.equal(results.length,id==='49650'?3:5);assert.equal(cases.length,id==='49650'?2:3);
 for(const c of cases){assert.equal(c.id,id);assert.equal(c.pending.pendingReferenceChoice.effectId,e.effectId);assert.equal(E.getReferenceEffectRecord(c.pending.players[0].active).officialCardId,id);}
 return {r,kind,e,sourceId:cases[0].pending.players[0].active.id,game:cases[0].pending,finalSix:{id,proof:{cases}}};
}
module.exports={verifyRecord,capture};
