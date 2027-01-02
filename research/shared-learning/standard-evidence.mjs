import {createHash} from 'node:crypto';
import {LEARNING_RULES} from './learning-rules.mjs';
import {validTrainingDecks} from './pro-evidence.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
// Anchor gate for the standard side (ホタさん, 2026-12-28 13:03 JST:
// "候補はプロへ門なし・標準へは10戦全勝で反映"). The standard
// candidate is installed only when it wins ALL of its check games
// against the frozen anchor (LEARNING_RULES.standard.candidateGate):
// the games are standard-mode games where the challenger side is the
// current build's standard AI carrying the candidate and the other
// side is the frozen anchor build's standard AI (standard-match.mjs).
// A draw is not a win; 9-1 is not installed. Structural floors are
// separate from the win condition and always apply: zero illegal
// actions, and the candidate must actually change at least one
// decision (a profile that changes nothing has no evidence behind
// it). Every number is read from learning-rules.mjs.
const G=LEARNING_RULES.standard.candidateGate, GAMES=G.games, PAIRS=GAMES/2, F=G.hardFloors;
export function assessStandardCheck(games,training,start){
 const bases=(Array.isArray(start)?start:[start]).filter(Number.isSafeInteger);
 const failures=[];
 if(!Array.isArray(games)||bases.length!==1||games.length!==GAMES||!validTrainingDecks(training))
  return {adopt:false,failures:['incomplete'],stage:'anchor'};
 const base=bases[0];
 const pairs=new Map(),fixtures=new Map(),matchups=new Set();
 let wins=0,losses=0,changes=0,illegal=0;
 for(const g of games){
  if(!Number.isSafeInteger(g.seed)||g.seed<base||g.seed>=base+PAIRS||
    g.mode!=='standard'||!['ai','you'].includes(g.seat)||!['W','L','D'].includes(g.result)||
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
  changes+=g.changes;illegal+=g.illegal;
 }
 if(pairs.size!==PAIRS||matchups.size<2||[...pairs.values()].some(pr=>pr.size!==2))failures.push('standard: unpaired');
 if(illegal>F.maxIllegal)failures.push('standard: illegal actions');
 if(F.mustChangeDecisions&&!changes)failures.push('standard: no changed decisions');
 if(wins!==GAMES||losses!==0)failures.push('standard: not a clean sweep');
 const modes={standard:{wins,losses,draws:games.length-wins-losses,winRate:games.length?wins/games.length:0,changes,illegal}};
 return {adopt:!failures.length,failures,modes,stage:'anchor',anchor:G.anchor};
}
