'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs'),{compile}=require('../engine/reference-effect-plans.cjs');
const input=JSON.parse(fs.readFileSync('data/reference-effects/catalog.json','utf8'));
if(input.adoptedDeckPrints!==0)throw Error('UNREVIEWED_PRINT_ADOPTION');
for(const r of input.records){
 if(!/^\d+$/.test(String(r.officialCardId))||!r.source?.sha256||!(r.source?.recordSha256||r.source?.htmlSha256)||!['formal1945-readonly','saved-official-html'].includes(r.source?.kind)||!r.officialPageUrl?.startsWith('https://www.pokemon-card.com/'))throw Error('OFFICIAL_EFFECT_PROVENANCE_MISSING:'+r.officialCardId);
}
const catalog=compile(input);
catalog.rulingEvidence={};
for(const [mechanic,file,needles]of [
 ['CIRCULATOR','circulator',['ダブルターボエネルギー','新しくバトル場に出てきたポケモン','いいえ、できません。']],
 ['IGNORE_DEFENDER_EFFECTS','ignore-effects',['スパイクホッパー','ワザのダメージを受けない','計算せずに']]
]){
 const path='data/reference-effects/rulings/'+file+'.json',saved=JSON.parse(fs.readFileSync(path,'utf8'));
 if(crypto.createHash('sha256').update(saved.html).digest('hex')!==saved.sha256||!needles.every(n=>saved.html.includes(n)))throw Error('OFFICIAL_RULING_EVIDENCE_MISMATCH');
 catalog.rulingEvidence[mechanic]={path,url:saved.url,sha256:saved.sha256};
}
// The official search facets identify individual Ancient/Future print IDs.
const prism=JSON.parse(fs.readFileSync('data/reference-effects/rulings/official-prism-search.json','utf8'));
catalog.officialPrismPrints=Object.fromEntries(Object.entries({ancient:'古代',future:'未来'}).map(([tag,label])=>{
 const pages=prism[tag],first=pages?.[0]?.payload,ids=new Set();
 if(!first||pages.length!==Number(first.maxPage))throw Error('INCOMPLETE_OFFICIAL_PRISM_SEARCH:'+tag);
 for(const [{url,payload},index] of pages.map((page,i)=>[page,i+1])){
  const expected='https://www.pokemon-card.com/card-search/resultAPI.php?keyword=&regulation_sidebar_form=all&sc_type_'+tag+'=1&page='+index;
  if(url!==expected||payload.result!==1||Number(payload.thisPage)!==index||!payload.searchCondition.includes('特別なカード：'+label))throw Error('INVALID_OFFICIAL_PRISM_SEARCH:'+tag);
  for(const card of payload.cardList){
   if(!/^\d+$/.test(card.cardID)||ids.has(card.cardID))throw Error('INVALID_OFFICIAL_PRISM_PRINT:'+card.cardID);
   ids.add(card.cardID);
  }
 }
 if(ids.size!==Number(first.hitCnt))throw Error('INCOMPLETE_OFFICIAL_PRISM_PRINTS:'+tag);
 return [tag,[...ids].sort()];
}));
const plans=JSON.stringify(catalog,null,2)+'\n';
let bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
function put(name,source){
 const marker='},"'+name+'":function(require,module,exports){\n',i=bundle.indexOf(marker);
 if(i<0){const anchor=bundle.indexOf('},"pokeca_effect_data":function');if(anchor<0)throw Error('BUNDLE_MODULE_ANCHOR');bundle=bundle.slice(0,anchor)+marker+source.trimEnd()+'\n\n'+bundle.slice(anchor);}
 else {const a=i+marker.length,b=bundle.indexOf('\n},"',a);if(b<0)throw Error('BUNDLE_MODULE_END');bundle=bundle.slice(0,a)+source.trimEnd()+'\n'+bundle.slice(b);}
}
const extension=require('./build-effect-extensions.cjs').build(JSON.parse(fs.readFileSync('data/effect-extensions/intake.json')));
if(JSON.stringify(extension)!==JSON.stringify(JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json'))))throw Error('EXTENSION_DATA_STALE');
put('pokeca_effect_extension_data','module.exports='+JSON.stringify(extension)+';');
put('pokeca_effect_extensions',fs.readFileSync('engine/pokeca_effect_extensions.cjs','utf8'));
put('pokeca_reference_effect_data','module.exports='+JSON.stringify(catalog)+';');
put('pokeca_selection_constraints',fs.readFileSync('engine/pokeca_selection_constraints.cjs','utf8'));
put('pokeca_reference_effect_runtime',fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8'));
put('pokeca_ai_baseline_policy',fs.readFileSync('engine/pokeca_ai_baseline_policy.cjs','utf8'));
put('pokeca_reference_validation_adapter',fs.readFileSync('engine/pokeca_reference_validation_adapter.cjs','utf8'));
// The generated Core/legality guard must use the same reference-scoped bench
// capacity, including the temporary mandatory discard choice after Area leaves.
function replaceOnceOrPresent(before,after){
 if(bundle.includes(after))return;
 const count=bundle.split(before).length-1;
 if(count!==1)throw Error('ZERO_AREA_BUNDLE_ANCHOR:'+count);
 bundle=bundle.replace(before,after);
}
replaceOnceOrPresent(
 "  if(game?.stadium)zones.push({playerId:game.stadiumOwner||'field',zone:'stadium',index:0,card:game.stadium,id:instanceId(game.stadium)});",
 "  if(game?.stadium)zones.push({playerId:game.stadiumOwner||'field',zone:'stadium',index:0,card:game.stadium,id:instanceId(game.stadium)});\n  if(game?.referenceStadiumPair)zones.push({playerId:game.stadiumOwner||'field',zone:'stadium',index:1,card:game.referenceStadiumPair,id:instanceId(game.referenceStadiumPair)});");
replaceOnceOrPresent("  if(game?.referenceStadiumPair)zones.push({playerId:game.stadiumOwner||'field',zone:'stadium',index:1,card:game.referenceStadiumPair,id:instanceId(game.referenceStadiumPair)});","  if(game?.referenceStadiumPair)zones.push({playerId:game.stadiumOwner||'field',zone:'stadium',index:1,card:game.referenceStadiumPair,id:instanceId(game.referenceStadiumPair)});\n  if(game?.referenceLateCopyWindow)game.referenceLateCopyWindow.cards.forEach((card,index)=>zones.push({playerId:game.referenceLateCopyWindow.ownerId,zone:'copyReveal',index,card,id:instanceId(card)}));");
replaceOnceOrPresent('    if (knockedOut.length) {',
 '    if (knockedOut.length && !(game.referenceEffectValidation && require("./pokeca_reference_effect_runtime").knockoutBatchDeferred(game))) {');
replaceOnceOrPresent("['attack','effect_attack','attack_turn'].includes(action.type)) errors.push('First player cannot attack on the first turn');",
 "['attack','effect_attack','attack_turn'].includes(action.type) && !require('./pokeca_reference_effect_runtime').openingAttackAllowed(game,playerId,action)) errors.push('First player cannot attack on the first turn');");
replaceOnceOrPresent("if (game.turnNumber <= 2 || (target.enteredTurn ?? game.turnNumber) >= game.turnNumber || target.evolvedTurn === game.turnNumber) errors.push('この番は進化できません');",
 "if ((game.turnNumber <= 2 || (target.enteredTurn ?? game.turnNumber) >= game.turnNumber || target.evolvedTurn === game.turnNumber) && !require('./pokeca_reference_effect_runtime').earlyEvolutionAllowed(game,playerId,target)) errors.push('この番は進化できません');");
replaceOnceOrPresent("card.evolvesFrom !== (target.species || target.name)) errors.push('進化先が一致しません');",
 "(card.evolvesFrom !== (target.species || target.name) && !require('./pokeca_reference_effect_runtime').alternateEvolutionAllowed(game,playerId,target,card))) errors.push('進化先が一致しません');");
const oldPrizeGuard="      const prizeCount = pokemon.prizeCount === undefined ? 1 : pokemon.prizeCount;\n      if (!Number.isInteger(prizeCount) || prizeCount < 1 || prizeCount > 3)\n        throw Error('Invalid knockout prizeCount');";
const referencePrizeGuard="      const prizeCount = pokemon.prizeCount === undefined ? 1 : pokemon.prizeCount;\n      if (!Number.isInteger(prizeCount) || prizeCount < (game.referenceEffectValidation ? 0 : 1) || prizeCount > 3)\n        throw Error('Invalid knockout prizeCount');";
const bonusPrizeGuard="      const basePrizeCount = pokemon.prizeCount === undefined ? 1 : pokemon.prizeCount;\n      if (!Number.isInteger(basePrizeCount) || basePrizeCount < (game.referenceEffectValidation ? 0 : 1) || basePrizeCount > 3)\n        throw Error('Invalid knockout prizeCount');\n      const prizeCount = basePrizeCount + extraPrizes;";
// Accept only the complete original, reference, or bonus guard. The old
// partial anchor disappears once the bonus guard has already been generated.
if(bundle.includes(oldPrizeGuard))replaceOnceOrPresent(oldPrizeGuard,referencePrizeGuard);
replaceOnceOrPresent(referencePrizeGuard,bonusPrizeGuard);
if(bundle.split(bonusPrizeGuard).length!==2||bundle.includes(oldPrizeGuard)||bundle.includes(referencePrizeGuard))throw Error('KNOCKOUT_PRIZE_GUARD_MISMATCH');
replaceOnceOrPresent("if (game.manualPrizeSelection && recipient.id === 'you' && Array.isArray(recipient.prizeCards))",
 "if (prizeCount > 0 && game.manualPrizeSelection && recipient.id === 'you' && Array.isArray(recipient.prizeCards))");
replaceOnceOrPresent('    for (const pokemon of knockedOut) {\n      if (defender.active === pokemon) defender.active = null;',
 '    for (const pokemon of knockedOut) {\n      const extraPrizes = game.referenceEffectValidation ? require("./pokeca_reference_effect_runtime").activeKnockoutPrizeBonus(game,defender,recipient,pokemon) : 0;\n      if (defender.active === pokemon) defender.active = null;');
replaceOnceOrPresent('p.bench?.length > 5','p.bench?.length > (game.referenceEffectValidation?require("./pokeca_reference_effect_runtime").benchAuditLimit(game,p):5)');
replaceOnceOrPresent('Array.isArray(p.bench) && p.bench.length > 5','Array.isArray(p.bench) && p.bench.length > (game.referenceEffectValidation?require("./pokeca_reference_effect_runtime").benchAuditLimit(game,p):5)');
replaceOnceOrPresent('!Array.isArray(p.bench) || p.bench.length >= 5','!Array.isArray(p.bench) || p.bench.length >= (game.referenceEffectValidation?require("./pokeca_reference_effect_runtime").benchLimit(game,p):5)');
if(!bundle.includes('markLiveCoinGame:'))bundle=bundle.replace('window.Pokeca={','window.Pokeca={markLiveCoinGame:req("pokeca_reference_effect_runtime").markLiveCoinGame,');
if(!bundle.includes('isSelectionAllowed:'))bundle=bundle.replace('window.Pokeca={','window.Pokeca={isSelectionAllowed:req("pokeca_selection_constraints").allows,');
if(!bundle.includes('resolveReferenceRequest:'))bundle=bundle.replace('window.Pokeca={','window.Pokeca={resolveReferenceRequest:req("pokeca_selection_constraints").resolve,');
bundle=bundle.replace(
 'add({type:\'resolve_reference_choice\',...(game.pendingReferenceChoice.kind===\'MULLIGAN\'?{drawCount:value}:game.pendingReferenceChoice.kind===\'CIRCULATOR\'?value:{benchInstanceId:value})})',
 "add(require('./pokeca_reference_effect_runtime').referenceChoiceAction(game.pendingReferenceChoice,value))");
bundle=bundle.replace('getReferenceEffectCatalog:()=>JSON.parse(JSON.stringify(req(\'pokeca_reference_effect_data\')))',"getReferenceEffectCatalog:(options={})=>JSON.parse(JSON.stringify(options.includeExtensions?req('pokeca_reference_effect_runtime').fullCatalog:req('pokeca_reference_effect_data')))");
replaceOnceOrPresent("chooseBaseline:req('pokeca_ai_baseline_policy').chooseBaseline,","chooseBaseline:req('pokeca_ai_baseline_policy').chooseBaseline,choosePreparationCandidate:req('pokeca_ai_baseline_policy').choosePreparationCandidate,");
replaceOnceOrPresent("choosePreparationCandidate:req('pokeca_ai_baseline_policy').choosePreparationCandidate,","choosePreparationCandidate:req('pokeca_ai_baseline_policy').choosePreparationCandidate,chooseStandardCandidate:req('pokeca_ai_baseline_policy').chooseStandardCandidate,");
// Restore the previously verified AI gateway on every regeneration, including after main updates.
put('pokeca_ai_port', "'use strict';\nconst Adapter=require('./pokeca_mobile_adapter');\nconst Effects=require('./pokeca_effect_service');\nconst clone=x=>JSON.parse(JSON.stringify(x));\nconst idOf=c=>c?.id || c?.cardId;\nfunction getLegalActions(game,playerId,{maxCandidates=2000}={}){\n if(!Number.isInteger(maxCandidates)||maxCandidates<1)throw Error('maxCandidates must be positive');\n const p=game.players.find(p=>p.id===playerId),actions=[],seen=new Set();let truncated=false;\n if(!p)return {actions,complete:false,truncated:false,coverage:'implemented actions only'};\n // No actions may be proposed for a player whose turn has not started or a finished game.\n if(game.status!=='active'||(game.turnPlayer!==playerId&&game.pendingPrizeSelection?.playerId!==playerId&&game.pendingReferenceChoice?.playerId!==playerId))return {actions,complete:false,truncated:false,coverage:'implemented actions only',playerId};\n const add=action=>{const key=JSON.stringify(action);if(seen.has(key))return;seen.add(key);if(actions.length>=maxCandidates){truncated=true;return;}if(Adapter.accepts(game,playerId,action))actions.push(clone(action));};\n if(game.pendingPrizeSelection){\n  if(game.pendingPrizeSelection.playerId===playerId){\n   const count=game.pendingPrizeSelection.count;\n   const slots=(p.prizeSlots||[]).map((id,i)=>id?i:null).filter(i=>i!==null);\n   const choose=(start,picked)=>{if(picked.length===count){add({type:'take_prizes',slots:picked});return;}for(let i=start;i<slots.length;i++)choose(i+1,[...picked,slots[i]]);};\n   choose(0,[]);\n  }\n  return {actions,complete:false,truncated,coverage:'pending prize selection',playerId};\n }\n if(game.referenceEffectValidation&&game.pendingReferenceChoice){for(const value of game.pendingReferenceChoice.playerId===playerId?game.pendingReferenceChoice.options:[])add(require('./pokeca_reference_effect_runtime').referenceChoiceAction(game.pendingReferenceChoice,value));return {actions,complete:false,truncated,coverage:'pending reference choice',playerId};}\n const publicBench=new Set(game.players.flatMap(side=>side.bench.map(idOf)));\n for(const card of p.hand){\n  for(const option of Adapter.handOptions(game,playerId,idOf(card))){\n   const action=option.action;\n   if(option.ok)add(action);\n   const [request]=option.requests||[];\n   // Enumerate only directly visible targets. Leave the existing first action\n   // and all private search/composite selections with the regular gateway.\n   if(game.referenceEffectValidation&&['play_supporter','play_item'].includes(action.type)&&\n      option.requests?.length===1&&request.key==='bench'&&request.min===1&&request.max===1&&\n      request.candidates.every(c=>publicBench.has(idOf(c)))){\n    for(const card of request.candidates){\n     add({...action,selections:{...action.selections,bench:[idOf(card)]}});\n    }\n   }\n  }\n  if(card.cardType==='SUPPORTER')add({type:'play_supporter',cardId:idOf(card)});\n }\n for(const pokemon of [p.active,...p.bench].filter(Boolean))for(const option of Adapter.pokemonActions(game,playerId,idOf(pokemon))){\n  if(!option.enabled)continue;\n  if(game.referenceEffectValidation){\n   add(option.action);\n   if(option.referenceEffect?.plan?.mechanic==='ABILITY_EVOLVE_MULTI_COUNTERS'&&option.referenceEffect.plan.count===1){\n    const request=option.requests?.find(r=>r.key==='target'&&r.min===1&&r.max===1);\n    for(const candidate of request?.candidates||[]){\n     if(truncated)break;\n     add({...option.action,selections:{...option.action.selections,target:[idOf(candidate)]}});\n    }\n   }\n   continue;\n  }\n  if(option.targets)for(const id of option.targets)add({...option.action,targetIds:[id]});\n  else if(option.energyRequest){\n   const ids=option.energyRequest.candidates.map(idOf),cost=option.energyRequest.min;\n   const choose=(start,current)=>{if(truncated)return;if(current.length===cost){add({...option.action,energyIds:current});return;}for(let i=start;i<ids.length;i++)choose(i+1,[...current,ids[i]]);};choose(0,[]);\n  }else if(option.requests?.length){\n   let candidates=[option.action];\n   for(const request of option.requests){\n    if(request.max!==1){truncated=true;candidates=[];break;}\n    const ids=request.candidates.map(c=>c.instanceId || idOf(c));const choices=ids.map(id=>[id]);if(request.min===0)choices.unshift([]);\n    const next=[];\n    for(const action of candidates)for(const ids of choices){if(next.length>=maxCandidates){truncated=true;break;}next.push(request.kind==='POKEMON'?{...action,targetIds:ids}:{...action,selections:{...action.selections,[request.key]:ids}});}\n    candidates=next;\n   }\n   candidates.forEach(add);\n  }else add(option.action);\n }\n add({type:'end_turn'});\n // Manual draw is a practice control, not an AI strategy's free extra draw in a match.\n if(game.mode==='practice')add({type:'draw',count:1});\n return {actions,complete:false,truncated,coverage:'implemented actions only; no claim of complete official rules',playerId};\n}\n// Keep execution-only selection IDs inside the gateway. A search or\n// blind choice is ranked as its declaration, then resolved by the Rules Port.\nfunction policyCandidates(game, playerId, observation, actions) {\n const concealed=new Set();\n const permitted=new Set();\n const addPermitted=value=>{\n  if(typeof value==='string')permitted.add(value);\n  else if(value&&typeof value==='object')Object.values(value).forEach(addPermitted);\n };\n const choice=observation.pendingReferenceChoice;\n if(choice?.playerId===playerId)addPermitted(choice);\n for(const p of observation.players)addPermitted(p.faceUpPrizes);\n for(const p of game.players){\n  const hidden=[...p.deck,...p.prizeCards,...(p.id===playerId?[]:p.hand)];\n  for(const card of hidden){const key=idOf(card);if(key&&!permitted.has(key))concealed.add(key);}\n }\n const leaks=value=>{\n  if(typeof value==='string')return concealed.has(value)||concealed.has(value.split(':',1)[0]);\n  return Boolean(value&&typeof value==='object'&&Object.entries(value).some(([key,item])=>concealed.has(key)||leaks(item)));\n };\n const result=new Map();\n for(const action of actions){\n  const shown=clone(action);\n  for(const key of Object.keys(shown))if(leaks(shown[key]))delete shown[key];\n  const key=JSON.stringify(shown);\n  if(!result.has(key))result.set(key,{shown,action});\n }\n return result;\n}\nfunction getAIPolicyOptions(game,playerId,options){\n const legal=getLegalActions(game,playerId,options),observation=Adapter.view(game,playerId);\n return {observation,legalActions:[...policyCandidates(game,playerId,observation,legal.actions).values()].map(x=>x.shown),\n  coverage:legal.coverage,truncated:legal.truncated};\n}\nasync function chooseAndDispatch(port,playerId,policy,options){\n const start=performance.now();\n const before=port.getSnapshot(),legal=getLegalActions(before,playerId,options);\n const searchMs=performance.now()-start;\n const observation=port.getView(playerId),choices=policyCandidates(before,playerId,observation,legal.actions);\n const chosen=await policy({observation,legalActions:[...choices.values()].map(x=>x.shown),coverage:legal.coverage});\n if(JSON.stringify(port.getSnapshot())!==JSON.stringify(before))return {ok:false,stage:'stale',errors:['AI選択中に状態が更新されました']};\n // Serialize the chosen action once, not once for every candidate.\n // Preserve exact JSON equality and the existing invalid-selection gateway.\n const chosenKey=JSON.stringify(chosen);\n const legalChoice=choices.get(chosenKey)?.action;\n const decisionMs=performance.now()-start-searchMs;\n const dispatched=legalChoice?port.dispatch(playerId,legalChoice,{origin:'AI'}):port.dispatch(playerId,{type:'invalid_ai_selection',requestedAction:chosen ?? null},{origin:'AI'});\n return {...dispatched,aiDiagnostic:{searchMs,decisionMs,dispatchMs:performance.now()-start-searchMs-decisionMs,candidateCount:legal.actions.length,truncated:legal.truncated,actionType:typeof chosen?.type==='string'?chosen.type:'unknown'}};\n}\nmodule.exports={getLegalActions,getAIPolicyOptions,chooseAndDispatch};");
replaceOnceOrPresent("getLegalActions:req('pokeca_ai_port').getLegalActions,","getLegalActions:req('pokeca_ai_port').getLegalActions,getAIPolicyOptions:req('pokeca_ai_port').getAIPolicyOptions,");
// AI policy-only fail-closed boundary. The canonical legal action list stays intact.
if(!bundle.includes('function policyCandidates(game, playerId, observation, actions)'))throw Error('AI_POLICY_GATEWAY_MISSING');
{
 replaceOnceOrPresent(" for(const action of actions){\n  const shown=clone(action);"," for(const action of actions){\n  // The existence of a mandatory private evolution target is itself private.\n  // Until declaration and private search are separate engine phases, do not\n  // expose this effect as an AI option in either hidden state. Human legality\n  // and manual execution still use the unmodified Rules Port.\n  if(game.referenceEffectValidation&&action.type==='use_ability'){\n   const owner=observation.players.find(p=>p.id===playerId);\n   const source=[owner?.active,...(owner?.bench||[]),...(owner?.hand||[])].find(c=>idOf(c)===action.sourceInstanceId);\n   const plan=source&&require('./pokeca_reference_effect_runtime').record(source)?.abilities?.find(a=>a.effectId===action.abilityId)?.plan;\n   if(plan?.mechanic==='ABILITY_SELF_EVOLUTION'&&plan.zone==='deck')continue;\n  }\n  const shown=clone(action);");
}
if(process.argv.includes('--check')){
 if(bundle!==fs.readFileSync('ui/engine.bundle.js','utf8')||plans!==fs.readFileSync('data/reference-effects/plans.json','utf8'))throw Error('REFERENCE_BUNDLE_STALE');
}else{fs.writeFileSync('ui/engine.bundle.js',bundle);fs.writeFileSync('data/reference-effects/plans.json',plans);}
