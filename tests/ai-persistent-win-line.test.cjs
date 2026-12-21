'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('engine/pokeca_ai_strategy.cjs','utf8');
const runtime={record:c=>c,energyUnits:c=>(c.energyCards||[]).map(e=>[e.energyType]),
 previewAIOptions:()=>({moves:[],next:[]}),previewAITransition:()=>null,
 previewAIPublicCopyWin:()=>false};
const fallback=q=>q.legalActions.at(-1);
const modules={
 './pokeca_reference_effect_runtime':runtime,
 './pokeca_ai_baseline_policy':{chooseBaseline:fallback,chooseStandardCandidate:fallback},
 './pokeca_ai_port':{publicTerminalSafety:(g,id,actions)=>({actions,win:actions.find(a=>a.win)})}
};
const mod={exports:{}};
new Function('module','require',source)(mod,key=>modules[key]);
const ai=mod.exports;
const card=(name,damage=0,cost=[],extra={})=>({name,species:name,id:name,kind:'pokemon',
 hp:220,basic:true,stage:0,energyCards:[],abilities:[],attacks:damage?[{cost,damage}]:[],...extra});
const energy={id:'e',kind:'energy',energyType:'炎'};
const leader=card('A',220,['炎','炎']),alt=card('B',180,['炎','炎']),wall=card('C');
const enemy={id:'b',active:card('D',0,[],{prizeCount:2}),bench:[card('E')],hand:[],discard:[],prizes:6};
const deck=ai.deckProfile([leader,leader,alt,wall,...Array(56).fill(energy)]);
const base={id:'a',active:wall,bench:[alt,leader],prizes:6,hand:[energy],discard:[],deckCount:30,strategyDeckProfile:deck};
const attach=target=>({type:'attach_energy',target,cardIndex:0});
const end={type:'end_turn'};
function choose(own,actions,prior,turn=1,opponent=enemy){
 const input={observation:{status:'active',referenceEffectValidation:true,turnPlayer:'a',players:[own,opponent],turnNumber:turn},
  legalActions:actions,priorStrategy:prior?{line:JSON.parse(JSON.stringify(prior)),destination:prior.main}:undefined};
 const action=ai.chooseTacticalCandidate(input);
 assert(actions.includes(action));
 const line=ai.getStrategicDecisionReceipt(action).line;
 return {line,action};
}
test('keep main line through a more tempting board and turn changes',()=>{
 const start=choose(base,[attach(0),attach(1),end]);
 assert.equal(start.line.main,'A');
 assert.equal(start.action.target,1);
 const now={...base,bench:[{...alt,damage:0},{...leader,damage:50}]};
 const later=choose(now,[attach(0),attach(1),end],start.line,7);
 assert.equal(later.line.created,1);
 assert.equal(later.line.deadline,start.line.deadline);
 assert.equal(later.line.revision,1);
 assert.equal(later.action.target,1);
});
test('lost attacker with spare copy in hand rebuilds the same route',()=>{
 const line=choose(base,[end]).line;
 const own={...base,bench:[alt],hand:[leader,wall],discard:[leader]};
 const result=choose(own,[{type:'bench_basic',cardId:'C'},{type:'bench_basic',cardId:'A'},end],line,5);
 assert.equal(result.line.status,'recover');
 assert.equal(result.line.revision,1);
 assert.equal(result.action.cardId,'A');
});
test('no remaining main attacker switches once and develops the backup',()=>{
 const line=choose(base,[end]).line;
 const own={...base,bench:[alt],discard:[leader,leader]};
 const next=choose(own,[attach(0),end],line,5);
 assert.equal(next.line.main,'B');
 assert.equal(next.line.revision,2);
 assert.equal(next.action.target,0);
 assert.equal(choose(own,[end],next.line,9).line.revision,2);
});
test('bad hand, energy loss and restoration keep the goal',()=>{
 const powered={...base,bench:[alt,{...leader,energyCards:[energy,energy]}]};
 const ready=choose(powered,[end]).line;
 assert.equal(ready.status,'ready');
 const disrupted=choose({...base,hand:[]},[end],ready,3).line;
 assert.equal(disrupted.status,'recover');
 assert.equal(choose(powered,[end],disrupted,5).line.status,'ready');
});
test('prize progress uses the original order and a forced win overrides it',()=>{
 const line=choose(base,[end]).line;
 assert.equal(line.prizeOrder.reduce((a,b)=>a+b),6);
 const win={type:'attack_turn',win:true};
 const next=choose({...base,prizes:4},[attach(1),win,end],line,5);
 assert.equal(next.line.cursor,1);
 assert.deepEqual(next.line.prizeOrder,line.prizeOrder);
 assert.equal(next.action,win);
});
test('no plan on an unprojected opponent hand',()=>{
 const q={observation:{turnPlayer:'a',referenceEffectValidation:true,players:[base,{...enemy,hand:[energy]}]},legalActions:[end]};
 assert.equal(ai.getStrategicDecisionReceipt(ai.chooseTacticalCandidate(q)),null);
});

