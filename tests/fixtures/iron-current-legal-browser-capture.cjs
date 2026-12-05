'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ids=new Set(['45268','46777']),clone=x=>JSON.parse(JSON.stringify(x));
function capture(r,kind,e){
  const id=String(r.officialCardId);
  if(!ids.has(id))return null;
  assert(['attack','ability'].includes(kind));
  assert.equal(r.abilities[0].plan.mechanic,'PASSIVE_FIELD_DUAL_TYPE');
  assert.equal(r.abilities[0].plan.requiresTool,'ブーストエナジー未来');
  const ctx={window:{},console,Math,performance,setTimeout};
  vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
  const E=ctx.window.Pokeca,catalog=E.getReferenceEffectCatalog({includeExtensions:true}).records;
  const norm=x=>String(x).normalize('NFKC').replace(/\s+/g,'');
  assert(!catalog.some(x=>norm(x.name)===norm(r.abilities[0].plan.requiresTool)),'LEGAL_DEPENDENCY_NOW_AVAILABLE');
  const api=Object.create(null);
  for(const key of ['getReferenceEffectCatalog','getReferenceEffectRecord','createReferenceValidationMatch','getLegalActions'])api[key]=(...args)=>E[key](...args);
  let captured;
  api.createUIPort=opts=>{
    const p=E.createUIPort(opts);
    return {...p,dispatch(actor,a){
      const before=p.getSnapshot(),own=before.players[0],holder=own.active;
      let fixture;
      if(!captured&&actor==='you'&&a.type==='attack_turn'&&a.attackIndex===0&&p.canDispatch(actor,a)&&String(E.getReferenceEffectRecord(holder)?.officialCardId)===id){
        assert.equal(a.attackIndex,0);
        assert(p.canDispatch(actor,a));
        const option=p.getPokemonActions(actor,holder.id).find(o=>(o.ok??o.enabled)&&o.action?.type==='attack_turn'&&o.action.attackIndex===a.attackIndex);
        assert(option,'MISSING_MOBILE_ATTACK_OPTION');
        assert.deepEqual(clone(holder.types),clone(r.facts.types));
        assert(own.bench.length>0&&holder.energyCards.length>0);
        fixture={r,kind,e,sourceId:holder.id,game:clone(before),option:{...clone(option),action:clone(a)}};
        if(kind==='ability'){
          fixture.trigger=r.attacks[0];
          fixture.dualProof={types:clone(r.facts.types),printed:clone(r.facts.types),target:before.players[1].active.id,damageBefore:before.players[1].active.damage};
          fixture.conditionalScope={...require('./iron-official-dependency-predicate.cjs').verify(),dependency:r.abilities[0].plan.requiresTool};
        }
      }
      const z=p.dispatch(actor,a);
      if(fixture&&z.ok){
        const end=p.getSnapshot(),old=before.players[0],next=end.players[0];
        assert.equal(end.players[1].active.damage-before.players[1].active.damage,60);
        const moved=old.active.energyCards.filter(c=>!next.active.energyCards.some(x=>x.id===c.id));
        assert.equal(moved.length,1,'EXACTLY_ONE_PHYSICAL_ENERGY_MUST_MOVE');
        const dest=next.bench.find(c=>c.energyCards.some(x=>x.id===moved[0].id));
        assert(dest&&old.bench.some(c=>c.id===dest.id&&!c.energyCards.some(x=>x.id===moved[0].id)),'EXACT_BENCH_ENERGY_MOVE_REQUIRED');
        fixture.ironMove={energyId:moved[0].id,targetId:dest.id};
        if(fixture.dualProof)fixture.dualProof.damageAfter=end.players[1].active.damage;
        captured=fixture;
      }
      return z;
    }};
  };
  const counts={actions:0,parity:0,rollbacks:0,restores:0};
  const guarded=require('./attack-final-worker-integration-20261202.cjs').guardedEngine(api,counts);
  const rows=require('./ability-dual-type-legal-prints-20261202.cjs')(guarded,[id]);
  assert(rows.length===1&&rows[0].result==='PARTIAL'&&rows[0].toolCondition==='NOT_TESTED_REQUIRED_TOOL_ABSENT');
  assert(captured&&counts.parity===1&&counts.rollbacks===2&&counts.restores>=2);
  return captured;
}
module.exports={capture};
