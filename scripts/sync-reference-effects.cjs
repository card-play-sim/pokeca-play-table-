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
put('pokeca_ai_strategy',fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8'));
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
replaceOnceOrPresent('    if (knockedOut.length && !(game.referenceEffectValidation && require("./pokeca_reference_effect_runtime").knockoutBatchDeferred(game))) {',
 '    if (knockedOut.length && !simultaneousKnockout && !(game.referenceEffectValidation && require("./pokeca_reference_effect_runtime").knockoutBatchDeferred(game))) {');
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
// Online lockstep (onlineSeatSymmetric) must defer prize choice for
// BOTH seats so a guest KO recorded on the mirrored local game replays
// identically in the canonical game. Solo AI games keep auto-taking.
replaceOnceOrPresent("if (prizeCount > 0 && game.manualPrizeSelection && recipient.id === 'you' && Array.isArray(recipient.prizeCards))",
 "if (prizeCount > 0 && game.manualPrizeSelection && (recipient.id === 'you' || game.onlineSeatSymmetric) && Array.isArray(recipient.prizeCards))");
// Simultaneous knockouts can owe prizes to both seats. Keep one head
// pendingPrizeSelection and queue the other recipient instead of mixing
// counts into the first recipient's pending entry.
replaceOnceOrPresent("        recipient.prizeSlots ||= recipient.prizeCards.map(cardId);\n        game.pendingPrizeSelection ||= {playerId:recipient.id,count:0};\n        game.pendingPrizeSelection.count += Math.min(prizeCount,recipient.prizeCards.length-game.pendingPrizeSelection.count);",
 "        recipient.prizeSlots ||= recipient.prizeCards.map(cardId);\n        game.pendingPrizeSelection ||= {playerId:recipient.id,count:0};\n        if (game.pendingPrizeSelection.playerId === recipient.id) {\n          game.pendingPrizeSelection.count += Math.min(prizeCount, recipient.prizeCards.length - game.pendingPrizeSelection.count);\n        } else {\n          game.pendingPrizeSelectionQueue ||= [];\n          let queuedPrizeSelection = game.pendingPrizeSelectionQueue.find(q => q.playerId === recipient.id);\n          if (!queuedPrizeSelection) { queuedPrizeSelection = {playerId:recipient.id,count:0}; game.pendingPrizeSelectionQueue.push(queuedPrizeSelection); }\n          queuedPrizeSelection.count += Math.min(prizeCount, recipient.prizeCards.length - queuedPrizeSelection.count);\n        }");
replaceOnceOrPresent("  delete game.pendingPrizeSelection;\n  record(game,'prize_selected'",
 "  delete game.pendingPrizeSelection;\n  if (Array.isArray(game.pendingPrizeSelectionQueue) && game.pendingPrizeSelectionQueue.length) {\n    game.pendingPrizeSelection = game.pendingPrizeSelectionQueue.shift();\n    if (!game.pendingPrizeSelectionQueue.length) delete game.pendingPrizeSelectionQueue;\n  }\n  record(game,'prize_selected'");
// Decide the winner only after every queued prize selection is taken;
// both seats reaching zero prizes in one simultaneous knockout is a draw.
replaceOnceOrPresent("  const opponent=opponentOf(game,playerId);\n  if(!(game.referenceEffectValidation && game.referenceSimultaneousKnockout === true) && (!p.prizes||(!opponent.active&&!game.pendingReferenceChoice))){game.status='finished';game.winner=playerId;}",
 "  const opponent=opponentOf(game,playerId);\n  if(!game.pendingPrizeSelection && !(game.referenceEffectValidation && game.referenceSimultaneousKnockout === true)){\n    if(!p.prizes && !opponent.prizes){game.status='finished';game.winner=null;}\n    else if(!(game.referenceEffectValidation && game.referenceSimultaneousKnockout === true) && (!p.prizes||(!opponent.active&&!game.pendingReferenceChoice))){game.status='finished';game.winner=playerId;}\n    else if(!opponent.prizes){game.status='finished';game.winner=opponent.id;}\n  }");
replaceOnceOrPresent("{game.status='finished';game.winner=recipient.id;delete game.pendingPrizeSelection;}",
 "{game.status='finished';game.winner=recipient.id;delete game.pendingPrizeSelection;delete game.pendingPrizeSelectionQueue;}");
// Simultaneous knockouts on both sides (e.g. recoil attacks) must defer
// promotion and win determination to the reference runtime, which queues
// both prize selections and both promotions in order. Without this the
// per-defender promotion choice overwrites the other side's.
replaceOnceOrPresent("function resolveKnockouts(game, attackingPlayerId) {\n  for (const defender of game.players) {",
 "function resolveKnockouts(game, attackingPlayerId) {\n  const simultaneousKnockout = game.referenceEffectValidation && game.players.every(d => [d.active, ...d.bench].some(p => p && Number.isFinite(Number(p.hp)) && (p.damage || 0) >= Number(p.hp)));\n  if (simultaneousKnockout) game.referenceSimultaneousKnockout = true;\n  for (const defender of game.players) {");
replaceOnceOrPresent("if (knockedOut.length && !(game.referenceEffectValidation && require(\"./pokeca_reference_effect_runtime\").knockoutBatchDeferred(game))) {",
 "if (knockedOut.length && !simultaneousKnockout && !(game.referenceEffectValidation && require(\"./pokeca_reference_effect_runtime\").knockoutBatchDeferred(game))) {");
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
replaceOnceOrPresent("chooseStandardCandidate:req('pokeca_ai_baseline_policy').chooseStandardCandidate,","chooseStandardCandidate:req('pokeca_ai_baseline_policy').chooseStandardCandidate,chooseStrategicCandidate:req('pokeca_ai_strategy').chooseStrategicCandidate,");
replaceOnceOrPresent("chooseStrategicCandidate:req('pokeca_ai_strategy').chooseStrategicCandidate,","chooseStrategicCandidate:req('pokeca_ai_strategy').chooseStrategicCandidate,chooseTacticalCandidate:req('pokeca_ai_strategy').chooseTacticalCandidate,");
replaceOnceOrPresent("chooseTacticalCandidate:req('pokeca_ai_strategy').chooseTacticalCandidate,","chooseTacticalCandidate:req('pokeca_ai_strategy').chooseTacticalCandidate,chooseTeacherProCandidate:req('pokeca_ai_strategy').chooseTeacherProCandidate,");
replaceOnceOrPresent("chooseTeacherProCandidate:req('pokeca_ai_strategy').chooseTeacherProCandidate,","chooseTeacherProCandidate:req('pokeca_ai_strategy').chooseTeacherProCandidate,getStrategicDecisionReceipt:req('pokeca_ai_strategy').getStrategicDecisionReceipt,");
replaceOnceOrPresent("getStrategicDecisionReceipt:req('pokeca_ai_strategy').getStrategicDecisionReceipt,","getStrategicDecisionReceipt:req('pokeca_ai_strategy').getStrategicDecisionReceipt,applyOpeningPlacement:req('pokeca_ai_strategy').applyOpeningPlacement,");
replaceOnceOrPresent("applyOpeningPlacement:req('pokeca_ai_strategy').applyOpeningPlacement,","applyOpeningPlacement:req('pokeca_ai_strategy').applyOpeningPlacement,printedDamageEstimate:req('pokeca_ai_strategy').printedDamageEstimate,");
if(!bundle.includes('previewDeck:'))bundle=bundle.replace('window.Pokeca={',"window.Pokeca={previewDeck:req('pokeca_ai_strategy').previewDeck,");
if(!bundle.slice(bundle.lastIndexOf('window.Pokeca={')).includes('getStrategicDecisionReceipt:'))throw Error('STRATEGIC_RECEIPT_BROWSER_EXPORT_MISSING');
replaceOnceOrPresent(
 "blocked=R.blockers(snapshot,playerId),legal=require('./pokeca_ai_port').getLegalActions(snapshot,playerId);if(blocked.length&&legal.actions.every(a=>a.type==='end_turn'))",
 "blocked=R.blockers(snapshot,playerId);if(blocked.length&&require('./pokeca_ai_port').getLegalActions(snapshot,playerId).actions.every(a=>a.type==='end_turn'))");
// Restore the previously verified AI gateway on every regeneration, including after main updates.
put('pokeca_ai_port',fs.readFileSync('engine/pokeca_ai_port.cjs','utf8'));
put('pokeca_online_battle',fs.readFileSync('engine/pokeca_online_battle.cjs','utf8'));
put('pokeca_online_realtime',fs.readFileSync('engine/pokeca_online_realtime.cjs','utf8'));
if(!bundle.includes("onlineBattle:req('pokeca_online_battle')"))replaceOnceOrPresent("createDeckImportAdapter:req('pokeca_deck_import').createDeckImportAdapter};","createDeckImportAdapter:req('pokeca_deck_import').createDeckImportAdapter,onlineBattle:req('pokeca_online_battle')};");
if(!bundle.includes("onlineRealtime:req('pokeca_online_realtime')"))replaceOnceOrPresent("onlineBattle:req('pokeca_online_battle')};","onlineBattle:req('pokeca_online_battle'),onlineRealtime:req('pokeca_online_realtime')};");
replaceOnceOrPresent("getLegalActions:req('pokeca_ai_port').getLegalActions,","getLegalActions:req('pokeca_ai_port').getLegalActions,getAIPolicyOptions:req('pokeca_ai_port').getAIPolicyOptions,");
replaceOnceOrPresent("getAIPolicyOptions:req('pokeca_ai_port').getAIPolicyOptions,","getAIPolicyOptions:req('pokeca_ai_port').getAIPolicyOptions,publicTerminalSafety:req('pokeca_ai_port').publicTerminalSafety,");
// Preserve pending simultaneous-KO prize transaction and defer terminal resolution to the reference runtime.
replaceOnceOrPresent("game.status === 'active' && game.phase !== 'setup') errors.push(`${p.id}: no Active Pokémon and no Benched Pokémon while game is active`);","game.status === 'active' && game.phase !== 'setup' && !(game.referenceEffectValidation && game.referenceSimultaneousKnockout === true && game.pendingPrizeSelection && Number.isInteger(game.pendingPrizeSelection.count) && game.pendingPrizeSelection.count > 0 && game.players.some(side => side.id === game.pendingPrizeSelection.playerId && game.pendingPrizeSelection.count <= side.prizes))) errors.push(`${p.id}: no Active Pokémon and no Benched Pokémon while game is active`);");
replaceOnceOrPresent("if(!p.prizes||(!opponent.active&&!game.pendingReferenceChoice)){game.status='finished';game.winner=playerId;}","if(!(game.referenceEffectValidation && game.referenceSimultaneousKnockout === true) && (!p.prizes||(!opponent.active&&!game.pendingReferenceChoice))){game.status='finished';game.winner=playerId;}");
if(process.argv.includes('--check')){
 if(bundle!==fs.readFileSync('ui/engine.bundle.js','utf8')||plans!==fs.readFileSync('data/reference-effects/plans.json','utf8'))throw Error('REFERENCE_BUNDLE_STALE');
}else{fs.writeFileSync('ui/engine.bundle.js',bundle);fs.writeFileSync('data/reference-effects/plans.json',plans);}
