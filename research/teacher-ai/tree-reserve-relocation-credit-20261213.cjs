'use strict';
// Research-only correction. Moving an already prepared active to the bench is not new reserve development.
function removeRelocatedActiveBonus(s){
 const edits=[["function nextReserveValue(state,actor,runtime){","function nextReserveValue(state,actor,runtime,originalActiveId=null){"],["if(!mon||mon.damage>=mon.hp)continue;","if(!mon||mon.damage>=mon.hp||(originalActiveId!==null&&(mon.instanceId??mon.id)===originalActiveId))continue;"],["nextReserveValue(state,actor,runtime)-reserveBase","nextReserveValue(state,actor,runtime,own.active.instanceId??own.active.id??null)-reserveBase"]];
 for(const [a,b] of edits){if(s.split(a).length!==2)throw Error("source mismatch: "+a);s=s.replace(a,b)}return s;
}
module.exports={removeRelocatedActiveBonus};
