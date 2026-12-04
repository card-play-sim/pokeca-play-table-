'use strict';
// Exact historical name-matching proof, separate from H/I/J legal battle receipts.
// This does not adopt historical prints, relax legal deck gates, or claim a full battle.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const parse=require('../../scripts/parse-official-pokemon-energy.cjs').parse;
const {compile}=require('../../engine/reference-effect-plans.cjs');
const records=new Map();
const expected={'46432':'イッカネズミ','44369':'イッカネズミex','44463':'イッカネズミex','44367':'ワッカネズミ'};
for(const [id,name] of Object.entries(expected)){
 const evidence=read('data/effect-extensions/evidence/'+id+'.json');
 const url='https://www.pokemon-card.com/card-search/details.php/card/'+id;
 assert.equal(evidence.url,url);
 assert.equal(crypto.createHash('sha256').update(evidence.html).digest('hex'),evidence.htmlSha256);
 assert(evidence.html.includes('<meta property="og:url" content="'+url+'"'));
 assert.equal(evidence.html.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1]?.trim(),name,'EXACT_OFFICIAL_HEADING:'+id);
 records.set(id,{officialCardId:id,name,deckName:name,...parse(evidence.html)});
}
const plan=compile({records:[records.get('46432')]}).records[0].attacks.find(a=>a.name==='ファミリーマーチ').plan;
assert.equal(plan.mechanic,'MASS_ZONE_TRANSFER');
assert.equal(plan.limit,2);
assert.deepEqual(plan.names,['イッカネズミ','イッカネズミex']);
assert.equal(plan.zone,'deck');assert.equal(plan.destination,'bench');
const source=fs.readFileSync('engine/pokeca_reference_effect_runtime.cjs','utf8');
const begin=source.indexOf('function massTransferCandidate(c,plan){'),end=source.indexOf('\nfunction scopeHealTargets(',begin);
assert(begin>=0&&end>begin,'MISSING_RUNTIME_FILTER');
const match=vm.runInNewContext(source.slice(begin,end)+'\nmassTransferCandidate',{record:c=>records.get(c.printId)});
for(const id of ['46432','44369','44463'])assert.equal(match({printId:id},plan),true,id);
for(const id of ['44367','999999'])assert.equal(match({printId:id},plan),false,id);
const legal=read('data/deck-building/catalog.json').records;
const extension=read('data/deck-building/official-import-verified-extension.json').records;
const isLegalEx=r=>['H','I','J'].includes(r.regulationMark)&&(r.source?.identityName||r.name)==='イッカネズミex';
assert(![...legal,...extension].some(isLegalEx),'LEGAL_EX_AVAILABLE_REQUIRES_FULL_BATTLE_FIXTURE');
assert(![...legal,...extension].some(r=>['44369','44463'].includes(String(r.officialCardId))),'HISTORICAL_PRINT_ADOPTED_REVIEW_REQUIRED');
console.log('FAMILY_MARCH_ISOLATED_NAME_FILTER_PASS: 3 positive / 2 negative; historical prints not adopted');
