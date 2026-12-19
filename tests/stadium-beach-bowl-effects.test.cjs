'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {compile}=require('../engine/reference-effect-plans.cjs');
function rowFromText(officialCardId,name,text,sha="fixture"){return {officialCardId,name,deckName:name,category:"stadium",text,attacks:[],abilities:[],facts:{},set:"fixture",cardNumber:officialCardId,source:{sha256:sha},imageSourceUrl:"fixture"}}
function readRow(v,officialCardId){const name=v.html.match(/カード詳細（([^）]+)）/)[1],text=v.html.match(/<h2 class="mt20">スタジアム<\/h2>\s*<p>([\s\S]*?)<\/p>/)[1].replace(/<span class="icon-[^"]+"><\/span>/g,m=>{const t=m.match(/icon-([a-z]+)/)[1];return {psychic:"[超]",electric:"[雷]",water:"[水]",darkness:"[悪]",grass:"[草]",fire:"[炎]",fighting:"[闘]",metal:"[鋼]",dragon:"[竜]",colorless:"[無色]"}[t]||m;}).replace(/<br\s*\/?>/g,"").replace(/\s+/g,"");if(v.url!==`https://www.pokemon-card.com/card-search/details.php/card/${officialCardId}`)throw Error("url mismatch");return rowFromText(officialCardId,name,text,v.htmlSha256);}
const STADIUM_IDS={beach:'44967',bowl:'44964',zero:'46041',excite:'47733',gravity:'46446',trench:'50409',lava:'50411'};
const rows=Object.values(STADIUM_IDS).map(id=>{const v=JSON.parse(fs.readFileSync('data/effect-extensions/evidence/'+id+'.json','utf8'));assert.equal(crypto.createHash('sha256').update(v.html).digest('hex'),v.htmlSha256);return readRow(v,id);});
rows.push(rowFromText('47796','危ない廃墟','おたがいのプレイヤーは、それぞれ、自分の番に、たねポケモン（[悪]ポケモンをのぞく）をベンチに出すたび、そのポケモンにダメカンを2個のせる。'));
const compiled=compile({records:rows}).records;
// Combined stadiums carry paired plans only through the evidence-gated build
// (facts.combinedStadium); take those two records from the generated catalog.
const generated=require('../data/effect-extensions/compiled.json').records;
for(const id of ['50409','50411']){const i=compiled.findIndex(r=>r.officialCardId===id);compiled[i]=generated.find(r=>String(r.officialCardId)===id);}
const byId=id=>compiled.find(r=>r.officialCardId===id);
let n=0;function eq(x,y,label=""){n++;if(x!==y)throw Error(`assert ${n} ${label}: ${JSON.stringify(x)} !== ${JSON.stringify(y)}`);}
function okTrue(x,label=""){n++;if(!x)throw Error(`assert ${n} ${label}: expected truthy, got ${JSON.stringify(x)}`);}
// --- compile-level expectations ---
eq(byId('44967').mainPlan?.mechanic,'STADIUM_FILTERED_RETREAT','beach mechanic');
eq(byId('44967').mainPlan.stage,0,'beach stage');
eq(byId('44967').mainPlan.amount,1,'beach amount');
eq(byId('44967').mainPlan.free,false,'beach free');
eq(byId('44964').mainPlan?.mechanic,'STADIUM_ACTIVE','bowl mechanic');
eq(byId('44964').mainPlan.mode,'basicBench','bowl mode');
eq(byId('44964').mainPlan.excludeRule,true,'bowl excludeRule');
eq(byId('44964').mainPlan.amount,1,'bowl amount');
eq(byId('44964').mainPlan.endTurn,undefined,'bowl does not end turn');
eq(byId('46041').mainPlan?.mechanic,'STADIUM_ZERO_AREA','zero mechanic');
eq(byId('47733').mainPlan?.mechanic,'STADIUM_STAGE_HP','excite mechanic');
eq(byId('46446').mainPlan?.mechanic,'STADIUM_STAGE_HP','gravity mechanic');
eq(byId('50409').mainPlan?.mechanic,'STADIUM_PAIRED_DOUBLE_HEAL','trench mechanic');
eq(byId('50411').mainPlan?.mechanic,'STADIUM_PAIRED_EVOLVED_SUPPRESSION','lava mechanic');
eq(byId('47796').mainPlan?.mechanic,'RUINS','ruins mechanic');
// Wording mutations must not compile to the same plans.
eq(compile({records:[{...byId('44967'),text:byId('44967').text+'追加条件。'}]}).records[0].mainPlan?.mechanic==='STADIUM_FILTERED_RETREAT',false,'beach mutation rejected');
eq(compile({records:[{...byId('44964'),text:byId('44964').text+'追加条件。'}]}).records[0].mainPlan?.mechanic==='STADIUM_ACTIVE',false,'bowl mutation rejected');
// --- battle harness (actual bundled Core/Controller/AI/Snapshot, candidate runtime) ---
function fixture(key,name,category,facts={},plan=null,attacks=[],abilities=[]){return {officialCardId:key,name,deckName:name,category,attacks,abilities,facts,set:"test",cardNumber:key,source:{sha256:"test"},imageSourceUrl:"test",mainPlan:plan};}
const drawAbility={name:'ドロー',text:'自分の番に1回使える。自分の山札を1枚引く。',effectId:'fx-draw',plan:{mechanic:'ABILITY_DRAW_CARDS',commands:['DRAW'],amount:1}};
const healAbility={name:'かいふく',text:'自分の番に1回使える。このポケモンのHPを「30」回復する。',effectId:'fx-heal',plan:{mechanic:'ABILITY_HEAL_SELF',commands:['HEAL'],amount:30}};
const vanilla130={name:'たいあたり',cost:['無色'],damage:'130',text:'',effectId:'fx-vanilla',plan:{mechanic:'VANILLA_DAMAGE',commands:['DAMAGE']}};
const benchSearchAttack={name:'なかまをよぶ',cost:['無色'],damage:'0',text:'自分の山札からたねポケモンを1枚選び、ベンチに出す。そして山札を切る。',effectId:'fx-benchsearch',plan:{mechanic:'SEARCH_BASIC_TO_BENCH_ATTACK',commands:['SEARCH_DECK','BENCH_FROM_ZONE','SHUFFLE_DECK'],limit:1}};
const oppTopBenchAttack={name:'おびきだす',cost:['無色'],damage:'0',text:'相手の山札を上から5枚オモテにして、その中からたねポケモンを好きなだけ選び、相手のベンチに出す。残りのカードは山札にもどして切る。',effectId:'fx-opptop',plan:{mechanic:'ATTACK_OPPONENT_TOP_BENCH',commands:['REVEAL','BENCH_FROM_ZONE','SHUFFLE_DECK'],limit:5}};
function mon(key,name,type,opts={}){const stage=opts.stage??0;return fixture(key,name,'pokemon',{types:[type],hp:opts.hp??120,stage,basic:stage===0,prizeCount:opts.rule?2:1,rulePokemon:!!opts.rule,retreatCost:opts.retreat??1,teraBenchProtection:!!opts.tera,evolvesFrom:opts.evolvesFrom||null},null,opts.attacks||[],opts.abilities||[]);}
const basicA=mon('ba','たねA','草',{retreat:2});
const basicB=mon('bb','たねB','水',{retreat:1});
const basicC=mon('bc','たねC','炎',{});
const basicD=mon('bd','たねD','雷',{});
const basicE=mon('be','たねE','超',{});
const basicF=mon('bf','たねF','闘',{});
const basicG=mon('bg','たねG','鋼',{});
const basicH=mon('bh','たねH','竜',{});
const darkBasic=mon('dk','悪たね','悪',{});
const ruleEx=mon('ex','テストex','超',{rule:true,hp:220,retreat:2});
const stage1=mon('s1','1進化','草',{stage:1,hp:150,retreat:2,evolvesFrom:'たねA',abilities:[drawAbility]});
const stage1C=mon('s1c','1進化C','炎',{stage:1,hp:140,evolvesFrom:'たねC'});
const stage2=mon('s2','2進化','草',{stage:2,hp:300,retreat:3,evolvesFrom:'1進化'});
const teraBasic=mon('tera','テラたね','水',{tera:true});
const healBasic=mon('heal','回復たね','草',{abilities:[healAbility]});
const drawBasic=mon('drawb','ドローたね','超',{abilities:[drawAbility]});
const attacker=mon('atk','攻撃たね','無色',{attacks:[vanilla130]});
const benchSearcher=mon('bs','呼ぶたね','無色',{attacks:[benchSearchAttack]});
const topBencher=mon('tb','おびきたね','悪',{attacks:[oppTopBenchAttack]});
const energy=fixture('en','基本雷エネルギー','energy',{},{mechanic:'BASIC_ENERGY',commands:['ATTACH_ENERGY']});
const fossil=fixture('fos','古びたテストの化石','item',{prizeCount:1,rulePokemon:false,teraBenchProtection:false},{mechanic:'TRAINER_FOSSIL_BASIC',commands:['BENCH_FROM_ZONE','ADD_STATE','DISCARD'],hp:60,type:'無色'});
const catalog={records:[...compiled,basicA,basicB,basicC,basicD,basicE,basicF,basicG,basicH,darkBasic,ruleEx,stage1,stage1C,stage2,teraBasic,healBasic,drawBasic,attacker,benchSearcher,topBencher,energy,fossil],defaultValidationReferences:{}};
function card(r,key,half){return {id:key,cardId:key,name:r.name,species:r.name,kind:['supporter','item','tool'].includes(r.category)?'trainer':r.category,cardType:r.category==='supporter'?'SUPPORTER':r.category==='stadium'?'STADIUM':r.category==='item'?'ITEM':r.category==='tool'?'TOOL':undefined,hp:r.facts.hp,damage:0,basic:r.facts.basic,stage:r.facts.stage,evolvesFrom:r.facts.evolvesFrom||null,retreatCost:r.facts.retreatCost,prizeCount:r.facts.prizeCount,energyType:r===energy?'雷':undefined,isSpecial:false,tools:[],energyCards:[],energies:[],attacks:[],abilities:[],enteredTurn:1,validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false,...(half?{combinedHalf:half,collectorNumber:r.facts.combinedStadium[half].collectorNumber}:{})}};}
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8'),rt=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const markers=[...bundle.matchAll(/"([^"]+)":function\(require,module,exports\)\{/g)],defs=new Map(),cache=new Map();
for(let i=0;i<markers.length;i++){const a=markers[i],start=a.index+a[0].length,end=i+1<markers.length?markers[i+1].index-2:bundle.indexOf("}},cache=",start);defs.set(a[1],bundle.slice(start,end));}
function req(name){name=name.replace(/^\.\//,"").replace(/\.js$/,"");if(name==="pokeca_reference_effect_data")return catalog;if(name==="pokeca_effect_extensions")return {catalog:x=>x};if(cache.has(name))return cache.get(name).exports;const source=name==="pokeca_reference_effect_runtime"?rt:defs.get(name);if(!source)throw Error("Missing actual module "+name);const m={exports:{}};cache.set(name,m);new Function("require","module","exports",source)(req,m,m.exports);return m.exports;}
const X=req("pokeca_reference_effect_runtime"),Core=req("pokeca_engine_core"),Controller=req("pokeca_canonical_controller"),AI=req("pokeca_ai_port"),Snapshot=req("pokeca_session_snapshot"),Effects=req("pokeca_effect_service");
function clone(g){return JSON.parse(JSON.stringify(g));}
function ok(g,actor,action){const result=Controller.executeCanonicalAction(g,actor,action);eq(result.ok,true,JSON.stringify(result.errors||[]));return result;}
function reject(g,actor,action){const before=JSON.stringify(g),result=Controller.executeCanonicalAction(g,actor,action);eq(result.ok,false,"reject");eq(JSON.stringify(g),before,"no mutation");}
function legal(g,actor,type){return AI.getLegalActions(g,actor).actions.filter(a=>a.type===type);}
function settle(g){for(let i=0;i<16;i++){const pend=g.pendingPrizeSelection||g.pendingReferenceChoice;if(!pend)break;const actor=pend.playerId;const acts=AI.getLegalActions(g,actor).actions;const a=acts.find(a=>a.type==='take_prizes')||acts.find(a=>a.type==='resolve_reference_choice')||acts.find(a=>a.type==='promote');okTrue(a,'settle action for '+JSON.stringify(pend));ok(g,actor,a);}eq(g.pendingPrizeSelection||g.pendingReferenceChoice||null,null,'settled');}
function playStadium(g,actor,key){const option=X.handOptions(g,actor,key).find(o=>o.action?.type==='play_stadium');okTrue(option,'play_stadium option '+key);return ok(g,actor,X.completeAction(g,actor,option));}
function baseGame(actor='you'){
 const other=actor==='you'?'ai':'you';
 const p=Core.createPlayer({id:actor,active:card(basicA,'a'),bench:[card(basicB,'b1'),card(stage1,'b2')],hand:[],deck:[card(basicC,'d1'),card(ruleEx,'d2'),card(stage1C,'d3'),card(energy,'d4'),card(basicD,'d5')],discard:[]});
 const q=Core.createPlayer({id:other,active:card(basicA,'qa'),bench:[card(basicB,'qb1')],hand:[],deck:[card(basicC,'qd1'),card(energy,'qd2')],discard:[]});
 const g=Core.createGame({players:[p,q],turnPlayer:actor,turnNumber:3});
 g.referenceEffectValidation={adoptedPrints:0};g.referenceRngState=42;g.mode='practice';
 g.players[0].turnLimits={supporterUsed:false,abilityUses:{}};g.players[1].turnLimits={supporterUsed:false,abilityUses:{}};
 Effects.refresh(g);return g;
}
function setStadium(g,row,owner,playedTurn=2){g.stadium=card(row,'stadium');g.stadiumOwner=owner;g.stadiumPlayedTurn=playedTurn;g.stadiumPlayedBy=owner;Effects.refresh(g);}
// --- ビーチコート: basic-only retreat discount, both players, floor 0 ---
for(const actor of ['you','ai']){
 const g=baseGame(actor),p=g.players[0],q=g.players[1];
 eq(p.active.retreatCost,2,'base retreat cost');
 eq(p.bench[0].retreatCost,1,'base bench retreat cost');
 p.hand.push(card(byId('44967'),'beach'));
 playStadium(g,actor,'beach');
 eq(p.active.retreatCost,1,'beach: basic active -1');
 eq(p.bench[0].retreatCost,0,'beach: basic bench floor 0');
 eq(p.bench[1].retreatCost,2,'beach: evolved unchanged');
 eq(q.active.retreatCost,1,'beach: opponent basic -1');
 eq(q.bench[0].retreatCost,0,'beach: opponent bench basic floor 0');
 // Retreat the active basic paying only 1 Energy under Beach Court.
 p.active.energyCards.push(card(energy,'e1'));Effects.refresh(g);
 const retreats=legal(g,actor,'retreat');
 const r1=retreats.find(a=>a.benchInstanceId==='b1');okTrue(r1,'retreat offered');
 eq(r1.energyIds.length,1,'retreat pays 1 under beach');
 ok(g,actor,r1);
 eq(p.active.id,'b1','retreat switched active');
 eq(p.discard.some(c=>c.id==='e1'),true,'retreat energy discarded');
 // Replacing the stadium restores printed costs.
 ok(g,actor,{type:'end_turn'});ok(g,q.id,{type:'end_turn'});
 p.hand.push(card(byId('44964'),'bowl'));
 playStadium(g,actor,'bowl');
 eq(p.bench.find(c=>c.id==='a').retreatCost,2,'cost restored after replacement');
 eq(p.discard.some(c=>c.id==='beach'),true,'replaced stadium discarded');
 const persisted=clone(g);Snapshot.validateGame(persisted);eq(JSON.stringify(persisted),JSON.stringify(g),'snapshot round trip');
}
// Without Beach Court, a 2-cost retreat with only 1 Energy is not offered.
{
 const g=baseGame('you'),p=g.players[0];
 p.active.energyCards.push(card(energy,'e1'));Effects.refresh(g);
 eq(legal(g,'you','retreat').length,0,'no retreat with insufficient energy');
 p.active.energyCards.push(card(energy,'e2'));Effects.refresh(g);
 const r=legal(g,'you','retreat').find(a=>a.benchInstanceId==='b1');okTrue(r,'retreat offered at full cost');eq(r.energyIds.length,2,'retreat pays 2 without beach');
}
// --- ボウルタウン: once per turn, non-rule basics only, turn continues ---
for(const actor of ['you','ai']){
 const g=baseGame(actor),p=g.players[0],q=g.players[1];
 setStadium(g,byId('44964'),q.id);
 const opts=X.stadiumActions(g,actor);eq(opts.length,1,'bowl offered');
 const candIds=opts[0].requests[0].candidates.map(c=>c.id);
 okTrue(candIds.includes('d1'),'bowl candidate basic');
 eq(candIds.includes('d2'),false,'bowl excludes rule basic');
 eq(candIds.includes('d3'),false,'bowl excludes evolved');
 eq(AI.getLegalActions(g,actor).actions.some(a=>a.type==='use_stadium'),true,'bowl AI candidate');
 const action=X.completeAction(g,actor,opts[0]);action.selections={cards:['d1']};
 reject(g,actor,{...action,selections:{cards:['d2']}});
 reject(g,actor,{...action,selections:{cards:['d3']}});
 const oldDeck=p.deck.length;
 ok(g,actor,action);
 eq(p.bench.length,3,'bowl benched one');
 eq(p.bench.at(-1).id,'d1','bowl benched chosen basic');
 eq(p.bench.at(-1).enteredTurn,3,'bowl entry turn recorded');
 eq(p.deck.length,oldDeck-1,'bowl deck -1');
 eq(g.history.some(e=>e.details?.command==='SHUFFLE_DECK'),true,'bowl shuffled');
 eq(g.turnPlayer,actor,'bowl does not end turn');
 eq(X.stadiumActions(g,actor).length,0,'bowl once per turn');
 reject(g,actor,action);
 // The Pokémon benched this turn cannot evolve this turn, but can next turn.
 p.hand.push(card(stage1C,'ev1'));Effects.refresh(g);
 eq(legal(g,actor,'evolve').some(a=>a.targetInstanceId==='d1'),false,'no same-turn evolution');
 ok(g,actor,{type:'end_turn'});ok(g,q.id,{type:'end_turn'});
 eq(legal(g,actor,'evolve').some(a=>a.targetInstanceId==='d1'),true,'evolution next turn');
 ok(g,actor,legal(g,actor,'evolve').find(a=>a.targetInstanceId==='d1'));
 eq(p.bench.find(c=>c.id==='d1').species,'1進化C','evolved after bowl bench');
 // Opponent side has an independent once-per-turn use.
 ok(g,actor,{type:'end_turn'});
 eq(X.stadiumActions(g,q.id).length,1,'bowl independent per player');
}
// Bowl Town with a full bench is unavailable; choosing zero still shuffles and consumes the use.
{
 const g=baseGame('you'),p=g.players[0];
 setStadium(g,byId('44964'),'ai');
 p.bench.push(card(basicD,'b3'),card(basicE,'b4'),card(basicF,'b5'));Effects.refresh(g);
 eq(X.stadiumActions(g,'you').length,0,'bowl unavailable with full bench');
 p.bench.pop();Effects.refresh(g);
 const opts=X.stadiumActions(g,'you');eq(opts.length,1,'bowl offered with bench space');
 const action=X.completeAction(g,'you',opts[0]);action.selections={cards:[]};
 ok(g,'you',action);
 eq(p.bench.length,4,'bowl zero choice benches none');
 eq(g.history.some(e=>e.details?.command==='SHUFFLE_DECK'),true,'bowl zero choice shuffles');
 eq(X.stadiumActions(g,'you').length,0,'bowl zero choice consumes use');
}
// --- ゼロの大空洞: bench 8 with Tera, owner-first overflow discard ---
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 p.active=card(teraBasic,'a');p.bench=[card(basicB,'b1'),card(basicC,'b2'),card(basicD,'b3'),card(basicE,'b4'),card(basicF,'b5')];
 q.active=card(teraBasic,'qa');q.bench=[card(basicB,'qb1'),card(basicC,'qb2'),card(basicD,'qb3'),card(basicE,'qb4'),card(basicF,'qb5')];
 p.hand=[card(byId('46041'),'zero'),card(basicG,'h1'),card(basicH,'h2'),card(darkBasic,'h3')];
 q.hand=[card(basicG,'qh1'),card(basicH,'qh2')];
 Effects.refresh(g);
 eq(legal(g,'you','bench_basic').length,0,'no benching beyond 5 without zero area');
 playStadium(g,'you','zero');
 eq(X.benchLimit(g,p),8,'zero bench limit 8 with tera');
 ok(g,'you',{type:'bench_basic',cardId:'h1'});ok(g,'you',{type:'bench_basic',cardId:'h2'});ok(g,'you',{type:'bench_basic',cardId:'h3'});
 eq(p.bench.length,8,'zero bench 8');
 eq(legal(g,'you','bench_basic').length,0,'zero bench capped at 8');
 ok(g,'you',{type:'end_turn'});
 ok(g,'ai',{type:'bench_basic',cardId:'qh1'});ok(g,'ai',{type:'bench_basic',cardId:'qh2'});
 eq(q.bench.length,7,'zero opponent bench 7');
 ok(g,'ai',{type:'end_turn'});
 // Replacing Zero Area: both overflow; the stadium owner discards first.
 const prizesBefore=[p.prizes,q.prizes];
 p.hand.push(card(byId('44967'),'beach'));
 playStadium(g,'you','beach');
 eq(g.pendingReferenceChoice?.kind,'ZERO_BENCH_DISCARD','zero overflow queued');
 eq(g.pendingReferenceChoice.playerId,'you','zero owner discards first');
 settle(g);
 eq(p.bench.length,5,'zero owner bench back to 5');
 eq(q.bench.length,5,'zero opponent bench back to 5');
 eq(p.prizes,prizesBefore[0],'zero discard takes no prizes (you)');
 eq(q.prizes,prizesBefore[1],'zero discard takes no prizes (ai)');
 eq(g.status,'active','zero discard game continues');
}
// Zero Area overflow also triggers when the Tera Pokémon leaves play.
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 p.active=card(teraBasic,'a');p.bench=[card(basicB,'b1'),card(basicC,'b2'),card(basicD,'b3'),card(basicE,'b4'),card(basicF,'b5'),card(basicG,'b6'),card(basicH,'b7')];
 q.active=card(attacker,'qa');q.active.energyCards.push(card(energy,'qe1'));
 setStadium(g,byId('46041'),'you');
 eq(p.bench.length,7,'zero bench 7 before KO');
 ok(g,'you',{type:'end_turn'});
 const atk=legal(g,'ai','attack_turn')[0];okTrue(atk,'attacker attack offered');
 ok(g,'ai',atk);
 settle(g);
 eq(q.prizes,5,'tera KO prize taken');
 eq(p.bench.length,5,'zero overflow discard after tera KO');
 eq(p.active.id,'b1','promotion after tera KO');
}
// --- 最大HP増減ときぜつ ---
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 q.active=card(attacker,'qa');q.active.energyCards.push(card(energy,'qe1'));
 p.hand.push(card(byId('47733'),'excite'));
 Effects.refresh(g);
 eq(p.active.hp,120,'base hp');
 playStadium(g,'you','excite');
 eq(p.active.hp,150,'excite basic +30');
 eq(p.bench[1].hp,150,'excite evolved unchanged');
 eq(q.active.hp,150,'excite opponent basic +30');
 ok(g,'you',{type:'end_turn'});
 ok(g,'ai',legal(g,'ai','attack_turn')[0]);
 eq(p.active.id,'a','basic survives 130 under excite');
 eq(p.active.damage,130,'damage recorded');
 settle(g);
 p.hand.push(card(byId('44967'),'beach'));
 playStadium(g,'you','beach');
 settle(g);
 eq(p.discard.some(c=>c.id==='a'),true,'basic KO when excite leaves');
 eq(q.prizes,5,'prize after excite removal KO');
}
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 q.active=card(stage2,'qa');q.active.damage=280;q.bench=[card(basicB,'qb1')];
 p.bench=[card(stage1,'b2')];
 p.hand.push(card(byId('46446'),'gravity'));
 Effects.refresh(g);
 eq(q.active.hp,300,'stage2 base hp');
 playStadium(g,'you','gravity');
 settle(g);
 eq(q.discard.some(c=>c.id==='qa'),true,'stage2 KO under gravity');
 eq(p.prizes,5,'prize after gravity KO');
 eq(q.active.id,'qb1','promotion after gravity KO');
 eq(p.bench[0].hp,150,'gravity stage1 unchanged');
}
// --- 伝説の海溝: healing doubled, single half cannot be played ---
for(const actor of ['you','ai']){
 const g=baseGame(actor),p=g.players[0];
 p.active=card(healBasic,'a');p.active.damage=100;
 const left=card(byId('50409'),'trenchL','left'),right=card(byId('50409'),'trenchR','right');
 p.hand=[left];
 Effects.refresh(g);
 reject(g,actor,{type:'play_stadium',cardId:'trenchL'});
 p.hand.push(right);Effects.refresh(g);
 playStadium(g,actor,'trenchL');
 eq(g.stadium.id,'trenchL','trench in play');
 eq(p.hand.length,0,'both halves consumed');
 const ab=X.pokemonActions(g,actor,'a').find(o=>o.action.type==='use_ability');okTrue(ab,'heal ability offered');
 ok(g,actor,X.completeAction(g,actor,ab));
 eq(p.active.damage,40,'trench doubles heal 30 to 60');
}
{
 const g=baseGame('you'),p=g.players[0];
 p.active=card(healBasic,'a');p.active.damage=50;
 p.hand=[card(byId('50409'),'trenchL','left'),card(byId('50409'),'trenchR','right')];
 Effects.refresh(g);
 playStadium(g,'you','trenchL');
 const ab=X.pokemonActions(g,'you','a').find(o=>o.action.type==='use_ability');
 ok(g,'you',X.completeAction(g,'you',ab));
 eq(p.active.damage,0,'trench heal capped at damage');
 const g2=baseGame('you');g2.players[0].active=card(healBasic,'a');g2.players[0].active.damage=100;Effects.refresh(g2);
 const ab2=X.pokemonActions(g2,'you','a').find(o=>o.action.type==='use_ability');
 ok(g2,'you',X.completeAction(g2,'you',ab2));
 eq(g2.players[0].active.damage,70,'heal without trench is 30');
}
// --- 伝説の溶岩洞: evolved abilities suppressed, basics unaffected ---
{
 const g=baseGame('you'),p=g.players[0];
 p.bench=[card(stage1,'b2'),card(drawBasic,'b3')];
 Effects.refresh(g);
 eq(legal(g,'you','use_ability').some(a=>a.sourceInstanceId==='b2'),true,'stage1 ability before lava');
 p.hand=[card(byId('50411'),'lavaL','left'),card(byId('50411'),'lavaR','right')];
 Effects.refresh(g);
 playStadium(g,'you','lavaL');
 eq(legal(g,'you','use_ability').some(a=>a.sourceInstanceId==='b2'),false,'lava suppresses evolved ability');
 eq(legal(g,'you','use_ability').some(a=>a.sourceInstanceId==='b3'),true,'lava keeps basic ability');
 reject(g,'you',{type:'use_ability',sourceInstanceId:'b2',abilityId:'fx-draw'});
 const handBefore=p.hand.length;
 ok(g,'you',X.completeAction(g,'you',X.pokemonActions(g,'you','b3').find(o=>o.action.type==='use_ability')));
 eq(p.hand.length,handBefore+1,'basic draw ability works under lava');
 ok(g,'you',{type:'end_turn'});ok(g,'ai',{type:'end_turn'});
 p.hand.push(card(byId('44967'),'beach'));
 playStadium(g,'you','beach');
 eq(legal(g,'you','use_ability').some(a=>a.sourceInstanceId==='b2'),true,'ability returns after lava replaced');
}
// --- 同名スタジアムの拒否と入れ替え ---
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 p.hand=[card(byId('44967'),'beach1'),card(byId('44964'),'bowl1')];
 q.hand=[card(byId('44967'),'beach2'),card(byId('44964'),'bowl2')];
 Effects.refresh(g);
 playStadium(g,'you','beach1');
 reject(g,'you',{type:'play_stadium',cardId:'bowl1'});
 ok(g,'you',{type:'end_turn'});
 reject(g,'ai',{type:'play_stadium',cardId:'beach2'});
 playStadium(g,'ai','bowl2');
 eq(g.stadium.id,'bowl2','replacement stadium in play');
 eq(g.stadiumOwner,'ai','replacement owner');
 eq(p.discard.some(c=>c.id==='beach1'),true,'replaced stadium to owner discard');
}
// --- 危ない廃墟: own-turn benching only, fossils count, deck benching counts ---
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 p.active=card(benchSearcher,'a');p.active.energyCards.push(card(energy,'e1'));
 p.bench=[card(basicB,'b1')];
 p.hand=[card(basicC,'h1'),card(darkBasic,'h2'),card(fossil,'h3')];
 p.deck=[card(basicD,'d1'),card(energy,'d2')];
 q.active=card(basicA,'qa');q.hand=[card(basicC,'qh1')];
 setStadium(g,byId('47796'),'ai');
 ok(g,'you',{type:'bench_basic',cardId:'h1'});
 eq(p.bench.find(c=>c.id==='h1').damage,20,'ruins counters from hand');
 ok(g,'you',{type:'bench_basic',cardId:'h2'});
 eq(p.bench.find(c=>c.id==='h2').damage,0,'ruins spares darkness basic');
 const atkOpt=X.pokemonActions(g,'you','a').find(o=>o.action.type==='attack_turn');okTrue(atkOpt,'bench search attack offered');
 const atk=X.completeAction(g,'you',atkOpt);if(atk.selections)atk.selections={cards:['d1']};
 ok(g,'you',atk);
 eq(p.bench.find(c=>c.id==='d1').damage,20,'ruins counters from deck benching');
 settle(g);
 ok(g,'ai',{type:'bench_basic',cardId:'qh1'});
 eq(q.bench.find(c=>c.id==='qh1').damage,20,'ruins counters on opponent own turn');
}
{
 const g=baseGame('you'),p=g.players[0],q=g.players[1];
 p.active=card(topBencher,'a');p.active.energyCards.push(card(energy,'e1'));
 p.hand=[card(fossil,'h3')];
 q.deck=[card(basicC,'qd1'),card(energy,'qd2'),card(energy,'qd3')];q.bench=[card(basicB,'qb1')];
 setStadium(g,byId('47796'),'ai');
 ok(g,'you',{type:'play_item',cardId:'h3'});
 eq(p.bench.find(c=>c.id==='h3').damage,20,'ruins counters on fossil');
 const atkOpt=X.pokemonActions(g,'you','a').find(o=>o.action.type==='attack_turn');okTrue(atkOpt,'opponent top bench attack offered');
 ok(g,'you',X.completeAction(g,'you',atkOpt));
 settle(g);
 eq(q.bench.find(c=>c.id==='qd1')?.damage,0,'ruins no counters when benched during opponent turn');
}
console.log('STADIUM_BEACH_BOWL_EFFECTS_PASS',n);
