// Conservative, offline candidate-adoption gate. The measurement harness (not
// clients or the shared DB) supplies the signed/verified evidence to this gate.
// No arbitrary action list or code is accepted from the database.
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const regulation=x=>typeof x==='string'&&/^([A-Z]\/){1,5}[A-Z]$/.test(x);
const choose=(n,k)=>{let a=1;for(let i=1;i<=k;i++)a=a*(n-i+1)/i;return a;};
function signTest(wins,losses){const n=wins+losses;if(!n)return 1;let p=0;for(let i=wins;i<=n;i++)p+=choose(n,i)*2**(-n);return Math.min(1,p);}
function evaluateMode(rows,mode,holdout){
 const failures=[];const games=rows.filter(r=>r.mode===mode);
 const groups=new Map();let wins=0,losses=0,draws=0;const times=[];
 for(const g of games){
  if(!Number.isSafeInteger(g.seed)||!['ai','you'].includes(g.candidateSeat)||!['W','L','D'].includes(g.result)||
     g.executionErrors!==0||g.illegalActions!==0||g.privacyViolations!==0||!sha(g.deckPairFingerprint)||
     !holdout.has(g.deckPairFingerprint)||!Array.isArray(g.decisionMs)||!g.decisionMs.length||
     g.decisionMs.some(ms=>typeof ms!=='number'||!Number.isFinite(ms)||ms<0)){
   failures.push('invalid game evidence');continue;
  }
  const k=g.deckPairFingerprint+':'+g.seed;
  const p=groups.get(k)||new Map();if(p.has(g.candidateSeat))failures.push('duplicate seat');
  p.set(g.candidateSeat,g.result);groups.set(k,p);
  if(g.result==='W')wins++;else if(g.result==='L')losses++;else draws++;
  times.push(...g.decisionMs);
 }
 if(games.length<48||groups.size<24||[...groups.values()].some(p=>p.size!==2))failures.push('48 games / 24 paired seeds required');
 if(new Set(games.map(g=>g.deckPairFingerprint)).size<2)failures.push('two distinct holdout matchups required');
 let pairWins=0,pairLosses=0;
 const score=x=>x==='W'?1:x==='L'?-1:0;
 for(const p of groups.values()){if(p.size!==2)continue;const s=score(p.get('ai'))+score(p.get('you'));if(s>0)pairWins++;else if(s<0)pairLosses++;}
 const pValue=signTest(pairWins,pairLosses);
 if(wins<=losses||pValue>0.05)failures.push('improvement not established');
 const p95=times.length?[...times].sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]:Infinity;
 if(p95>2000)failures.push('p95 exceeds 2s');
 return {mode,games:games.length,wins,losses,draws,pairWins,pairLosses,pValue,p95Ms:Number.isFinite(p95)?p95:null,failures};
}
export function evaluate(evidence,current){
 const failures=[];
 if(!evidence||!current||!sha(current.engineVersion)||!sha(current.policyVersion)||!regulation(current.regulation)||
    evidence.baseEngine!==current.engineVersion||evidence.basePolicy!==current.policyVersion||evidence.regulation!==current.regulation||
    !sha(evidence.candidatePolicy)||evidence.candidatePolicy===current.policyVersion)failures.push('incompatible version or regulation');
 if(!evidence?.verifiedByLocalHarness||!evidence?.correctnessPassed||!evidence?.regressionsPassed)failures.push('unverified or regression failed');
 const training=new Set(evidence?.trainingDeckPairFingerprints||[]),holdout=new Set(evidence?.holdoutDeckPairFingerprints||[]);
 if(holdout.size<2||[...holdout].some(k=>!sha(k)||training.has(k)))failures.push('holdout matchups must be independent');
 const known=new Set(evidence?.trainingDeckFingerprints||[]),mapping=evidence?.holdoutMatchups||[];
 if(!known.size||[...known].some(k=>!sha(k))||!Array.isArray(mapping)||mapping.length!==holdout.size||
    new Set(mapping.map(m=>m.pair)).size!==holdout.size||mapping.some(m=>!holdout.has(m.pair)||!Array.isArray(m.decks)||m.decks.length!==2||m.decks.some(d=>!sha(d)||known.has(d))))
  failures.push('unseen deck identities must be verified independently');
 const rows=Array.isArray(evidence?.games)?evidence.games:[];
 const modes=['standard','pro'].map(mode=>evaluateMode(rows,mode,holdout));
 return {adopt:!failures.length&&modes.every(m=>!m.failures.length),candidatePolicy:evidence?.candidatePolicy??null,failures,modes};
}
