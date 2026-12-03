'use strict';
// 45915: exact card wording + official FAQ (hand-origin attachment denied,
// deck-origin attachment allowed). Candidate only; legal UI/AI evidence required.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const mechanic='PASSIVE_ACE_SPEC_HAND_LOCK';
const text='このポケモンに「ポケモンのどうぐ」がついているなら、相手は手札から「ACESPEC」のカードを出して使えない。';
const faq='https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%A8%E3%83%BC%E3%82%B9%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%A9%E3%83%BC&regulation_faq_main_item1=all';
function once(s,a,b){assert.equal(s.split(a).length,2,'ACE_LOCK_ANCHOR:'+a.slice(0,100));return s.replace(a,b);}
function plans(s){
 const a=" const generic=text.normalize('NFKC');";
 return once(s,a,a+"\n if(kind==='ABILITY'&&generic.replace(/\\s/g,'')==="+JSON.stringify(text)+")return {mechanic:'"+mechanic+"',commands:['ADD_STATE'],sharedWording:true};");
}
// Older extension intake intentionally has empty rulesText on many trainers.
// Derive the ACE SPEC exact-print set from the preserved official HTML.
function officialAceIds(){
 const crypto=require('node:crypto');
 const rule='ACESPECのカードは、デッキに1枚しか入れられない。';
 const normalized=x=>String(x??'').normalize('NFKC').replace(/\s/g,'');
 const hasRule=r=>(Array.isArray(r.rulesText)?r.rulesText:[r.rulesText]).some(t=>normalized(t).includes(rule));
 const ids=new Set();
 const base=JSON.parse(fs.readFileSync('data/reference-effects/catalog.json','utf8'));
 for(const r of base.records)if(hasRule(r))ids.add(String(r.officialCardId));
 const ext=JSON.parse(fs.readFileSync('data/effect-extensions/compiled.json','utf8'));
 for(const r of ext.records){
  if(r.category==='pokemon')continue;
  const saved=JSON.parse(fs.readFileSync(r.source.path,'utf8'));
  assert.equal(saved.url,r.officialPageUrl,'ACE_EVIDENCE_URL:'+r.officialCardId);
  const hash=crypto.createHash('sha256').update(saved.html).digest('hex');
  assert.equal(hash,saved.htmlSha256,'ACE_EVIDENCE_HTML:'+r.officialCardId);
  assert.equal(hash,r.source.htmlSha256??r.source.sha256,'ACE_EVIDENCE_RECORD:'+r.officialCardId);
  const section=saved.html.match(/<h2\b[^>]*>\s*特別なルール\s*<\/h2>([\s\S]*?)(?=<h[12]\b|<\/section>|$)/i);
  const hasOfficial=Boolean(section&&normalized(section[1].replace(/<[^>]+>/g,'')).includes(rule));
  if(hasRule(r))assert(hasOfficial,'ACE_RULE_SOURCE_CONFLICT:'+r.officialCardId);
  if(hasOfficial)ids.add(String(r.officialCardId));
 }
 for(const id of ['45279','45281','45783'])assert(ids.has(id),'ACE_KNOWN_POSITIVE:'+id);
 for(const id of ['46454','45934','45288'])assert(!ids.has(id),'ACE_KNOWN_NEGATIVE:'+id);
 return [...ids].sort();
}
function runtime(s,aceIds=officialAceIds()){
 s=once(s,"const passive=new Set([","const passive=new Set(['"+mechanic+"',");
 const a="function handEnergyAllowed(g,p,target,energy){return ";
 s=once(s,a,`const aceSpecOfficialPrints=new Set(${JSON.stringify(aceIds)});
function aceSpecPrint(card){
 const r=record(card);return !!r&&aceSpecOfficialPrints.has(String(r.officialCardId));
}
function aceSpecHandLocked(g,actor,card){
 return aceSpecPrint(card)&&field(opponent(g,actor)).some(holder=>
  (holder.tools||[]).length>0&&enabledAbilities(g,holder).some(a=>a.plan.mechanic==='PASSIVE_ACE_SPEC_HAND_LOCK'));
}
function handEnergyAllowed(g,p,target,energy){return !aceSpecHandLocked(g,p.id,energy)&&`);
 const options="const p=player(g,actor),card=p.hand.find(c=>id(c)===ident);if(!card)return [];";
 s=once(s,options,"const p=player(g,actor),card=p.hand.find(c=>id(c)===ident);if(!card||aceSpecHandLocked(g,actor,card))return [];");
 const hand="const card=p.hand.find(c=>id(c)===action.cardId),r=record(card);assert(card&&r,'HAND_CARD_MISSING');requirePlan(card,{name:r.name,plan:r.mainPlan});";
 s=once(s,hand,hand+"\n   assert(!aceSpecHandLocked(g,actor,card),'ACE_SPEC_HAND_LOCKED');");
 const attached="function energyAttached(g,actor,target,details){\n event(g,actor,'ATTACH_ENERGY'";
 s=once(s,attached,`function energyAttached(g,actor,target,details){
 if(details.fromZone==='hand'){
  const physical=target.energyCards.find(c=>id(c)===(details.energyId??details.cardId));
  if(physical)assert(!aceSpecHandLocked(g,actor,physical),'ACE_SPEC_HAND_LOCKED');
 }
 event(g,actor,'ATTACH_ENERGY'`);
 return s;
}
module.exports={plans,runtime,officialAceIds,mechanic,text,faq};
if(require.main===module){
 const p='engine/reference-effect-plans.cjs',r='engine/pokeca_reference_effect_runtime.cjs';
 const checkpoint=JSON.parse(fs.readFileSync('data/official-effect-intake/checkpoint.json','utf8'));
 const source=checkpoint.records.filter(c=>String(c.officialCardId)==='45915');
 assert.equal(source.length,1);assert.equal(source[0].abilities[0].text.normalize('NFKC').replace(/\\s/g,''),text);
 const next=plans(fs.readFileSync(p,'utf8')),engine=runtime(fs.readFileSync(r,'utf8'));
 new vm.Script(next,{filename:p});new vm.Script(engine,{filename:r});
 fs.writeFileSync(p,next);fs.writeFileSync(r,engine);
 console.log('ACE_SPEC_HAND_LOCK_RUNTIME_CANDIDATE_INSTALLED');
}
