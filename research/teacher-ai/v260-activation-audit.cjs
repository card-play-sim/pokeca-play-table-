'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const {brotliDecompressSync} = require('node:zlib');
const {loadStrategyEngine} = require('./v260-strategy-engine.cjs');
const {chooseIntegratedPreparation} = require('./v260-strategy-integration.cjs');

const base = 'reports/v260-human-strategy-20261213';
const archive = process.argv[2] || join(base, 'strategy-match-archive');
const output = process.argv[3] || 'test-results/v260-activation-audit';
const {runtime, publicExchange} = loadStrategyEngine();
const id = card => card?.id ?? card?.cardId;
const key = JSON.stringify;
const opportunities = [];
const placements = {};
const stadiumMenus = {};
const losses = [];
const runs = {};
const totals = {matches: 0, rows: 0, decisions: 0, pending: 0, oldGateEligible: 0, oldGateMissed: 0, selected: 0};
const identify = (row, side) => side.hand.find(c => id(c) === row.action.cardId)
  ?? [side.active, ...side.bench].find(c => id(c) === row.action.sourceInstanceId)
  ?? (row.action.type === 'attack_turn' ? side.active : null);
const board = (state, side) => [side.active, ...side.bench].filter(Boolean).map(c => ({
  name: c.name, hp: c.hp, damage: c.damage, energy: runtime.energyUnits(c),
}));

for (const [phase, count] of [['before', 10], ['guard', 10], ['final', 12]]) {
  for (let i = 0; i < count; i++) {
    const match = JSON.parse(brotliDecompressSync(fs.readFileSync(join(archive, phase, `${i}.json.br`))));
    assert.equal(match.spec.index, i);
    totals.matches++;
    const run = {rows: match.rows.length, opportunities: 0, selected: 0, missedByLabel: 0};
    runs[`${phase}/${i}`] = run;
    const losingActions = [];
    for (const row of match.rows) {
      totals.rows++;
      const g = row.observation;
      const own = g.players.find(p => p.id === row.actor);
      const rival = g.players.find(p => p.id !== row.actor);
      const source = identify(row, own);
      const plan = runtime.record(source)?.mainPlan;
      const activeMode = runtime.record(g.stadium)?.mainPlan;
      if (row.action.type === 'play_stadium') {
        const k = `${source?.name}|${plan?.mechanic}`;
        placements[k] = (placements[k] ?? 0) + 1;
      }
      if (row.legalActions.some(a => a.type === 'use_stadium')) {
        const k = `${g.stadium?.name}|${activeMode?.mode}`;
        stadiumMenus[k] = (stadiumMenus[k] ?? 0) + 1;
      }

      const incumbent = row.legalActions.find(a => key(a) === key(row.incumbent ?? row.action));
      assert(incumbent);
      if (g.pendingReferenceChoice || g.pendingPrizeSelection || g.turnPlayer !== row.actor) totals.pending++;
      else {
        totals.decisions++;
        if ((row.receipt?.reason ?? row.reason) === 'public_strategy') totals.oldGateEligible++;
        // Replay the old rule functions against the exact archived public menu.
        // Use their original thresholds and vary only the receipt label.
        const proposal = chooseIntegratedPreparation({observation: g, legalActions: row.legalActions},
          incumbent, runtime, {expired: () => false, reason: 'public_strategy', exchange: publicExchange});
        if (proposal.action !== incumbent) {
          const selected = key(row.action) === key(proposal.action);
          const oldLabel = row.receipt?.reason ?? row.reason;
          const blocked = !selected && oldLabel !== 'public_strategy';
          const after = row.after?.find(p => p.id === row.actor);
          opportunities.push({
            phase, match: i, step: row.step, turn: row.turn, actor: row.actor, candidate: row.candidate,
            rule: proposal.reason, selected, oldLabel, blocked,
            resolution: selected ? 'committed' : blocked ? 'receipt_label'
              : !row.candidate ? 'control_policy' : 'not_selected_with_live_budget',
            proposed: proposal.action, actual: row.action,
            deckDelta: after ? after.deckCount - own.deckCount : null,
            prizeDelta: after ? own.prizes - after.prizes : null,
          });
          run.opportunities++;
          if (selected) { totals.selected++; run.selected++; }
          if (blocked) { totals.oldGateMissed++; run.missedByLabel++; }
        }
      }

      if (phase === 'final' && match.outcome === 'loss' && row.candidate) {
        const actual = row.after?.find(p => p.id === row.actor);
        const direct = row.legalActions.filter(a => a.type === 'attack_turn');
        const proofs = !g.pendingReferenceChoice && !g.pendingPrizeSelection && g.turnPlayer === row.actor
          ? direct.map(a => ({action: a, proof: runtime.previewAITerminal(g, row.actor, a)})) : [];
        const prior = losingActions.at(-1);
        losingActions.push({
          step: row.step, turn: row.turn, action: row.action, source: source?.name, choice: g.pendingReferenceChoice?.kind,
          receipt: row.reason, deck: own.deckCount, deckAfter: actual?.deckCount,
          lastEvents: g.history.slice(-3).map(({type, details}) => ({type, details})),
          deckSpent: Math.max(0, own.deckCount - (actual?.deckCount ?? own.deckCount)),
          prizes: own.prizes, opponentPrizes: rival.prizes, prizesAfter: actual?.prizes,
          own: board(g, own), rival: board(g, rival), direct: proofs,
          hadLegalAttack: Boolean(direct.length), benchOptions: row.legalActions.filter(a => a.type === 'bench_basic').length,
          turnsSinceLastAttack: prior && row.action.type !== 'attack_turn' ? prior.turnsSinceLastAttack + Number(prior.turn !== row.turn) : 0,
        });
      }
    }
    if (losingActions.length) {
      const side = match.finalBoard.find(p => p.id === match.spec.candidateSeat);
      const last = match.rows.at(-1);
      losses.push({
        index: i, winner: match.winner, remainingPrizes: side.prizes,
        deck: side.deckCount, lostOnTurn: last.turn, finalAction: last.action,
        cause: side.deckCount === 0 && side.active ? 'deck_out' : 'opponent_prize_completion',
        actions: losingActions,
      });
    }
  }
}
assert.equal(totals.matches, 32);
fs.mkdirSync(output, {recursive: true});
const report = {totals, runs, placements, stadiumMenus, opportunities};
fs.writeFileSync(join(output, 'opportunities.json'), JSON.stringify(report, null, 2) + '\n');
fs.writeFileSync(join(output, 'losses.json'), JSON.stringify(losses) + '\n');
console.log(JSON.stringify({totals, placements, stadiumMenus,
  opportunities: opportunities.map(({phase, match, rule, selected, blocked, step, oldLabel}) => ({phase, match, step, rule, selected, blocked, oldLabel})),
  losses: losses.map(({index, cause, actions}) => ({index, cause, actions: actions.length}))}));
