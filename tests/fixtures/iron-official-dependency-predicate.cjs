'use strict';
function verify(){
const fs=require('fs'),crypto=require('crypto'),assert=require('node:assert/strict'),vm=require('vm');
const read=p=>JSON.parse(fs.readFileSync(p)),sha=s=>crypto.createHash('sha256').update(s).digest('hex'),norm=s=>s.normalize('NFKC').replace(/\s+/g,'');
const path='data/effect-extensions/evidence/44374.json',proof=read(path),html=proof.html;
assert.equal(sha(html),proof.htmlSha256);assert.equal(proof.htmlSha256,'b17c0d92662eaccf1e91d600fa9c9f18c9b777076b87e6330869e9c9aaefe0b5');
assert.equal(proof.url,'https://www.pokemon-card.com/card-search/details.php/card/44374');assert(html.includes('<meta property="og:url" content="'+proof.url+'"'));
const name=html.match(/<h1[^>]*>(.*?)<\/h1>/s)[1].trim(),body=html.match(/<h2[^>]*>ポケモンのどうぐ<\/h2>\s*<p>(.*?)<\/p>/s)[1],image=html.match(/<img class="fit" src="([^"]+)"/)[1];
assert.equal(norm(name),'ブーストエナジー未来');assert(body.includes('「未来」のポケモン')&&body.includes('「+20」'));
const classification=read('data/deck-building/catalog.json').records;
assert(classification.every(r=>typeof r.source?.identityName==='string'&&r.source.identityName.length>0),'MISSING_CLASSIFICATION_IDENTITY');
assert(!classification.some(r=>String(r.officialCardId)==='44374'||norm(r.source.identityName)===norm(name)),'LEGAL_DEPENDENCY_AVAILABLE_REASSESS');
const ctx={window:{},console,Math,performance,setTimeout};vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);const E=ctx.window.Pokeca;
// Unit-test only: expose the authenticated tool identity to the type
// predicate. Do not supply a fake executable tool plan or adopt it.
const source={path,sha256:proof.htmlSha256,textSha256:sha(body)};
const tool={officialCardId:'44374',name,deckName:name,category:'tool',set:'SV4M',cardNumber:'062/066',officialPageUrl:proof.url,imageSourceUrl:'https://www.pokemon-card.com'+image,source,deckPrintAdopted:false,facts:{},attacks:[],abilities:[],text:body,mainPlan:null};
// Only alter the in-memory bundle in a separate VM; never write it or change the legal catalog.
const originalBundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const replaceOnce=(s,from,to)=>{assert.equal(s.split(from).length,2,'BUNDLE_ANCHOR:'+from);return s.replace(from,to);};
let isolated=replaceOnce(originalBundle,"const fullCatalog=require('./pokeca_effect_extensions').catalog(catalog);","const fullCatalog=require('./pokeca_effect_extensions').catalog(catalog); if(!fullCatalog.records.some(r=>r.officialCardId==='44374'))fullCatalog.records.push(window.__ironTool);");
isolated=replaceOnce(isolated,'module.exports={previewAIFollowup','window.__ironRuntime=module.exports={previewAIFollowup');
const isolatedCtx={window:{__ironTool:tool},console,Math,performance,setTimeout};
vm.runInNewContext(isolated,isolatedCtx);
const runtime=isolatedCtx.window.__ironRuntime;
assert(runtime&&typeof runtime.effectiveTypes==='function');
const exact=runtime.referenceRecord('44374'),results=[];
assert(exact&&norm(exact.name)===norm(name));
const physical=(r,id)=>({id,name:r.deckName,validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,sourceSha256:r.source.sha256,imageSourceUrl:r.imageSourceUrl,adopted:false},tools:[],energyCards:[]});
for(const id of ['45268','46777']){
 const r=runtime.referenceRecord(id);assert(r&&r.abilities.some(a=>a.plan?.requiresTool==='ブーストエナジー未来'));
 const holder=physical(r,'holder-'+id),dependency=physical(exact,'tool-'+id);
 const other=E.getReferenceEffectCatalog({includeExtensions:true}).records.find(x=>x.category==='tool'&&norm(x.name)!==norm(name));
 assert(other);
 const own={id:'you',active:holder,bench:[],hand:[]},opp={id:'ai',active:null,bench:[]},g={players:[own,opp],turnPlayer:'you',turnNumber:2,history:[]};
 const check=(scenario,expected)=>{assert.deepEqual([...runtime.effectiveTypes(g,holder)].sort(),[...expected].sort(),id+':'+scenario);results.push({id,scenario,types:expected,isolatedPredicateOnly:true});};
 check('unattached',r.facts.types);
 holder.tools=[physical(other,'other-tool-'+id)];check('wrong-tool',r.facts.types);
 holder.tools=[dependency];check('exact-G-tool', ['闘','鋼']);
 own.active=null;own.bench=[holder];check('bench-exact-G-tool',['闘','鋼']);
 own.bench=[];own.hand=[holder];check('outside-field',r.facts.types);
 own.hand=[];own.active=holder;holder.tools=[];check('removed-tool',r.facts.types);
}
assert.equal(results.length,12);

return {scope:'HIJ_REACHABLE_PLUS_ISOLATED_OFFICIAL_G_DEPENDENCY',dependencyOfficialId:'44374',dependencySourceSha256:proof.htmlSha256,toolAdopted:false,legalPositiveTriggerVerified:false,isolatedPredicate:results};
}
module.exports={verify};
if(require.main===module)console.log(JSON.stringify(verify()));
