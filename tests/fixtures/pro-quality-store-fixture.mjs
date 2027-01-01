// Synthetic store-contract evidence only. Actual same-board quality is
// independently measured in pro-action-quality.test.mjs.
import {QUALITY_VERSION} from '../../research/shared-learning/pro-action-quality.mjs';
export function qualityRows(games,key='fixture',status='improved'){
 return games.map(g=>g.mode!=='pro'?g:{...g,actionQuality:{version:QUALITY_VERSION,expected:g.changes,
  rows:Array.from({length:g.changes},(_,i)=>({seq:i+1,turn:1,actor:g.seat,from:'play_item',to:'bench_basic',rootDigest:'a'.repeat(64),rules:[key],status,
   outcomes:Array.from({length:2},()=>status==='equal'?{direction:0,reasons:['equal_measured_outcomes']}:status==='unknown'?{error:'continuation_budget'}:
   {direction:status==='improved'?1:-1,reasons:['terminal_outcome']})}))}});
}
