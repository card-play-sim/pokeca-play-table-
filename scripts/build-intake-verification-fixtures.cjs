"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  W = require("./lib/shared-effect-engine-worker.cjs"),
  B = require("./lib/shared-effect-batch.cjs");
const releaseBase = process.env.POKECA_INTAKE_RELEASE_BASE;
const intakeSource = releaseBase ? "data/effect-extensions/intake.json"
  : "data/official-effect-intake/checkpoint.json";
const raw = new Set(
    JSON.parse(
      fs.readFileSync(intakeSource),
    ).records.map((r) => r.officialCardId),
  ),
  records = JSON.parse(
    fs.readFileSync("data/effect-extensions/compiled.json"),
  ).records,
  fixtures = [],
  patterns = new Map();
const requested = new Set(
  (process.env.POKECA_INTAKE_PATTERNS || "").split(",").filter(Boolean),
);
const perPattern = Number(process.env.POKECA_INTAKE_PER_PATTERN || 1);
const prefix =
  process.env.POKECA_INTAKE_PREFIX || "reports/official-effect-continuation";
// A release run must cover every slot for each changed intake print.
const compiledPath = "data/effect-extensions/compiled.json";
const previous = releaseBase
  ? new Map(JSON.parse(execFileSync("git", ["show", releaseBase + ":" + compiledPath],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })).records
      .map(record => [record.officialCardId, JSON.stringify(record)]))
  : null;
const replayRequest = process.env.POKECA_INTAKE_REPLAY_IDS;
const replayIds = replayRequest ? replayRequest.split(",") : [];
const replay = new Set(replayIds);
if (replay.size) {
  const scope = new Set(JSON.parse(fs.readFileSync(
    "reports/official-effect-continuation/fixed-2775-scope.json",
  )).officialCardIds.map(String));
  if (!previous || replay.size !== replayIds.length ||
      replayIds.some(id => !/^[1-9][0-9]{0,7}$/.test(id) || !scope.has(id) || !raw.has(id)))
    throw Error("INVALID_PUBLIC_INTAKE_REPLAY_SCOPE");
}
const selected = records.filter(record => raw.has(record.officialCardId) &&
  (!previous || previous.get(record.officialCardId) !== JSON.stringify(record) ||
    replay.has(String(record.officialCardId))));
if (selected.filter(record => replay.has(String(record.officialCardId))).length !== replay.size)
  throw Error("PUBLIC_INTAKE_REPLAY_PRINT_NOT_COMPILED");
