'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { window: {}, performance, console, setTimeout, process };
vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js', 'utf8').replace('window.Pokeca={',
  "window.runtime=req('pokeca_reference_effect_runtime');window.strategy=req('pokeca_ai_strategy');window.Pokeca={"), ctx);
const engine = ctx.window.Pokeca;
const records = engine.getReferenceEffectCatalog({ includeExtensions: true }).records;
const byName = name => {
  const r = records.find(x => x.deckName === name && x.attacks?.every(a => a.plan) && x.abilities?.every(a => a.plan));
  assert(r, 'record missing ' + name);
  return r;
};
const entry = (r, count) => ({ name: r.deckName, category: r.category, count, referenceOfficialCardId: r.officialCardId });
const energyId = type => records.find(x => x.category === 'energy' && x.deckName === '基本' + type + 'エネルギー');
const aiDeck = { id: 'ai', name: 'mega', cards: [
  entry(byName('メガレックウザex'), 1), entry(byName('スボミー'), 2), entry(byName('メガガルーラex'), 2), entry(byName('ラティアスex'), 2),
  entry(byName('ヒビキのホウオウex'), 2), entry(byName('キチキギスex'), 1),
  entry(energyId('炎'), 9), entry(byName('いいきずぐすり'), 1), entry(energyId('雷'), 10), entry(energyId('超'), 8),
  entry(byName('なかよしポフィン'), 4), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('エネルギーつけかえ'), 4), entry(byName('ふしぎなアメ'), 4),
]};
const oppDeck = { id: 'opp', name: 'opp', cards: [
  entry(byName('ピカチュウex'), 4), entry(energyId('雷'), 14), entry(energyId('炎'), 6), entry(byName('ハイパーボール'), 4),
  entry(byName('ボスの指令'), 2), entry(byName('リーリエの決心'), 4),
  entry(byName('なかよしポフィン'), 4), entry(byName('ドラメシヤ'), 4), entry(byName('ドロンチ'), 4), entry(byName('ドラパルトex'), 3),
  entry(energyId('超'), 7), entry(byName('ふしぎなアメ'), 4),
]};
const oid = c => c.validationReference?.officialCardId;
const take = (side, deckName) => {
  const r = byName(deckName);
  const i = side.deck.findIndex(c => String(oid(c)) === String(r.officialCardId));
  assert(i >= 0, 'not in deck ' + deckName);
  return side.deck.splice(i, 1)[0];
};
const takeEnergy = (side, type) => {
  const i = side.deck.findIndex(c => c.kind === 'energy' && c.energyType === type && !c.isSpecial);
  assert(i >= 0, 'energy not in deck ' + type);
  return side.deck.splice(i, 1)[0];
};
const asField = (c, energyCards = []) => ({ ...c, damage: 0, energyCards, energies: [], enteredTurn: 0 });

function buildGame(setup, { turnNumber = 8, prizes = null } = {}) {
  let n = 4242;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  own.deck.push(...own.hand, own.active, ...own.bench, ...own.prizeCards); own.prizeCards=own.deck.splice(-6);
  own.hand = []; own.bench = [];
  setup(own, takeEnergy);
  opp.active = asField(take(opp, 'ピカチュウex'));
  opp.bench = [asField(take(opp, 'ドラメシヤ'))];
  if (prizes) {
    for (const [side, target] of [[own, prizes[0]], [opp, prizes[1]]]) {
      while (side.prizeCards.length > target) side.discard.push(side.prizeCards.pop());
      side.prizes = side.prizeCards.length;
    }
  }
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return game;
}

