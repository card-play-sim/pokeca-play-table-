'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const {mainText} = require('../engine/reference-effect-plans.cjs');
const legacy = require('./legacy-standard-print-proof.cjs');
const {build} = require('./build-effect-extensions.cjs');

const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
function save(file,data){
  const temp=file+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(data,null,2)+'\n');
  fs.renameSync(temp,file);
}
const hash = value => createHash('sha256').update(value).digest('hex');
const sourceDir = process.argv[2], reportFile = process.argv[3];
if (!sourceDir || !reportFile) throw Error('Expected the saved legacy audit directory and output report path');
const input = file => read(path.join(sourceDir,file+'.json'));
const recordsIndex = (data, key) => {
  const index = new Map(data.map(row=>[row[key],row]));
  if (data.length!==index.size) throw Error('DUPLICATE_LEGACY_EVIDENCE:'+key);
  return index;
};
const manifest = input('legacy-standard-candidates');
const groups = recordsIndex(input('legacy-current-effect-plan-candidates').groups,'name');
const details = recordsIndex(input('legacy-standard-detail-audit').rows,'id');
const images = recordsIndex(input('legacy-standard-jpeg-audit').rows,'id');
const registry = recordsIndex(read('data/official-image-registry.json').cards,'officialCardId');
const classification = recordsIndex(read('data/deck-building/catalog.json').records,'officialCardId');
const discovery = recordsIndex(read('reports/official-effect-continuation/discovery.json').unclassified,'officialCardId');
const formal = read('data/reference-effects/plans.json').records;
const effects = recordsIndex([...formal,
  ...read('data/effect-extensions/compiled.json').records],'officialCardId');
const intakeFile = 'data/effect-extensions/intake.json';
const evidenceFile = 'data/deck-building/official-import-verified-extension.json';
const intake = read(intakeFile), evidence = read(evidenceFile);
const reviewed = recordsIndex(evidence.records,'officialCardId');
const ingested = recordsIndex(intake.records,'officialCardId');
const rules = legacy.loadRules();
if (manifest.ruleUrl!==legacy.RULE_URL || input('legacy-standard-detail-audit').rulePageSha256!==rules.sha256)
  throw Error('LEGACY_OFFICIAL_RULE_CHANGED');
