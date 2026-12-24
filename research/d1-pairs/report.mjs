// Preview-only. Results from a single training matchup can never be approved.
import fs from 'node:fs'
import {collect,identity} from './evidence.mjs'
import {meta} from './play.cjs'
const dir=process.argv[2]
const {decks}=JSON.parse(fs.readFileSync('research/prebattle-input.json'))
const {model,summary,decision,evidence}=collect(dir,meta,[decks],decks.map(identity))
const games=evidence.games.map(({mode,seed,candidateSeat,result,decisionMs})=>{
 const i=(seed-110003)/7919
 const {changes,times}=JSON.parse(fs.readFileSync(dir+'/'+mode+i+candidateSeat+'.json'))
 return [mode,seed,candidateSeat,result,changes,times[0].length,decisionMs.length]
})
console.log(JSON.stringify({
 scenario:'Pilot only. Prioritize a primary attacker using alternative targets from tournament self-play, no live D1 data.',
 decks:decks.map(d=>d.name),model,summary,decision,
 columns:['mode','seed','candidateSeat','result','changed','baselineActions','candidateActions'],games
},null,1))
