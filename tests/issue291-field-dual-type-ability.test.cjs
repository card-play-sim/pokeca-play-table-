'use strict';
// Isolated source test, not a legal match or AI/UI/Pages proof.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {compile}=require('../engine/reference-effect-plans.cjs'),{parse}=require('../scripts/parse-official-pokemon-energy.cjs');
const proof=JSON.parse(fs.readFileSync('data/effect-extensions/evidence/50914.json','utf8'));
assert.equal(proof.url,'https://www.pokemon-card.com/card-search/details.php/card/50914');
assert.equal(crypto.createHash('sha256').update(proof.html).digest('hex'),proof.htmlSha256);
const runtime=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const selection=fs.readFileSync('engine/pokeca_selection_constraints.cjs','utf8');
function load(src,req=()=>{throw Error("unexpected require")}){const module={exports:{}};new Function("require","module","exports",src)(req,module,module.exports);return module.exports;}
function check(compile,parse,loadRuntime,proof){
 let count=0;const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+': '+JSON.stringify({a,b}));count++;};
 const parsed=parse(proof.html);eq(parsed.facts.types,['鋼'],'printed steel');eq(parsed.facts.weakness,{types:['炎'],value:'×2'},'printed weakness');eq(parsed.facts.resistance,{types:['草'],value:'-30'},'printed resistance');
 const row={...parsed,officialCardId:'50914',name:'トゲデマルex',deckName:'トゲデマルex',set:'M7',cardNumber:'059/078',source:{sha256:proof.htmlSha256},imageSourceUrl:'https://www.pokemon-card.com/assets/images/card_images/large/M7/050914_P_TOGEDEMARUIEKKUSU.jpg'};
 const ability=text=>compile({records:[{...row,abilities:[{name:'ダブルタイプ',text}]}]}).records[0].abilities[0].plan;
 const actual=compile({records:[row]}).records[0],expected=types=>({mechanic:'PASSIVE_FIELD_DUAL_TYPE',commands:['ADD_STATE'],types,sharedWording:true});
 eq(actual.abilities[0].plan,expected(['雷','鋼']),'official dual type');
 for(const [a,b] of [['草','炎'],['闘','超']])eq(ability(`このポケモンは、場にいるかぎり[${a}]と[${b}]の2つのタイプになる。`),expected([a,b]),'existing grammar');
 eq(ability('このポケモンに「ブーストエナジー未来」がついているかぎり、このポケモンは[闘]と[鋼]の2つのタイプになる。').requiresTool,'ブーストエナジー未来','tool grammar');
 eq(ability(parsed.abilities[0].text+'相手の山札を1枚トラッシュする。'),null,'reject additional effect');eq(ability('このポケモンは、場にいるかぎり[雷]と[雷]の2つのタイプになる。'),null,'reject duplicate types');
 const make=(n,types,weakness=null,resistance=null,abilities=[])=>({...actual,officialCardId:n,name:n,deckName:n,abilities,attacks:[],facts:{...actual.facts,types,weakness,resistance,rulePokemon:false,prizeCount:1}});
 const lightning=make('fixture-lightning',['水'],{types:['雷'],value:'×2'}),steel=make('fixture-steel',['超'],{types:['鋼'],value:'×2'}),resist=make('fixture-resist',['草'],null,{types:['鋼'],value:'-30'}),both=make('fixture-both',['水'],{types:['雷'],value:'×2'},{types:['鋼'],value:'-30'}),neutral=make('fixture-neutral',['無色']),lock={...make('fixture-lock',['無色']),mainPlan:{mechanic:'SUPPRESS_RULE_ABILITIES'}},guard=make('fixture-guard',['水'],null,null,[{name:'guard',plan:{mechanic:'PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION',commands:['ADD_STATE'],condition:'attackerTypes',attackerTypes:['雷'],amount:30}}]);
 const trainer=(n,plan)=>({...make(n,[]),category:'supporter',mainPlan:plan});
 const search=type=>trainer('search-'+type,{mechanic:'MASS_ZONE_TRANSFER',commands:['SEARCH_DECK','ADD_TO_HAND','SHUFFLE_DECK'],zone:'deck',category:'pokemon',type,limit:1,destination:'hand'});
 const route=type=>trainer('route-'+type,{mechanic:'MASS_ENERGY_ROUTE',commands:['ATTACH_ENERGY'],zone:'discard',type:'鋼',holderType:type,limit:1,target:'own'});
 const searches=['雷','鋼'].map(search),routes=['雷','鋼'].map(route);
 // The required tool is a synthetic isolated record, never admitted into a H/I/J deck.
 const toolPlan=ability('このポケモンに「ブーストエナジー未来」がついているかぎり、このポケモンは[闘]と[鋼]の2つのタイプになる。');
 const holder=make('fixture-tool-holder',['鋼'],null,null,[{name:'デュアルコア',plan:toolPlan}]);
 const requiredTool={...make('ブーストエナジー 未来',[]),category:'tool'};
 const wrongTool={...make('ブーストエナジー 古代',[]),category:'tool'};
 const jam={...make('fixture-jam',[]),category:'stadium',mainPlan:{mechanic:'JAMMING'}};
 const R=loadRuntime([actual,lightning,steel,resist,both,neutral,lock,guard,...searches,...routes,holder,requiredTool,wrongTool,jam]);
 const card=(r,id)=>({id,name:r.name,kind:'pokemon',types:[...r.facts.types],hp:r.facts.hp,damage:0,energyCards:[],tools:[],retreatCost:r.facts.retreatCost,validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false}});
 let a=card(actual,'a'),b=card(neutral,'b'),g={turnNumber:3,turnPlayer:'you',history:[],players:[{id:'you',active:a,bench:[b],deck:[],hand:[],discard:[]},{id:'ai',active:card(lightning,'target'),bench:[],deck:[],hand:[],discard:[]}],referenceEffectValidation:{adoptedPrints:0}};
 const you=g.players[0],ai=g.players[1];
 eq(R.effectiveTypes(g,a),['雷','鋼'],'active dual');a.types=['草'];eq(R.effectiveTypes(g,a),['雷','鋼'],'do not trust cache');
 for(const [target,damage] of [[lightning,200],[steel,200],[resist,70],[both,170],[neutral,100],[guard,70]]){ai.active=card(target,'target');eq(R.damages(g,'you',ai.active,100),damage,'attack '+target.name);}
 ai.active=card(lightning,'target');ai.bench=[card(both,'bench')];eq(R.damages(g,'you',ai.bench[0],100,{bench:true}),100,'bench ignores weakness and resistance');
 you.referenceTypedDamageBoosts=[{turn:3,type:'雷',amount:20},{turn:3,type:'鋼',amount:10}];eq(R.damages(g,'you',ai.active,100),260,'two type boosts');delete you.referenceTypedDamageBoosts;
 g.stadium=card(lock,'stadium');eq(R.effectiveTypes(g,a),['鋼'],'ability suppressed');eq(R.damages(g,'you',ai.active,100),100,'suppressed lightning weakness');delete g.stadium;eq(R.effectiveTypes(g,a),['雷','鋼'],'ability restored');
 you.active=b;you.bench=[a];eq(R.effectiveTypes(g,a),['雷','鋼'],'bench dual');you.bench=[];you.hand=[a];eq(R.effectiveTypes(g,a),['鋼'],'hand printed');you.hand=[];you.deck=[a];eq(R.effectiveTypes(g,a),['鋼'],'deck printed');you.deck=[];you.discard=[a];eq(R.effectiveTypes(g,a),['鋼'],'discard printed');eq(R.reduced(a).types,['鋼'],'reduced reset');
 you.discard=[];you.active=a;you.bench=[b];const restored=JSON.parse(JSON.stringify(g));eq(R.effectiveTypes(restored,restored.players[0].active),['雷','鋼'],'serialized board recompute');
 // Actual selection enumerator and AI completion, against synthetic effects
 // and authentic 50914 facts. Printed-type deck search must not leak dual type.
 const trainerCard=(r,id)=>({...card(r,id),kind:'trainer',cardType:'SUPPORTER'});
 you.deck=[card(actual,'deck-50914'),card(lightning,'deck-neutral')];you.hand=searches.map((r,i)=>trainerCard(r,'search'+i));
 const option=(id)=>R.handOptions(g,'you',id).find(x=>x.key==='trainer');
 const deckLightning=option('search0'),deckSteel=option('search1');
 eq(deckLightning.requests[0].candidates.map(c=>c.id),[],'lightning search excludes printed steel');
 eq(deckSteel.requests[0].candidates.map(c=>c.id),['deck-50914'],'steel search includes printed steel');
 eq(R.completeAction(g,'you',deckLightning).selections.cards,[],'AI lightning search excludes printed steel');
 eq(R.completeAction(g,'you',deckSteel).selections.cards,['deck-50914'],'AI steel search includes printed steel');
 you.hand=routes.map((r,i)=>trainerCard(r,'route'+i));you.discard=[{id:'steel-energy',kind:'energy',energyType:'鋼'}];you.deck=[];
 for(const ident of ['route0','route1']){
  const opt=option(ident);eq(opt.requests.find(r=>r.key==='attachTo0').candidates.map(c=>c.id),['a'],'typed target '+ident);
  eq(R.completeAction(g,'you',opt).selections.attachTo0,['a'],'AI typed target '+ident);
 }
 g.stadium=card(lock,'stadium');const off=option('route0');eq(off.requests.find(r=>r.key==='attachTo0').candidates,[],'suppression removes lightning target');eq(R.completeAction(g,'you',off).selections.energy,[],'AI suppression removes energy route');delete g.stadium;
 // Official FAQ: an attached named tool still satisfies the ability when
 // the tool's own effect is suppressed. Attachment and effect are distinct.
 const h=card(holder,'holder');you.active=h;you.bench=[];
 eq(R.effectiveTypes(g,h),['鋼'],'required tool absent');
 h.tools=[card(wrongTool,'wrong-tool')];eq(R.effectiveTypes(g,h),['鋼'],'different tool does not satisfy');
 h.tools=[card(requiredTool,'required-tool')];eq(R.effectiveTypes(g,h),['闘','鋼'],'attached tool name with printed space');
 g.stadium=card(jam,'jam');eq(R.effectiveTypes(g,h),['闘','鋼'],'JAMMING suppresses tool effects not attachment');
 const saved=JSON.parse(JSON.stringify(g));eq(R.effectiveTypes(saved,saved.players[0].active),['闘','鋼'],'attachment condition after serialization');
 h.tools=[];eq(R.effectiveTypes(g,h),['鋼'],'tool removed under JAMMING');delete g.stadium;
 you.active=b;you.hand=[h];h.tools=[card(requiredTool,'outside-tool')];eq(R.effectiveTypes(g,h),['鋼'],'outside field retains printed type');
 return count;
}
const buildRuntime=(records)=>load(runtime,(name)=>{if(name==='./pokeca_reference_effect_data')return {records};if(name==='./pokeca_selection_constraints')return load(selection);if(name==='./pokeca_effect_extensions')return {catalog:x=>x};throw Error('unexpected runtime dependency '+name);});
console.log('PASS dual-type isolated assertions: '+check(compile,parse,buildRuntime,proof));
