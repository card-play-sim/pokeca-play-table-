set -eu
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
ls scripts | grep -E 'pwa|bundle'
node <<'JS'
const fs=require('fs')
require('./research/teacher-ai/teacher-real-match-smoke.cjs').loadTournamentDecks().then(decks=>{
 const records=[...require('./data/effect-extensions/compiled.json').records,...require('./data/reference-effects/plans.json').records]
 const ids=new Set(decks.flatMap(d=>d.cards.map(c=>c.referenceOfficialCardId)))
 fs.writeFileSync('research/prebattle-input.json',JSON.stringify({decks,records:records.filter(r=>ids.has(String(r.officialCardId))).map(({officialCardId,deckName,category,mainPlan,facts,attacks,abilities})=>({officialCardId,deckName,category,mainPlan,facts,attacks,abilities}))}))
})
JS
git add research/prebattle-input.json
git commit -m 'Capture verified tournament inputs for comparison'
git push origin HEAD:research/prebattle-plan-20261223