const seen = new Set(), staged = [], preserved = [], blocked = [];
for (const group of manifest.groups) {
  for (const id of group.officialCardIds) {
    if (!/^[1-9][0-9]{0,7}$/.test(id) || seen.has(id)) throw Error('INVALID_OR_DUPLICATE_LEGACY_ID:'+id);
    seen.add(id);
    if (reviewed.has(id) && effects.has(id)) {preserved.push(id);continue;}
    const identity = registry.get(id), detail = details.get(id), image = images.get(id);
    try {
      if (!image?.imageSha256) throw Error('ORIGINAL_JPEG_DIMENSIONS_BELOW_GATE');
      if (!detail || detail.name !== group.name || detail.state!=='OFFICIAL_DETAIL_IDENTITY_MATCH' || image.imageSourceUrl!==identity?.imageSourceUrl)
        throw Error('LEGACY_AUDIT_IDENTITY_MISMATCH');
      const htmlPath = path.join(sourceDir,'html',id+'.html');
      if (!fs.existsSync(htmlPath)) throw Error('EXACT_HTML_NOT_CACHED');
      const html = fs.readFileSync(htmlPath,'utf8');
      if (hash(html)!==detail.htmlSha256) throw Error('LEGACY_OFFICIAL_DETAIL_CHANGED');
      const aceSpec = html.includes(legacy.ACE_TEXT);
      const current = groups.get(group.name)?.existingCurrentPlanIds.map(i=>effects.get(i)).find(record=>
        record?.mainPlan && ['H','I','J'].includes(classification.get(record.officialCardId)?.regulationMark) &&
        Boolean(classification.get(record.officialCardId).aceSpec)===aceSpec);
      if (!current) throw Error('LEGACY_LATEST_EFFECT_UNVERIFIED');
      const officialPageUrl='https://www.pokemon-card.com/card-search/details.php/card/'+id;
      const imageSourceUrl=image.imageSourceUrl;
      const set=legacy.printSet(identity);
      const proof={officialCardId:id,name:group.name,category:legacy.CATEGORY[current.category],set,
        pack:set,cardNumber:identity.cardNumber??'',number:identity.cardNumber??'',regulationMark:null,
        officialPageUrl,imageSourceUrl,verified:true,legality:legacy.EXCEPTION,aceSpec,
        exceptionEvidence:{ruleName:group.name,rulePageUrl:legacy.RULE_URL,rulePageSha256:rules.sha256,method:legacy.METHOD,
          latestEffectPrintId:current.officialCardId,latestEffectSha256:current.source.sha256},
        markEvidence:{method:image.nativeResolutionReviewed===true
          ?'original-official-legacy-JPEG-native-resolution-sha256':'original-official-legacy-JPEG-sha256',
          imageSha256:image.imageSha256,width:image.width,height:image.height,
          ...(image.nativeResolutionReviewed===true?{format:image.format,fullImageIdentityReviewed:true}:{})},
        source:{kind:'official-import-legacy-standard-verified-print',url:officialPageUrl,sha256:detail.htmlSha256,
          identityName:group.name,identityImageUrl:imageSourceUrl}};
      const evidencePath='data/effect-extensions/evidence/'+id+'.json';
      const row={officialCardId:id,name:group.name,deckName:group.name,category:current.category,set,
        cardNumber:proof.cardNumber,officialPageUrl,imageSourceUrl,deckPrintAdopted:false,
        source:{kind:'saved-official-standard-legacy-print',path:evidencePath,sha256:detail.htmlSha256,
          htmlSha256:detail.htmlSha256,textSha256:detail.textSha256}};
      legacy.verifyPrint(row,proof,html,rules,identity,discovery.get(id));
      const derived=legacy.deriveEffect(row,proof,effects,classification);
      const prior=effects.get(id);
      if(prior){
        if (prior.name!==derived.name || prior.imageSourceUrl!==derived.imageSourceUrl ||
            prior.category!==derived.category || !(prior.source.sha256===detail.htmlSha256 ||
              prior.source.kind==='saved-official-html' && mainText(prior.text)===mainText(derived.text)) ||
            !isDeepStrictEqual(prior.mainPlan,derived.mainPlan) || aceSpec)
          throw Error('LEGACY_EXISTING_COMPILED_PRINT_REQUIRES_EXACT_EQUIVALENCE');
        proof.exceptionEvidence.priorEffectSha256=prior.source.sha256;
      }else{
        save(evidencePath,{url:officialPageUrl,htmlSha256:detail.htmlSha256,html});
        ingested.set(id,row);
      }
      reviewed.set(id,proof);staged.push(id);
    }catch(error){blocked.push({id,reason:error.message});}
  }
}
if (seen.size!==manifest.candidateCount || details.size!==seen.size || images.size!==seen.size)
  throw Error('INCOMPLETE_LEGACY_AUDIT');
const proposedEvidence={...evidence,records:[...reviewed.values()]};
const proposedIntake={...intake,records:[...ingested.values()]};
const compiled=build(proposedIntake,file=>file===evidenceFile?proposedEvidence:read(file));
const compiledIds=new Set([...formal,...compiled.records].map(r=>r.officialCardId));
if (!staged.every(id=>compiledIds.has(id))) throw Error('LEGACY_CANDIDATE_REBUILD_FAILED:'+JSON.stringify(compiled.blocked.filter(r=>staged.includes(r.officialCardId))));
save(evidenceFile,proposedEvidence);
save(intakeFile,proposedIntake);
save(reportFile,{candidateCount:seen.size,staged,preserved,blocked});
console.log(JSON.stringify({candidateCount:seen.size,staged:staged.length,preserved:preserved.length,
  blockers:blocked.reduce((out,r)=>(out[r.reason]=(out[r.reason]||0)+1,out),{})}));
