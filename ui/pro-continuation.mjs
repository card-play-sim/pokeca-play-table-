// Post-match only. Inputs are the public board and the actor's own observation.
// Never consult an actual opponent hand, prize identity, deck order or live RNG.
const copy=x=>JSON.parse(JSON.stringify(x));
const field=p=>[p.active,...p.bench].filter(Boolean);
const player=(g,id)=>g.players.find(p=>p.id===id);
const clamp=n=>Math.max(-60,Math.min(60,n));
const basic=e=>e.kind==='energy'&&!e.isSpecial&&e.energyType;
function material(p){
 return p.hand.length+field(p).reduce((n,c)=>n+(c.energyCards?.length||0)+1,0);
}
function damage(p){return field(p).reduce((n,c)=>n+(c.damage||0),0);}
function replies(engine,start,after,measure,stress){
 const g=copy(after),turn=start.turnNumber,me=player(g,'ai'),opp=player(g,'you');
 const port=engine.createUIPort({getGame:()=>g});
 let steps=1,reply=0,next=0;
 function play(id,a){
  if(++steps>16||!port.dispatch(id,copy(a)).ok||g.referenceRngState!==173)throw Error('unsupported');
 }
 function settle(){
  while(g.status==='active'&&(g.pendingPrizeSelection||g.pendingReferenceChoice)){
   const id=(g.pendingPrizeSelection||g.pendingReferenceChoice).playerId;
   const options=engine.getLegalActions(g,id,{maxCandidates:8}).actions;
   if(!options.length)throw Error('unresolved');
   // All prizes are opaque. Do not guess a hidden selection.
   if(g.pendingReferenceChoice?.kind==='PROMOTE'){
    // Visible replacements only. Prioritize energy investment, then HP.
    const score=a=>{
     const m=player(g,id).bench.find(c=>c.id===a.benchInstanceId);
     return m?(m.energyCards?.length||0)*1000+m.hp-(m.damage||0):-1;
    };
    options.sort((a,b)=>score(b)-score(a));
   }else if(!g.pendingPrizeSelection&&options.length>1)throw Error('ambiguous');
   play(id,options[0]);
  }
 }
 function close(p){
  const value=x=>parseInt(p.active.attacks?.[x.action.attackIndex]?.damage,10)||0;
  const hits=port.getPokemonActions(p.id,p.active.id)
   .filter(x=>x.enabled&&x.action.type==='attack_turn')
   .sort((a,b)=>value(b)-value(a));
  play(p.id,hits[0]?.action||{type:'end_turn'});
  settle();
  return hits.length?2:1;
 }
 settle();
 if(g.status==='active'&&g.turnNumber===turn)close(me);
 if(g.status==='active'){
  if(g.turnNumber!==turn+1||g.turnPlayer!=='you'||!opp.active)throw Error('reply');
  // Pressure scenario: one hypothetical copy of an already public basic
  // energy, never a lookup of the real draw. Both branches use the same pool.
  if(stress){
   const visible=player(start,'you');
   const e=[...field(visible).flatMap(c=>c.energyCards||[]),...(visible.discard||[])].find(basic);
   const i=opp.hand.findIndex(c=>c.kind==='unknown');
   if(e&&i>=0){
    const back=opp.hand[i];opp.hand[i]={...copy(e),id:back.id};
    const a={type:'attach_energy',target:'active',cardIndex:i};
    if(port.canDispatch('you',a)){play('you',a);reply=2;settle();}
    else opp.hand[i]=back;
   }
  }
  if(g.status==='active')reply+=close(opp);
 }
 if(g.status==='active'){
  if(g.turnNumber!==turn+2||g.turnPlayer!=='ai'||!me.active)throw Error('next');
  // One legal development from the known hand, then attack or pass.
  const menu=[];
  for(const [i,c] of me.hand.entries()){
   if(basic(c))menu.push({type:'attach_energy',cardIndex:i,target:'active'});
   if(c.evolvesFrom)menu.push({type:'evolve',cardId:c.id,targetInstanceId:me.active.id});
   if(c.basic&&c.kind==='pokemon')menu.push({type:'bench_basic',cardId:c.id});
  }
  const a=menu.find(x=>port.canDispatch('ai',x));
  if(a){play('ai',a);settle();next=2;}
  if(g.status==='active')next+=close(me);
 }
 if(g.status==='active'&&(g.turnNumber!==turn+3||g.turnPlayer!=='you'))throw Error('short line');
 const terminal=g.status==='finished'?(g.winner==='ai'?1:g.winner==='you'?-1:2):0;
 const initial=measure(start),final=measure(g);
 const self=player(start,'ai'),other=player(start,'you');
 return [final[0]-initial[0],final[1]-initial[1],(terminal===-1?3:terminal?0:final[2])-initial[2],
  material(me)-material(self),Math.trunc((damage(opp)-damage(other)-damage(me)+damage(self))/10)]
  .map(clamp).concat(terminal,reply,next,steps);
}
export function continuations(engine,start,after,measure){
 try{return [false,true].map(stress=>replies(engine,start,after,measure,stress));}
 catch{return null;}
}