test('same board, different action with a retained objective',()=>{
 const tempting=card('B',260,['炎','炎']);
 const opening={...base,bench:[leader],strategyDeckProfile:ai.deckProfile([leader,tempting,wall,...Array(57).fill(energy)])};
 const line=choose(opening,[end]).line;
 const now={...opening,bench:[tempting,leader]};
 assert.equal(choose(now,[attach(0),attach(1),end],undefined,5).action.target,0);
 assert.equal(choose(now,[attach(0),attach(1),end],line,5).action.target,1);
});
test('standard UI restores the saved line, hides it normally and resets on session change',()=>{
 const ui=fs.readFileSync('ui/mobile.js','utf8');
 const block=ui.slice(ui.indexOf('  let standardReceiptSession='),ui.indexOf('  const proVersion='));
 const make=validation=>new Function('Pokeca','port','validationUI','esc',block+
  ';return {standardChoice,winLinePanel,save:()=>JSON.stringify(standardReceipts),restore:s=>{standardReceiptSession=1;standardReceipts=JSON.parse(s)}}')
  (ai,{getSessionId:()=>1},validation,String);
 const q={observation:{status:'active',turnPlayer:'a',turnNumber:1,referenceEffectValidation:true,players:[base,enemy]},legalActions:[end]};
 const ui1=make(true);
 ui1.standardChoice(q,1);
 const ui2=make(true);
 ui2.restore(ui1.save());
 q.observation.turnNumber=7;
 ui2.standardChoice(q,1);
 assert.equal(JSON.parse(ui2.save()).at(-1).line.created,1);
 assert.match(ui2.winLinePanel(),/標準AIの勝ち筋/);
 const normal=make(false);normal.restore(ui2.save());
 assert.equal(normal.winLinePanel(),'');
 ui2.standardChoice(q,2);
 assert.equal(JSON.parse(ui2.save()).at(-1).line.created,7);
});

test('prize KO and loss prevention suspend both sides of the line comparison',()=>{
 const port={exports:{}};
 new Function('module','require',fs.readFileSync('engine/pokeca_ai_port.cjs','utf8'))(port,()=>runtime);
 const old=modules['./pokeca_ai_port'];
 const tempting=card('B',260,['炎','炎']);
 const opening={...base,bench:[leader],strategyDeckProfile:ai.deckProfile([leader,tempting,wall,...Array(57).fill(energy)])};
 const line=choose(opening,[end]).line;
 const now={...opening,bench:[tempting,leader]};
 const pick=(opp=enemy)=>choose(now,[attach(0),attach(1),end],line,5,opp).action.target;
 try{
  modules['./pokeca_ai_port']=port.exports;
  runtime.previewAITerminal=()=>({taken:1,knockouts:1});
  assert.equal(pick(),0);
  runtime.previewAITerminal=()=>({outcome:'loss'});
  assert.equal(pick(),0);
  runtime.previewAITerminal=()=>({});
  assert.equal(pick({...enemy,prizes:3}),0);
  assert.equal(pick(),1);
 }finally{
  delete runtime.previewAITerminal;
  modules['./pokeca_ai_port']=old;
 }
});
