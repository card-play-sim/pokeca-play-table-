'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{},performance,console,setTimeout};
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
const engine=ctx.window.Pokeca, records=engine.getReferenceEffectCatalog({includeExtensions:true}).records;
const clone=x=>JSON.parse(JSON.stringify(x)),id=x=>x.id||x.cardId;
const mid=records.find(r=>r.name==='サマヨール'&&r.abilities?.some(a=>a.name==='カースドボム'&&a.plan?.selfKnockout));
const base=records.find(r=>r.name==='ヨマワル'&&r.facts?.basic&&r.attacks?.every(a=>a.plan)&&r.abilities?.every(a=>a.plan));
const byId=i=>records.find(r=>String(r.officialCardId)===i);
const entry=(r,count)=>({name:r.deckName,category:r.category,count,referenceOfficialCardId:r.officialCardId});
const decks=[{id:'bomb',name:'bomb',cards:[entry(base,4),entry(mid,4),entry(byId('49463'),52)]},{id:'other',name:'other',cards:[entry(byId('45202'),4),entry(byId('46559'),4),entry(byId('49463'),52)]}];
const bombId=mid.abilities.find(a=>a.name==='カースドボム').effectId;
const isBomb=a=>a.type==='use_ability'&&a.abilityId===bombId;
function fixture(withBench){
  let n=123;
  const rng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
  const built=engine.createReferenceValidationMatch({decks},{rng,firstPlayer:'you',firstDeck:0});
  assert(built.ok,JSON.stringify(built.errors));
  let g=built.game; const own=g.players.find(p=>p.id==='you');
  const pull=(p,rec)=>{for(const z of [p.hand,p.deck]){const i=z.findIndex(c=>c.validationReference.officialCardId===rec.officialCardId);if(i>=0)return z.splice(i,1)[0];}throw Error('fixture card missing');};
  const evo=pull(own,mid);own.hand.push(evo);g.turnNumber=3;g.pendingReferenceChoice=null;
  const port=engine.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
  const evolution=engine.getLegalActions(g,'you').actions.find(a=>a.type==='evolve'&&a.cardId===id(evo));
  assert(evolution);assert(port.dispatch('you',evolution).ok);
  if(withBench){
    const p=g.players.find(p=>p.id==='you'),card=pull(p,base);p.hand.push(card);
    const a=engine.getLegalActions(g,'you').actions.find(a=>a.type==='bench_basic'&&a.cardId===id(card));assert(a,'bench action');assert(port.dispatch('you',a).ok,'bench dispatch');
  }
  return clone(g);
}
const report=[];
function run(name,initial,expected){
  let g=clone(initial);const own=g.players.find(p=>p.id==='you'),opp=g.players.find(p=>p.id==='ai');
  const q=engine.getAIPolicyOptions(g,'you');
  const bomb=q.legalActions.find(a=>isBomb(a)&&(!a.selections?.target||a.selections.target.includes(id(opp.active))))||q.legalActions.find(isBomb),pass=q.legalActions.find(a=>a.type==='end_turn');
  if(!bomb||!pass){console.log(JSON.stringify({name,phase:'menu',status:g.status,turnPlayer:g.turnPlayer,pendingChoice:g.pendingReferenceChoice,pendingPrize:g.pendingPrizeSelection,players:g.players.map(p=>({id:p.id,prizes:p.prizes,slots:p.prizeSlots,prizeCards:p.prizeCards.map(id),active:p.active&&{name:p.active.name,hp:p.active.hp,damage:p.active.damage},bench:p.bench.map(c=>c.name)})),raw:engine.getLegalActions(g,'you'),policy:q.legalActions}));}
  if(!bomb||!pass){
    const port=engine.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
    const source=id(own.active);
    for(const [label,fn] of [['port pokemon options',()=>port.pokemonActions?.('you',source)],['engine pokemon options',()=>engine.pokemonActions?.(g,'you',source)],['port keys',()=>Object.keys(port)],['engine keys',()=>Object.keys(engine)],['direct canonical dispatch on diagnostic clone',()=>{let x=clone(g);const d=engine.createUIPort({getGame:()=>x,setGame:v=>{x=v;}});return d.dispatch('you',{type:'use_ability',sourceInstanceId:source,abilityId:bombId,selections:{target:[id(opp.active)]}});}]]){try{console.log(JSON.stringify({label,result:fn()},(k,v)=>['game','snapshot','state','observation','research'].includes(k)?undefined:v).slice(0,14000));}catch(e){console.log(label,String(e));}}
  }
  assert(bomb&&pass,name+' menu');
  const pristine=JSON.stringify(g),start=performance.now();
  const gate=engine.publicTerminalSafety(q.observation,'you',[bomb,pass]);
  const ms=performance.now()-start;
  assert.equal(JSON.stringify(g),pristine,name+' no mutation');
  const predicted=gate.win===bomb?'win':!gate.actions.includes(bomb)?'loss':null;
  const variant=clone(g);
  for(const p of variant.players){p.deck.reverse();p.prizeCards.reverse();}
  const v=engine.getAIPolicyOptions(variant,'you');
  const vb=v.legalActions.find(a=>JSON.stringify(a)===JSON.stringify(bomb)),vp=v.legalActions.find(a=>a.type==='end_turn');
  const vg=engine.publicTerminalSafety(v.observation,'you',[vb,vp]);
  assert.equal(vg.win===vb?'win':!vg.actions.includes(vb)?'loss':null,predicted,name+' private order invariance');
  const port=engine.createUIPort({getGame:()=>g,setGame:v=>{g=v;}});
  const legal=engine.getLegalActions(g,'you').actions.find(a=>JSON.stringify(a)===JSON.stringify(bomb));assert(legal);
  const result=port.dispatch('you',legal);assert(result.ok,JSON.stringify(result.errors));
  for(let i=0;i<2&&g.pendingPrizeSelection&&g.status==='active';i++){
    const actor=g.pendingPrizeSelection.playerId;
    const a=engine.getLegalActions(g,actor).actions.find(a=>a.type==='take_prizes');
    assert(a,name+' prize action');assert(port.dispatch(actor,a).ok);
  }
  const actual=g.status==='finished'?(g.winner===null?'draw':g.winner==='you'?'win':'loss'):null;
  const row={name,predicted,actual,expected,ms,knockouts:g.history.filter(h=>h.type==='knockout').length};
  report.push(row);console.log(JSON.stringify(row));
  assert.equal(actual,expected,name+' fixture outcome');
  if(expected==='win'||expected==='loss')assert.equal(predicted,actual,name+' terminal prediction');
  else assert(predicted===null||predicted===actual,name+' false proof');
}
function weaken(g){const p=g.players.find(p=>p.id==='ai');p.active.damage=Math.max(0,p.active.hp-10);return g;}
function lastPrize(g,actor){const p=g.players.find(p=>p.id===actor);const rest=p.prizeCards.splice(1);p.hand.push(...rest);p.prizes=1;if(p.prizeSlots)p.prizeSlots=p.prizeSlots.map(slot=>slot===id(p.prizeCards[0])?slot:null);return g;}
try {
  run('sole self KO',fixture(false),'loss');
  run('own bench and final prize',lastPrize(weaken(fixture(true)),'you'),'win');
  run('own bench and opposing sole pokemon KO',weaken(fixture(true)),'win');
  run('own bench and opposing final prize',lastPrize(fixture(true),'ai'),'loss');
  run('both sole pokemon KO',weaken(fixture(false)),'draw');
  run('both sides meet one condition',lastPrize(weaken(fixture(true)),'ai'),'draw');
  run('two victory conditions beat one',lastPrize(lastPrize(weaken(fixture(true)),'you'),'ai'),'win');
  run('opponent two conditions beat one',lastPrize(weaken(fixture(false)),'ai'),'loss');
} finally {fs.writeFileSync('/tmp/v260-independent-result.json',JSON.stringify(report,null,2));}
