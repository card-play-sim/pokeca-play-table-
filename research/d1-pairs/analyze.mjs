import {validate} from '../shared-learning/validate-summary.mjs'
import {createHash} from 'node:crypto'
export const hash=x=>createHash('sha256').update(x).digest('hex')
export const sql='SELECT rowid AS cursor,payload FROM learning_matches WHERE rowid > ? ORDER BY rowid LIMIT 32'
const target=f=>({role:f.role,position:f.position,energyCount:f.energyCount})
const board=(a,b,c,d)=>[a,b,c,d].join('/')
const attack=t=>['attack','effect_attack'].includes(t)?'attack_turn':t
const energy=p=>p?p.length-3:null
function online(row,d,i){
 const seat=d.actor==='host'?0:1,enemy=1-seat
 const [own,opp]=[d.before[seat],d.before[enemy]]
 const t=d.selection[1]
 const card=t&&t[0]===seat?own[1+t[1]]:null
 const chosen=d.chosenType==='attach_energy'&&card?
  {position:t[1]?'bench':'active',energyCount:Math.min(3,energy(card))}:null
 // Follow a contiguous public sequence, never bridge a sampled-out action.
 const route=[]
 for(let j=i+1;j<row.decisions.length&&j<=i+16;j++){
  const n=row.decisions[j]
  if(n.seq!==row.decisions[j-1].seq+1||n.turn!==d.turn||n.actor!==d.actor)break
  route.push(attack(n.chosenType))
  if(route.at(-1)==='attack_turn')break
 }
 const after=d.after[seat],other=d.after[enemy]
 const facts=p=>p.slice(1).map(c=>c?[c[2]-c[1],energy(c)]:null)
 return {board:board(own[0],opp[0],own.length-2,opp.length-2),action:attack(d.chosenType),
  chosen,reason:null,legal:null,route,publicBefore:[facts(own),facts(opp)],publicAfter:[facts(after),facts(other)],
  inference:chosen&&route.includes('attack_turn')?'possible_attack_setup':'unknown',
  delta:own[0]-after[0]-opp[0]+other[0],window:'immediate',
  ending:row.winner==='draw'?'draw':row.winner===d.actor?'win':'loss'}
}
// AI summaries contain the confirmed AI actions only. This sequence may
// omit other effects and is never treated as a full replay.
function aiRoute(decisions,i){
 const route=[]
 for(const next of decisions.slice(i+1,i+17)){
  if(next.turn!==decisions[i].turn)break
  route.push(next.chosenType)
  if(next.chosenType==='attack_turn')break
 }
 return route
}
export function decode(raw,meta){
 try{
  if(typeof raw!=='string'||Buffer.byteLength(raw)>32768)return
  const row=JSON.parse(raw)
  if(!validate(row)||row.regulation!==meta.regulation||row.ending==='concession'||row.ending==='unknown')return
  const id=hash(row.matchId)
  if(row.schema===3&&row.source==='human_online'&&row.aiVersion===hash('human-online-v1'))
   return {id,human:true,version:row.engineVersion,steps:row.decisions.map((d,i)=>online(row,d,i))}
  if(row.schema!==2||row.engineVersion!==meta.engineVersion||row.aiVersion!==hash('standard:'+meta.engineVersion))return
  return {id,human:false,steps:row.decisions.map((d,i)=>({
   board:board(d.ownPrizes,d.opponentPrizes,d.ownBench,d.opponentBench),phase:d.phase,
   action:d.chosenType,reason:d.reasonCode,legal:d.legalTypes,route:aiRoute(row.decisions,i),window:d.resultWindow,
   delta:d.ownPrizes-d.nextOwnPrizes-d.opponentPrizes+d.nextOpponentPrizes,ending:row.ending,
   chosen:d.attachment&&target(d.attachment.chosen),options:d.attachment?.alternatives.map(target)??[]
  }))}
 }catch{return}
}
const score=d=>({win:1,draw:0,loss:-1}[d.ending])
const slot=f=>f&&[f.position,f.energyCount].join('/')
const mean=a=>a.reduce((s,d)=>s+score(d),0)/a.length
export function mine(records,meta){
 const groups=new Map(),votes=new Map(),reasons={},actions={},outcomes={},seen=new Set(),hypotheses=[]
 let compared=0,humans=0,paths=0
 const versions=new Set(records.filter(r=>r.human).map(r=>r.version))
 for(const r of records){
  if(seen.has(r.id))continue
  seen.add(r.id)
  if(r.human)humans++
  for(const d of r.steps){
   const k=r.human?'human:inferred:'+d.inference:'standard:recorded:'+d.reason
   reasons[k]=(reasons[k]||0)+1
   const outcome=outcomes[k+'/'+d.window]??={attempts:0,attackLater:0,wins:0,losses:0,netPrizes:0}
   outcome.attempts++
   if(d.ending==='win')outcome.wins++
   if(d.ending==='loss')outcome.losses++
   if(d.window!=='unknown')outcome.netPrizes+=d.delta
   if(d.route.includes('attack_turn')){paths++;outcome.attackLater++}
   const name=(r.human?'human:':'standard:')+d.action+'/'+d.window
   const s=actions[name]??={count:0,netPrizes:0,score:0}
   s.count++;if(d.window!=='unknown')s.netPrizes+=d.delta;s.score+=score(d)
   if(!groups.has(d.board))groups.set(d.board,[new Map(),new Map()])
   const bucket=groups.get(d.board)[Number(r.human)]
   // One independent vote per board and match. Discard contradictory seat outcomes.
   if(!bucket.has(r.id))bucket.set(r.id,d)
   else if(bucket.get(r.id)?.ending!==d.ending)bucket.set(r.id,null)
  }
 }
 for(const [context,buckets] of groups){
  const [ai,human]=buckets.map(b=>[...b.values()].filter(Boolean))
  if(ai.length<3||human.length<3||versions.size!==1)continue
  compared++
  for(const action of new Set(human.map(d=>d.action))){
   const h=human.filter(d=>d.action===action),a=ai.filter(d=>d.legal.includes(action)&&d.action!==action)
   if(h.length>=3&&a.length>=3&&mean(h)>mean(a))
    hypotheses.push({context,action,human:h.length,standard:a.length,gap:mean(h)-mean(a)})
  }
  // Avoid transferring a correlation to a different phase, role or purpose.
  const qualified=new Map()
  for(const a of ai){
   const id=JSON.stringify([a.phase,a.reason,a.chosen,a.options])
   qualified.set(id,(qualified.get(id)||0)+1)
  }
  for(const a of ai){
   if(qualified.get(JSON.stringify([a.phase,a.reason,a.chosen,a.options]))<3)continue
   if(!a.chosen||!['develop_attack','complete_attack','develop_evolution','excess','other_effect'].includes(a.reason)||
    !['setup','exchange'].includes(a.phase))continue
   for(const to of a.options){
    if(slot(to)===slot(a.chosen)||a.options.filter(f=>slot(f)===slot(to)).length!==1)continue
    const peers=human.filter(h=>h.chosen&&slot(h.chosen)===slot(to))
    if(peers.length<3||peers.length*2<=human.length)continue
    const rule={phase:a.phase,purpose:a.reason,from:a.chosen,to}
    const k=JSON.stringify(rule),v=votes.get(k)||{rule,gain:0,n:0}
    v.gain+=mean(peers)-score(a);v.n++;votes.set(k,v)
   }
  }
 }
 const rules=[...votes.values()].filter(v=>v.n>=3&&v.gain/v.n>0.1).sort((a,b)=>b.gain-a.gain).slice(0,32).map(v=>v.rule).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'))
 return {humans,standard:seen.size-humans,compared,paths,reasons,outcomes,actions,hypotheses,versions:versions.size,
  model:{schema:1,...meta,rules,approved:false}}
}
