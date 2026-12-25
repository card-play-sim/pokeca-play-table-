'use strict';
const assert=require('node:assert/strict');
const legacy=require('../scripts/legacy-standard-print-proof.cjs');
const rule=legacy.loadRules();
assert.equal(rule.rules.get('ハイパーボール'),false);
assert.equal(rule.rules.get('マスターボール'),true);
assert.equal(rule.rules.has('基本エネルギー'),false);
const legacyId='30035', currentId='49350', name='いいきずぐすり';
const sha='a'.repeat(64);
const oldImage='https://www.pokemon-card.com/assets/images/card_images/large/XY1/030035_T_IIKIZUGUSURI.jpg';
const currentImage='https://www.pokemon-card.com/assets/images/card_images/large/MC/049350_T_IIKIZUGUSURI.jpg';
const page='https://www.pokemon-card.com/card-search/details.php/card/'+legacyId;
const old={officialCardId:legacyId,name,imageSourceUrl:oldImage,source:{sha256:sha}};
const current={officialCardId:currentId,name,category:'item',imageSourceUrl:currentImage,source:{sha256:sha},
  attacks:[],abilities:[],rulesText:[],facts:{},text:'現行テキスト',mainPlan:{mechanic:'TRAINER_HEAL_DISCARD_ENERGY'}};
const currentBinding={regulationMark:'J',aceSpec:false,source:{identityName:name,identityImageUrl:currentImage}};
const proof={verified:true,legality:legacy.EXCEPTION,name,imageSourceUrl:oldImage,source:{url:page,sha256:sha,identityName:name,identityImageUrl:oldImage},
  set:'XY1',pack:'XY1',number:'',cardNumber:'',category:'goods',officialPageUrl:page,aceSpec:false,
  markEvidence:{imageSha256:sha,width:740,height:1000},exceptionEvidence:{ruleName:name,rulePageUrl:legacy.RULE_URL,
    rulePageSha256:rule.sha256,method:legacy.METHOD,latestEffectPrintId:currentId,latestEffectSha256:sha}};
const registry={name,imageSourceUrl:oldImage,verified:true};
const eligibility={name,imageSourceUrl:oldImage};
legacy.verifyPrint(old,proof,oldImage,rule,registry,eligibility);
const effects=new Map([[currentId,current]]),classification=new Map([[currentId,currentBinding]]);
const derived=legacy.deriveEffect(old,proof,effects,classification);
assert.equal(derived.officialCardId,legacyId);
assert.equal(derived.imageSourceUrl,oldImage);
assert.equal(derived.text,current.text);
assert.deepEqual(derived.mainPlan,current.mainPlan);
assert.throws(()=>legacy.verifyPrint(old,{...proof,markEvidence:{...proof.markEvidence,width:162}},oldImage,rule,registry,eligibility),/IMAGE_OR_PAGE_UNVERIFIED/);
assert.throws(()=>legacy.verifyPrint(old,proof,oldImage,rule,registry,undefined),/IDENTITY_MISMATCH/);
assert.throws(()=>legacy.deriveEffect(old,proof,effects,new Map()),/LATEST_EFFECT_UNVERIFIED/);
const conflicting={...current,officialCardId:'49351',mainPlan:{mechanic:'HEAL_DAMAGE'}};
assert.throws(()=>legacy.deriveEffect(old,proof,new Map([...effects,['49351',conflicting]]),new Map([...classification,['49351',currentBinding]])),/LATEST_EFFECT_CONFLICT/);
console.log('Legacy exact print identity, current effect, official dimensions and conflicting reprints PASS');
// Native original historical images can be accepted only after full-image
// identity review, exact page/registry proof and current regulation exception.
const native={...proof,markEvidence:{imageSha256:sha,method:'original-official-legacy-JPEG-native-resolution-sha256',
  width:162,height:226,format:'JPEG',fullImageIdentityReviewed:true}};
legacy.verifyPrint(old,native,oldImage,rule,registry,eligibility);
for(const change of [{fullImageIdentityReviewed:false},{height:225},{format:'PNG'},{method:'original-official-legacy-JPEG-sha256'}])
 assert.throws(()=>legacy.verifyPrint(old,{...native,markEvidence:{...native.markEvidence,...change}},oldImage,rule,registry,eligibility),/IMAGE_OR_PAGE_UNVERIFIED/);
assert.throws(()=>legacy.verifyPrint(old,native,oldImage,rule,registry,undefined),/IDENTITY_MISMATCH/);
console.log('Low resolution legacy original: proof kept fail-closed');
