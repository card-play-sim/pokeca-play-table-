'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const ctx={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(bundle.replace('window.Pokeca={',"window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"),ctx);
const E=ctx.window.Pokeca,R=ctx.window.runtime,S=ctx.window.strategy;
const W=require('../scripts/lib/shared-effect-engine-worker.cjs');
const records=E.getReferenceEffectCatalog({includeExtensions:true}).records,clone=x=>JSON.parse(JSON.stringify(x));
const ref=id=>records.find(r=>r.officialCardId===id);
function port(g){let current=g;const p=E.createUIPort({getGame:()=>current,setGame:x=>current=x});assert(p.loadGame(g).ok);return p}
function supporter(c,plan){
 const r=records.find(r=>r.category==='supporter'&&r.name===plan.name);assert(r);
 return {...c,name:r.name,kind:'trainer',cardType:'SUPPORTER',validationReference:{officialCardId:r.officialCardId,officialName:r.name,set:r.set,cardNumber:r.cardNumber,imageSourceUrl:r.imageSourceUrl,sourceSha256:r.source.sha256,adopted:false}};
}
const cases={'49689':[0,60,120],'50058':[0,60,120],'50395':[0,30,60,60],'50529':[0,30,60,60],'50875':[40,140,240,340],'50873':[20,140]};
let fixtures=0, choices=0;
(async()=>{
 for(const [print,expected] of Object.entries(cases)){
  const r=ref(print),i=r.attacks.findIndex(a=>['ATTACK_HAND_REVEAL_COUNT','ATTACK_NAMED_SUPPORTER_REVEAL_BONUS'].includes(a.plan.mechanic));
  const e={...r.attacks[i],effectIndex:i},plan=e.plan;
  const f=W.prepare(r,e,'attack');assert(!f.blocked,JSON.stringify(f.blocked));
  const original=f.port.getSnapshot();
  if(plan.mechanic==='ATTACK_NAMED_SUPPORTER_REVEAL_BONUS')for(let j=0;j<expected.length-1;j++){
   const p=original.players[0],k=p.deck.findIndex(c=>c.kind==='trainer');assert(k>=0);p.hand.push(supporter(p.deck.splice(k,1)[0],plan));
  }
  const eligible=c=>plan.mechanic==='ATTACK_HAND_REVEAL_COUNT'?c.kind==='pokemon'&&(plan.mode==='types'||plan.names.includes(E.getReferenceEffectRecord(c).name)):c.name===plan.name;
  const pool=original.players[0].hand.filter(eligible);assert(pool.length>=expected.length-1);
  for(let n=0;n<expected.length;n++){
   const g=clone(original),own=g.players[0],ids=new Set(pool.slice(0,n).map(x=>x.id));
   const hide=own.hand.filter(c=>eligible(c)&&!ids.has(c.id));own.hand=own.hand.filter(c=>!hide.some(x=>x.id===c.id));own.deck.push(...hide);
   const before=JSON.stringify(g),m=E.getAIPolicyOptions(g,'you'),actions=m.legalActions.filter(a=>a.type==='attack_turn'&&a.attackIndex===i);
   assert(actions.length);
   const action=actions[0],hit=R.previewAIAttack(m.observation,'you',action,{evaluateKnockout:true});
   assert.equal(hit.damage,expected[n],print+':'+n);assert(hit.exact);
   const opts=R.previewAIOptions(m.observation,'you',{preparations:0}).moves;
   assert(opts.some(a=>a.attackIndex===i));
   assert.equal(R.previewAIAttack(m.observation,'you',opts.find(a=>a.attackIndex===i)).damage,expected[n]);
   for(const a of actions){
    const trial=port(clone(g)),h=R.previewAIAttack(m.observation,'you',a);
    assert(h.exact);assert(trial.dispatch('you',a).ok);
    const after=trial.getSnapshot(),events=after.history.slice(g.history.length).map(h=>h.details).filter(Boolean);
    const damage=events.filter(x=>x.command==='DAMAGE'&&x.targetInstanceId===g.players[1].active.id).map(x=>x.amount);
    assert.equal(damage[0],h.damage);
    const selected=a.selections?.revealCards||[];
    assert.equal(after.players[0].hand.filter(eligible).length,n-(plan.returnDeck?selected.length:0));
    assert.equal(selected.filter(id=>after.players[0].deck.some(c=>c.id===id)).length,plan.returnDeck?selected.length:0);
    assert.equal(events.filter(x=>x.command==='SHUFFLE_DECK'&&!x.reference).length,plan.returnDeck&&selected.length?1:0);
    if(plan.returnDeck&&selected.length){
     const projected=S.afterDamage(m.observation,'you',h,m.observation.players[1].bench[0]);
     assert.equal(projected.players[0].handCount,m.observation.players[0].handCount-selected.length);
     assert.equal(projected.players[0].deckCount,m.observation.players[0].deckCount+selected.length);
    }
    choices++;
   }
   const unknown=clone(m.observation);unknown.players[0].hand=[];unknown.players[0].handCount=3;
   assert.equal(R.previewAIAttack(unknown,'you',action).exact,false);
   const bad={...action,selections:{revealCards:['not-in-hand']}};
   assert.equal(R.previewAIAttack(m.observation,'you',bad).exact,false);
   assert.equal(R.previewAIAttack(g,'you',action).exact,false,'unredacted state rejected');
   if(n>0){
     const duplicate={...action,selections:{revealCards:[pool[0].id,pool[0].id]}};
     assert.equal(R.previewAIAttack(m.observation,'you',duplicate).exact,false);
   }
   const hidden=clone(g);hidden.players[1].hand.reverse();hidden.players[1].deck.reverse();hidden.players[1].prizeCards.reverse();
   const m2=E.getAIPolicyOptions(hidden,'you');
   assert.equal(JSON.stringify(m.legalActions),JSON.stringify(m2.legalActions));assert.equal(R.previewAIAttack(m2.observation,'you',action).damage,hit.damage);
   if(print==='50875'){
    const standard=E.chooseTacticalCandidate(m),pro=E.chooseTeacherProCandidate(m,{expired:()=>false,evaluate:()=>0,onProgress:()=>{}});
    assert(m.legalActions.includes(standard));assert(m.legalActions.includes(pro));
    assert.equal(standard.attackIndex,n>=2?i:1,'standard chooses best available damage');
    assert.equal(pro.attackIndex,n>=2?i:1,'teacher chooses best available damage');
    if(n===0||n===2){
     // Exercise the shipped Worker, not a replacement policy. Exchange
     // only seat labels in this synthetic legal mechanics fixture.
     const swap=x=>x==='ai'?'you':x==='you'?'ai':Array.isArray(x)?x.map(swap):x&&typeof x==='object'?
      Object.fromEntries(Object.entries(x).map(([k,v])=>[swap(k),swap(v)])):x;
     const root=swap(g);delete root.referenceRngState;
     const q=E.getAIPolicyOptions(root,'ai'),messages=[];
     const self={postMessage:x=>messages.push(x),Math:Object.create(Math),performance,console,setTimeout,importScripts:()=>vm.runInContext(bundle,workerCtx)};
     self.self=self;const workerCtx=vm.createContext(self);
     vm.runInContext(fs.readFileSync('ui/teacher-pro-worker.js','utf8'),workerCtx);
     await self.onmessage({data:{requestId:1,observation:q.observation,privateRoot:root,legalActions:q.legalActions,build:'267',budgetMs:3800,compare:true}});
     const result=messages.at(-1);assert(result?.done&&!result.error,JSON.stringify(messages));
     assert(q.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(result.action)));
     assert.equal(result.action.attackIndex,n>=2?i:1,'actual Pro Worker');
    }
    if(n===3){
     const overkill=clone(g);overkill.players[1].active.damage=overkill.players[1].active.hp-200;
     const q=E.getAIPolicyOptions(overkill,'you');
     const chosen=E.chooseTacticalCandidate(q);
     assert.equal(chosen.attackIndex,i);
     assert.equal(chosen.selections.revealCards.length,2,'retain unneeded supporter instead of overkill');
    }
   }
   assert.equal(JSON.stringify(g),before,'read-only previews');
   fixtures++;
  }
 }
 console.log('PASS hand reveals',fixtures,'scenarios,',choices,'legal selection executions; redaction, projection, standard/teacher choice');
})().catch(e=>{console.error(e);process.exitCode=1});
