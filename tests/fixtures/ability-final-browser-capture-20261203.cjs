'use strict';
// Connect preserved legal scenarios to the existing real-browser fixture builder.
// Candidate only: neither this capture nor an engine PASS is a browser receipt.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const activeIds=new Set(['50918','47816','48454']);
const dualIds=new Set(['46363','46643','48863','49116','50020','50914']);
function capture(r,kind,e){
 const id=String(r.officialCardId),m=e.plan.mechanic;
 if(kind!=='ability'||!(activeIds.has(id)||dualIds.has(id)))return null;
 assert(activeIds.has(id)?(id==='50918'?m==='ABILITY_HAND_PEEK_DISCARD':m==='MASS_ENERGY_ROUTE'&&e.plan.origin==='benchReturn'):m==='PASSIVE_FIELD_DUAL_TYPE');
 const ctx={window:{},console,Math,performance,setTimeout};
 vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
 const E=ctx.window.Pokeca;
 const api=Object.create(null);
 for(const k of ['getReferenceEffectCatalog','getReferenceEffectRecord','createReferenceValidationMatch','getLegalActions'])api[k]=(...args)=>E[k](...args);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const canon=x=>JSON.stringify(x,Object.keys(x).sort());
 let captured;
 api.createUIPort=opts=>{
  const p=E.createUIPort(opts);
  return {...p,dispatch(actor,a){
   const before=p.getSnapshot(),own=before.players[0],holder=dualIds.has(id)?own.active:[own.active,...own.bench,...own.hand].find(c=>c?.id===a.sourceInstanceId);
   const exact=holder&&String(E.getReferenceEffectRecord(holder)?.officialCardId)===id;
   const wanted=!captured&&actor==='you'&&exact&&(dualIds.has(id)?a.type==='attack_turn'&&a.attackIndex===(id==='50914'?r.attacks.findIndex(x=>x.plan?.mechanic==='ATTACK_NEXT_NAMED_DAMAGE_SET'):0):a.type==='use_ability'&&a.abilityId===e.effectId);
   let fixture;
   if(wanted){
    assert(p.canDispatch(actor,a),'CAPTURE_ACTION_NOT_LEGAL');
    const legal=E.getLegalActions(before,actor).actions;
    assert(legal.some(x=>JSON.stringify(x)===JSON.stringify(a)||require('node:util').isDeepStrictEqual(clone(x),clone(a))),'CAPTURE_AI_ACTION_MISSING');
    const options=own.hand.some(c=>c.id===holder.id)?p.getHandOptions(actor,holder.id):p.getPokemonActions(actor,holder.id);
    const option=options.find(o=>(o.ok??o.enabled)&&o.action?.type===a.type&&(a.type==='attack_turn'?o.action.attackIndex===a.attackIndex:o.action.abilityId===a.abilityId));
    assert(option,'CAPTURE_UI_OPTION_MISSING');
    fixture={r,kind,e,sourceId:holder.id,game:clone(before),option:{...clone(option),action:clone(a)}};
    if(dualIds.has(id)){
     const trigger=r.attacks[a.attackIndex];
     assert(trigger?.effectId&&trigger.plan,'CAPTURE_ATTACK_PLAN_MISSING');
     fixture.trigger=trigger;
     fixture.dualProof={types:clone(e.plan.types),printed:clone(r.facts.types),target:before.players[1].active.id,damageBefore:before.players[1].active.damage};
    }
   }
   const result=p.dispatch(actor,a);
   if(fixture&&result.ok){
    if(fixture.dualProof){
     const target=p.getSnapshot().players[1].active;
     assert(target?.id===fixture.dualProof.target,'DUAL_FIRST_ATTACK_TARGET_CHANGED');
     fixture.dualProof.damageAfter=target.damage;
     assert(target.damage>fixture.dualProof.damageBefore,'DUAL_ATTACK_NO_DAMAGE');
    }
    captured=fixture;
   }
   return result;
  }};
 };
 const result=require('./ability-final-worker-integration-20261203.cjs').verifyRecord(api,r,kind,e);
 assert(result?.status==='SUCCEEDED'&&captured,'MISSING_EXACT_LEGAL_CAPTURE:'+id);
 return captured;
}
function integrate(){
 const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'BROWSER_ANCHOR_MISMATCH:'+a.slice(0,80));return s.replace(a,b);};
 const builder='scripts/build-intake-verification-fixtures.cjs';
 let s=fs.readFileSync(builder,'utf8');
 const anchor='      const t = W.prepare(r, e, kind);';
 s=replace(s,anchor,`      const exactAbility=require('../tests/fixtures/ability-final-browser-capture-20261203.cjs').capture(r,kind,e);
      if(exactAbility){
        fixtures.push(exactAbility);
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
`+anchor);
 new vm.Script(s,{filename:builder});
 const browser='tests/test_control_013_browser.py';
 let py=fs.readFileSync(browser,'utf8');
 const passive="     elif not trigger or m in ('PASSIVE_DYNAMIC_MAX_HP'";
 py=replace(py,passive,`     elif m=='PASSIVE_FIELD_DUAL_TYPE' and f.get('dualProof'):
      proof=f['dualProof'];holder=before['players'][0]['active']
      assert holder['id']==f['sourceId'] and attack_print==r['officialCardId']
      assert sorted(holder['types'])==sorted(proof['types'])
      assert sorted(after['players'][0]['active']['types'])==sorted(proof['types'])
      assert before['players'][1]['active']['id']==proof['target']
      assert before['players'][1]['active']['damage']==proof['damageBefore']
      assert after['players'][1]['active']['id']==proof['target'] and after['players'][1]['active']['damage']==proof['damageAfter']
      assert await page.evaluate("""a=>{const g=PokecaMobile.port.getSnapshot();return [...g.players[0].hand,...g.players[0].deck,...g.players[0].prizeCards].filter(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId===a.id).every(c=>JSON.stringify(c.types)===JSON.stringify(a.types));}""",{'id':r['officialCardId'],'types':proof['printed']})
`+passive);
 const route="    if m=='MASS_ENERGY_ROUTE':\n";
 py=replace(py,route,`    if m=='ABILITY_HAND_PEEK_DISCARD':
     top=before['players'][0]['deck'][0]
     assert f['sourceId'] in {card['id'] for card in after['players'][0]['discard']}
     assert [card['id'] for card in after['players'][0]['deck']]==[card['id'] for card in before['players'][0]['deck']]
     assert await page.locator('#private-deck-peek').is_visible()
     assert top['name'] in await page.locator('#private-deck-peek').inner_text()
     assert await page.evaluate("""id=>!PokecaMobile.port.getView('ai').history.some(h=>h.details?.mechanic==='ABILITY_HAND_PEEK_DISCARD'&&h.details?.cardIds?.includes(id))""",top['id'])
     await page.locator('#sheet-close').tap()
    if m=='MASS_ENERGY_ROUTE' and f['e']['plan'].get('origin')=='benchReturn':
     source=next(card for card in before['players'][0]['bench'] if card['id']==f['sourceId'])
     assert source['referenceBenchReturnWindow']==before['referenceActionSequence']
     assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",source)==r['officialCardId']
     assert not await page.evaluate("a=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions.some(x=>x.type==='use_ability'&&x.sourceInstanceId===a.sourceInstanceId&&x.abilityId===a.abilityId)",option['action'])
`+route);
 fs.writeFileSync(builder,s);
 fs.writeFileSync(browser,py);
 console.log('EXACT_BROWSER_CAPTURE_ADAPTER_INSTALLED');
}
module.exports={capture,integrate};
if(require.main===module)integrate();
