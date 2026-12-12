'use strict';
const fs=require('node:fs');
function verify(bundle,rt,strategySource,portSource){
 const fixture=(key,name,category,facts={},plan=null,abilities=[])=>({officialCardId:key,name,deckName:name,category,attacks:[],abilities,facts,set:'test',cardNumber:key,source:{sha256:'test'},imageSourceUrl:'test',mainPlan:plan});
 const mon=(key,name,abilities=[])=>fixture(key,name,'pokemon',{types:['悪'],hp:120,stage:0,basic:true,prizeCount:1,rulePokemon:false,retreatCost:1},null,abilities);
 const normal=mon('p','テストたね'),brain=mon('b','マシマシラ',[{effectId:'brain',name:'アドレナブレイン',text:'自分の番に1回使える。',plan:{mechanic:'ADRENA_BRAIN',commands:['MOVE_DAMAGE_COUNTERS']}}]);
 const guard=mon('g','移動防止',[{effectId:'guard',name:'移動防止',text:'',plan:{mechanic:'PASSIVE_COUNTER_MOVE_PREVENTION',commands:[]}}]);
 const energy=fixture('d','基本悪エネルギー','energy',{},{mechanic:'BASIC_ENERGY',commands:['ATTACH_ENERGY']});
 const catalog={records:[normal,brain,guard,energy],defaultValidationReferences:{}};
 function card(r,key){return {id:key,cardId:key,name:r.name,species:r.name,kind:r.category,hp:r.facts.hp,damage:0,basic:r.facts.basic,stage:r.facts.stage,retreatCost:r.facts.retreatCost,prizeCount:r.facts.prizeCount,energyType:r===energy?'悪':undefined,tools:[],energyCards:[],energies:[],attacks:[],abilities:[],enteredTurn:1,validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false}};}
 const markers=[...bundle.matchAll(/"([^"]+)":function\(require,module,exports\)\{/g)],defs=new Map(),cache=new Map();
 for(let i=0;i<markers.length;i++){const a=markers[i],start=a.index+a[0].length,end=i+1<markers.length?markers[i+1].index-2:bundle.indexOf('}},cache=',start);defs.set(a[1],bundle.slice(start,end));}
 function req(name){name=name.replace(/^\.\//,'').replace(/\.js$/,'');if(name==='pokeca_reference_effect_data')return catalog;if(name==='pokeca_effect_extensions')return {catalog:x=>x};if(cache.has(name))return cache.get(name).exports;const source=name==='pokeca_reference_effect_runtime'?rt:name==='pokeca_ai_strategy'?strategySource:name==='pokeca_ai_port'?portSource:defs.get(name);if(!source)throw Error('Missing module '+name);const m={exports:{}};cache.set(name,m);new Function('require','module','exports',source)(req,m,m.exports);return m.exports;}
 const Core=req('pokeca_engine_core'),AI=req('pokeca_ai_port'),C=req('pokeca_canonical_controller'),S=req('pokeca_ai_strategy'),X=req('pokeca_reference_effect_runtime'),Effects=req('pokeca_effect_service');
 const checks=[];const check=(label,v,details)=>{if(!v)throw Error(label+' '+JSON.stringify(details));checks.push(label);};
 function game(actor,charged=false,blocked=false){
  const a=card(normal,'a'),b=card(brain,'b'),enemy=card(normal,'enemy'),victim=card(normal,'victim');a.damage=30;victim.damage=100;
  if(charged){b.energyCards=[card(energy,'attached')];b.energies=['悪'];}
  const p=Core.createPlayer({id:actor,active:a,bench:[b],hand:[card(energy,'hand')],deck:[card(normal,'pd')],discard:[]});
  const q=Core.createPlayer({id:actor==='you'?'ai':'you',active:enemy,bench:[victim,...(blocked?[card(guard,'guard')]:[])],hand:[card(normal,'qh')],deck:[card(normal,'qd')],discard:[]});
  const g=Core.createGame({players:[p,q],turnPlayer:actor,turnNumber:3});g.referenceEffectValidation={adoptedPrints:0};g.referenceRngState=42;g.mode='practice';g.phase='main';
  for(const side of g.players){side.prizeCards=Array.from({length:side.prizes},(_,i)=>card(normal,side.id+'-prize-'+i));side.prizeSlots=side.prizeCards.map(c=>c.id);}
  Effects.refresh(g);return g;
 }
 const pass=i=>i.legalActions.find(a=>a.type==='end_turn');
 for(const actor of ['you','ai']){
  const g=game(actor),i=AI.getAIPolicyOptions(g,actor),before=JSON.stringify(i);
  const choice=S.chooseCounterTransferOrder(i,pass(i),X);
  check(actor+' dark attach to holder',choice?.type==='attach_energy'&&choice.target===0,{choice,actions:i.legalActions});
  check(actor+' input unchanged',JSON.stringify(i)===before);
  const actual=AI.getLegalActions(g,actor).actions.find(a=>JSON.stringify(a)===JSON.stringify(choice));
  check(actor+' canonical attach',C.executeCanonicalAction(g,actor,actual).ok);
  const next=AI.getAIPolicyOptions(g,actor),route=S.chooseCounterTransferOrder(next,pass(next),X);
  check(actor+' KO option selected',route?.type==='use_ability'&&route.selections.target[0]==='victim',route);
  const hit=X.previewAICounterTransferOutcome(next.observation,actor,route);
  check(actor+' actual effect preview',hit?.dealt===30&&hit.healed===30&&hit.knockout,hit);
  const actualRoute=AI.getLegalActions(g,actor).actions.find(a=>JSON.stringify(a)===JSON.stringify(route));
  const res=C.executeCanonicalAction(g,actor,actualRoute);
  check(actor+' canonical knockout',res.ok&&!g.players[1].bench.some(c=>c.id==='victim')&&g.players[0].active.damage===0,res);
  check(actor+' prize pending or taken',g.pendingPrizeSelection?.count===1||g.players[0].prizes===5,{pending:g.pendingPrizeSelection,prizes:g.players[0].prizes});
  const blocked=game(actor,false,true),bi=AI.getAIPolicyOptions(blocked,actor);
  check(actor+' no attachment under move prevention',S.chooseCounterTransferOrder(bi,pass(bi),X)===pass(bi));
  const zero=game(actor);zero.players[0].active.damage=0;const zi=AI.getAIPolicyOptions(zero,actor);
  check(actor+' no attachment with zero damage',S.chooseCounterTransferOrder(zi,pass(zi),X)===pass(zi));
  const exp=AI.getAIPolicyOptions(game(actor),actor);
  check(actor+' timeout fallback',S.chooseCounterTransferOrder(exp,pass(exp),X,()=>true)===pass(exp));
  check(actor+' available attack preserved',S.chooseCounterTransferOrder({...exp,legalActions:[...exp.legalActions,{type:'attack_turn'}]},pass(exp),X)===pass(exp));
  const hidden=JSON.parse(JSON.stringify(exp));hidden.observation.referenceRngState=42;
  check(actor+' reject unredacted input',S.chooseCounterTransferOrder(hidden,pass(hidden),X)===pass(hidden));
 }
 return checks;
}
console.log(JSON.stringify(verify(fs.readFileSync('ui/engine.bundle.js','utf8'),fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'),fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'),fs.readFileSync('engine/pokeca_ai_port.cjs','utf8')),null,2));
