'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},performance,console,setTimeout};
const src=fs.readFileSync('ui/engine.bundle.js','utf8')
 .replace('function raceReply(', 'window.reply=raceReply;function raceReply(')
 .replace('window.Pokeca={','window.getModule=req;window.Pokeca={');
vm.runInNewContext(src,ctx);
const {Pokeca:E,getModule:get,reply}=ctx.window;
const {teacherMenu}=get('pokeca_ai_port');
const {executeCanonicalAction:execute}=get('pokeca_canonical_controller');
const runtime=get('pokeca_reference_effect_runtime');
const records=E.getReferenceEffectCatalog({includeExtensions:true}).records;
function entry(key,count){
 const r=records.find(x=>x.officialCardId===key);
 return {name:r.deckName,category:r.category,referenceOfficialCardId:key,count};
}
const decks=['a','b'].map(id=>({id,name:id,cards:[entry('45770',4),entry('45913',2),entry('50853',2),entry('49463',42),entry('49460',10)]}));
let seed=5;
const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const {game}=E.createReferenceValidationMatch({decks},{rng,firstPlayer:'you',firstDeck:0});
game.turnNumber=14;
const p=game.players.find(p=>p.id==='you'),o=game.players.find(p=>p.id!=='you');
function arrange(side){
 const pool=[side.active,...side.bench,...side.hand,...side.deck];
 const take=name=>pool.splice(pool.findIndex(c=>c.name===name),1)[0];
 side.active=take('ドラメシヤ');
 side.bench=[take('キチキギスex')];
 side.hand=[take('ボスの指令')];
 side.active.energyCards=[take('基本超エネルギー')];
 side.bench[0].energyCards=[];
 side.deck=pool;
}
arrange(p);arrange(o);
function check(front,bench,expected){
 o.active.damage=front;o.bench[0].damage=bench;
 const before=JSON.stringify(game);
 const q=teacherMenu(game,p.id);
 const a=q.legalActions.find(a=>a.type==='attack_turn');
 assert(a);
 const picked=reply(game,p.id,q,a,runtime,teacherMenu,execute,()=>false);
 assert.equal(picked.type,expected);
 assert(q.legalActions.includes(picked));
 assert.equal(JSON.stringify(game),before);
}
check(0,200,'play_supporter');
check(60,200,'play_supporter');
check(0,190,'attack_turn');
check(60,190,'attack_turn');
console.log('PASS four forced-switch reply scenarios');
{
game.turnPlayer='ai';game.turnNumber=13;o.active.damage=0;o.bench[0].damage=200;o.hand=[];
const q=E.getAIPolicyOptions(game,'ai');
const pass=q.legalActions.find(a=>a.type==='end_turn');
const verdict=E.chooseTeacherProCandidate.compareLines(game,q,pass,()=>false);
assert.deepEqual(Array.from(verdict.steps[1]),['play_supporter','attack_turn','take_prizes']);
console.log('PASS legal reply in full comparison');
}
{
game.turnPlayer='ai';game.turnNumber=13;o.active.damage=0;o.bench[0].damage=0;
o.deck.push(...o.hand);o.hand=o.active.energyCards;o.active.energyCards=[];
o.bench.push(o.deck.splice(o.deck.findIndex(c=>c.name==='ドラメシヤ'),1)[0]);o.bench[1].energyCards=[];o.bench[1].damage=0;
o.prizes=1;o.deck.push(...o.prizeCards.splice(1));o.hand.unshift(o.deck.splice(o.deck.findIndex(c=>c.name==='基本炎エネルギー'),1)[0]);p.deck.push(...p.hand);p.hand=[];p.active.damage=60;o.active.damage=60;p.prizes=1;p.deck.push(...p.prizeCards.splice(1));
const q=E.getAIPolicyOptions(game,'ai');
const choices=q.legalActions.filter(a=>a.type==='attach_energy');

const wrong=choices.find(a=>a.target==='active'&&a.cardIndex===0);
assert.equal(o.hand[0].name,'基本炎エネルギー');
assert.equal(o.hand[1].name,'基本超エネルギー');
const result=E.chooseTeacherProCandidate.compareLines(game,q,wrong,()=>false);
assert.equal(result.action.cardIndex,1);
assert.equal(result.action.target,'active');
assert.deepEqual(Array.from(result.steps[0]),['attach_energy','attack_turn']);
assert.equal(result.rejected[0].reason,'result');
console.log('PASS same target, different energy, winning attack');
}
