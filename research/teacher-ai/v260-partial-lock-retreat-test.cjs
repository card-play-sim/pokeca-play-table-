'use strict';
const {protectPartialLockRetreat}=require('./v260-strategy-policy.cjs');
function fixture(){
 const attack=(damage,cost,mechanic)=>({damage,cost,plan:{mechanic}});
 const lock={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'b',energyIds:[]},end={type:'end_turn'};
 const a={id:'a',record:{attacks:[attack(10,[],'ITEM_LOCK')],abilities:[]}},b={id:'b',record:{attacks:[attack(70,['P'],'VANILLA_DAMAGE'),attack(200,['P','F'],'PHANTOM')],abilities:[]},energyCards:['P'],evolutionCards:[{}]};
 const own={id:'ai',active:a,bench:[b],prizes:4,hand:[{kind:'energy',name:'基本炎エネルギー'}]},opp={id:'opp',active:{id:'e',hp:300,damage:0},prizes:4};
 const g={referenceEffectValidation:true,status:'active',turnPlayer:'ai',players:[own,opp]};
 const input={observation:g,legalActions:[lock,retreat,end]},x={input,g,own,opp,b,lock,retreat,bonus:90,trade:70};
 const rt={record:c=>c.record,energyUnits:c=>c.energyCards??[],publicResearch:{cost:(s,c,w)=>w.cost},previewAITerminal:()=>({taken:0,outcome:null}),previewAIAttack:s=>({exact:true,damage:s===g?10:70}),previewAITransition:()=>({...g,players:[{...own,active:b,bench:[a]},opp]}),previewAIOptions:()=>({moves:[{type:'attack_turn',attackIndex:0}]})};
 x.rt=rt;x.opt={payment:(cost,units)=>({total:cost.filter(e=>!units.includes(e)).length}),exchange:s=>s===g?10:x.trade,lockBonus:()=>x.bonus};return x;
}
const cases = [
["weak attack only, main one energy short",true,x=>{}],
["basic attachment retained for bench",true,x=>x.input.legalActions.push({type:'attach_energy',target:0,cardIndex:0})],
["fully funded main",false,x=>x.b.energyCards.push('F')],
["main two units short",false,x=>{x.b.record.attacks[1].cost=['P','F','W'] }],
["weak attack takes prize",false,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:1,outcome:null})],
["winning attack",false,x=>x.rt.previewAITerminal=s=>({taken:s===x.g?0:4,outcome:s===x.g?null:'win'})],
["lock takes prize",false,x=>x.rt.previewAITerminal=()=>({taken:1,outcome:null})],
["opponent pressure removes lock bonus",false,x=>x.bonus=0],
["trade exceeds lock",false,x=>x.trade=101],
["equal trade plus lock",false,x=>x.trade=100],
["last own prize",false,x=>x.own.prizes=1],
["last opponent prize",false,x=>x.opp.prizes=1],
["unknown preview",false,x=>x.rt.previewAIAttack=()=>null],
["weak preview unexpectedly strong",false,x=>x.rt.previewAIAttack=s=>({exact:true,damage:s===x.g?10:90})],
["unknown ability",false,x=>x.b.record.abilities.push({})],
["attached tool",false,x=>x.b.tools=[{}]],
["active-only preparation unknown",false,x=>x.input.legalActions.push({type:'use_ability'})],
["special energy preparation",false,x=>{x.own.hand[0].isSpecial=true;x.input.legalActions.push({type:'attach_energy',cardIndex:0,target:0})}],
["paid retreat left to existing policy",false,x=>x.retreat.energyIds=['e']],
["private opponent hand",false,x=>x.opp.hand=[{}]],
["private rng",false,x=>x.g.referenceRngState=0],
["deadline",false,x=>x.opt.expired=()=>true],
["mid deadline",false,x=>{let n=0;x.opt.expired=()=>++n>=5}],
["unknown attack mechanic",false,x=>x.b.record.attacks[0].plan.mechanic='UNKNOWN'],
["unresolved cost",false,x=>x.b.record.attacks[1].plan.costOverride={}]
];
for(const [name,expected,edit] of cases){const x=fixture();edit(x);const before=JSON.stringify(x.input),v=protectPartialLockRetreat(x.input,x.rt,x.opt);if(v.declined.some(d=>d.action===x.retreat)!==expected||JSON.stringify(x.input)!==before||!v.input.legalActions.every(a=>x.input.legalActions.includes(a))||!x.input.legalActions.filter(a=>a!==x.retreat).every(a=>v.input.legalActions.includes(a)))throw Error(name);}
console.log(JSON.stringify({scope:'mock runtime only',passed:cases.length}));
