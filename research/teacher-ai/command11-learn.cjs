'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const {fitPriorityRules} = require('./command10-learn-priority.cjs');

const features = ['continuation','immediate','counter','survival','position','resources'];

function modelKey(pair) {
  const {original,alternate} = pair;
  const differences = features.map(name => alternate.features?.[name]-original.features?.[name]);
  if (!differences.every(Number.isFinite)) return null;
  // These receipts have step numbers and paired plan features. Move names
  // are deliberately excluded so a label cannot become a global override.
  const window = pair.step < 10 ? 'opening' : pair.step < 30 ? 'development' : 'later';
  const directions = differences.map(value => Math.sign(value));
  return directions.some(Boolean) ? JSON.stringify([window,...directions]) : null;
}

function fit(pairs) {
  const groups = new Map();
  for (const pair of pairs) {
    const context = modelKey(pair);
    const {target,confidence} = pair.label;
    if (!context || ![1,-1].includes(target) || !Number.isFinite(confidence) ||
        confidence <= 0 || !Number.isInteger(pair.seed)) continue;
    if (!groups.has(context)) groups.set(context,new Map());
    const bySeed = groups.get(context);
    const row = bySeed.get(pair.seed) || {signed:0,weight:0};
    row.signed += target*confidence;
    row.weight += confidence;
    bySeed.set(pair.seed,row);
  }
  const rules = new Map();
  for (const [context,bySeed] of groups) {
    let positive=0,negative=0;
    for (const row of bySeed.values()) {
      if (row.signed > .2*row.weight) positive++;
      if (row.signed < -.2*row.weight) negative++;
    }
    const supporting = Math.max(positive,negative);
    if (bySeed.size >= 4 && supporting >= .75*bySeed.size) {
      rules.set(context,{direction:Math.sign(positive-negative),positive,negative,seeds:bySeed.size});
    }
  }
  return rules;
}

function coverage(pairs) {
  const seeds = [...new Set(pairs.map(row=>row.seed))];
  const results = {context:{},actionType:{},labelCount:{}};
  for (const seed of seeds) {
    const training = pairs.filter(row=>row.seed!==seed);
    const testing = pairs.filter(row=>row.seed===seed);
    const contextual = fit(training);
    const categorical = fitPriorityRules({trainingSource:'development only',pairs:training}).rules;
    for (const pair of testing) {
      if (![1,-1].includes(pair.label.target)) continue;
      const source = pair.label.source;
      results.labelCount[source]=(results.labelCount[source]||0)+1;
      const prior=pair.original.action.type,next=pair.alternate.action.type;
      const rule=categorical.find(row=>
        row.preferredType===prior&&row.avoidedType===next||
        row.preferredType===next&&row.avoidedType===prior);
      const predictions = {
        context:contextual.get(modelKey(pair))?.direction,
        actionType:rule&&(rule.preferredType===next?1:-1)
      };
      for (const [model,prediction] of Object.entries(predictions)) {
        const counts=results[model][source]??={predicted:0,correct:0};
        if (prediction) {
          counts.predicted++;
          counts.correct+=Number(prediction===pair.label.target);
        }
      }
    }
  }
  return results;
}

if(require.main===module){
  const [input,output]=process.argv.slice(2);
  const receipt=JSON.parse(fs.readFileSync(input));
  assert.equal(receipt.trainingSource,'development only');
  const report={
    protocol:'leave-one-development-seed-out',
    features, pairs:receipt.pairs.length, distinctSeeds:new Set(receipt.pairs.map(row=>row.seed)).size,
    heldOutDevelopment:coverage(receipt.pairs),
    hypotheses:Object.fromEntries(fit(receipt.pairs)),
    adoptionApproved:false,
  };
  fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
}
module.exports={fit,modelKey,coverage};
