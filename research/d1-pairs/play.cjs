const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const {feature,context,candidateChoice,validModel}=require('../../ui/learning-policy-runtime.mjs')
const {decks:defaults}=require('../prebattle-input.json')

const bundle=fs.readFileSync('ui/engine.bundle.js','utf8')
const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex')
const engineVersion=hash(bundle),meta={engineVersion,regulation:'H/I/J',basePolicy:hash(JSON.stringify({engineVersion,policy:'chooseTacticalCandidate'}))}
const math=Object.create(Math),ctx={window:{},Math:math,performance,console,setTimeout}
const guard="actor==='ai'&&!g.onlineSeatSymmetric"
assert(bundle.includes(guard))
vm.runInNewContext(bundle.replaceAll(guard,"(actor==='ai'||actor==='you')&&!g.onlineSeatSymmetric"),ctx)
const E=ctx.window.Pokeca
async function play(mode,i,seat,model,decks=defaults){
 assert(decks.length===2&&decks.every(d=>['saved','tournament'].includes(d.source)&&d.cards.reduce((n,c)=>n+c.count,0)===60))
 if(model)assert(validModel(model,meta))
 let seed=110003+i*7919,x=seed
 const rng=math.random=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296)
 const b=E.createReferenceValidationMatch({decks},{rng,firstPlayer:i%2?'ai':'you',firstDeck:0})
 assert(b.ok)
 let game=b.game,changes=0
 const times=[[],[]],prior=[],port=E.createUIPort({getGame:()=>game,setGame:g=>game=g})
 assert(port.loadGame(game).ok)
 for(let j=0;j<600&&game.status==='active';j++){
  const id=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer,n=Number(id===seat)
  const result=await E.chooseAndDispatch(port,id,q=>{
   const o=q.observation
   assert(!Object.hasOwn(o,'referenceRngState')&&o.players.every(p=>
    !p.deck?.length&&!p.prizeCards?.length&&(p.id===id||(!p.hand?.length&&!p.strategyDeckProfile))))
   const t=performance.now()
   const a=mode==='pro'?E.chooseTeacherProCandidate(q,{onProgress(){},expired:()=>performance.now()-t>=800}):E.chooseTacticalCandidate({...q,priorStrategy:prior[n]})
   const r=E.getStrategicDecisionReceipt(a),line=r?.line,destination=line?.main||r?.plan?.primary?.destination
   if(r)prior[n]=line?{destination,line}:destination?{destination}:undefined
   if(!model&&a.type==='attach_energy'){
    const phase=context(q.observation,id,r),from=feature(q.observation,id,a,r)
    if(phase&&from&&r?.attachment?.reason)for(const alt of q.legalActions){
     const to=feature(q.observation,id,alt,r)
     if(to&&alt.cardIndex===a.cardIndex&&JSON.stringify(from)!==JSON.stringify(to))console.log(JSON.stringify({phase,purpose:r.attachment.reason,from,to}))
    }
   }
   const chosen=n&&model?candidateChoice(q,a,r,model,(o,id,acts)=>{
    const start=performance.now()
    return E.publicTerminalSafety(o,id,acts,{expired:()=>performance.now()-start>=80})
   },meta):a
   times[n].push(performance.now()-t)
   if(chosen!==a)changes++
   assert(q.legalActions.some(v=>v===chosen||JSON.stringify(v)===JSON.stringify(chosen)),chosen.type)
   return chosen
  })
  assert(result.ok&&!result.aiDiagnostic.truncated,JSON.stringify(result.errors))
 }
 assert.equal(game.status,'finished')
 return {mode,seed,seat,changes,times,result:game.winner==null?'D':game.winner===seat?'W':'L'}
}
module.exports={play,meta}
if(require.main===module)play('standard',+process.argv[2],'ai').catch(e=>{console.error(e);process.exitCode=1})
