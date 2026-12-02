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
put('pokeca_reference_validation_adapter',fs.readFileSync('engine/pokeca_reference_validation_adapter.cjs','utf8'));
if(!bundle.includes('isSelectionAllowed:'))bundle=bundle.replace('window.Pokeca={','window.Pokeca={isSelectionAllowed:req("pokeca_selection_constraints").allows,');
if(!bundle.includes('resolveReferenceRequest:'))bundle=bundle.replace('window.Pokeca={','window.Pokeca={resolveReferenceRequest:req("pokeca_selection_constraints").resolve,');
bundle=bundle.replace(
 'add({type:\'resolve_reference_choice\',...(game.pendingReferenceChoice.kind===\'MULLIGAN\'?{drawCount:value}:game.pendingReferenceChoice.kind===\'CIRCULATOR\'?value:{benchInstanceId:value})})',
 "add(require('./pokeca_reference_effect_runtime').referenceChoiceAction(game.pendingReferenceChoice,value))");
bundle=bundle.replace('getReferenceEffectCatalog:()=>JSON.parse(JSON.stringify(req(\'pokeca_reference_effect_data\')))',"getReferenceEffectCatalog:(options={})=>JSON.parse(JSON.stringify(options.includeExtensions?req('pokeca_reference_effect_runtime').fullCatalog:req('pokeca_reference_effect_data')))");
// Keep the shipped core and reference-source changes in the existing bundle
// synchronization step. Idempotent exact anchors reject upstream drift.
function patchCoreOnce(before,after,marker){
 if(bundle.includes(marker))return;
 const i=bundle.indexOf(before);
 if(i<0||bundle.indexOf(before,i+before.length)>=0)throw Error('REFERENCE_KO_CORE_ANCHOR:'+marker);
 bundle=bundle.slice(0,i)+after+bundle.slice(i+before.length);
}
patchCoreOnce(
 "    for (const pokemon of knockedOut) {\n      if (defender.active === pokemon)",
 "    for (const pokemon of knockedOut) {\n      const referenceDisposition=game.referenceEffectValidation?require('./pokeca_reference_effect_runtime').knockoutDisposition(game,defender,pokemon):null;\n      if (defender.active === pokemon)",
 "const referenceDisposition=game.referenceEffectValidation?");
patchCoreOnce(
 "        defender.discard.push(...energy.map(R.reduced),R.reduced(pokemon));",
 "        R.discardKnockedOut(game,defender,pokemon,referenceDisposition);",
 "R.discardKnockedOut(game,defender,pokemon,referenceDisposition);");
patchCoreOnce(
 "const prizeCount = pokemon.prizeCount === undefined ? 1 : pokemon.prizeCount;\n      if (!Number.isInteger(prizeCount) || prizeCount < 1 || prizeCount > 3)",
 "const prizeCount = referenceDisposition?referenceDisposition.prizeCount:(pokemon.prizeCount === undefined ? 1 : pokemon.prizeCount);\n      if (!Number.isInteger(prizeCount) || prizeCount < (referenceDisposition?0:1) || prizeCount > 3)",
 "const prizeCount = referenceDisposition?referenceDisposition.prizeCount:");
patchCoreOnce(
 "      if (game.manualPrizeSelection && recipient.id === 'you' && Array.isArray(recipient.prizeCards)) {",
 "      if(prizeCount===0){ /* no prize selection for a zero-prize knockout */ }\n      else if (game.manualPrizeSelection && recipient.id === 'you' && Array.isArray(recipient.prizeCards)) {",
 "no prize selection for a zero-prize knockout");
patchCoreOnce(
 "startingBench={},autoBenchBasics=false}={})",
 "startingBench={},autoBenchBasics=false,referenceOpeningExceptions=false,rejectSpecialOpening={}}={})",
 "referenceOpeningExceptions=false,rejectSpecialOpening={}");
patchCoreOnce(
 " const hasBasic=hand=>hand.some(c=>c.kind==='pokemon'&&c.basic===true);",
 " const hasBasic=hand=>hand.some(c=>c.kind==='pokemon'&&c.basic===true);\n const activeEligible=c=>referenceOpeningExceptions?require('./pokeca_reference_effect_runtime').openingActiveEligible(c):c.kind==='pokemon'&&c.basic===true;",
 "const activeEligible=c=>referenceOpeningExceptions?");
patchCoreOnce(
 "  let cards,hand;\n  for(let attempt=1;",
 "  let cards,hand,remainingReject=rejectSpecialOpening?.[id]||0;\n  if(!Number.isSafeInteger(remainingReject)||remainingReject<0||remainingReject>=maxOpeningAttempts)throw Error('Invalid optional opening rejection count');\n  for(let attempt=1;",
 "remainingReject=rejectSpecialOpening");
patchCoreOnce(
 "   if(hasBasic(hand))return {cards,hand,mulligans:attempt-1};",
 "   if(hasBasic(hand))return {cards,hand,mulligans:attempt-1};\n   if(hand.some(activeEligible)){if(remainingReject>0){remainingReject--;continue;}return {cards,hand,mulligans:attempt-1};}",
 "if(hand.some(activeEligible)){");
patchCoreOnce(
 "const defaultActiveId=selectedActive===undefined?hand.find(c=>c.kind==='pokemon'&&c.basic===true)?.id:selectedActive;",
 "const defaultActiveId=selectedActive===undefined?(hand.find(c=>c.kind==='pokemon'&&c.basic===true)||hand.find(activeEligible))?.id:selectedActive;",
 "||hand.find(activeEligible))?.id");
patchCoreOnce(
 "const index=selectedActive===undefined?hand.findIndex(c=>c.kind==='pokemon'&&c.basic===true):hand.findIndex(c=>c.id===selectedActive&&c.kind==='pokemon'&&c.basic===true);",
 "const index=hand.findIndex(c=>c.id===defaultActiveId&&activeEligible(c));",
 "c.id===defaultActiveId&&activeEligible(c)");
if(process.argv.includes('--check')){
 if(bundle!==fs.readFileSync('ui/engine.bundle.js','utf8')||plans!==fs.readFileSync('data/reference-effects/plans.json','utf8'))throw Error('REFERENCE_BUNDLE_STALE');
}else{fs.writeFileSync('ui/engine.bundle.js',bundle);fs.writeFileSync('data/reference-effects/plans.json',plans);}