const missing = [];
for (const r of selected) {
  const effects =
    r.category === "pokemon"
      ? [
          ...r.attacks.map((e, i) => ({
            kind: "attack",
            e: { ...e, effectIndex: i },
          })),
          ...r.abilities.map((e, i) => ({
            kind: "ability",
            e: { ...e, effectIndex: i },
          })),
        ]
      : [
          {
            kind: r.category,
            e: { name: r.name, text: r.text, plan: r.mainPlan },
          },
        ];
  if (!effects.length) missing.push(r.officialCardId + ":no-slots");
  for (const { kind, e } of effects) {
    if (
      !previous && ((requested.size && !requested.has(e.plan.mechanic)) ||
      (patterns.get(e.plan.mechanic) || 0) >= perPattern ||
      fixtures.length >= Math.max(10, requested.size * perPattern))
    )
      continue;
    const count = fixtures.length;
    try {
      if(kind==='attack'&&e.plan.mechanic==='ATTACK_DEFERRED_COPY'&&e.plan.scope==='opponentTop10'&&['47472','47522','49276'].includes(String(r.officialCardId))){
        const vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const E=ctx.window.Pokeca;
        let captured;
        const counts={actions:0,parity:0,rollbacks:0,restores:0};
        const guarded=require('../tests/fixtures/attack-final-worker-integration-20261202.cjs').guardedEngine(E,counts);
        const rows=require('../tests/fixtures/attack-final-copy-20261202.cjs')(guarded,[String(r.officialCardId)],v=>{if(captured)throw Error('DUPLICATE_COPY_CAPTURE');captured=v;});
        const assert=require('node:assert/strict');
        assert(captured&&captured.id===String(r.officialCardId)&&rows.length===2&&rows.every(v=>v.result==='PASS'));
        assert.deepEqual(rows.map(v=>v.skip).sort(),[false,true]);
        assert.equal(captured.option.action.attackIndex,e.effectIndex);
        assert.equal(E.getReferenceEffectRecord(captured.game.players[0].active).attacks[e.effectIndex].effectId,e.effectId);
        fixtures.push({r,kind,e,sourceId:captured.sourceId,game:captured.game,option:captured.option});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if(kind==='attack'&&e.plan.mechanic==='ATTACK_NEXT_NAMED_DAMAGE_SET'&&String(r.officialCardId)==='50914'){
        const vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const E=ctx.window.Pokeca,assert=require('node:assert/strict');
        let captured;
        const counts={actions:0,parity:0,rollbacks:0,restores:0};
        const guarded=require('../tests/fixtures/attack-final-worker-integration-20261202.cjs').guardedEngine(E,counts);
        const rows=require('../tests/fixtures/attack-final-50914-20261202.cjs')(guarded,v=>{assert(!captured);captured=v;});
        assert(captured&&captured.id==='50914'&&rows.length===2&&rows.every(v=>v.result==='PASS'));
        assert.deepEqual(rows.map(v=>v.gap).sort(),[false,true]);
        assert.equal(captured.option.action.attackIndex,e.effectIndex);
        assert.equal(E.getReferenceEffectRecord(captured.game.players[0].active).attacks[e.effectIndex].effectId,e.effectId);
        fixtures.push({r,kind,e,sourceId:captured.sourceId,game:captured.game,option:captured.option});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (kind === 'ability' && e.plan.mechanic === 'MEOWTH_ENTRY') {
        let trace;
        const result=W.verifyCase(W.prepare(r,e,kind),e,steps=>{trace=steps;});
        if(result.status!=='SUCCEEDED'||trace?.length!==4)throw Error('MISSING_ENTRY_CHOICE_LEGAL_TRACE');
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:result.details};
        fixtures.push({r,kind,e,sourceId:trace[0].action.cardId,game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (kind === 'ability' && e.plan.mechanic === 'PASSIVE_ACTIVE_POKEMON_HAND_LOCK') {
        let trace;
        const result=W.verifyCase(W.prepare(r,e,kind),e,steps=>{trace=steps;});
        if(result.status!=='SUCCEEDED'||trace?.length!==6)throw Error('MISSING_POKEMON_HAND_LOCK_LEGAL_TRACE');
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:result.details};
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (kind === 'ability' && e.plan.mechanic === 'PASSIVE_TRAINER_EFFECT_IMMUNITY') {
        let trace;
        const result=W.verifyCase(W.prepare(r,e,kind),e,steps=>{trace=steps;});
        if(result.status!=='SUCCEEDED'||trace?.length!==4)throw Error('MISSING_TRAINER_IMMUNITY_LEGAL_TRACE');
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:result.details};
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      const auraTraceCounts={
        PASSIVE_ATTACK_KO_RETURN_POKEMON:3,
        PASSIVE_RETREAT_COIN:3,
        PASSIVE_MIN_DAMAGE_IMMUNITY:2,
        PASSIVE_OPPONENT_RETURN_LOCK:2,
        PASSIVE_BENCH_ATTACK_BOOST:3,
        PASSIVE_STAGE_TWO_BENCH_SUPPRESSION:5,
        PASSIVE_NAMED_TEAM_COST:2,
      };
      if (kind === 'ability' && auraTraceCounts[e.plan.mechanic]) {
        let trace;
        const result=W.verifyCase(W.prepare(r,e,kind),e,steps=>{trace=steps;});
        if(result.status!=='SUCCEEDED'||trace?.length!==auraTraceCounts[e.plan.mechanic])throw Error('MISSING_AURA_LEGAL_TRACE');
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:result.details};
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (kind === 'ability' && ['ABILITY_SELF_EVOLUTION','PASSIVE_OPPONENT_HAND_EVOLUTION_COUNTERS'].includes(e.plan.mechanic)) {
        let trace;
        const result=W.verifyCase(W.prepare(r,e,kind),e,steps=>{trace=steps;});
        const required=e.plan.mechanic==='ABILITY_SELF_EVOLUTION'?2:3;
        if(result.status!=='SUCCEEDED'||trace?.length!==required)throw Error('MISSING_EVOLUTION_LEGAL_TRACE');
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:result.details};
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (kind === 'ability' && e.plan.mechanic === 'PASSIVE_ACE_SPEC_HAND_LOCK') {
        const vm = require('node:vm'), ctx = {window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const trace = [];
        const result = require('../tests/fixtures/ability-ace-lock-legal-20261203.cjs')
          .verifyRecord(ctx.window.Pokeca,r,kind,e,step=>trace.push(step));
        if (result?.status !== 'SUCCEEDED' || trace.length !== 7) throw Error('MISSING_ACE_LOCK_LEGAL_TRACE');
        const residual = {id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,
          trace,proof:{scenarios:result.details.results}};
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:trace[0].before,option:trace[0].option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if(kind==='ability'&&require('../tests/fixtures/ability-residual-browser-trace-20261203.cjs').targetIds.includes(String(r.officialCardId))){
        const vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const residual=require('../tests/fixtures/ability-residual-browser-trace-20261203.cjs').capture(ctx.window.Pokeca,r,kind,e);
        if(!residual||!residual.trace.length)throw Error('MISSING_RESIDUAL_LEGAL_TRACE');
        const first=residual.trace[0];
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:first.before,option:first.option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if(kind==='ability'&&require('../tests/fixtures/ability-followup-dom-20261203.cjs').ids.includes(String(r.officialCardId))){
        const vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const proof=require('../tests/fixtures/ability-followup-dom-20261203.cjs').capture(ctx.window.Pokeca,r,kind,e);
        const first=proof.trace[0];
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:first.before,option:first.option,followupProof:proof});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);continue;
      }
      const exactAbility=require('../tests/fixtures/ability-final-browser-capture-20261203.cjs').capture(r,kind,e);
      if(exactAbility){
        fixtures.push(exactAbility);
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
       const finalTwo=require('../tests/fixtures/final-two-energy-release-adapter-20261205.cjs').capture(r,kind,e);
       if(finalTwo){
         fixtures.push(finalTwo);
         patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
         continue;
       }
      const finalSix=require('../tests/fixtures/final-six-browser-capture-20261205.cjs').capture(r,kind,e);
      if(finalSix){
        fixtures.push(finalSix);
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      const iron=require('../tests/fixtures/iron-current-legal-browser-capture.cjs').capture(r,kind,e);
      if(iron){fixtures.push(iron);patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);continue;}
      if(kind==='ability'&&e.plan.mechanic==='SKYLINE'&&r.facts.basic){
        const assert=require('node:assert/strict'),vm=require('node:vm');
        const ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const E=ctx.window.Pokeca,t=W.prepare(r,e,kind);
        assert(!t.blocked&&t.port,'SKYLINE_PREPARE_FAILED');
        const p=t.port,trace=[],initial=p.getSnapshot();
        const rec=c=>E.getReferenceEffectRecord(c);
        const holder=initial.players[0].hand.find(c=>c.id===t.sourceId);
        assert(holder&&String(rec(holder).officialCardId)===String(r.officialCardId));
        const opt=W.effectOption(t,e);
        assert(opt&&(opt.ok??opt.enabled)&&opt.action.type==='bench_basic');
        const apply=(option)=>{
          const before=p.getSnapshot(),action=option.action;
          assert(p.canDispatch('you',action));
          assert(E.getLegalActions(before,'you').actions.some(a=>require('node:util').isDeepStrictEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(action)))));
          assert(p.dispatch('you',action).ok);
          const after=p.getSnapshot();
          assert(p.restoreSession(p.getResumeSnapshot()).ok);
          assert.equal(JSON.stringify(p.getSnapshot()),JSON.stringify(after));
          trace.push({actor:'you',action,option,before,after,ok:true});
          return after;
        };
        const after=apply(opt),own=after.players[0],enemy=after.players[1];
        assert(own.bench.some(c=>c.id===holder.id&&String(rec(c).officialCardId)===String(r.officialCardId)));
        assert(own.active.basic&&rec(own.active).facts.retreatCost>0&&initial.players[0].active.retreatCost>0);
        assert.equal(own.active.retreatCost,0);
        assert.equal(enemy.active.retreatCost,initial.players[1].active.retreatCost);
        assert.equal(own.bench.find(c=>c.id===holder.id).retreatCost,0);
        const retreat=E.getLegalActions(after,'you').actions.find(a=>a.type==='retreat'&&a.benchInstanceId===holder.id&&!(a.energyIds||[]).length);
        assert(retreat,'SKYLINE_NO_FREE_RETREAT');
        const retreatOption=p.getPokemonActions('you',own.active.id).find(o=>o.kind==='retreat'&&(o.ok??o.enabled));
        assert(retreatOption,'SKYLINE_NO_RETREAT_UI');
        const moved=apply({...retreatOption,action:retreat});
        assert.equal(moved.players[0].active.id,holder.id);
        const previous=moved.players[0].bench.find(c=>c.id===own.active.id);
        assert.deepEqual(JSON.parse(JSON.stringify(previous.energyCards)),JSON.parse(JSON.stringify(own.active.energyCards)));
        const residual={id:String(r.officialCardId),effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:{scenarios:['exact holder enters bench','free retreat without discarding energy','opponent unaffected','exact restore']}};
        fixtures.push({r,kind,e,sourceId:holder.id,game:initial,option:opt,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if(kind==='ability'&&e.plan.mechanic==='FAIRY_ZONE'&&String(r.officialCardId)==='49521'){
        const assert=require('node:assert/strict'),vm=require('node:vm'),clone=x=>JSON.parse(JSON.stringify(x));
        const ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const E=ctx.window.Pokeca;
        const S=vm.runInNewContext(fs.readFileSync('tests/fixtures/control-005-scenarios.js','utf8'),{console});
        const catalog=E.getReferenceEffectCatalog({includeExtensions:true}).records;
        const fixed=JSON.parse(fs.readFileSync('data/fixed-test-decks.json'));
        const eligible=c=>c.category==='pokemon'&&c.facts.basic&&!c.abilities.length&&c.attacks.every(a=>a.plan);
        const witness=catalog.filter(c=>eligible(c)&&c.facts.types.length===1&&c.facts.types[0]==='超')
          .flatMap(c=>c.attacks.map((a,index)=>({c,a,index}))).find(({a})=>a.plan.mechanic==='VANILLA_DAMAGE'&&Number(a.damage)>0&&Number(a.damage)<=30&&a.cost.length>0&&a.cost.length<=2);
        assert(witness,'NO_PSYCHIC_WITNESS');
        const {c,a,index}=witness,damage=Number(a.damage);
        const defender=dragon=>catalog.find(d=>eligible(d)&&d.facts.types.includes('竜')===dragon&&d.facts.hp>damage*2&&!(d.facts.weakness?.types||[]).includes('超')&&!(d.facts.resistance?.types||[]).includes('超')&&d.name!==c.name);
        const dragon=defender(true),normal=defender(false);
        assert(dragon&&normal);
        const manifest=require('../tests/fixtures/control-009-extension-manifest.cjs')(fixed,[r,c,dragon,normal],{catalog});
        const trace=[];
        for(const [target,enabled] of [[dragon,false],[dragon,true],[normal,true]]){
          const frame=S.create(E,manifest,{cardName:c.deckName,category:c.category,officialCardId:c.officialCardId,kind:'attack',index,plan:a.plan,cost:a.cost,locations:[{deck:0}],defenderOfficialCardId:target.officialCardId,fixtureRequirements:[{side:0,zone:enabled?'bench':'deck',printId:r.officialCardId}]});
          assert(!frame.blocked,JSON.stringify(frame));
          let g=frame.game;
          const q=E.createUIPort({getGame:()=>g,setGame:x=>g=x});
          assert(q.loadGame(g).ok);
          const before=clone(q.getSnapshot()),rec=x=>E.getReferenceEffectRecord(x),own=before.players[0],enemy=before.players[1];
          assert.equal(rec(enemy.active).officialCardId,target.officialCardId);
          const holders=[own.active,...own.bench].filter(x=>rec(x)?.abilities.some(y=>y.plan?.mechanic==='FAIRY_ZONE'));
          assert.equal(holders.length,enabled?1:0);
          if(enabled)assert.equal(rec(holders[0]).officialCardId,'49521');
          const opt=S.option(E,q,frame),action=opt.action;
          assert(opt.ok??opt.enabled);
          assert(q.canDispatch('you',action));
          assert(E.getLegalActions(before,'you').actions.some(x=>require('node:util').isDeepStrictEqual(clone(x),clone(action))));
          assert(q.dispatch('you',action).ok);
          const after=clone(q.getSnapshot());
          assert.equal(after.players[1].active.id,enemy.active.id);
          assert.equal(after.players[1].active.damage-enemy.active.damage,enabled&&target===dragon?damage*2:damage);
          assert.deepEqual(Array.from(S.identities(before)),Array.from(S.identities(after)));
          assert(q.restoreSession(q.getResumeSnapshot()).ok);
          assert.deepEqual(clone(q.getSnapshot()),after);
          trace.push({actor:'you',action,option:opt,before,after,ok:true});
        }
        const first=trace[0];
        const residual={id:'49521',effectId:e.effectId,mechanic:e.plan.mechanic,trace,proof:{scenarios:['dragon without holder: normal damage','dragon with exact holder: doubled damage','non-dragon with holder: normal damage']}};
        fixtures.push({r,kind,e,sourceId:first.before.players[0].active.id,game:first.before,option:first.option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      const t = W.prepare(r, e, kind);
      if (t.blocked || !t.port) {if(e.plan.requiredHandCount!==undefined)throw Error('HAND_COUNT_FIXTURE_PREPARE:'+JSON.stringify({blocked:t.blocked,hasPort:!!t.port}));continue;}
      const p = t.port;
      if(t.pairedProof){
        if(W.verifyCase(t,e).status!=="SUCCEEDED")continue;
        fixtures.push({r,kind,e,sourceId:t.sourceId,game:p.getSnapshot(),option:t.option,pairedProof:t.pairedProof});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      // A suppression ability is proved by rejecting the exact affected
      // action, not by manufacturing an enabled action for the holder.
      if (e.plan.mechanic === "PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION") {
        const verification = W.verifyCase(W.prepare(r, e, kind), e);
        if (verification.status !== "SUCCEEDED") continue;
        fixtures.push({r, kind, e, sourceId: t.sourceId, game: p.getSnapshot()});
        patterns.set(e.plan.mechanic, (patterns.get(e.plan.mechanic) || 0) + 1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_HAND_ENERGY_REACTION" && e.plan.heal) {
        if (W.verifyCase(W.prepare(r, e, kind), e).status !== "SUCCEEDED") continue;
        const start=p.getSnapshot(), own=start.players[0], receiver=own.active;
        const index=own.deck.findIndex(c=>c.kind==="energy"&&!c.isSpecial);
        if(index<0||receiver.id!==t.sourceId)continue;
        const [energy]=own.deck.splice(index,1);
        own.hand.push(energy);
        own.normalEnergyAttached=false;
        receiver.damage=Math.min(100,receiver.hp-10);
        if(!p.loadGame(start).ok)continue;
        const game=p.getSnapshot(), action={type:"attach_energy",cardIndex:own.hand.length-1,target:"active"};
        if(!p.canDispatch("you",action)||!p.dispatch("you",action).ok)continue;
        const after=p.getSnapshot().players[0].active;
        if(!after.energyCards.some(c=>c.id===energy.id)||after.damage!==Math.max(0,receiver.damage-e.plan.amount))continue;
        fixtures.push({r,kind,e,sourceId:t.sourceId,game,option:{ok:true,action}});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_CHECKUP_POISON_BOOST") {
        // A continuous poison modifier has no manually activated ability.
        // Prove the existing real-engine positive/negative cases, then capture
        // a legal end-turn fixture for the same printed holder and target.
        const verification = W.verifyCase(W.prepare(r, e, kind), e);
        if (verification.status !== "SUCCEEDED") continue;
        const start = p.getSnapshot(), own = start.players[0], other = start.players[1];
        if (own.active.id !== t.sourceId || !own.bench.length ||
            other.active.hp - other.active.damage <= (1 + e.plan.amount) * 10) continue;
        other.active.statusCondition = "POISONED";
        if (!p.loadGame(start).ok) continue;
        const game = p.getSnapshot(), action = {type:"end_turn"};
        if (!p.canDispatch("you", action) || !p.dispatch("you", action).ok) continue;
        const after = p.getSnapshot();
        const poison = after.history.slice(game.history.length).filter(h =>
          h.details?.mechanic === "POKEMON_CHECKUP_POISON" &&
          h.details?.targetInstanceId === other.active.id);
        if (poison.length !== 1 || poison[0].details.counterCount !== 1 + e.plan.amount ||
            after.players[1].active.id !== other.active.id ||
            after.players[1].active.damage - game.players[1].active.damage !== (1 + e.plan.amount) * 10) continue;
        fixtures.push({r, kind, e, sourceId:t.sourceId, game, option:{ok:true,action}});
        patterns.set(e.plan.mechanic, (patterns.get(e.plan.mechanic) || 0) + 1);
        continue;
      }
      if(e.plan.mechanic==="PASSIVE_ATTACK_PRIZE_REDUCTION"){
        let proof;
        const result=W.verifyCase(t,e,value=>{proof=value;});if(result.status!=="SUCCEEDED"||!proof){if(e.plan.requiredHandCount!==undefined)throw Error('HAND_COUNT_FIXTURE_VERIFY:'+JSON.stringify({result,hasProof:!!proof}));continue;}
        const loaded=p.loadGame(proof.game);if(!loaded.ok){if(e.plan.requiredHandCount!==undefined)throw Error('HAND_COUNT_FIXTURE_LOAD:'+JSON.stringify(loaded));continue;}
        const game=p.getSnapshot(),legalActions=W.getLegalActions(game,"ai").actions.filter(a=>a.type!=="draw");
        if(!legalActions.length){if(e.plan.requiredHandCount!==undefined)throw Error('HAND_COUNT_FIXTURE_NO_AI_ACTION');continue;}
        const choice=W.chooseBaseline({legalActions,observation:p.getView("ai")});
        if(choice.type!==proof.action.type||choice.attackIndex!==proof.action.attackIndex){if(e.plan.requiredHandCount!==undefined)throw Error('HAND_COUNT_FIXTURE_AI_CHOICE:'+JSON.stringify({choice,expected:proof.action}));continue;}
        const {targetId,prizeCount,event}=proof;
        fixtures.push({r,kind,e,sourceId:t.sourceId,game,option:{ok:true,action:choice},enemyTrigger:{targetId,prizeCount,event}});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      const enemyEnergyTrigger=e.plan.mechanic==="PASSIVE_HAND_ENERGY_REACTION"&&!e.plan.heal;
      const enemySwitchTrigger=e.plan.mechanic==="PASSIVE_OPPONENT_SWITCH_REACTION";
      if(enemyEnergyTrigger||enemySwitchTrigger){
        if(W.verifyCase(W.prepare(r,e,kind),e).status!=="SUCCEEDED")continue;
        const game=p.getSnapshot(),[own,other]=game.players,source=own.active;
        if(source.id!==t.sourceId||!other.active||!other.bench.length&&enemySwitchTrigger)continue;
        other.deck.push(...other.hand.splice(0),...other.active.energyCards.splice(0));
        other.active.energies=[];
        const index=other.deck.findIndex(card=>enemyEnergyTrigger?card.kind==="energy"&&!card.isSpecial:W.getReferenceEffectRecord(card)?.mainPlan?.mechanic==="SWITCH");
        if(index<0)continue;
        const [triggerCard]=other.deck.splice(index,1);
        other.hand.push(triggerCard);
        game.turnPlayer=other.id;game.referenceTurnOwner=other.id;
        other.normalEnergyAttached=false;
        if(!p.loadGame(game).ok)continue;
        const start=p.getSnapshot();
        const legalActions=W.getLegalActions(start,other.id).actions.filter(action=>action.type!=="draw");
        const action=legalActions.length?W.chooseBaseline({legalActions,observation:p.getView(other.id)}):null;
        if(!action||action.type!==(enemyEnergyTrigger?"attach_energy":"play_item")||
          !p.dispatch(other.id,action).ok)continue;
        const end=p.getSnapshot(),events=end.history.slice(start.history.length);
        const target=enemyEnergyTrigger?(action.target==="active"?other.active:other.bench[action.target]):e.plan.amount?other.active:end.players[1].active;
        const expected=events.find(event=>event.details?.targetInstanceId===target?.id&&
          (e.plan.amount?event.details.command==="PLACE_DAMAGE_COUNTERS"&&event.details.counterCount===e.plan.amount:
            event.details.command==="STATUS_CONDITION"&&event.details.status===(e.plan.status||"CONFUSED")));
        if(!expected)continue;
        fixtures.push({r,kind,e,sourceId:t.sourceId,game:start,option:{ok:true,action},enemyTrigger:{cardId:triggerCard.id,targetId:target.id,event:expected}});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_RULE_ABILITY_SUPPRESSION") {
        if (W.verifyCase(W.prepare(r, e, kind), e).status !== "SUCCEEDED") continue;
        const start=p.getSnapshot(),own=start.players[0],holder=own.active;
        if(holder.id!==t.sourceId||!own.bench.length)continue;
        const abilityTargets=start.players.map(side=>{
          const target=side.bench.find(card=>W.getReferenceEffectRecord(card)?.abilities.some(ability=>ability.plan?.mechanic==="PASSIVE_FULL_HP_SURVIVAL"));
          const ability=W.getReferenceEffectRecord(target)?.abilities.find(entry=>entry.plan?.mechanic==="PASSIVE_FULL_HP_SURVIVAL");
          return target&&{player:side.id,cardId:target.id,abilityId:ability.effectId};
        });
        if(abilityTargets.some(x=>!x))continue;
        const energy=own.deck.filter(c=>c.kind==="energy"&&!c.isSpecial).slice(0,holder.retreatCost);
        if(energy.length<holder.retreatCost)continue;
        own.deck=own.deck.filter(c=>!energy.includes(c));holder.energyCards.push(...energy);
        if(!p.loadGame(start).ok)continue;
        const game=p.getSnapshot(),option=p.getPokemonActions("you",t.sourceId).find(o=>o.kind==="retreat"&&o.enabled);
        const active=(port,target)=>port.getCardInfo(target.player,target.cardId)?.entries.find(entry=>entry.id===target.abilityId)?.active;
        if(!option||!abilityTargets.every(target=>active(p,target)===false)||!p.dispatch("you",option.action).ok)continue;
        if(!abilityTargets.every(target=>active(p,target)===true))continue;
        fixtures.push({r,kind,e,sourceId:t.sourceId,game,option,abilityTargets});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_ALTERNATE_EVOLUTION") {
        const verification = W.verifyCase(W.prepare(r, e, kind), e);
        if (verification.status !== "SUCCEEDED") continue;
        const game = p.getSnapshot(), holder = game.players[0].active;
        if (holder.id !== t.sourceId) continue;
        // The engine runtime has bundle-local dependencies. Resolve the
        // fixture's exact physical reference against the same compiled data.
        const matches = (card, ex) => {
          const record = W.getReferenceEffectRecord(card);
          return record?.facts.evolvesFrom === e.plan.baseName &&
            Boolean(record.facts.rulePokemon && record.name.endsWith("ex")) === ex;
        };
        const allowed = game.players[0].hand.find(card => matches(card, true));
        const denied = game.players[0].hand.find(card => matches(card, false));
        if (!allowed || !denied) continue;
        const option = p.getHandOptions("you", allowed.id).find(o => o.ok &&
          o.action.type === "evolve" && o.action.targetInstanceId === holder.id);
        if (!option || !p.dispatch("you", option.action).ok) continue;
        if (!p.getSnapshot().players[0].active.evolutionCards.some(c => c.id === allowed.id)) continue;
        fixtures.push({r, kind, e, sourceId:t.sourceId, game, option, deniedEvolutionId:denied.id});
        patterns.set(e.plan.mechanic, (patterns.get(e.plan.mechanic) || 0) + 1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_EARLY_EVOLUTION") {
        const verification = W.verifyCase(W.prepare(r, e, kind), e);
        if (verification.status !== "SUCCEEDED") continue;
        const game = p.getSnapshot();
        const holder = game.players[0].active;
        const option = game.players[0].hand.flatMap(card => p.getHandOptions("you", card.id))
          .find(o => o.ok && o.action.type === "evolve" && o.action.targetInstanceId === holder.id);
        if (!option || holder.id !== t.sourceId) continue;
        if (!p.dispatch("you", option.action).ok) continue;
        fixtures.push({r, kind, e, sourceId:t.sourceId, game, option});
        patterns.set(e.plan.mechanic, (patterns.get(e.plan.mechanic) || 0) + 1);
        continue;
      }
      if (e.plan.mechanic === "PASSIVE_ATTACK_PRIZE_BONUS") {
        const state = p.getSnapshot(), defender = state.players[1].active;
        if (state.players[0].active.id !== t.sourceId || defender.hp < 10) continue;
        defender.damage = defender.hp - 10;
        if (!p.loadGame(state).ok) continue;
      }
      const option = W.effectOption(t, e);
      if (!(option && (option.ok ?? option.enabled))) continue;
      if (kind === "ability" && !t.trigger && option.action.type !== "use_ability" && !(["PASSIVE_CHECKUP_COUNTERS","PASSIVE_CHECKUP_SLEEP_HEAL","PASSIVE_CHECKUP_BURN_BOOST"].includes(e.plan.mechanic) && option.action.type === "end_turn")) continue;
      if (t.trigger || ["ATTACK_NAMED_STADIUM_SPREAD","TRAINER_DRAW_RETURN_SELF","PASSIVE_CHECKUP_COUNTERS","PASSIVE_CHECKUP_SLEEP_HEAL","PASSIVE_CHECKUP_BURN_BOOST","ATTACK_DISCARD_BENCH_ENERGY_BONUS", "COIN_SEARCH_POKEMON","TRAINER_TOP_TYPED_SEARCH","TRAINER_TOP_POKEMON_TRAINER","ATTACK_DISCARD_TOOL_BEFORE_DAMAGE","ATTACK_BASIC_DAMAGE_PROTECTION","TRAINER_DISCARD_SPECIAL_ENERGY","TOOL_LOW_HP_RETREAT_DISCOUNT","ABILITY_SWITCH_OWN","ABILITY_SEARCH_TYPED_EVOLUTION","TRAINER_SEARCH_TERA","TRAINER_TYPED_DAMAGE_BOOST","MASS_ZONE_TRANSFER","MASS_HEAL_OWN","MASS_PRIZE_DRAW","MASS_PLACE_COUNTERS","MASS_CONTEXT_BONUS","MASS_ENERGY_ROUTE","PASSIVE_TYPED_ATTACK_IMMUNITY","PASSIVE_NAMED_PRIZE_DISCOUNT","TRAINER_SWITCH_OR_EX_V_BOOST","TOOL_EX_ATTACK_BOOST","TOOL_PRIZE_COST_DISCOUNT","TOOL_STATUS_ATTACK_BOOST","MASS_EFFECT_SEQUENCE","MASS_COIN_OUTCOME","MASS_BOARD_BONUS","MASS_HAND_FLOW","MASS_HEAL_SCOPE","MASS_ENERGY_COUNT_DISCARD"].includes(e.plan.mechanic)) {
        const verification = W.verifyCase(W.prepare(r, e, kind), e);
        if (verification.status !== "SUCCEEDED") continue;
      }
      const game = p.getSnapshot();
      if (!p.dispatch("you", option.action).ok) continue;
      if (e.plan.mechanic === "PASSIVE_ATTACK_PRIZE_BONUS") {
        const end = p.getSnapshot(), target = game.players[1].active;
        const changes = end.history.slice(game.history.length);
        if (!changes.some(h => h.type === "knockout" && h.details?.cardId === target.id) ||
            !changes.some(h => h.details?.mechanic === "ATTACK_EXTRA_PRIZE" &&
              h.details.sourceOfficialCardId === r.officialCardId &&
              h.details.targetInstanceId === target.id && h.details.extraPrizes === e.plan.amount) ||
            end.pendingPrizeSelection?.playerId !== "you" ||
            end.pendingPrizeSelection.count !== target.prizeCount + e.plan.amount) continue;
      }
      const result = p.getSnapshot();
      const observedDamageEvents = result.history.slice(game.history.length).filter(event =>
        (event.details?.command === "DAMAGE" && event.details.targetInstanceId) ||
        (event.details?.command === "COIN_FLIP" && typeof event.details.heads === "boolean"));
      const printedDamageEvents = ["VANILLA_DAMAGE", "ATTACK_UNDAMAGED_BONUS", "ATTACK_ATTACHED_TOOL_COUNT", "BENCH_COUNT_DAMAGE", "FULL_BENCH_REQUIRED_DAMAGE", "SELF_COUNTER_DAMAGE", "COIN_BONUS_DAMAGE",
          "ACTIVE_AND_BENCH_DAMAGE", "ATTACK_SPLASH_DAMAGE", "ATTACK_DISCARD_OPPONENT_DECK_TOP",
          "ATTACK_DISCARD_HAND_DRAW", "ATTACK_IGNORE_DAMAGE_RULES", "ATTACK_DISCARD_BENCH_ENERGY_BONUS",
          "PASSIVE_ROCKET_TEAM_ATTACK_GATE", "PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION",
          "CONDITIONAL_ATTACK_BONUS", "SCALED_ATTACK_DAMAGE", "ANY_DAMAGE", "FIXED_COIN_HITS","MASS_CONTEXT_BONUS","MASS_BOARD_BONUS","MASS_ENERGY_COUNT_DISCARD"].includes(e.plan.mechanic) || observedDamageEvents.length
        ? observedDamageEvents
        : undefined;
      const sharedAttackEvents = ["ATTACK_DISCARD_FIELD_BASIC","ATTACK_OPTIONAL_DRAW_TO_LIMIT","ATTACK_DISCARD_DEFENDER_ENERGY",
        "ATTACK_HEAL_OWN_TARGET","ATTACK_SPLASH_OWN_BENCH","ATTACK_DISABLE_SELECTED_MOVE","CONTEXT_ATTACK_BONUS","ATTACK_PRIZE_BONUS_RECOIL",
        "ATTACK_BLIND_HAND_CHOICE","ATTACK_SPREAD_DAMAGE","PHANTOM","TRAINER_SWITCH_BOTH",
        "SUPPORTER_SWITCH_THEN_DRAW_TO_LIMIT","SUPPORTER_SEARCH_BY_STAGE","ATTACK_ACCELERATE_BASIC_ENERGY","SEARCH_REVEAL_TO_HAND_ATTACK","SEARCH_BASIC_TO_BENCH_ATTACK"].includes(e.plan.mechanic)
        ? p.getSnapshot().history.slice(game.history.length).filter(event=>event.type==="attack"||event.details?.command&&!event.details.reference)
        : undefined;
      let trainerEffectEvents;
      if (e.plan.mechanic === 'RECYCLE_BASIC_ENERGY') {
        const selected = option.action.selections.cards;
        if (!selected.length || !selected.every(id => game.players[0].discard.some(card => card.id===id && card.kind==='energy' && !card.isSpecial) && result.players[0].deck.some(card => card.id===id))) continue;
        trainerEffectEvents = result.history.slice(game.history.length).filter(event => event.details?.command==='SHUFFLE_DECK' && !event.details.reference);
        if (trainerEffectEvents.length!==1) continue;
      }
      if (e.plan.mechanic === 'HEAL_AND_CLEAR_STATUS' && !e.plan.oneStatus) {
        const before = game.players[0].active, after = result.players[0].active;
        if (!before.statusCondition || !before.damage || after.id!==before.id || after.statusCondition ||
            after.damage!==Math.max(0,before.damage-e.plan.amount)) continue;
        trainerEffectEvents = result.history.slice(game.history.length).filter(event =>
          ['HEAL','STATUS_CONDITION'].includes(event.details?.command) && event.details.targetInstanceId===before.id && !event.details.reference);
        if (trainerEffectEvents.length!==2) continue;
      }
      fixtures.push({ r, kind, e, sourceId: t.sourceId, game, option, printedDamageEvents, sharedAttackEvents, trainerEffectEvents, trigger: t.trigger });
      patterns.set(e.plan.mechanic, (patterns.get(e.plan.mechanic) || 0) + 1);
    } catch (error) {
      if (previous) console.error(error);
    } finally {
      if (previous && fixtures.length === count) {
        missing.push(r.officialCardId + ":" + kind + ":" + (e.effectIndex ?? 0));
      }
    }
  }
}
if (previous && missing.length)
  throw Error("MISSING_RELEASE_BROWSER_FIXTURE " + missing.join(", "));
if (!previous && fixtures.length < (requested.size ? requested.size * perPattern : 5))
  throw Error("INSUFFICIENT_INTAKE_VERIFICATION_CASES");
B.atomic(prefix + "/browser-fixtures.json", fixtures);
// The local exact-release candidate needs the imported-deck match in addition
// to all changed slots. Public verification remains receipt-only and unchanged.
const localCandidate = process.env.POKECA_INTAKE_LOCAL_CANDIDATE === "1";
if (!previous || (localCandidate && fixtures.length)) {
  const fixed = JSON.parse(fs.readFileSync("data/fixed-test-decks.json"));
  const uniquePrints = [...new Map(fixtures.map(f => [String(f.r.officialCardId), f.r])).values()];
  let selectedPrints = previous ? [...new Map(uniquePrints.map(r=>[r.name,r])).values()].slice(0,8) : fixtures.slice(0,8).map(f=>f.r);
  const makeManifest = require("../tests/fixtures/control-009-extension-manifest.cjs");
  const catalog = JSON.parse(fs.readFileSync("data/reference-effects/catalog.json")).records.concat(records);
  let manifest;
if(previous){
  const accepted=[];
  for(const row of selectedPrints){
    try {
      makeManifest(fixed,[...accepted,row],{catalog});
      accepted.push(row);
    } catch(error) {
      if(!/MATCH_DECK_DONOR_UNAVAILABLE:|MATCH_EVOLUTION_PARENT_MISSING:/.test(String(error.message)))throw error;
      console.log('FULL_MATCH_DECK_CAPACITY_SKIP',row.officialCardId,error.message);
    }
  }
  if(!accepted.length)throw Error('NO_LEGAL_IMPORTED_MATCH_DECK');
  selectedPrints=accepted;
  manifest=makeManifest(fixed,selectedPrints,{catalog});
  console.log('FULL_MATCH_DECK_EXACT_PRINTS',selectedPrints.map(r=>r.officialCardId));
}else manifest=makeManifest(fixed,selectedPrints);
  if (previous) {
    const assert = require("node:assert/strict");
    assert(selectedPrints.length > 0);
    for (const deck of manifest.decks) {
      assert.equal(deck.cards.reduce((n, c) => n + c.count, 0), 60);
      for (const row of selectedPrints) assert(deck.cards.some(c =>
        String(c.referenceOfficialCardId) === String(row.officialCardId) && c.count>=1));
      const counts=new Map();
      for(const c of deck.cards)counts.set(c.name,(counts.get(c.name)||0)+c.count);
      for(const [name,n] of counts)assert(/^基本.エネルギー$/.test(name)||n<=4,"SAME_NAME_LIMIT:"+name);
    }
  }
  B.atomic(prefix + "/example-decks.json", manifest);
}
console.log(
  JSON.stringify({
    fixtures: fixtures.map((f) => [
      f.r.officialCardId,
      f.kind,
      f.e.plan.mechanic,
    ]),
  }),
);
