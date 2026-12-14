'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');

function loadStrategyEngine() {
  let source = fs.readFileSync(join(__dirname, '../../ui/engine.bundle.js'), 'utf8');
  const marker = 'module.exports = { chooseTeacherProCandidate,';
  assert.equal(source.split(marker).length, 2, 'teacher runtime export must be unique');
  // Enable only explicit hand-to-field stage skips in the research probe.
  // The canonical preflight and private-effect rejection still run.
  const replacements = [
    ['publicAIPreparation(g,actor,action,tactical=false)', 'publicAIPreparation(g,actor,action,tactical=false,allowStageSkip=false)'],
    ['  if(tactical&&publicAcceleration(plan,action))return true;',
      "  if(allowStageSkip&&plan?.mechanic==='TRAINER_STAGE_CHANGE'&&plan.mode==='skip'&&!abilities(other).some(m=>m.includes('EVOLUTION')))return true;\n  if(tactical&&publicAcceleration(plan,action))return true;"],
    ['previewAITransition(observation,actor,action,{tactical=false}', 'previewAITransition(observation,actor,action,{tactical=false,allowStageSkip=false}'],
    ['!publicAIPreparation(observation,actor,action,tactical)', '!publicAIPreparation(observation,actor,action,tactical,allowStageSkip)'],
  ];
  for (const [from, to] of replacements) {
    assert.equal(source.split(from).length, 2, 'research transition hook must be unique');
    source = source.replace(from, to);
  }
  // Add opt-in hooks to the research copy only. Passing no hook preserves
  // the released teacher's search and candidate generation.
  const hooks = [
    ['function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate})',
      'function chooseTeacherProCandidate(input,{expired,evaluate,onProgress,onEvaluate,research})'],
    ['return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate});',
      'return chooseTreeCandidate(input,normal,runtime,{expired,evaluate,onProgress,onEvaluate,research});'],
    ['onProgress=()=>{},onEvaluate=null\n}={}){', 'onProgress=()=>{},onEvaluate=null,research=null\n}={}){'],
    ['if(original&&(!original.exact||!Number.isFinite(original.damage)))return normal;',
      'if(original&&(!original.exact||!Number.isFinite(original.damage))&&!research)return normal;'],
    ['const baseline=original?publicExchange', 'const baseline=original?.exact?publicExchange'],
    ['const ranked=option.next.filter', "if(research)option.next=research.preparations(state,option.next,depth===0);\n    const ranked=option.next.filter"],
    ['!allowed.has(a.type)||a.referenceTrainerCoinStart', "(!allowed.has(a.type)&&(!research||a.type!=='play_stadium'))||a.referenceTrainerCoinStart"],
    ['score:preparationRank(state,side,rival,action,strategy,runtime)', 'score:preparationRank(state,side,rival,action,strategy,runtime)+(research?.rank(state,action)??0)'],
    ['if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;\n      const value=', 
      'if(research&&depth>0&&(!hit.exact||!Number.isFinite(hit.damage))){const proof=research.proof(state,move,first);if(proof?.win){score=10000-cost;proved=true;win=true;break;}if(proof?.prizes){score=Math.max(score,proof.prizes*105+board-cost);proved=true;}continue;}\n      if(!hit.exact||!Number.isFinite(hit.damage)||hit.damage<=0)continue;\n      const value='],
    ['runtime.previewAITransition(parent.state,actor,action,{tactical:true})',
      'runtime.previewAITransition(parent.state,actor,action,{tactical:true,allowStageSkip:Boolean(research),allowStadium:Boolean(research)})'],
    ['&&used<nodeBudget&&!expired();iteration++', '&&used<Math.min(nodeBudget,research?.nodes??nodeBudget)&&!expired();iteration++'],
    ['action,tactical=false,allowStageSkip=false)', 'action,tactical=false,allowStageSkip=false,allowStadium=false)'],
    [" if(action.type==='attach_energy'){\n  const card=p.hand[action.cardIndex]", 
      " if(allowStadium&&action.type==='play_stadium')return !action.referenceTrainerCoinStart;\n if(action.type==='attach_energy'){\n  const card=p.hand[action.cardIndex]"],
    ["return Boolean(target&&basicEnergy(card)&&!target.referenceHandEnergyTrap",
      "const plan=record(card)?.mainPlan;\n  const knownEnergy=basicEnergy(card)||allowStageSkip&&card?.kind==='energy'&&plan&&!plan.commands?.some(c=>['DRAW','SEARCH_DECK','COIN_FLIP'].includes(c));\n  return Boolean(target&&knownEnergy&&!target.referenceHandEnergyTrap"],
    ['{tactical=false,allowStageSkip=false}={}){', '{tactical=false,allowStageSkip=false,allowStadium=false}={}){'],
    ['action,tactical,allowStageSkip)', 'action,tactical,allowStageSkip,allowStadium)'],
    ["const eligible=type==='end_turn'||type==='discard_fossil'||",
      "const eligible=type==='end_turn'||type==='discard_fossil'||type==='play_stadium'&&!action.referenceTrainerCoinStart||"],
  ];
  for (const [from, to] of hooks) {
    assert.equal(source.split(from).length, 2, `research search hook must be unique: ${from}`);
    source = source.replace(from, to);
  }
  const runtimeMarker = 'module.exports={previewAITerminal,';
  assert.equal(source.split(runtimeMarker).length, 2);
  source = source.replace(runtimeMarker,
    'module.exports={publicResearch:{cost,enabledAbilities,toolEnabled,contextBonus,attackForAction,stadiumCanUse,forestEvolutionAllowed},previewAITerminal,');
  const context = {window: {}, performance, setTimeout};
  const expose = `globalThis.research = {
    runtime: require('./pokeca_reference_effect_runtime'),
    publicExchange,
    filterRepeatedEnergyMoves
  };\n`;
  vm.runInNewContext(source.replace(marker, expose + marker), context);
  return {engine: context.window.Pokeca, ...context.research};
}

module.exports = {loadStrategyEngine};
