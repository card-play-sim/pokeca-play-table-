'use strict';
// Issue #414: source-level diagnosis, NOT a replay of the original matches.
// Schema v2 logs omit the original board, legal actions, and RNG. These
// synthetic menus isolate the old fallback and its lack of a pass comparison.
// Keep this historical control frozen; do not use it as a release gate alone.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const CONTROL='c0057512de0aa62c6c45cdb550ba06873e37ef25';
const source=execFileSync('git',['show',CONTROL+':engine/pokeca_ai_baseline_policy.cjs'],{encoding:'utf8'});
const runtime={
 previewAIAttack:(g,p,a)=>({damage:g.players.find(x=>x.id===p).active.attacks[a.attackIndex].damage,exact:true,win:false}),
 previewAIFollowup:()=>({damage:0,exact:true}),
 previewAITransition:()=>null,record:()=>null
};
const mod={exports:{}};
vm.runInNewContext(source,{module:mod,exports:mod.exports,require:()=>runtime});
const mon=(id,name,cost=[],damage=0)=>({id,name,kind:'pokemon',hp:100,damage:0,energyCards:[],attacks:[{cost,damage}]});
const energy={id:'e',kind:'energy',energyType:'悪'};
const end={type:'end_turn'},attach={type:'attach_energy',target:'active',cardIndex:0},bench={type:'bench_basic',cardId:'b'},boss={type:'play_supporter',cardId:'boss'},bomb={type:'use_ability',sourceInstanceId:'d',abilityId:'bomb'},attack={type:'attack_turn',attackIndex:0},retreat={type:'retreat',benchInstanceId:'wall',energyIds:[]};
const make=(active=mon('d','ヨマワル',['超'],10),hand=[energy],benchCards=[mon('wall','壁',[],0),mon('other','後続',['炎'],100)])=>({
 referenceEffectValidation:true,turnNumber:14,turnPlayer:'ai',players:[
 {id:'ai',active,bench:benchCards,hand,prizes:6},
 {id:'you',active:mon('enemy','相手',[],100),bench:[mon('eb','相手控え')],hand:[],prizes:6}]
});
const rows=[
 {id:'unusable-energy',observation:make(),legalActions:[attach,end],old:attach,reason:'fallback: attach_energy precedes end_turn even when attachmentScore is zero'},
 {id:'extra-bench',observation:make(undefined,[mon('b','余分な控え')]),legalActions:[bench,end],old:bench,reason:'fallback: bench_basic precedes end_turn with two reserves already present'},
 {id:'supporter',observation:make(undefined,[{id:'boss',kind:'trainer',name:'ボスの指令'}]),legalActions:[boss,end],old:boss,reason:'fallback: play_supporter precedes end_turn without demonstrated payoff'},
 {id:'self-ko-menu',observation:make(mon('d','サマヨール'),[],[]),legalActions:[bomb,end],old:bomb,reason:'fallback: use_ability precedes end_turn; this fixture does not simulate bomb resolution'},
 {id:'weak-attack-wall',observation:make(mon('d','ドラメシヤ',[],40),[],[mon('wall','壁')]),legalActions:[attack,retreat,end],old:attack,reason:'positive immediate damage is chosen; nonattacking wall retreat is not evaluated as a defensive route'}
];
for(const row of rows){
 const input={observation:row.observation,legalActions:row.legalActions};
 const before=JSON.stringify(input);
 const baseline=mod.exports.chooseBaseline(input),standardHelper=mod.exports.chooseStandardCandidate(input);
 assert.equal(JSON.stringify(baseline),JSON.stringify(row.old),row.id);
 assert.equal(JSON.stringify(standardHelper),JSON.stringify(row.old),row.id);
 assert.equal(JSON.stringify(input),before,'policy must not mutate supplied observation');
 console.log(JSON.stringify({fixture:row.id,kind:'synthetic-source-diagnosis',control:CONTROL,legal:row.legalActions,baseline,standardHelper,reason:row.reason}));
}
// TODO #414: obtain/reconstruct actual engine states with provenance, run
// old and candidate full tactical policy through the legal-action gateway,
// resolve with identical external RNG, and count bad moves by category.
// No winner, next-turn outcome, or original match replay is asserted here.
