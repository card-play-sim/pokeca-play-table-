"use strict";
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  B = require("../scripts/lib/shared-effect-batch.cjs");
const c = { window: {}, console, performance, Math, setTimeout };
vm.runInNewContext(fs.readFileSync("ui/engine.bundle.js", "utf8"), c);
const E = c.window.Pokeca,
  W = require("../scripts/lib/shared-effect-engine-worker.cjs"),
  S = vm.runInNewContext(
    fs.readFileSync("tests/fixtures/control-005-scenarios.js", "utf8"),
    { console },
  );
const catalog = E.getReferenceEffectCatalog({ includeExtensions: true }),
  wanted = new Set([
    "RECOIL_DAMAGE",
    "HEAL_SELF_ATTACK",
    "FIXED_COIN_HITS",
    "RECOVER_TYPED_DISCARD",
  ]),
  results = [],
  blocked = [];
for (const r of catalog.records) {
  const effects =
    r.category === "pokemon"
      ? r.attacks.map((e, i) => ({
          e: { ...e, effectIndex: i },
          kind: "attack",
        }))
      : [
          {
            e: { name: r.name, text: r.text, plan: r.mainPlan },
            kind: r.category,
          },
        ];
  for (const { e, kind } of effects) {
    if (!wanted.has(e.plan?.mechanic)) continue;
    const t = W.prepare(r, e, kind);
    if (t.blocked) {
      blocked.push({ id: r.officialCardId, reason: t.blocked });
      continue;
    }
    const p = t.port,
      option =
        kind === "attack"
          ? p
              .getPokemonActions("you", t.sourceId)
              .find(
                (o) =>
                  o.kind === kind && o.action.attackIndex === e.effectIndex,
              )
          : p.getHandOptions("you", t.sourceId).find((o) => o.ok);
    if (!(option && (option.ok ?? option.enabled))) {
      blocked.push({ id: r.officialCardId, reason: "NO_LEGAL_FIXTURE" });
      continue;
    }
    const before = p.getSnapshot(),
      serialized = JSON.stringify(before),
      ai = E.getLegalActions(before, "you").actions;
    assert(ai.every(a=>a&&typeof a.type==='string'),'AI_LEGAL_ACTION_MALFORMED');
    assert(
      ai.some(
        (a) =>
          JSON.stringify(B.canonical(a)) ===
          JSON.stringify(B.canonical(option.action)),
      ),
    );
    const bad =
      kind === "attack"
        ? { ...option.action, attackIndex: 999 }
        : {
            ...option.action,
            selections: { cards: [before.players[1].active.id] },
          };
    assert.equal(p.dispatch("you", bad).ok, false);
    assert.equal(JSON.stringify(p.getSnapshot()), serialized);
    assert.equal(p.dispatch("ai", option.action).ok, false);
    assert.equal(JSON.stringify(p.getSnapshot()), serialized);
    if (kind === "attack" || r.category === "supporter") {
      const forbidden = JSON.parse(serialized);
      forbidden.turnNumber = 1;
      assert(p.loadGame(forbidden).ok);
      const snapshot = JSON.stringify(p.getSnapshot());
      assert.equal(p.dispatch("you", option.action).ok, false);
      assert.equal(JSON.stringify(p.getSnapshot()), snapshot);
      assert(p.loadGame(before).ok);
    }
    if (e.plan.mechanic === "RECOVER_TYPED_DISCARD") {
      const duplicate = {
        ...option.action,
        selections: {
          cards: [
            option.action.selections.cards[0],
            option.action.selections.cards[0],
          ],
        },
      };
      assert.equal(p.dispatch("you", duplicate).ok, false);
      assert.equal(JSON.stringify(p.getSnapshot()), serialized);
    }
    assert(p.dispatch("you", option.action).ok);
    const after = p.getSnapshot();
    assert.deepEqual(S.identities(after), S.identities(before));
    const own = after.players[0].active;
    if (e.plan.mechanic === "RECOIL_DAMAGE" && own?.id === t.sourceId) {
      const prior = before.players[0].active.damage || 0;
      const recoil = e.plan.perCounter === undefined ? e.plan.amount : prior / 10 * e.plan.perCounter;
      assert(Number.isFinite(recoil) && recoil >= 0);
      assert.equal(own.damage, prior + recoil);
    }
    if (e.plan.mechanic === "HEAL_SELF_ATTACK")
      assert.equal(
        own.damage,
        Math.max(0, before.players[0].active.damage - e.plan.amount),
      );
    if (e.plan.mechanic === "FIXED_COIN_HITS") {
      const flips = after.history
        .slice(before.history.length)
        .filter(
          (x) =>
            x.details?.command === "COIN_FLIP" &&
            typeof x.details.heads === "boolean",
        );
      assert.equal(flips.length, e.plan.flips);
      let state = before.referenceRngState;
      for (const flip of flips) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        assert.equal(flip.details.heads, state / 4294967296 < 0.5);
      }
      const defender = before.players[1].active,
        dr = E.getReferenceEffectRecord(defender),
        sr = E.getReferenceEffectRecord(before.players[0].active);
      const printedBase = e.damage.endsWith("+") ? Number.parseInt(e.damage, 10) : 0;
      let expected = printedBase + flips.filter((f) => f.details.heads).length * e.plan.unit;
      if (dr.facts.weakness?.types.some((t) => sr.facts.types.includes(t)))
        expected *= 2;
      if (dr.facts.resistance?.types.some((t) => sr.facts.types.includes(t)))
        expected = Math.max(0, expected + Number(dr.facts.resistance.value));
      const damage = after.history
        .slice(before.history.length)
        .find(
          (x) =>
            x.details?.command === "DAMAGE" &&
            x.details.targetInstanceId === defender.id &&
            Number.isFinite(x.details.amount),
        );
      assert.equal(damage.details.amount, expected);
    }
    if (e.plan.mechanic === "RECOVER_TYPED_DISCARD")
      for (const id of option.action.selections.cards) {
        assert(after.players[0].hand.some((c) => c.id === id));
        assert(!after.players[0].discard.some((c) => c.id === id));
      }
    const save = p.getResumeSnapshot();
    assert(p.restoreSession(save).ok);
    assert.equal(JSON.stringify(p.getSnapshot()), JSON.stringify(after));
    results.push({
      id: r.officialCardId,
      mechanic: e.plan.mechanic,
      kind,
      status: "PASS",
    });
  }
}
for (const m of wanted)
  assert(
    results.filter((r) => r.mechanic === m).length >= 2,
    m + " requires multiple official prints",
  );
