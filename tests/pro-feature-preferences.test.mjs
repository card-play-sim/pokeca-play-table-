import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {analyze} from '../research/shared-learning/pro-analysis.mjs';
import {validate} from '../research/shared-learning/validate-summary.mjs';
import {describeMove,proChoice,validProModel,verifyApprovedProfile} from '../ui/learning-policy-runtime.mjs';
const dir='research/shared-learning/pro-review/feature-trial/';
const rows=fs.readFileSync(dir+'training.jsonl','utf8').trim().split('\n').map(JSON.parse);
const model=JSON.parse(fs.readFileSync(dir+'candidate.json','utf8'));
const {basePolicy,engineVersion,regulation}=model,compat={basePolicy,engineVersion,regulation,teacher:true};
assert(rows.every(validate));
const learn=r=>analyze(r,compat,basePolicy).candidate;
assert.deepEqual(learn(rows),model);
assert.equal(analyze(rows,compat,basePolicy,model).candidate,null);
const legacy={...model,schema:4,rules:[{race:'even',space:'open',from:'play_item',to:'bench_basic'}]};
assert(validProModel(legacy,compat));
assert.deepEqual(learn([...rows].reverse()),model);
assert.equal(learn([rows[0],rows[0],rows[0]]),null);
assert.equal(learn(rows.map(r=>({...r,aiVersion:'0'.repeat(64)}))),null);
assert(validProModel(model,compat));
for(const invalid of [{axis:8},{weight:1},{from:99},{when:4},{name:'private'}]){
 assert(!validProModel({...model,rules:[{...model.rules[0],...invalid}]},compat));
}
const raw=JSON.stringify(model);
const manifest={approved:true,regulation,engineVersion,modelJSON:raw,evidenceSha:'e'.repeat(64),
 policyVersion:createHash('sha256').update(raw).digest('hex')};
assert(await verifyApprovedProfile(manifest,compat));
assert.equal(await verifyApprovedProfile(manifest,{...compat,teacher:false}),null);
const own={id:'ai',prizes:6,deckCount:20,active:{attacks:[],hp:150},bench:[],hand:[]};
const rival={id:'you',prizes:6,active:{attacks:[],hp:120},bench:[]};
const obs={turnPlayer:'ai',status:'active',referenceEffectValidation:true,players:[own,rival]};
const mon=(id,power,cost)=>({id,species:id,hp:70,kind:'pokemon',basic:true,
 attacks:[{cost:Array(cost).fill('無色'),damage:String(power)}]});
own.hand=[mon('a',120,3),mon('b',50,1),mon('c',110,2)];
const [a,b,c]=own.hand.map(h=>({type:'bench_basic',cardId:h.id}));
const q={observation:obs,legalActions:[a,b,c]};
const choice=(receipt={},m=model)=>proChoice(q,a,receipt,m);
assert.equal(choice(),b,'same action, three possible targets');
q.legalActions.reverse();assert.equal(choice(),b);
own.hand[2]=mon('c',50,1);
assert.equal(choice(),a,'equal best profiles must abstain');
own.hand[2]=mon('c',110,2);
const profile=describeMove(obs,b,{primary:{species:'b'}});
assert.equal(profile[5],1);
own.hand[1].species='renamed';
assert.deepEqual(describeMove(obs,b,{primary:{species:'renamed'}}),profile);
assert.equal(choice(),b);
assert.equal(choice({privateEvaluated:true,privateChanged:false}),b,'unchanged public action remains eligible for public learning');
for(const r of [{privateEvaluated:true},{privateEvaluated:true,privateChanged:true},{interruptedBy:'timeout'},{fallbackReason:'worker_timeout'},
 {reason:'public_terminal_win'},{reason:'public_next_turn_loss_avoidance'},
 ...['enable_retreat','activate_ability','complete_attack'].map(reason=>({strategy:{attachment:{reason}}}))]){
 assert.equal(choice(r),a);
}
for(const [obj,key,value] of [[own,'prizes',2],[rival,'prizes',2],[own,'deckCount',5],[rival,'hand',[{}]],
 [obs,'pendingPrizeSelection',{}],[obs,'referenceRngState',12]]){
 const before=obj[key];obj[key]=value;assert.equal(choice(),a);delete obj[key];if(before!==undefined)obj[key]=before;
}
q.legalActions.push({type:'attack_turn'});assert.equal(choice(),a);q.legalActions.pop();
for(const type of ['end_turn','retreat','use_ability']){
 const orig={type};assert.equal(proChoice({...q,legalActions:[orig,b]},orig,{},model),orig);
}
own.hand.push({kind:'energy',energyType:'炎'});
own.bench=[mon('x',120,3),mon('y',50,2),mon('z',110,3)];
const menu=own.bench.map((_,target)=>({type:'attach_energy',target,cardIndex:3}));
assert.equal(proChoice({...q,legalActions:menu},menu[0],{},model),menu[1]);
for(const mutate of [v=>v.push('private'),v=>v[5]=999,v=>v[4]=-1]){
 const bad=structuredClone(rows[0]);const x=bad.decisions.find(d=>d.comparison?.profiles);
 mutate(x.comparison.profiles[0]);assert(!validate(bad));
}
console.log('PASS learned target distinctions, ambiguity, renamed cards, guards and strict validation');
