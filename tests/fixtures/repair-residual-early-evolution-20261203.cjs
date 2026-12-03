'use strict';
// 49659 opponent-active-ex condition: reuse existing engine and legal
// evolution fixture; distinguish it from the active-only legacy condition.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
function once(s,a,b){assert.equal(s.split(a).length,2,'EARLY_EX_ANCHOR:'+a.slice(0,80));return s.replace(a,b);}
function worker(s){
 const reserve=" if(m==='PASSIVE_EARLY_EVOLUTION'&&plan.requiredPartner&&";
 s=once(s,reserve,` if(m==='PASSIVE_EARLY_EVOLUTION'&&plan.opponentActiveEx&&
   (!reserve(r=>mon(r,null,0)&&r.name.endsWith('ex'),'active',1)||
    !reserve(r=>mon(r,null,0)&&!r.name.endsWith('ex'),'bench',1)||
    !reserve(r=>mon(r,null,0),'bench')))
  return Object.assign(requirements,{teamBoostBlocked:'NO_OPPONENT_EX_EVOLUTION_FIXTURE'});
`+reserve);
 const start="      if(e.plan.requiredPartner){\n        const other=bench.players[1];";
 s=once(s,start,`      if(e.plan.opponentActiveEx){
        const other=bench.players[1];
        assert(E.getReferenceEffectRecord(other.active)?.name.endsWith('ex'));
        const opposite=other.bench.findIndex(c=>!E.getReferenceEffectRecord(c)?.name.endsWith('ex'));
        assert(opposite>=0);
        [side.active,side.bench[0]]=[side.bench[0],side.active];
        const onBench=port(bench);assert(onBench.dispatch('you',action).ok);
        assert(onBench.getSnapshot().players[0].bench[0].evolutionCards.some(c=>c.id===child.id));
        assert.deepEqual(Array.from(S.identities(bench)),Array.from(S.identities(onBench.getSnapshot())));
        assert(onBench.restoreSession(onBench.getResumeSnapshot()).ok);
        [other.active,other.bench[opposite]]=[other.bench[opposite],other.active];
        const activeDenied=structuredClone(bench),activeSide=activeDenied.players[0];
        [activeSide.active,activeSide.bench[0]]=[activeSide.bench[0],activeSide.active];
        const trial=port(activeDenied);
        assert.equal(trial.dispatch('you',action).ok,false);
        assert.equal(JSON.stringify(trial.getSnapshot()),JSON.stringify(activeDenied));
      }else if(e.plan.requiredPartner){
        const other=bench.players[1];`);
 return s;
}
function browser(s){
 const a="     partner=f['e']['plan'].get('requiredPartner')\n     if partner:";
 return once(s,a,`     partner=f['e']['plan'].get('requiredPartner')
     if f['e']['plan'].get('opponentActiveEx'):
      opposing=negative['players'][1]
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.name.endsWith('ex')",opposing['active'])
      index=await page.evaluate("()=>PokecaMobile.port.getSnapshot().players[1].bench.findIndex(c=>!Pokeca.getReferenceEffectRecord(c)?.name.endsWith('ex'))")
      assert index>=0
      opposing['active'],opposing['bench'][index]=opposing['bench'][index],opposing['active']
     elif partner:`);
}
module.exports={worker,browser};
if(require.main===module){
 const w='scripts/lib/shared-effect-engine-worker.cjs',b='tests/test_control_013_browser.py';
 const a=worker(fs.readFileSync(w,'utf8')),p=browser(fs.readFileSync(b,'utf8'));
 new vm.Script(a,{filename:w});fs.writeFileSync(w,a);fs.writeFileSync(b,p);
 console.log('OPPONENT_EX_EARLY_EVOLUTION_FIXTURE_REPAIRED');
}
