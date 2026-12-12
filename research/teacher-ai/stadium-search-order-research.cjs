'use strict';
const fs=require('node:fs');
const {compile}=require('../../engine/reference-effect-plans.cjs');
const portSource=fs.readFileSync('engine/pokeca_ai_port.cjs','utf8');
const groups=[{"ids":["47859","48305","48472","48709"],"name":"ミステリーガーデン","mode":"psychicDraw","text":"おたがいのプレイヤーは、自分の番ごとに1回、手札からエネルギーを1枚トラッシュするなら、自分の手札の枚数が、自分の場の[超]ポケモンの数と同じ枚数になるように、山札を引いてよい。","commands":["DISCARD","DRAW"]},{"ids":["46309","48479","50491"],"name":"おいわいファンファーレ","mode":"healEnd","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分のポケモン全員のHPを、それぞれ「10」回復してよい。その場合、自分の番は終わる。","commands":["HEAL"],"amount":10,"endTurn":true},{"ids":["47106","47393","48707"],"name":"ハッコウシティ","mode":"lightningRecover","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分のトラッシュから「基本[雷]エネルギー」を2枚まで選び、相手に見せて、手札に加えてよい。","commands":["REVEAL","ADD_TO_HAND"],"amount":2},{"ids":["49710","50077"],"name":"ミアレシティ","mode":"basicBench","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分の山札からたねポケモンを1枚選び、ベンチに出してよい。そして山札を切る。この効果を使ったなら、自分の番は終わる。","commands":["SEARCH_DECK","BENCH_FROM_ZONE","SHUFFLE_DECK"],"amount":1,"endTurn":true},{"ids":["47490","48712"],"name":"ロケット団のファクトリー","mode":"rocketDraw","text":"この番に、手札から、名前に「ロケット団」とつくサポートを出して使っていたプレイヤーは、自分の番ごとに1回、自分の山札を2枚引いてよい。","commands":["DRAW"],"amount":2},{"ids":["50164","50212"],"name":"プリズムタワー","mode":"discardDraw","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分の手札を2枚トラッシュするなら、自分の山札を1枚引いてよい。","commands":["DISCARD","DRAW"],"amount":1,"cost":2},{"ids":["47858","50211"],"name":"なみのりビーチ","mode":"waterSwitch","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分のバトル場の[水]ポケモンを、ベンチの[水]ポケモンと入れ替えてよい。","commands":["SWITCH"]},{"ids":["50933"],"name":"ファイトアリーナ","mode":"nonRuleHeal","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分のポケモン(「ルールを持つポケモン」をのぞく)全員のHPを、それぞれ「20」回復してよい。","commands":["HEAL"],"amount":20},{"ids":["47271"],"name":"スパイクタウンジム","mode":"marnieSearch","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分の山札から「マリィのポケモン」を1枚選び、相手に見せて、手札に加えてよい。そして山札を切る。","commands":["SEARCH_DECK","REVEAL","ADD_TO_HAND","SHUFFLE_DECK"],"amount":1},{"ids":["45939"],"name":"夜のアカデミー","mode":"handTop","text":"おたがいのプレイヤーは、自分の番ごとに1回、自分の手札を1枚選び、山札の上にもどしてよい。","commands":["RETURN_TO_DECK"]},{"ids":["45638"],"name":"公民館","mode":"supporterHeal","text":"この番、手札からサポートを出して使っていたプレイヤーは、自分の番ごとに1回、自分のポケモン全員のHPを、それぞれ「10」回復してよい。","commands":["HEAL"],"amount":10}];
function rowFromText(officialCardId,name,text,sha="fixture"){return {officialCardId,name,deckName:name,category:"stadium",text,attacks:[],abilities:[],facts:{},set:"fixture",cardNumber:officialCardId,source:{sha256:sha},imageSourceUrl:"fixture"}}
function verify(compile,rt,rows,groups,bundle,strategySource){
 let n=0;function eq(x,y,label=""){n++;if(x!==y)throw Error(`assert ${n} ${label}: ${JSON.stringify(x)} !== ${JSON.stringify(y)}`);}
 const compiled=compile({records:rows}).records;
 for(const row of compiled){const group=groups.find(g=>g.ids.includes(row.officialCardId));eq(row.mainPlan?.mechanic,"STADIUM_ACTIVE",row.officialCardId);eq(row.mainPlan.mode,group.mode);eq(compile({records:[{...row,text:row.text+"追加条件。"}]}).records[0].mainPlan?.mechanic==="STADIUM_ACTIVE",false);}
 function fixture(key,name,category,facts={},plan=null){return {officialCardId:key,name,deckName:name,category,attacks:[],abilities:[],facts,set:"test",cardNumber:key,source:{sha256:"test"},imageSourceUrl:"test",mainPlan:plan};}
 const mon=(key,name,type,basic=true,rule=false)=>fixture(key,name,"pokemon",{types:[type],hp:120,stage:basic?0:1,basic,prizeCount:rule?2:1,rulePokemon:rule,retreatCost:1});
 const psychic=mon("p","超たね","超"),water=mon("w","水たね","水"),grass=mon("g","草たね","草"),rule=mon("ex","超ex","超",true,true),marnie=mon("m","マリィのテスト","悪"),marnieEvolved=mon("me","マリィの進化","悪",false),evolved=mon("e","進化","超",false);
 const energy=fixture("el","基本雷エネルギー","energy",{},{mechanic:"BASIC_ENERGY",commands:["ATTACH_ENERGY"]}),special=fixture("es","特殊雷エネルギー","energy",{},{mechanic:"ENERGY_TYPED_PASSIVE",energyType:"雷",commands:["ATTACH_ENERGY"]}),otherEnergy=fixture("ep","基本超エネルギー","energy",{},{mechanic:"BASIC_ENERGY",commands:["ATTACH_ENERGY"]});
 const rocket=fixture("rs","ロケット団のテスト","supporter",{},{mechanic:"DRAW_CARDS",commands:["DRAW"],amount:1}),supporter=fixture("ns","通常サポート","supporter",{},{mechanic:"DRAW_CARDS",commands:["DRAW"],amount:1});
 const catalog={records:[...compiled,psychic,water,grass,rule,marnie,marnieEvolved,evolved,energy,special,otherEnergy,rocket,supporter],defaultValidationReferences:{}};
 function card(r,key){return {id:key,cardId:key,name:r.name,species:r.name,kind:r.category==="supporter"?"trainer":r.category,cardType:r.category==="supporter"?"SUPPORTER":r.category==="stadium"?"STADIUM":undefined,hp:r.facts.hp,damage:0,basic:r.facts.basic,stage:r.facts.stage,retreatCost:r.facts.retreatCost,prizeCount:r.facts.prizeCount,energyType:r===energy||r===special?"雷":r===otherEnergy?"超":undefined,isSpecial:r===special,tools:[],energyCards:[],energies:[],attacks:[],abilities:[],enteredTurn:1,validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false}};}
 // Use actual bundled Core, legality/gateway, selection, AI, effect
 // service, snapshot and transaction modules, substituting only a small
 // controlled print catalog and the candidate runtime under test.
 const markers=[...bundle.matchAll(/"([^"]+)":function\(require,module,exports\)\{/g)],defs=new Map(),cache=new Map();
 for(let i=0;i<markers.length;i++){const a=markers[i],start=a.index+a[0].length,end=i+1<markers.length?markers[i+1].index-2:bundle.indexOf("}},cache=",start);defs.set(a[1],bundle.slice(start,end));}
 function req(name){name=name.replace(/^\.\//,"").replace(/\.js$/,"");if(name==="pokeca_reference_effect_data")return catalog;if(name==="pokeca_effect_extensions")return {catalog:x=>x};if(cache.has(name))return cache.get(name).exports;const source=name==="pokeca_reference_effect_runtime"?rt:name==="pokeca_ai_strategy"?strategySource:name==="pokeca_ai_port"?portSource:defs.get(name);if(!source)throw Error("Missing actual module "+name);const m={exports:{}};cache.set(name,m);new Function("require","module","exports",source)(req,m,m.exports);return m.exports;}
 const X=req("pokeca_reference_effect_runtime"),Core=req("pokeca_engine_core"),Controller=req("pokeca_canonical_controller"),AI=req("pokeca_ai_port"),Snapshot=req("pokeca_session_snapshot"),Effects=req("pokeca_effect_service");
 function game(actor,row){
  const other=actor==="you"?"ai":"you",active=card(row.mainPlan.mode==="waterSwitch"?water:psychic,"a");active.damage=40;
  const bench=[card(water,"b1"),card(psychic,"b2"),card(rule,"b3")];bench[0].damage=10;bench[1].damage=30;bench[2].damage=40;
  const p=Core.createPlayer({id:actor,active,bench,hand:[card(otherEnergy,"h1"),card(special,"h2")],deck:[card(marnie,"d1"),card(grass,"d2"),card(evolved,"d3"),card(marnieEvolved,"d4"),card(otherEnergy,"d5")],discard:[card(energy,"t1"),card(energy,"t2"),card(special,"t3"),card(otherEnergy,"t4"),card(rocket,"t5"),card(supporter,"t6")]});
  const q=Core.createPlayer({id:other,active:card(psychic,"qa"),bench:[card(water,"qb")],hand:[card(otherEnergy,"qh1"),card(energy,"qh2")],deck:[card(grass,"qd1"),card(marnie,"qd2"),card(otherEnergy,"qd3")],discard:[card(energy,"qt1"),card(rocket,"qt2")]});
  const g=Core.createGame({players:[p,q],turnPlayer:actor,turnNumber:3});
  g.referenceEffectValidation={adoptedPrints:0};g.referenceRngState=42;g.stadium=card(row,"stadium");g.stadiumOwner=other;g.stadiumPlayedTurn=2;g.stadiumPlayedBy=other;g.retreatUsed=false;g.mode="practice";
  g.history.push({turnNumber:3,player:actor,type:"supporter_used",details:{cardId:"t5",cardName:rocket.name,referenceOfficialCardId:rocket.officialCardId}});
  g.players[0].turnLimits={supporterUsed:true,abilityUses:{}};g.players[1].turnLimits={supporterUsed:false,abilityUses:{}};
  Effects.refresh(g);return g;
 }
 function clone(g){return JSON.parse(JSON.stringify(g));}
 function ok(g,actor,action){const result=Controller.executeCanonicalAction(g,actor,action);eq(result.ok,true,JSON.stringify(result.errors||[]));return result;}
 function reject(g,actor,action){const before=JSON.stringify(g),result=Controller.executeCanonicalAction(g,actor,action);eq(result.ok,false,"reject");eq(JSON.stringify(g),before,"no mutation");}


 const checks=[];
 function check(label,v){if(!v)throw Error(label);checks.push({label,ok:true});}
 const S=req('pokeca_ai_strategy');
 for(const actor of ['you','ai']){
  const row=compiled.find(r=>r.mainPlan.mode==='marnieSearch'),g=game(actor,row),p=g.players[0];
  for(const side of g.players)side.prizeCards=Array.from({length:side.prizes},(_,i)=>card(grass,side.id+'-prize-'+i));
  p.bench[0]=card(marnie,'family');p.hand.push(g.stadium);g.stadium=null;g.stadiumOwner=null;g.stadiumPlayedBy=null;
  const input=AI.getAIPolicyOptions(g,actor),pass=input.legalActions.find(a=>a.type==='end_turn'),place=input.legalActions.find(a=>a.type==='play_stadium');
  check(actor+' legal placement exists',!!pass&&!!place);
  const before=JSON.stringify(input);
  check(actor+' select placement',S.chooseStadiumSearchOrder(input,pass,X)===place);
  check(actor+' input unchanged',JSON.stringify(input)===before);
  const a=AI.getLegalActions(g,actor).actions.find(a=>a.type==='play_stadium');
  check(actor+' canonical placement success',Controller.executeCanonicalAction(g,actor,a).ok&&g.stadium.id==='stadium');
  const useInput=AI.getAIPolicyOptions(g,actor),pass2=useInput.legalActions.find(a=>a.type==='end_turn'),use=useInput.legalActions.find(a=>a.type==='use_stadium');
  check(actor+' sanitized use exists',!!use&&!Object.keys(use.selections||{}).length);
  check(actor+' use selected',S.chooseStadiumSearchOrder(useInput,pass2,X)===use);
  const swapped=clone(g);swapped.players[0].deck=swapped.players[0].deck.map((c,i)=>card(grass,'private-'+i));
  const swappedInput=AI.getAIPolicyOptions(swapped,actor),swappedPass=swappedInput.legalActions.find(a=>a.type==='end_turn');
  check(actor+' identical choice with no eligible hidden target',JSON.stringify(S.chooseStadiumSearchOrder(swappedInput,swappedPass,X))===JSON.stringify(use));
  const actual=AI.getLegalActions(g,actor).actions.find(a=>a.type==='use_stadium');
  const hand=g.players[0].hand.length,result=Controller.executeCanonicalAction(g,actor,actual);
  check(actor+' canonical search success',result.ok&&g.players[0].hand.length===hand+1);
  check(actor+' repeat unavailable',!AI.getAIPolicyOptions(g,actor).legalActions.some(a=>a.type==='use_stadium'));
  const neg=clone(useInput);neg.observation.players[0].deckCount=3;
  const n=neg.legalActions.find(a=>a.type==='end_turn');check(actor+' deckout conservation',S.chooseStadiumSearchOrder(neg,n,X)===n);
  const neg2=clone(useInput);neg2.observation.players[1].prizes=1;
  const n2=neg2.legalActions.find(a=>a.type==='end_turn');check(actor+' endgame preservation',S.chooseStadiumSearchOrder(neg2,n2,X)===n2);
  const neg3=clone(useInput);neg3.observation.players[0].bench[0]=card(grass,'other');const n3=neg3.legalActions.find(a=>a.type==='end_turn');
  check(actor+' no known family no search',S.chooseStadiumSearchOrder(neg3,n3,X)===n3);
  check(actor+' attack preserved',S.chooseStadiumSearchOrder({...useInput,legalActions:[...useInput.legalActions,{type:'attack_turn'}]},pass2,X)===pass2);
  const neg4=clone(useInput);neg4.observation.referenceRngState=42;const n4=neg4.legalActions.find(a=>a.type==='end_turn');
  check(actor+' private observation rejected',S.chooseStadiumSearchOrder(neg4,n4,X)===n4);
 }
 return checks;
}

console.log(JSON.stringify(verify(compile,fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'),groups.map(g=>rowFromText(g.ids[0],g.name,g.text)),groups,fs.readFileSync('ui/engine.bundle.js','utf8'),fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8')),null,2));
