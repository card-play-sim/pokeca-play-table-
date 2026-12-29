'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const decks=[...require('./prebattle-input.json').decks,...require('../tests/fixtures/pro-private-tournament-decks.json')];
function load(file){
 const ctx={window:{},performance,setTimeout,console};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx);
 return ctx.window.Pokeca;
}
const engine=load('ui/engine.bundle.js'),base=load(process.argv[2]);
const mode=process.argv[3]||'standard';
const privateChoice=mode==='full-pro'?Function('self',fs.readFileSync('ui/teacher-pro-worker.js','utf8')+';return proPrivateChoice;')({}):null;
function buildGame(aiDeck,oppDeck,setup, { turnNumber = 11, ownPrizes = 6, oppPrizes = 6 } = {}) {
  let n = 424243;
  const rng = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
  const built = engine.createReferenceValidationMatch({ decks: [aiDeck, oppDeck] }, { rng, firstPlayer: 'ai', firstDeck: 1 });
  assert(built.ok, JSON.stringify(built.errors || []).slice(0, 300));
  const game = built.game;
  for (const side of game.players) {
    side.deck.push(...side.hand, side.active, ...side.bench, ...(side.prizeCards || []));
    side.hand = []; side.bench = []; side.active = null; side.prizeCards = [];
    side.discard = [];
  }
  const own = game.players.find(p => p.id === 'ai');
  const opp = game.players.find(p => p.id !== 'ai');
  const refs = setup(own, opp) || {};
  own.prizes = ownPrizes; own.prizeCards = own.deck.splice(-ownPrizes);
  if (own.prizeSlots) own.prizeSlots = own.prizeCards.map(c => c.id);
  opp.prizes = oppPrizes; opp.prizeCards = opp.deck.splice(-oppPrizes);
  if (opp.prizeSlots) opp.prizeSlots = opp.prizeCards.map(c => c.id);
  game.turnNumber = turnNumber;
  game.turnPlayer = 'ai';
  game.pendingReferenceChoice = null;
  game.pendingPrizeSelection = null;
  return { game, own, opp, refs };
}
const scenes=[
 [0,'ドラメシヤ','ヨノワール','キチキギスex','超超悪'],
 [1,'ラティアスex','テツノイサハex','メガガルーラex','草草雷'],
 [2,'ゲッコウガex','ヨノワール','ミュウex',''],
 [3,'モモワロウex','イベルタル','キチキギスex','悪悪悪']
];
function scene([d,wall,threat,bait,energy],damage){
 const take=(s,n)=>{const i=s.deck.findIndex(c=>c.name===n);assert(i>=0,n);return s.deck.splice(i,1)[0]};
 const mon=(s,n,e='',hp=999)=>{
  const c=take(s,n);
  return {...c,damage:Math.max(0,c.hp-hp),energyCards:[...e].map(t=>take(s,'基本'+t+'エネルギー')),energies:[],enteredTurn:0};
 };
 return buildGame(decks[2],decks[d],(p,o)=>{
  p.active=mon(p,'ゲッコウガex','水',damage);
  p.bench=[mon(p,'ケロマツ')];
  p.hand=[take(p,'ボスの指令')];
  o.active=mon(o,wall);
  o.bench=[mon(o,threat,energy,150),mon(o,bait,'',150)];
 }).game;
}
async function play(root,policy,forced){
 let g=structuredClone(root),first,options,ms;
 const port=engine.createUIPort({getGame:()=>g,setGame:v=>g=v});
 const actions=[];
 for(let n=0;n<80&&g.status==='active'&&g.turnNumber<=12;n++){
  const actor=g.pendingPrizeSelection?.playerId||g.pendingReferenceChoice?.playerId||g.turnPlayer;
  const res=await engine.chooseAndDispatch(port,actor,async q=>{
   const t=performance.now();
   const e=first?base:policy;
   let a;
   if(mode==='full-pro'&&q.legalActions.length>1){
    let latest=q.legalActions.find(x=>x.type==='attack_turn')||q.legalActions.find(x=>x.type==='end_turn')||q.legalActions[0],receipt={};
    a=e.chooseTeacherProCandidate(q,{expired:()=>performance.now()-t>450,onProgress:(x,d)=>{if(performance.now()-t<950&&q.legalActions.includes(x)){latest=x;receipt=d;}}});
    if(!q.legalActions.includes(a))a=latest;
    if(!['public_terminal_win','public_next_turn_loss_avoidance'].includes(receipt.reason)){
     const root=structuredClone(g);delete root.referenceRngState;
     const privateResult=await privateChoice(root,q.legalActions,a,t+950,n+1,e,actor);
     if(privateResult)a=privateResult.action;
    }
    if(performance.now()-t>=950)a=latest;
   }else a=mode==='pro'&&q.legalActions.length>1?e.chooseTeacherProCandidate(q,{expired:()=>performance.now()-t>1500,onProgress:()=>{}}):e.chooseTacticalCandidate(q);
   let choice=a;
   if(!first){
    ms=performance.now()-t;
    const bench=q.observation.players.find(p=>p.id!=='ai').bench;
    const key=x=>bench.find(c=>c.id===x.selections?.bench?.[0])?.name||x.type;
    options=q.legalActions.filter(x=>x.type==='play_supporter').map(key);
    first=forced||key(a);
    if(forced)choice=q.legalActions.find(x=>key(x)===forced);
   }
   assert(q.legalActions.includes(choice));
   actions.push([actor,choice.type]);
   return choice;
  });
  assert(res.ok&&!res.aiDiagnostic?.truncated,JSON.stringify(res.errors));
 }
 assert(g.turnNumber>12||g.status!=='active');
 const prizes=id=>6-g.players.find(p=>p.id===id).prizes;
 return {first,options,ms,actions,taken:prizes('ai'),lost:prizes('you'),net:prizes('ai')-prizes('you'),winner:g.winner};
}
(async()=>{
 for(const hp of [100,310])for(const s of scenes){
  const g=scene(s,hp);
  const a=await play(g,base),b=await play(g,engine);
  const alt=await play(g,base,a.options.find(x=>x!==a.first));
  console.log(JSON.stringify({d:s[0],hp,a,b,alt}));
 }
})();