const { compile } = require("../engine/reference-effect-plans.cjs");
for (const r of catalog.records.filter(
  (r) => r.mainPlan?.mechanic === "RECOVER_TYPED_DISCARD",
))
  assert.equal(
    compile({ records: [{ ...r, text: r.text + "さらに山札を引く。" }] })
      .records[0].mainPlan,
    null,
  );
fs.mkdirSync("test-results", { recursive: true });
fs.writeFileSync(
  "test-results/control-014-shared-effects.json",
  JSON.stringify(
    {
      status: "PASS",
      results,
      blocked,
      scope: "OFFICIAL_MULTI_PRINT_SHARED_EFFECTS",
      physicalAndroidVerified: false,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "CONTROL_014_SHARED_EFFECTS PASS",
  results.length,
  "blocked fixtures",
  blocked.length,
);

// Keep generic official ability compiler guards in the required shared-effects CI job.
require('./test-generic-official-ability-draw.cjs');

// Exact switch-triggered acceleration grammar; reject missing timing and trailing effects.
{
 const text='自分の番に、このポケモンがベンチからバトル場に出たとき、1回使える。自分の山札から「基本[草]エネルギー」を3枚まで選び、このポケモンにつける。そして山札を切る。';
 const row={officialCardId:'99999999',category:'pokemon',name:'fixture',attacks:[],abilities:[{name:'fixture',text}]};
 const plan=compile({records:[row]}).records[0].abilities[0].plan;
 assert.equal(plan.origin,'activeEntry');assert.equal(plan.type,'草');assert.equal(plan.limit,3);assert.equal(plan.target,'self');
 assert.equal(compile({records:[{...row,abilities:[{name:'fixture',text:text+'さらに山札を引く。'}]}]}).records[0].abilities[0].plan,null);
 assert.equal(compile({records:[{...row,attacks:[{text,damage:'0',cost:[]}],abilities:[]}]}).records[0].attacks[0].plan,null);
}

// A production match uses a fresh cryptographic draw per resolved coin.
// Preview and canonical resume must leave the entropy provider untouched.
{
  const source=catalog.records.find(r=>r.officialCardId==='49661');
  if(source){
    const attackIndex=source.attacks.findIndex(a=>a.plan?.mechanic==='COIN_PARALYZE_ATTACK');
    const attack={...source.attacks[attackIndex],effectIndex:attackIndex};
    const fixture=W.prepare(source,attack,'attack');
    assert(!fixture.blocked,fixture.blocked);
    let rolls=0;
    c.crypto={getRandomValues(output){assert.equal(output.length,1);output[0]=rolls++;return output;}};
    for(const actor of ['you','ai']){
      let game=fixture.port.getSnapshot();
      if(actor==='ai'){
        const [owner,other]=game.players;
        owner.id='ai';other.id='you';game.players=[other,owner];game.turnPlayer='ai';
      }
      const live=E.createUIPort({getGame:()=>game,setGame:next=>{game=next;}});
      assert(live.loadGame(game).ok);
      E.markLiveCoinGame(game);
      const action={type:'attack_turn',attackIndex};
      const before=rolls;
      assert(live.canDispatch(actor,action));
      assert.equal(rolls,before);
      const result=live.dispatch(actor,action);
      assert(result.ok,JSON.stringify(result));
      const flips=live.getSnapshot().history.filter(h=>h.player===actor&&h.details?.command==='COIN_FLIP'&&typeof h.details.heads==='boolean');
      assert.equal(flips.length,1);
      assert.equal(flips[0].details.heads,actor==='you');
      assert.equal(rolls,before+1);
      const saved=live.getResumeSnapshot();
      assert(live.restoreSession(saved).ok);
      E.markLiveCoinGame(game);
      assert.equal(rolls,before+1);
      assert.equal(JSON.stringify(live.getSnapshot()),JSON.stringify(saved.game));
      assert.equal(JSON.stringify(live.getResearchLog()),JSON.stringify(saved.research));
    }
    delete c.crypto;
    console.log('LIVE_COIN_SECURE_DRAW_PREVIEW_AND_RESTORE_PASS');
  }
}
