'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('ui/mobile.js','utf8').split('// AI_DECK_CHOICES_BEGIN')[1].split('// AI_DECK_CHOICES_END')[0];
const collect=new Function(src+';return collectTrainingDecks;')();
const decks=[{id:'a',name:'正常'},{id:'b',name:'登録漏れ'},{id:'c',name:'59枚'},{id:'d',name:'複合'},{id:'e',name:'同じ構成'}];
const saved={read:()=>({decks}),matchEntries(d){if(d.id==='b')throw Error('BLOCKED');if(d.id==='c')throw Error('デッキを60枚にしてください。');return [{referenceOfficialCardId:d.id==='d'?'2':'1',count:60,name:'カード'}];},diagnoseDeck:d=>({issues:d.id==='b'?[{id:'49545',name:'ディアルガ',count:1,reason:'NO_EFFECT_PLAN'}]:[]}),diagnosisReason:()=> '公式効果の接続待ち'};
const rows=collect(saved,new Map(),new Map([['2',{facts:{combinedStadium:true}}]]),()=>{},d=>JSON.stringify(d.cards));
assert.equal(rows.length,5);assert.deepEqual(rows.filter(r=>r.deck).map(r=>r.name),['正常','同じ構成']);assert.equal(rows[0].signature,rows[4].signature);assert.match(rows[1].reason,/ディアルガ.*49545/);assert.match(rows[2].reason,/60枚/);assert.match(rows[3].reason,/複合スタジアム/);assert.equal(decks.length,5);
console.log('PASS no silently hidden saved decks, exact diagnostic, distinct composition');
