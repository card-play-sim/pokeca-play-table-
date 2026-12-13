'use strict';
// Constructed C/D stadium regression, not a new tournament match.
// Replace one stadium slot in a saved tournament deck only for the fixture.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const data=require('../../reports/v260-human-strategy-20261213/baseline-and-regression.json');
const source=fs.readFileSync('ui/engine.bundle.js','utf8'),needle='module.exports = { chooseTeacherProCandidate,';
const helper=fs.readFileSync('research/teacher-ai/v260-stadium-purpose.cjs','utf8').replace('module.exports={stadiumSearchOptions,chooseUsefulStadiumBeforeEnd};','');
const ctx={window:{},console,performance,setTimeout};
assert.equal(source.split(needle).length,2);
vm.runInNewContext(source.replace(needle,'(()=>{\n'+helper+`
const rt=require('./pokeca_reference_effect_runtime');
globalThis.__print=()=>rt.fullCatalog.records.find(r=>r.name==='偉大な大樹'&&r.mainPlan?.mode==='greatTree');
globalThis.__options=(input)=>stadiumSearchOptions(input,rt);
globalThis.__choose=(input,normal)=>chooseUsefulStadiumBeforeEnd(input,normal,rt);
globalThis.__stadiumRaw=(g,who)=>rt.stadiumActions(g,who);
globalThis.__complete=(g,who,opt)=>rt.completeAction(g,who,opt);
`+'\n})();\n'+needle),ctx);
const e=ctx.window.Pokeca,json=JSON.stringify,clone=x=>JSON.parse(json(x)),id=c=>c?.id||c?.cardId;
const print=ctx.__print();assert(print);
const decks=clone(data.decks.slice(0,2)),old=decks[1].cards.find(c=>c.category==='stadium');
assert(old);old.count--;
decks[1].cards=decks[1].cards.filter(c=>c.count>0);
decks[1].cards.push({name:print.deckName,category:'stadium',count:1,referenceOfficialCardId:String(print.officialCardId)});
assert(decks[1].cards.reduce((n,c)=>n+c.count,0)===60);
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const side=(g,who)=>g.players.find(p=>p.id===who);
function take(p,name){for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.name===name);if(i>=0)return z.splice(i,1)[0];}return null;}
let g,seed;
for(seed=100;seed<900;seed++){
 const b=e.createReferenceValidationMatch({decks},{rng:rng(seed),firstPlayer:'you',firstDeck:0});
 if(!b.ok||b.game.pendingReferenceChoice||b.game.pendingPrizeSelection)continue;
 const s=b.game,p=side(s,'you'),o=side(s,'ai');
 if(![p.active,...p.bench].some(c=>c.name==='ドラメシヤ'))continue;
 if(!p.deck.some(c=>c.name==='ドロンチ')||!p.deck.some(c=>c.name==='ドラパルトex'))continue;
 const st=take(o,print.deckName);if(!st)continue;
 o.hand.push(st);g=s;break;
}
assert(g,'fixture seed');
const checks=[],check=(name,v)=>{assert(v,name);checks.push(name);};
const port=e.createUIPort({getGame:()=>g,setGame:x=>{g=x;}});
async function dispatch(who,pick){
 const result=await e.chooseAndDispatch(port,who,q=>{const a=q.legalActions.find(pick);assert(a,'missing legal action '+who);return a;});
 assert(result.ok&&!result.aiDiagnostic?.truncated,json(result.errors??result.aiDiagnostic));
}
const own=()=>side(g,'you');
const target=()=>[own().active,...own().bench].find(c=>c.name==='ドラメシヤ');
(async()=>{
 // Set the fixture at a later main phase. Placement and effect resolution
 // below use the real gateway; this does not replay the human match.
 g.turnNumber=4;g.turnPlayer='ai';g.referenceTurnOwner='ai';g.attackUsed=false;
 const o=side(g,'ai'),st=o.hand.find(c=>c.name===print.deckName);assert(st);
 await dispatch('ai',a=>a.type==='play_stadium'&&a.cardId===id(st));
 check('opponent canonical stadium placement',id(g.stadium)===id(st));
 await dispatch('ai',a=>a.type==='end_turn');
 check('own turn after opponent placement',g.turnPlayer==='you');
 const who='you',p=own(),t=target();assert(t);
 const initialId=id(t),initialName=t.name,initialDeck=p.deck.length;
 const raw=ctx.__stadiumRaw(g,who),q=e.getAIPolicyOptions(g,who);
 const input={observation:q.observation,legalActions:q.legalActions};
 const options=ctx.__options(input);
 console.log(json({diagnostic:{stadium:g.stadium.name,turn:g.turnNumber,rawOptions:raw.length,rawRequests:raw.map(x=>x.requests?.map(r=>({key:r.key,min:r.min,max:r.max,count:r.candidates?.length}))),policyStadium:q.legalActions.filter(a=>a.type==='use_stadium'),useful:options.length}}));
 check('opponent stadium available in canonical menu',raw.length>0);
 check('AI menu contains stadium action',q.legalActions.some(a=>a.type==='use_stadium'));
 check('authorized evolution selection available',options.length>0);
 const chosen=options.find(x=>x.opaque&&x.target===initialName);
 check('opaque public target candidate',Boolean(chosen));
 const privateIds=new Set(p.deck.map(id));
 check('selected private identities never shown',!Object.values(chosen.action.selections||{}).flat().some(x=>privateIds.has(x)));
 const complete=ctx.__complete(g,who,raw[0]);
 const steps=Object.entries(complete.selections||{}).filter(([key,v])=>/^tree(First|Second)/.test(key)&&v.length===1).length;
 check('trusted resolver selects two evolution steps',steps===2);
 const ineligible=clone(g);for(const c of [side(ineligible,who).active,...side(ineligible,who).bench])c.enteredTurn=ineligible.turnNumber;
 check('same-turn basics excluded',ctx.__stadiumRaw(ineligible,who).length===0);
 const missing=clone(g),mp=side(missing,who);
 for(let i=mp.deck.length-1;i>=0;i--)if(mp.deck[i].name==='ドロンチ')mp.discard.push(...mp.deck.splice(i,1));
 const mq=e.getAIPolicyOptions(missing,who);
 const missingRaw=ctx.__stadiumRaw(missing,who);
 const missingComplete=ctx.__complete(missing,who,missingRaw[0]);
 check('no first evolution in trusted resolution',!Object.entries(missingComplete.selections||{}).some(([k,v])=>/^tree(First|Second)/.test(k)&&v.length));
 check('empty private deck search not claimed as successful evolution',ctx.__options({observation:mq.observation,legalActions:mq.legalActions}).every(x=>x.units===null));
 const reversed=clone(g);for(const s of reversed.players){s.deck.reverse();s.prizeCards.reverse();}
 const rq=e.getAIPolicyOptions(reversed,who);
 check('opponent hidden order does not affect public observation',json(rq.observation)===json(q.observation));
 await dispatch(who,a=>json(a)===json(chosen.action));
 const evolved=[own().active,...own().bench].find(c=>id(c)===initialId);
 check('same physical target evolved twice',evolved?.name==='ドラパルトex');
 check('two deck cards consumed',own().deck.length===initialDeck-2);
 check('once per turn enforced',!ctx.__stadiumRaw(g,who).length);
 const report={scope:'constructed C/D canonical regression using a saved deck with one stadium substitution, not tournament comparison or human match replay',seed,printId:print.officialCardId,checks:checks.length,checkNames:checks,placedBy:'ai',usedBy:'you',from:initialName,to:evolved.name,selectedSteps:steps,opaque:true};
 fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/v260-stadium-canonical-fixture.json',json(report,null,2));console.log(json(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
