import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const p95=times=>times.sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1];
function signTest(w,l){
 const n=w+l;
 let term=2**-n,p=term;
 for(let k=1;k<=l;k++){term*=(n-k+1)/k;p+=term;}
 return Math.min(1,p);
}
// Only the local runner supplies evidence. Public records cannot set results.
export function assess(games,training,start){
 const failures=[],modes={};
 if(!Array.isArray(games)||games.length!==96||training.length!==2||!training.every(digest))
  return {adopt:false,failures:['incomplete']};
 const fixtures=new Map();
 for(const mode of ['standard','pro']){
  const rows=games.filter(g=>g.mode===mode);
  const pairs=new Map(),matchups=new Set();
  const times=[],oldTimes=[],total=[],oldTotal=[];
  let wins=0,losses=0,pairWins=0,pairLosses=0,changes=0,timeouts=0,oldTimeouts=0,illegal=0;
  for(const g of rows){
   if(!Number.isSafeInteger(g.seed)||g.seed<start||g.seed>=start+24||
     !['ai','you'].includes(g.seat)||!['W','L','D'].includes(g.result)||
     !Array.isArray(g.decks)||g.decks.length!==2||g.decks.some(d=>!digest(d)||training.includes(d))||
     ![g.ms,g.otherMs,g.totalMs,g.otherTotal].every(a=>Array.isArray(a)&&a.length&&a.every(t=>Number.isFinite(t)&&t>=0))||
     g.ms.length!==g.totalMs.length||g.otherMs.length!==g.otherTotal.length||g.ms.length+g.otherMs.length!==g.steps||
     ![g.illegal,g.changes,g.timeouts,g.otherTimeouts].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=g.steps)||
     g.changes>g.ms.length||g.timeouts>g.ms.length||g.otherTimeouts>g.otherMs.length){
    failures.push('invalid game');continue;
   }
   const fixture=hash(JSON.stringify([...g.decks].sort()));
   if(fixtures.has(g.seed)&&fixtures.get(g.seed)!==fixture)failures.push('different decks');
   fixtures.set(g.seed,fixture);matchups.add(fixture);
   const pair=pairs.get(g.seed)||new Map();
   if(pair.has(g.seat))failures.push('duplicate seat');
   pair.set(g.seat,g.result);pairs.set(g.seed,pair);
   wins+=Number(g.result==='W');losses+=Number(g.result==='L');
   times.push(...g.ms);oldTimes.push(...g.otherMs);total.push(...g.totalMs);oldTotal.push(...g.otherTotal);
   changes+=g.changes;timeouts+=g.timeouts;oldTimeouts+=g.otherTimeouts;illegal+=g.illegal;
  }
  for(const pair of pairs.values()){
   const score=[...pair.values()].reduce((n,r)=>n+(r==='W'?1:r==='L'?-1:0),0);
   if(score>0)pairWins++;if(score<0)pairLosses++;
  }
  const p=signTest(pairWins,pairLosses);
  if(rows.length!==48||matchups.size<2||pairs.size!==24||[...pairs.values()].some(p=>p.size!==2))failures.push(mode+': unpaired');
  if(illegal||!times.length||p95(times)>950||p95(total)>2000||timeouts>oldTimeouts+1)failures.push(mode+': safety or latency');
  if(mode==='standard'&&changes)failures.push('standard isolation');
  if(mode==='pro'&&(!changes||wins<=losses||p>.05))failures.push('improvement not established');
  modes[mode]={wins,losses,draws:rows.length-wins-losses,winRate:wins/rows.length,pairWins,pairLosses,p,changes,illegal,
   actions:times.length,oldActions:oldTimes.length,p95:p95(times),oldP95:p95(oldTimes),withMenuP95:p95(total),
   oldWithMenuP95:p95(oldTotal),timeouts,oldTimeouts};
 }
 return {adopt:!failures.length,failures,modes};
}