const standardPolicy=input=>engine.chooseTacticalCandidate(input);
// Match mybocyhh-t9bmpsyyj4, T14: low-HP lock attacker in front
// and a damaged two-Prize reserve are a simultaneous three-Prize loss.
// This is a constructed real-print regression, not the unavailable
// original private board. No card-specific code is used by the policy.
(async()=>{
const game=buildGame((o,e)=>{
 o.active=asField(take(o,'ヒビキのホウオウex'),[e(o,'炎'),e(o,'炎')]);
 const weak=asField(take(o,'キチキギスex'));weak.damage=weak.hp-50;
 o.bench=[asField(take(o,'スボミー')),weak];
 o.hand=[e(o,'超')];
},{turnNumber:14,prizes:[5,3]});
const rival=game.players.find(p=>p.id!=='ai');
rival.active=asField(take(rival,'ドラパルトex'),[takeEnergy(rival,'炎'),takeEnergy(rival,'超')]);
const input=engine.getAIPolicyOptions(game,'ai');
const own=input.observation.players.find(p=>p.id==='ai'),rt=ctx.window.runtime,st=ctx.window.strategy;
const target=a=>own.bench.find(c=>c.id===a.benchInstanceId)?.name;
const before=JSON.stringify(game),pass=input.legalActions.find(a=>a.type==='end_turn');
const bad=input.legalActions.find(a=>a.type==='retreat'&&target(a)==='スボミー');
assert(pass&&bad);
const forecast=(g,a)=>{const h=rt.previewAITerminal(g,'ai',a,{includeReply:true});assert(h?.reply);return rt.previewAIReplyThreat(h.reply,'you');};
const next=rt.previewAITransition(input.observation,'ai',bad,{tactical:true});
const endings=[...rt.previewAIOptions(next,'ai',{preparations:0,attacks:8,publicEnergyMove:true}).moves,{type:'end_turn'}];
assert(endings.some(a=>a.type==='attack_turn'));
for(const a of endings)assert.equal(forecast(next,a),'win','both the attack and pass lose three Prizes');
assert.equal(forecast(input.observation,pass),'no_direct_win_found');
assert.equal(st.choosePublicNextTurnSafety(input,bad,rt,()=>false),pass);
assert.equal(st.choosePublicNextTurnSafety(input,bad,rt,()=>true),bad,'timeout does not manufacture proof');
assert.equal(await standardPolicy(input),pass);
let receipt;
assert.equal(engine.chooseTeacherProCandidate(input,{expired:()=>false,onProgress:(a,r)=>receipt=r}),pass);
assert.equal(receipt.reason,'public_next_turn_loss_avoidance');
assert.equal(JSON.stringify(game),before,'public comparison does not mutate the live game');
const clear=JSON.parse(before);clear.players.find(p=>p.id!=='ai').active.energyCards=[];
const safe=engine.getAIPolicyOptions(clear,'ai'),safeRetreat=safe.legalActions.find(a=>a.type==='retreat'&&a.benchInstanceId===bad.benchInstanceId);
assert.equal(st.choosePublicNextTurnSafety(safe,safeRetreat,rt,()=>false),safeRetreat,'do not veto the control retreat without a proved reply');
const root=JSON.parse(before);delete root.referenceRngState;
const q=engine.getAIPolicyOptions(root,'ai'),messages=[];
const bundle=fs.readFileSync('ui/engine.bundle.js','utf8');
const self={postMessage:m=>messages.push(m),Math:Object.create(Math),performance,console,setTimeout,importScripts:()=>vm.runInContext(bundle,workerCtx)};
self.self=self;const workerCtx=vm.createContext(self);
vm.runInContext(fs.readFileSync('ui/teacher-pro-worker.js','utf8'),workerCtx);
await self.onmessage({data:{requestId:1,observation:q.observation,privateRoot:root,legalActions:q.legalActions,build:'267',budgetMs:3800,compare:true}});
let result=messages.at(-1);
assert(result?.done&&!result.error,JSON.stringify(messages));
assert.equal(result.action.type,'end_turn','actual Pro Worker must not reintroduce the proven losing retreat');
assert.equal(result.receipt.reason,'public_next_turn_loss_avoidance');
// A different real-print board: 4 Prizes remain, the opponent can gust
// a damaged two-Prize Pokemon and take it plus another two-Prize reserve.
const four=buildGame((o,e)=>{
 o.active=asField(take(o,'ラティアスex'),[e(o,'超'),e(o,'超'),e(o,'炎')]);
 const weak=asField(take(o,'キチキギスex'));weak.damage=weak.hp-50;
 const damaged=asField(take(o,'ヒビキのホウオウex'));damaged.damage=damaged.hp-160;
 o.bench=[weak,damaged];o.hand=[take(o,'いいきずぐすり')];
},{turnNumber:14,prizes:[5,4]});
const foe=four.players.find(p=>p.id!=='ai');
foe.active=asField(take(foe,'ドラパルトex'),[takeEnergy(foe,'炎'),takeEnergy(foe,'超')]);
const q4=engine.getAIPolicyOptions(four,'ai');
const own4=q4.observation.players.find(p=>p.id==='ai');
const attack4=q4.legalActions.find(a=>a.type==='attack_turn');
assert(attack4);
const hit4=rt.previewAITerminal(q4.observation,'ai',attack4,{includeReply:true});
assert.equal(rt.previewAIReplyThreat(hit4.reply,'you'),'no_direct_win_found');
assert.equal(rt.previewAIConditionalGustThreat(hit4.reply,'you'),'conditional_win');
const guard4=st.choosePublicNextTurnSafety(q4,attack4,rt,()=>false);
assert.equal(guard4.type,'play_item','four prizes conditional risk should permit a verified preparation without sacrificing the attack');
const guarded4=rt.previewAITransition(q4.observation,'ai',guard4,{tactical:true});
assert(guarded4);
const follow4=rt.previewAIOptions(guarded4,'ai',{attacks:4,preparations:0,publicEnergyMove:true}).moves[0];
assert(follow4);
const safe4=rt.previewAITerminal(guarded4,'ai',follow4,{includeReply:true});
assert.equal(safe4.taken,hit4.taken);
assert.equal(rt.previewAIAttack(guarded4,'ai',follow4,{evaluateKnockout:true}).damage,rt.previewAIAttack(q4.observation,'ai',attack4,{evaluateKnockout:true}).damage);
assert.equal(rt.previewAIReplyThreat(safe4.reply,'you'),'no_direct_win_found');
assert.equal(rt.previewAIConditionalGustThreat(safe4.reply,'you'),'no_gust_win_found');
const retreat4=q4.legalActions.find(a=>a.type==='retreat'&&own4.bench.find(c=>c.id===a.benchInstanceId)?.name==='ヒビキのホウオウex');
assert(retreat4);
const next4=rt.previewAITransition(q4.observation,'ai',retreat4,{tactical:true});
assert.equal(forecast(next4,{type:'end_turn'}),'win');
assert.notEqual(st.choosePublicNextTurnSafety(q4,retreat4,rt,()=>false),retreat4);
assert.equal(st.choosePublicNextTurnSafety(q4,attack4,rt,()=>true),attack4);
const clear4=JSON.parse(JSON.stringify(four));clear4.players.find(p=>p.id!=='ai').active.energyCards=[];
const noRisk4=engine.getAIPolicyOptions(clear4,'ai');const noRiskAttack=noRisk4.legalActions.find(a=>a.type==='attack_turn');
assert.equal(st.choosePublicNextTurnSafety(noRisk4,noRiskAttack,rt,()=>false),noRiskAttack);
console.log('PASS four-Prize reply: canonical gust/splash, same-Prize defensive preparation and retreat veto');
console.log('PASS splash loss avoidance: both policies, actual Pro Worker, legal reply proof, no-threat/timeout controls');
})().catch(e=>{console.error(e);process.exitCode=1;});
