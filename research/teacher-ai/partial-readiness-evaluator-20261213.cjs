'use strict';
// Research only. Known printed readiness is not legal attack proof.
function makePartialEvaluator(source){
 const edits=[
 ["function readiness(c){","function readiness(c,strict=false){"],
 [" let best=0;\n for(const a of c.attacks){"," let best=0,known=0;\n for(const a of c.attacks){"],
 ["if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless.has(t))||!/^\\d+$/.test(String(a.damage)))return null;","if(!Array.isArray(a.cost)||!a.cost.every(t=>types.has(t)||colorless.has(t))||!/^\\d+$/.test(String(a.damage))){if(strict)return null;continue;}\n  known++;"],
 [" return best;\n}"," return known?best:null;\n}"],
 ["if(values.some(v=>v===null)||ready[i]===null)return null;","if(ready[i]===null||values.every(v=>v===null))return null;"],
 ["values.map(v=>v-ready[i])","values.filter(v=>v!==null).map(v=>v-ready[i])"],
 ["const complete=ready.every(v=>v!==null)&&evolved.every(v=>v!==null);","const complete=live.every(c=>readiness(c,true)!==null)&&live.every(c=>p.hand.filter(e=>e.kind==='pokemon'&&e.evolvesFrom&&e.evolvesFrom===(c.species||c.name)).every(e=>readiness({...e,energyCards:c.energyCards},true)!==null));"],
 ["active:live.includes(p.active)?ready[live.indexOf(p.active)]:0,","active:live.includes(p.active)?(ready[live.indexOf(p.active)]??0):0,"],
 ["reserves:complete?Math.min(1,(reserves[0]||0)+.35*(reserves[1]||0)):null,","reserves:Math.min(1,(reserves[0]||0)+.35*(reserves[1]||0)),"],
 ["evolution:complete?Math.max(0,...evolved):null,complete","evolution:Math.max(0,...evolved.filter(v=>v!==null)),complete"],
 ["if(complete){terms.active=.14*(own.active-opp.active);terms.reserves=.14*(own.reserves-opp.reserves);terms.evolution=.04*(own.evolution-opp.evolution);}","terms.active=.14*(own.active-opp.active);terms.reserves=.14*(own.reserves-opp.reserves);terms.evolution=.04*(own.evolution-opp.evolution);"]
 ];
 for(const [a,b] of edits){if(source.split(a).length!==2)throw Error('Evaluator source mismatch: '+a);source=source.replace(a,b);}
 return source;
}
module.exports={makePartialEvaluator};
