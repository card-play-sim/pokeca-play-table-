set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
trap 'if [ $? -ne 0 ]; then git add -f research/prebattle-error.txt; git commit -m "Report validation failure"; git push origin HEAD:research/prebattle-plan-20261223; fi' EXIT
exec 2>research/prebattle-error.txt
echo $GITHUB_RUN_ID >&2
cat >>tests/prebattle.test.cjs <<'TEST'

// Restrict an opening menu to the two alternatives being tested.
// Use the canonical public observation, energy card and bench slot.
let tested=false;
for(let seed=1;seed<=128&&!tested;seed++){
 let x=seed;
 const rng=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
 const game=E.createReferenceValidationMatch({decks:[decks[0],noPsi]},{firstPlayer:'ai',rng}).game;
 const side=game.players.find(p=>p.id==='ai');
 if(!side.bench.some(c=>c.name==='ラティアスex')&&side.bench.length<5){
   const index=side.deck.findIndex(c=>c.name==='ラティアスex');
   if(index>=0){
     const [card]=side.deck.splice(index,1);
     side.bench.push({...card,cardId:card.id,damage:0,enteredTurn:0,energyCards:[],energies:[]});
   }
 }
 const slot=side.bench.findIndex(c=>c.name==='ラティアスex');
 if(slot<0)continue;
 const input=E.getAIPolicyOptions(game,'ai');
 assert(!input.observation.players.find(p=>p.id==='you').strategyDeckProfile);
 const bad=input.legalActions.find(a=>a.type==='attach_energy'&&a.target===slot);
 const pass=input.legalActions.find(a=>a.type==='end_turn');
 if(!bad||!pass)continue;
 const q={...input,legalActions:[bad,pass]};
 assert.equal(E.chooseTacticalCandidate(q).type,'end_turn');
 assert.equal(E.chooseTeacherProCandidate(q,{expired:()=>false,onProgress:()=>{}}).type,'end_turn');
 assert.equal(q.legalActions.length,2);
 tested=true;
}
assert(tested,'expected an opening with a bench attachment candidate');

TEST
node tests/prebattle.test.cjs >/tmp/plans
cmp /tmp/plans research/prebattle-results.json
node scripts/sync-reference-effects.cjs --check
node scripts/build-pwa-release.cjs --check
node --check ui/deck-home.js
node --check engine/pokeca_ai_strategy.cjs
git add tests/prebattle.test.cjs
git rm --ignore-unmatch -f research/prebattle-error.txt
git commit -m 'Exercise both live policy entries against the impossible bench attachment and check private profile isolation'
git push origin HEAD:research/prebattle-plan-20261223
