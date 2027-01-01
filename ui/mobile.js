'use strict';
window.PokecaMobileBuild='267';
(() => {
  const $=id=>document.getElementById(id), clone=x=>JSON.parse(JSON.stringify(x));
  const idOf=c=>c?.id || c?.cardId;
  // Public play uses the strengthened standard policy. Keep opt-in training
  // diagnostics and stored profiles intact without exposing them in ordinary play.
  const showAITraining=new URLSearchParams(location.search).get('aiTraining')==='1';
  const halfLabel=card=>({left:'左',right:'右'})[card?.validationReference?.combinedHalf]||'';
  const battleCardName=card=>(card?.name||'カード')+(halfLabel(card)?'（'+halfLabel(card)+'）':'');
  const esc=x=>String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const symbols={'水':'💧','炎':'🔥','草':'✦','超':'◉','悪':'◐','雷':'ϟ','闘':'◆','鋼':'⬡'};
  let proConfig=null,proSession=null,proReceipts=[],proWorker=null;
  let standardReceiptSession=null,standardReceipts=[];
  // Candidate learning is read only, bound to a verified engine version and
  // pinned for a new standard match. The server may be unconfigured; base AI
  // remains unchanged. Never fetch a model while a battle is running.
  let teacherRuntime=null,teacherKey=null,proDispatch=false;
  const proTag=(key,version)=>'pro:'+key.engineVersion+(version===key.basePolicy?'':':'+version);
  let learningRuntime=null,learningModule=null,learningWarm=null,learningEngine=null,learningClient=null,learningBasePolicy=null;
  let teacherProfileRefresh='unavailable';
  const learningIdle=()=>!aiPracticeRunning&&!trainingBusy&&(emptyBoard||view().status!=='active');
  // Pages branch aliases and deployment hashes are generated under the same
  // project domain. Never authorize unrelated Pages projects or old hosts.
  function learningOriginAllowed(origin){
    try{
      const u=new URL(origin);
      return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&u.origin===origin&&
        (u.hostname==='pokeca-play-table.pages.dev'||/^[a-z0-9-]+\.pokeca-play-table\.pages\.dev$/.test(u.hostname));
    }catch(_){return false;}
  }
  // The restored recorder must use the *installed* engine and Worker,
  // not an old match's pinned teacher policy. Both construction paths share
  // this lookup; a release mismatch is held by the replay Worker.
  async function tacticalReleaseCompatibility(){
    const state=window.PokecaUpdateStatus;
    if(!state?.coherent||!learningModule)return null;
    const files=Object.entries(state.releaseFiles||{});
    const engineVersion=files.find(([key])=>key.split('?')[0].endsWith('/engine.bundle.js'))?.[1];
    const workerDigest=files.find(([key])=>key.split('?')[0].endsWith('/teacher-pro-worker.js'))?.[1];
    if(!/^[a-f0-9]{64}$/.test(engineVersion||'')||!workerDigest)return null;
    const teacher=await learningModule.proCompatibility(engineVersion,workerDigest);
    if(!teacher||state!==window.PokecaUpdateStatus||!state.coherent)return null;
    return {build:window.PokecaMobileBuild,engineVersion,proVersion:teacher.engineVersion};
  }
  async function warmLearningProfile(){
    if(!learningOriginAllowed(location.origin)||!learningIdle())return;
    const state=window.PokecaUpdateStatus;
    const engineVersion=Object.entries(state?.releaseFiles||{}).find(([key])=>/\bui\/engine\.bundle\.js(?:\?|$)/.test(key))?.[1];
    if(!state?.coherent||!/^([a-f0-9]{64})$/.test(engineVersion||''))return;
    if(learningWarm)return learningWarm;
    learningWarm=(async()=>{
      try{
        if(learningEngine!==engineVersion||!learningRuntime){
          const module=await import('./learning-policy-runtime.mjs');
          const basePolicy=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({engineVersion,policy:'chooseTacticalCandidate'})))),x=>x.toString(16).padStart(2,'0')).join('');
          if(!learningIdle())return;
          learningModule=module;learningEngine=engineVersion;learningBasePolicy=basePolicy;
          const client=await import('./learning-client.mjs?build='+window.PokecaMobileBuild);
          if(!learningIdle())return;
          learningClient=client.createLearningClient({store:client.openLearningStore(indexedDB),storage:localStorage,origin:location.origin,idle:learningIdle,tacticalCompatibility:tacticalReleaseCompatibility});
          learningRuntime=module.createApprovedRuntime({compatibility:{regulation:'H/I/J',engineVersion,basePolicy},
            idle:learningIdle,loadManifest:module.approvedProfileLoader(location,(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(1200)})),
            gate:(observation,actor,actions)=>{const t=performance.now();return Pokeca.publicTerminalSafety(observation,actor,actions,{expired:()=>performance.now()-t>=80});}});
        }
        const workerDigest=Object.entries(state.releaseFiles).find(([key])=>key.split('?')[0].endsWith('/teacher-pro-worker.js'))?.[1];
        const teacher=await learningModule.proCompatibility(engineVersion,workerDigest);
        if(!learningIdle())return;
        if(teacher?.engineVersion!==teacherKey?.engineVersion){
          teacherKey=teacher;
          teacherRuntime=teacher?learningModule.createApprovedRuntime({compatibility:teacher,idle:learningIdle,
            loadManifest:learningModule.approvedProfileLoader(location,(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(1200)}))}):null;
        }
        // Only the authenticated same-origin status response enables shared
        // recording and next-match profiles. A disabled preview/prod server
        // must not leave a previously loaded profile available.
        const enabled=await learningClient?.authorize();
        if(enabled&&learningIdle()){
          const [teacherResult]=await Promise.all([teacherRuntime?.refresh(),learningRuntime.refresh()]);
          teacherProfileRefresh=teacherResult?.status||'unavailable';
          if(onlineSession?.pkg?.stage==='finished')void learningClient.finishOnline(onlineSession.pkg,window.PokecaMobileBuild).then(()=>learningClient.flush()).catch(()=>{});
          if(learningIdle())void learningClient.flush().catch(()=>{});
        }else{learningRuntime.clearAvailable();teacherRuntime?.clearAvailable();teacherProfileRefresh='unavailable';}
      }catch(_){teacherProfileRefresh='unavailable';/* optional research profile must not interrupt a match */}
      finally{learningWarm=null;}
    })();
    return learningWarm;
  }

  // Prepare a completely separate next-match runtime. A worker update,
  // save or cancellation during the network wait must never overwrite
  // the currently saved match's old pin/record. Adopt only after the
  // exact-release gate succeeds and the new game actually loads.
  async function warmForNewMatch(){
    if(!learningOriginAllowed(location.origin))return null;
    const state=window.PokecaUpdateStatus,files=Object.entries(state?.releaseFiles||{});
    const engineVersion=files.find(([key])=>key.split('?')[0].endsWith('/engine.bundle.js'))?.[1];
    const workerDigest=files.find(([key])=>key.split('?')[0].endsWith('/teacher-pro-worker.js'))?.[1];
    if(!state?.coherent||!/^([a-f0-9]{64})$/.test(engineVersion||'')||!workerDigest)return null;
    let preparing=true;
    const idle=()=>preparing?(!aiPracticeRunning&&!trainingBusy):learningIdle();
    try{
      const module=await import('./learning-policy-runtime.mjs'),client=await import('./learning-client.mjs?build='+window.PokecaMobileBuild);
      const basePolicy=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({engineVersion,policy:'chooseTacticalCandidate'})))),x=>x.toString(16).padStart(2,'0')).join('');
      const teacher=await module.proCompatibility(engineVersion,workerDigest);
      const recorder=client.createLearningClient({store:client.openLearningStore(indexedDB),storage:localStorage,origin:location.origin,idle,tacticalCompatibility:tacticalReleaseCompatibility});
      const loadManifest=module.approvedProfileLoader(location,(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(1200)}));
      const standard=module.createApprovedRuntime({compatibility:{regulation:'H/I/J',engineVersion,basePolicy},idle,loadManifest,
        gate:(observation,actor,actions)=>{const t=performance.now();return Pokeca.publicTerminalSafety(observation,actor,actions,{expired:()=>performance.now()-t>=80});}});
      const pro=teacher?module.createApprovedRuntime({compatibility:teacher,idle,loadManifest}):null;
      let status='unavailable';
      if(await recorder.authorize()&&idle()){
        const [result]=await Promise.all([pro?.refresh(),standard.refresh()]);
        status=result?.status||'unavailable';
      }
      return {learningModule:module,learningClient:recorder,learningRuntime:standard,learningEngine:engineVersion,learningBasePolicy:basePolicy,teacherRuntime:pro,teacherKey:teacher,teacherProfileRefresh:status};
    }catch(_){return null;}
    finally{preparing=false;}
  }
  function adoptNewMatchLearning(prepared){
    // Do not label a new match using an old restored session's generation.
    ({learningModule,learningClient,learningRuntime,learningEngine,learningBasePolicy,teacherRuntime,teacherKey,teacherProfileRefresh}=prepared||
      {learningModule:null,learningClient:null,learningRuntime:null,learningEngine:null,learningBasePolicy:null,teacherRuntime:null,teacherKey:null,teacherProfileRefresh:'unavailable'});
  }
  function standardChoice(input,session){
    if(standardReceiptSession!==session){standardReceiptSession=session;standardReceipts=[];}
    const last=standardReceipts.at(-1);
    const intent=last?.line?{destination:last.line.main,line:last.line}:priorStrategy(last);
    const baseline=Pokeca.chooseTacticalCandidate({...input,priorStrategy:intent});
    let action=baseline,receipt=Pokeca.getStrategicDecisionReceipt?.(baseline);
    try{
      const preferred=learningRuntime?.choose(session,input,baseline,receipt);
      if(preferred&&preferred!==baseline&&input.legalActions.includes(preferred)){
        const f=learningModule.feature(input.observation,input.observation.turnPlayer,preferred,receipt);
        if(f){action=preferred;receipt={...receipt,reason:'validated_experience',attachment:{...f,reason:'verified_experience'},baselineAttachment:receipt?.attachment,learningPolicy:learningRuntime.version(session)};}
      }
    }catch(_){/* canonical baseline is still legal */}
    try{learningClient?.capture(session,input,action,receipt,intent);}catch(_){/* recording must not stop the AI */}
    if(receipt){standardReceipts.push({turnNumber:input.observation.turnNumber,...receipt});if(standardReceipts.length>2000)standardReceipts.shift();}
    return action;
  }
  function winLinePanel(){
    if(!validationUI||standardReceiptSession!==port.getSessionId())return '';
    const latest=standardReceipts.at(-1),line=latest?.line;
    if(!line)return '<p>標準AIの計画はまだありません。</p>';
    const style={control:'妨害',aggro:'速攻',balanced:'バランス',evolution:'進化'}[line.style];
    const status={ready:'攻撃準備完了',build:'育成中',recover:'立て直し中',stranded:'代替ルート待ち'}[line.status];
    const reason={opening:'初期計画',exhausted:'主軸の育成が困難',race:'相手の勝利が近い',available:'新しいルートを確保'}[line.cause];
    const secondary=line.backup?line.backup+(line.secondary==='decoy'?'（おとり）':'（切り替え先）'):'同じ系統の後続';
    return '<section id="ai-win-line" class="log-overview"><strong>標準AIの勝ち筋 · '+esc(style)+'型</strong>'+
      '<p>'+esc('計画 '+line.revision+' ／ '+reason+' ／ '+status+'（ターン '+latest.turnNumber+' 判断時）')+'</p>'+
      '<p>'+esc(line.path.join(' → ')+' ／ 目標ターン '+line.deadline+' ／ 残り進化 '+line.steps+'・必要エネ '+line.need)+'</p>'+
      '<p>'+esc('サイド '+line.prizeOrder.join(' → ')+' ／ 次の目標 '+line.nextPrize+'枚')+'</p>'+
      '<p>'+esc('第2軸 '+secondary)+'</p></section>';
  }
  function priorStrategy(receipt){
    const destination=(receipt?.strategy||receipt)?.plan?.primary?.destination;
    const route=receipt?.route;
    return typeof destination==='string'&&destination.length<=100?
      {destination,...(typeof route==='string'&&/^[a-z_]{1,32}$/.test(route)?{route}:{})}:undefined;
  }
  const proVersion='teacher-pro-private-v3';
  const isProMatch=()=>proConfig?.version===proVersion&&proSession===port?.getSessionId();
  function proResumeSnapshot(){const snapshot=port.getResumeSnapshot();if(isProMatch())snapshot.uiAIPro={...clone(proConfig),receipts:clone(proReceipts)};else if(standardReceiptSession===port.getSessionId())snapshot.uiAIStrategy={receipts:clone(standardReceipts)};return snapshot;}
  function validProConfig(config){return [proVersion,'teacher-pro-public-v2','teacher-pro-20261210-v1'].includes(config?.version);}
  let proRequestId=0;
  function stopProWorker(){proWorker?.terminate();proWorker=null;}
  function assertProPublicObservation(observation){
    const actor=observation?.pendingPrizeSelection?.playerId||observation?.pendingReferenceChoice?.playerId||observation?.turnPlayer;
    if(actor!=='ai'||observation?.status!=='active'||!Array.isArray(observation.players)||
       observation.players.length!==2||new Set(observation.players.map(p=>p.id)).size!==2||
       !observation.players.every(p=>['ai','you'].includes(p.id))||
       Object.hasOwn(observation,'referenceRngState')||observation.players.some(p=>
        p.deck?.length||p.prizeCards?.length||p.id!==actor&&(p.hand?.length||p.strategyDeckProfile)))throw Error('AIプロ：非公開情報を含む観測を拒否');
  }
  async function chooseProAction(observation,candidates,session,menuMs){
    const started=performance.now();
    if(!isProMatch()||session!==proSession)throw Error('AIプロ設定が見つかりません');
    if(!candidates.length)throw Error('AIプロ：合法候補なし');
    if(!Number.isFinite(menuMs)||menuMs<0)throw Error('AIプロ：候補生成時間が不正');
    assertProPublicObservation(observation);
    // Opt-in local Pro only. Keep the public observation untouched and use
    // a cloned snapshot without the live RNG in its separate local worker.
    if(onlineSession)throw Error('通信対戦ではAIプロを使用できません');
    const privateRoot=clone(port.getSnapshot());
    if(privateRoot.onlineSeatSymmetric||privateRoot.status!=='active'||
       privateRoot.turnNumber!==observation.turnNumber)throw Error('AIプロ専用の対戦状態ではありません');
    delete privateRoot.referenceRngState;
    const turnNumber=observation.turnNumber, config=proConfig;
    if(config.turnNumber!==turnNumber){config.turnNumber=turnNumber;config.thinkMs=0;}
    if(!Number.isFinite(config.thinkMs)||config.thinkMs<0)throw Error('AIプロ：累積時間が不正');
    config.thinkMs+=menuMs;
    const teacher=privateRoot.referenceEffectValidation?Pokeca.chooseTeacherProCandidate:null;
    const last=proReceipts.at(-1),intent=teacher&&last?.intent;
    const prior=intent?priorStrategy({plan:{primary:intent},route:intent.route})||{}:priorStrategy(last);
    if(intent){
      if(typeof intent.route==='string'&&/^[a-z_]{1,32}$/.test(intent.route))prior.route=intent.route;
      for(const key of ['target','lastInvestment']){
        if(typeof intent[key]==='string'&&/^[a-z0-9]{1,7}$/.test(intent[key]))prior[key]=intent[key];
      }
    }
    const windowBudget=teacher?.windowFor(observation,candidates,config.thinkMs,menuMs,last?.comparisonTurn)||
      {ms:Math.min(950,Math.max(0,20000-config.thinkMs))};
    let deadline=started+windowBudget.ms;
    let action=candidates.find(a=>a.type==='attack_turn')||candidates.find(a=>a.type==='end_turn')||candidates[0];
    let receipt={reason:'safe_legal_action',transitions:0,depth:0,privateEvaluated:false};
    // Never persist a raw exception: it may contain card IDs or hidden data.
    let cause=candidates.length===1?'single_legal_action':'turn_budget';
    const byKey=new Map(candidates.map(candidate=>[JSON.stringify(candidate),candidate]));
    // One bounded Worker request. Progress messages keep the latest legal
    // choice; the final message settles the request. The shared deadline
    // advances per request, so a later stage reuses what is left.
    const runWorker=async(budgetMs,withCompare)=>{
      const stageDeadline=performance.now()+budgetMs;
      deadline=stageDeadline;
      if(performance.now()>=stageDeadline||candidates.length<=1)return;
      cause='worker_start';
      try{
        proWorker??=new Worker('ui/teacher-pro-worker.js?build='+window.PokecaMobileBuild);
        const worker=proWorker,requestId=++proRequestId;
        if(performance.now()>=stageDeadline){cause='startup_timeout';stopProWorker();}
        else await new Promise(resolve=>{
          let settled=false,timer;
          const finish=(failure=null)=>{
            if(settled)return;
            settled=true;clearTimeout(timer);
            worker.onmessage=worker.onerror=null;
            if(failure){
              cause=failure;
              if(proWorker===worker)stopProWorker();
            }
            resolve();
          };
          worker.onmessage=({data})=>{
            if(settled||data?.requestId!==requestId)return;
            if(performance.now()>=stageDeadline){finish('late_response');return;}
            if(session!==port.getSessionId()||config!==proConfig||game.status!=='active'){finish('session_changed');return;}
            if(data.error){
              const kind=['TypeError','RangeError','ReferenceError','SyntaxError','Error'].includes(data.errorKind)?data.errorKind:'Error';
              finish('worker_exception_'+kind);return;
            }
            const candidate=byKey.get(JSON.stringify(data.action));
            if(candidate){
              const displaced=candidate!==action&&receipt.reason!=='safe_legal_action'?action.type:
                candidate===action?receipt.displaced:null;
              action=candidate;
              receipt=data.receipt?.reason?{...data.receipt,displaced}:{reason:'worker_missing_receipt',transitions:0,depth:0};
              cause=null;
            }
            if(data.done)finish(candidate?null:'invalid_worker_choice');
          };
          worker.onerror=()=>finish('worker_error');
          const remaining=stageDeadline-performance.now();
          if(remaining<=0){finish('startup_timeout');return;}
          timer=setTimeout(()=>finish('worker_timeout'),remaining);
          try{worker.postMessage({requestId,observation,privateRoot,legalActions:candidates,...(prior?{priorStrategy:prior}:{}),...(withCompare?{compare:true}:{}),build:window.PokecaMobileBuild,budgetMs:Math.max(0,stageDeadline-performance.now())});}
          catch{finish('post_message_failed');}
        });
      }catch{cause='worker_start';stopProWorker();}
    };
    let windowUsed=false,windowOutcome;
    if(windowBudget.compare){
      // Probe with the normal budget first. The comparison window is kept
      // for the decision it can actually change: while an attack or an
      // attachment is still available later this turn, a preparatory
      // public choice (ability, supporter, item) does not spend it. The
      // probe time stays inside the turn budget through the spent total
      // handed to the second windowFor call.
      const probe=teacher.windowFor(observation,candidates,config.thinkMs,menuMs,turnNumber);
      await runWorker(probe.ms,false);
      const consequential=['attack_turn','attach_energy','evolve'].includes(action.type);
      const developingLeft=candidates.some(a=>a.type==='attack_turn'||a.type==='attach_energy');
      if(cause||(!consequential&&action.type!=='end_turn'&&developingLeft))windowOutcome='deferred';
      else{
        const win=teacher.windowFor(observation,candidates,config.thinkMs+(performance.now()-started),menuMs,last?.comparisonTurn);
        if(!win.compare)windowOutcome='deferred';
        else{
          windowUsed=true;
          await runWorker(win.ms,true);
          windowOutcome=cause?(['worker_timeout','late_response','startup_timeout'].includes(cause)?'timeout':'no_verdict')
            :receipt.reason==='teacher_race'?(receipt.partial?'partial':'complete'):'no_verdict';
        }
      }
    }else await runWorker(windowBudget.ms,false);
    if(cause){
      const key=receipt.reason==='safe_legal_action'?'fallbackReason':'interruptedBy';
      receipt={...receipt,[key]:cause,legalCount:candidates.length};
    }
    if(session!==port.getSessionId()||config!==proConfig||game.status!=='active')throw Error('対戦が終了または切り替わりました');
    // The public terminal safety filter has already removed losing alternatives.
    // Never give the recorder a private snapshot or a raw Worker reply.
    const learning={policy:null,rules:0,candidates:0,reason:'not_loaded'};
    if(teacherRuntime&&!onlineSession){
      const input={observation,legalActions:candidates,priorStrategy:prior};
      try{
        const picked=teacherRuntime.choose(session,input,action,receipt,learning,deadline);
        if(!cause&&performance.now()<deadline&&picked!==action&&candidates.includes(picked)){
          receipt={reason:'validated_experience',displaced:action.type,learningPolicy:teacherRuntime.version(session)};action=picked;
        }
        else if(picked!==action)learning.reason='timeout';
        learningClient?.capture(session,input,action,learningModule.proLearningReason(input,action,receipt));
      }catch(_){if(learning.reason!=='applied')learning.reason='unavailable';}
    }
    const thinkMs=menuMs+performance.now()-started;
    config.thinkMs+=thinkMs-menuMs;
    const memory=teacher?.remember(observation,action,receipt,prior);
    proReceipts.push({...memory,comparisonTurn:windowUsed?turnNumber:last?.comparisonTurn,turnNumber,actionType:action.type,policy:proVersion,...receipt,learning,thinkMs,turnThinkMs:config.thinkMs,...(windowOutcome?{window:windowOutcome}:{})});
    return action;
  }
  let store=null,persistenceReady=false,storageUnavailable=false,saveQueue=Promise.resolve(),saveSequence=0;
  // An untouched practice board is the app's idle state: it is recreated
  // identically at boot, so persisting it only leaves a stale save behind
  // (e.g. after clearing a finished battle). Skip saving it until the
  // player actually makes a move on it.
  let idlePracticeSessionId=null;
  // The board starts empty: no battle data exists until a match is
  // started or a save is restored. The practice game behind the empty
  // board is only a placeholder and is never shown or saved as-is.
  let emptyBoard=true;
  function isIdlePracticeSnapshot(snapshot){const g=snapshot?.game;return !!g&&g.mode==='practice'&&!g.referenceEffectValidation&&snapshot.matchId===idlePracticeSessionId;}
  function saveSession(force=false){
    if(!persistenceReady||!store||(!force&&storageUnavailable))return saveQueue;
    const snapshot=proResumeSnapshot();
    if(!onlineSession){
      const pin=(snapshot.uiAIPro?teacherRuntime:learningRuntime)?.checkpoint(snapshot.matchId);
      if(pin)snapshot.localLearning={pin,record:learningClient?.checkpoint(snapshot.matchId)};
    }
    if(emptyBoard||isIdlePracticeSnapshot(snapshot)){$('save-status').textContent='自動保存済';$('save-status').title='';$('save-status').classList.remove('save-error');return saveQueue;}
    const sequence=++saveSequence;
    $('save-status').textContent='保存中';
    const pending=saveQueue.catch(()=>{}).then(()=>store.save(snapshot)).then(()=>{
      if(sequence===saveSequence){storageUnavailable=false;$('save-status').textContent='自動保存済';$('save-status').title='';$('save-status').classList.remove('save-error');}
    },error=>{
      if(sequence===saveSequence){storageUnavailable=true;$('save-status').textContent='端末保存不可・JSON書出し';
      $('save-status').title='保存失敗：'+String(error?.message||error);$('save-status').classList.add('save-error');}
      throw error;
    });
    saveQueue=pending;
    return pending;
  }
  function downloadJSON(value,filename){const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  let game=Pokeca.createPracticeGame(),port,selected=null,drag=null,longTimer=null,suppressClick=0,toastTimer=null,handStatusOverride=null;
  // AI_TRAINING_BEGIN: versioned local training, no network or live-match learning.
  function createTrainingCore(baseline,storage,{deckSpecific=false}={}){
    const profileKey='pokeca-ai-training-v1',sessionKey='pokeca-ai-training-match-v1:';
    const standard=()=>({version:1,evolution:0,bench:0,energy:0});
    const valid=p=>p?.version===1&&['evolution','bench','energy'].every(k=>Number.isInteger(p[k])&&p[k]>=0&&p[k]<=2);
    const profile=p=>valid(p)?{version:1,evolution:p.evolution,bench:p.bench,energy:p.energy}:standard();
    function get(k){try{return JSON.parse(storage.getItem(k)||'null');}catch{return null;}}
    function put(k,v){storage.setItem(k,JSON.stringify(v));}
    const passed=x=>x?.accepted===true&&valid(x.profile)&&['training','heldout'].every(k=>x.results?.[k]?.games===4&&Number.isInteger(x.results[k].wins)&&x.results[k].wins>=3&&x.results[k].wins<=4)&&Number.isInteger(x.changed)&&x.changed>0&&(!deckSpecific||['training','heldout'].every(k=>Number.isInteger(x.results[k].referenceWins)&&x.results[k].referenceWins>=0&&x.results[k].referenceWins<x.results[k].wins));
    const adopted=()=>{const x=get(profileKey);return passed(x)&&typeof x.improvement==='string'?x:null;};
    const growthKey='pokeca-ai-growth-v1';
    let growthWarning=false;
    function growth(){
      const x=get(growthKey);
      if(x?.version===1&&['adoptions','games','wins','evaluations'].every(k=>Number.isSafeInteger(x[k])&&x[k]>=0)&&x.wins<=x.games&&Array.isArray(x.history))return x;
      return {version:1,adoptions:0,games:0,wins:0,evaluations:0,history:[],legacy:Boolean(adopted())};
    }
    function saveGrowth(x){try{put(growthKey,x);growthWarning=false;}catch{growthWarning=true;}}
    function noteEvaluation(result){
      const x=growth(),rows=['training','heldout'].map(k=>result.results?.[k]).filter(r=>Number.isInteger(r?.games)&&r.games>=0&&r.games<=4&&Number.isInteger(r.wins)&&r.wins>=0&&r.wins<=r.games);
      const games=rows.reduce((n,r)=>n+r.games,0),wins=rows.reduce((n,r)=>n+r.wins,0);
      x.games+=games;x.wins+=wins;x.evaluations++;
      x.history=[{date:Date.now(),games,wins,outcome:result.accepted?'合格（保存前）':'不採用',reason:result.reason||''},...x.history].slice(0,20);saveGrowth(x);
    }
    function growthView(){
      const x=growth(),p=adopted()?.profile||standard();
      const checks=safety(p,p).checks;
      return {...x,level:1+x.adoptions+(x.legacy?1:0),warning:growthWarning,profile:p,checks};
    }
    const matchProfile=id=>profile(id?get(sessionKey+id):null);
    const trialMatch=id=>Boolean(id&&get(sessionKey+id+':trial')===true);
    function setMatch(id,p){if(!id)return;if(p==='trial'){storage.removeItem(sessionKey+id);put(sessionKey+id+':trial',true);return;}if(valid(p)){storage.removeItem(sessionKey+id+':trial');if(p.evolution||p.bench||p.energy)put(sessionKey+id,profile(p));else try{storage.removeItem(sessionKey+id);}catch{}}}
    const ident=c=>c?.id||c?.cardId;
    const num=n=>Number.isFinite(Number(n))?Number(n):0;
    function ready(mon,attached=[]){
      const basic=new Set(['草','炎','水','雷','超','闘','悪','鋼']);
      const units=attached.filter(e=>!e.isSpecial&&!e.special&&e.cardType!=='SPECIAL_ENERGY'&&basic.has(e.energyType)).map(e=>e.energyType);
      let best=99;
      for(const a of mon?.attacks||[]){
        if(!Array.isArray(a.cost)||!a.cost.every(t=>basic.has(t)||t==='C'||t==='無色'))continue;
        const pool=units.slice();let missing=0;
        for(const t of a.cost.filter(t=>basic.has(t))){const i=pool.indexOf(t);if(i<0)missing++;else pool.splice(i,1);}
        missing+=Math.max(0,a.cost.filter(t=>!basic.has(t)).length-pool.length);best=Math.min(best,missing);
      }
      return best;
    }
    function choose(input,settings){
      const cfg=profile(settings),base=baseline(input),g=input.observation;
      if(!g||g.pendingReferenceChoice||g.pendingPrizeSelection||!['evolve','bench_basic','attach_energy'].includes(base?.type))return base;
      const p=g.players?.find(x=>x.id===g.turnPlayer);if(!p)return base;
      const key={evolve:'evolution',bench_basic:'bench',attach_energy:'energy'}[base.type],mode=cfg[key];if(!mode)return base;
      function rank(a){
        let card,attached=[],remaining=0;
        if(a.type==='evolve'){
          card=p.hand?.find(c=>ident(c)===a.cardId);
          const target=[p.active,...(p.bench||[])].find(c=>ident(c)===a.targetInstanceId);
          if(!target||!card)return -Infinity;attached=target.energyCards||[];remaining=num(card.hp)-num(target.damage);
        }else if(a.type==='bench_basic'){
          card=p.hand?.find(c=>ident(c)===a.cardId);if(!card)return -Infinity;remaining=num(card.hp);
        }else{
          card=a.target==='active'?p.active:p.bench?.[a.target];
          const e=p.hand?.[a.cardIndex];if(!card||!e||e.isSpecial||e.special||e.cardType==='SPECIAL_ENERGY')return -Infinity;
          attached=[...(card.energyCards||[]),e];remaining=num(card.hp)-num(card.damage);
        }
        return mode===1?-ready(card,attached)*1000+remaining:remaining*10-ready(card,attached);
      }
      // Change only stable tie ordering within the chosen preparation category.
      // The existing policy still owns attack/win/retreat/energy-score precedence.
      const ranked=input.legalActions.filter(a=>a.type===base.type).map((a,i)=>({a,i,rank:rank(a)})).sort((a,b)=>b.rank-a.rank||a.i-b.i).map(x=>x.a);
      let i=0;const ordered=input.legalActions.map(a=>a.type===base.type?ranked[i++]:a);
      const selected=baseline({...input,legalActions:ordered});
      return selected?.type===base.type&&input.legalActions.includes(selected)?selected:base;
    }
    function fixture(){
      const weak={type:'evolve',cardId:'weak',targetInstanceId:'b1'},strong={type:'evolve',cardId:'strong',targetInstanceId:'b2'},hit={type:'attack_turn',attackIndex:0};
      const a={id:'a',hp:150,attacks:[{name:'hit',damage:30,cost:[]}],energyCards:[],types:['雷']};
      const g={turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:3,active:a,bench:[{id:'b1',hp:70,energyCards:[]},{id:'b2',hp:70,energyCards:[{energyType:'雷'}]}],hand:[{id:'weak',hp:90,attacks:[{cost:['雷','雷']}]},{id:'strong',hp:150,attacks:[{cost:['雷']}]}]},{id:'you',prizes:3,active:{id:'x',hp:120,prizeCount:1},bench:[{id:'y'}]}]};
      return {g,weak,strong,hit};
    }
    function safety(current,candidate){
      const {g,weak,strong,hit}=fixture();
      const evolutionInput={observation:g,legalActions:[weak,strong,hit]};
      const make=(id,hp,cost)=>({id,hp,attacks:[{cost,damage:30}],energyCards:[],types:['雷']});
      const enemy={id:'you',active:{id:'x',hp:120,prizeCount:1},bench:[{id:'y'}]};
      const benchWeak={type:'bench_basic',cardId:'weak'},benchStrong={type:'bench_basic',cardId:'strong'};
      const benchInput={observation:{turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:3,active:{id:'a',hp:150,attacks:[]},bench:[],hand:[make('weak',70,['雷','雷']),make('strong',150,['雷'])]},enemy]},legalActions:[benchWeak,benchStrong]};
      const energyWeak={type:'attach_energy',cardIndex:0,target:0},energyStrong={type:'attach_energy',cardIndex:0,target:1};
      const energyInput={observation:{turnPlayer:'ai',turnNumber:4,players:[{id:'ai',prizes:3,active:{id:'a',hp:150,attacks:[]},bench:[make('weak',70,['雷']),make('strong',150,['雷'])],hand:[{energyType:'雷'}]},enemy]},legalActions:[energyWeak,energyStrong]};
      const checks=[
        [evolutionInput,strong,'エネルギー付き後続の進化'],
        [benchInput,benchStrong,'攻撃準備がしやすい後続の展開'],
        [energyInput,energyStrong,'同じ必要エネルギーならHPの高い後続へ配分']
      ].map(([input,preferred,label])=>({label,before:choose(input,current)===preferred,after:choose(input,candidate)===preferred}));
      const noSkip=checks.every(x=>!x.before||x.after);
      g.players[0].prizes=1;g.players[1].active.hp=30;
      const win=choose(evolutionInput,candidate)===hit&&choose(evolutionInput,current)===hit;
      const improved=checks.filter(x=>!x.before&&x.after).map(x=>x.label);
      return {ok:noSkip&&win&&improved.length>0,win,noSkip,checks,improvement:improved.length?improved.join('・'):null};
    }
    function candidateProfiles(current){
      const c=profile(current),rows=[[1,1,1],[1,0,0],[1,1,0],[1,2,2],[2,0,0],[2,2,1]];
      for(let e=0;e<3;e++)for(let b=0;b<3;b++)for(let n=0;n<3;n++){
        if(e===0&&b===0&&n===0)continue;
        if(!rows.some(r=>r[0]===e&&r[1]===b&&r[2]===n))rows.push([e,b,n]);
      }
      return rows.map(([evolution,bench,energy])=>({version:1,evolution,bench,energy})).filter(p=>JSON.stringify(p)!==JSON.stringify(c));
    }
    const nextCandidate=current=>candidateProfiles(current)[0];
    const deckSignature=d=>{const counts=new Map();for(const c of d.cards){const id=String(c.referenceOfficialCardId);counts.set(id,(counts.get(id)||0)+c.count);}return JSON.stringify([...counts].sort((a,b)=>a[0].localeCompare(b[0])));};
    async function train({engine,decks,current,candidate,cancelled=()=>false,progress=()=>{},yieldNow=()=>Promise.resolve(),seedFor=(i)=>[13579,24680,97531,86420][i]}){
      if(!Array.isArray(decks)||decks.length!==(deckSpecific?3:4)||(deckSpecific?deckSignature(decks[1])===deckSignature(decks[2]):new Set(decks.map(deckSignature)).size!==4))throw Error(deckSpecific?'練習相手と未使用検証相手は異なる構成が必要です':'練習用2つ・未使用テスト用2つの異なるデッキが必要です');
      const candidateProfile=profile(candidate),currentProfile=profile(current),gate=safety(currentProfile,candidateProfile);
      if(!gate.ok)return {accepted:false,reason:'再現盤面の安全性検査に不合格',gate};
      if(JSON.stringify(candidateProfile)===JSON.stringify(currentProfile))return {accepted:false,reason:'変更候補なし',gate};
      let done=0,changed=0;
      const results={training:{wins:0,games:0},heldout:{wins:0,games:0}};
      const check=()=>{if(cancelled())throw Error('AI_TRAIN_CANCELLED');};
      const rnd=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
      async function play(pair,seed,firstPlayer,challenger,useCandidate=true){
        check();const built=engine.createReferenceValidationMatch({decks:pair},{rng:rnd(seed),firstPlayer,firstDeck:0});if(!built.ok)throw Error('練習対戦の開始失敗：'+built.stage);
        let game=built.game;const isolated=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
        const loaded=isolated.loadGame(game);if(!loaded.ok)throw Error('練習盤面の検証失敗');
        for(let step=0;step<400;step++){
          check();const state=isolated.getSnapshot();if(state.status==='finished'){if(!['you','ai'].includes(state.winner))throw Error('勝者未確定');return state.winner===challenger;}
          const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
          const result=await engine.chooseAndDispatch(isolated,actor,input=>{
            const legalActions=input.legalActions.filter(a=>a.type!=='draw');if(!legalActions.length)throw Error('合法手なし');
            const q={...input,legalActions},base=choose(q,deckSpecific&&actor!==challenger?standard():currentProfile),selected=choose(q,actor===challenger&&useCandidate?candidateProfile:deckSpecific&&actor!==challenger?standard():currentProfile);
            if(actor===challenger&&useCandidate&&selected!==base){
              if(selected.type!==base.type||!['evolve','bench_basic','attach_energy'].includes(selected.type))throw Error('勝ち筋・後続準備の優先順位が悪化');
              changed++;
            }
            return selected;
          });
          if(!result.ok||result.aiDiagnostic?.truncated)throw Error('対戦未完走または候補探索上限：'+(result.errors||[]).join(' / '));
          await yieldNow();
        }
        throw Error('練習対戦の手数上限');
      }
      if(deckSpecific){
        for(const [group,opponent,offset] of [['training',decks[1],0],['heldout',decks[2],2]]){
          const pair=[decks[0],opponent],row=results[group];row.referenceWins=0;
          for(let i=0;i<2;i++)for(const firstPlayer of ['you','ai']){
            check();const seed=seedFor(offset+i);
            row.referenceWins+=Number(await play(pair,seed,firstPlayer,'you',false));progress(++done,16,results);
            row.wins+=Number(await play(pair,seed,firstPlayer,'you',true));row.games++;progress(++done,16,results);
          }
          if(row.wins<3||row.wins<=row.referenceWins)return {accepted:false,reason:group==='training'?'練習相手で現行AIを上回れず':'未使用相手で現行AIを上回れず',results,gate,changed};
        }
      }else for(const [group,pair,offset] of [['training',decks.slice(0,2),0],['heldout',decks.slice(2,4),2]]){
        for(let i=0;i<2;i++)for(const challenger of ['you','ai']){
          check();const firstPlayer=i===0?'you':'ai',win=await play(pair,seedFor(offset+i),firstPlayer,challenger);
          results[group].games++;results[group].wins+=Number(win);progress(++done,8,results);await yieldNow();
        }
        if(results[group].wins<3)return {accepted:false,reason:group==='training'?'練習対戦で基準未達':'未使用デッキの検証で基準未達',results,gate,changed};
      }
      check();if(!changed)return {accepted:false,reason:'実対戦で判断の変化なし',results,gate,changed};
      return {accepted:true,profile:candidateProfile,results,gate,changed};
    }
    function adopt(result){if(!passed(result)||!result.gate?.ok||typeof result.gate.improvement!=='string')throw Error('不合格の候補は保存できません');const saved={accepted:true,profile:profile(result.profile),results:result.results,improvement:result.gate.improvement,changed:result.changed,...(result.halves?.length?{halves:result.halves.map(h=>({id:String(h.id),left:h.left,count:h.count}))}:{})};const previous=adopted(),x=growth();put(profileKey,saved);if(!previous||JSON.stringify(previous.profile)!==JSON.stringify(saved.profile)){x.adoptions++;x.history=[{date:Date.now(),games:0,wins:0,outcome:'採用・Lvアップ',reason:saved.improvement},...x.history].slice(0,20);saveGrowth(x);}return saved;}
    async function search(options){
      const all=candidateProfiles(options.current);
      if(!all.length)return {accepted:false,reason:'変更候補なし'};
      // Continue exploration across practice sessions/reloads for this incumbent.
      // This cursor is not an adopted AI and never changes live-match settings.
      const key='pokeca-ai-training-search-v1:'+JSON.stringify(profile(options.current));
      const saved=get(key);
      const start=Number.isInteger(saved)&&saved>=0?saved%all.length:0;
      const count=Math.min(3,all.length);let last=null;
      for(let i=0;i<count;i++){
        if(options.cancelled?.())throw Error('AI_TRAIN_CANCELLED');
        const index=(start+i)%all.length,candidate=all[index];
        options.onCandidate?.(i+1,count,candidate);
        last=await train({...options,candidate,progress:(n,total,results)=>options.progress?.(n,total,results,i+1,count)});
        if(options.cancelled?.())throw Error('AI_TRAIN_CANCELLED');
        noteEvaluation(last);
        options.onEvaluation?.(last);
        // Only a completed evaluation advances the cursor. Interrupted matches retry.
        put(key,(index+1)%all.length);
        // The held-out decks must never be used to select another candidate in the same run.
        if(last.accepted||last.results?.heldout?.games>0)return last;
      }
      return last||{accepted:false,reason:'変更候補なし'};
    }
    return {standard,profile,adopted,matchProfile,trialMatch,setMatch,choose,safety,nextCandidate,candidateProfiles,train,search,adopt,deckSignature,growthView};
  }
  // AI_TRAINING_END
  const aiTraining=createTrainingCore(Pokeca.chooseBaseline,{getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)});
  // AI_DECK_SCOPE_BEGIN
  function createDeckTraining(baseline,storage,deck){
    if(typeof deck?.id!=='string'||!deck.id||!Array.isArray(deck.cards)||!deck.cards.length||deck.cards.some(c=>!/^\d+$/.test(String(c.referenceOfficialCardId))||!Number.isInteger(c.count)||c.count<1)||deck.cards.reduce((n,c)=>n+c.count,0)!==60||new Set(deck.cards.map(c=>String(c.referenceOfficialCardId))).size!==deck.cards.length)throw Error('デッキ専用AIには公式ID付き60枚が必要です');
    const signature=JSON.stringify(deck.cards.map(c=>[String(c.referenceOfficialCardId),c.count]).sort((a,b)=>a[0].localeCompare(b[0])));
    const prefix='pokeca-ai-deck-v1:'+JSON.stringify([deck.id,signature])+':';
    const scoped={getItem:k=>storage.getItem(prefix+k),setItem:(k,v)=>storage.setItem(prefix+k,v),removeItem:k=>storage.removeItem(prefix+k)};
    return createTrainingCore(baseline,scoped,{deckSpecific:true});
  }
  // AI_DECK_SCOPE_END
  const deckTraining=deck=>createDeckTraining(Pokeca.chooseBaseline,localStorage,deck);
  // AI_BACKUP_BEGIN
  function createDeckAITransfer(storage,saved){
    const format='pokeca-deck-ai',policy='deck-specialist-v1',maxSize=65536;
    const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
    const string=(v,max)=>typeof v==='string'&&v.length<=max;
    const keys=(v,allowed)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>allowed.includes(k));
    const fail=()=>{throw Error('育成AIファイルの形式・互換性が不正です');};
    function cardsOf(rows){
      if(!Array.isArray(rows)||!rows.length||rows.length>60)fail();
      const seen=new Set(),out=[];
      for(const row of rows){
        if(!keys(row,['id','count'])||typeof row.id!=='string'||!/^[1-9][0-9]{0,11}$/.test(row.id)||!integer(row.count,1,60)||seen.has(row.id))fail();
        seen.add(row.id);out.push({id:row.id,count:row.count});
      }
      if(out.reduce((s,r)=>s+r.count,0)!==60)fail();
      return out.sort((a,b)=>a.id.localeCompare(b.id));
    }
    const deckRows=deck=>cardsOf(deck.cards.map(c=>({id:String(c.referenceOfficialCardId),count:c.count})));
    const signature=rows=>JSON.stringify(cardsOf(rows));
    const key=deck=>'pokeca-ai-shared-v1:'+JSON.stringify([deck.id,signature(deckRows(deck))]);
    function cleanProfile(p){
      if(!keys(p,['version','evolution','bench','energy'])||p.version!==1||!['evolution','bench','energy'].every(k=>integer(p[k],0,2)))fail();
      return {version:1,evolution:p.evolution,bench:p.bench,energy:p.energy};
    }
    function cleanStats(s){
      if(!keys(s,['games','wins','adoptions','evaluations','history'])||!['games','wins','adoptions','evaluations'].every(k=>integer(s[k],0,10000000))||s.wins>s.games||!Array.isArray(s.history)||s.history.length>20)fail();
      return {games:s.games,wins:s.wins,adoptions:s.adoptions,evaluations:s.evaluations,history:s.history.map(h=>{
        if(!keys(h,['date','games','wins','outcome','reason'])||!integer(h.date,0,8640000000000000)||!integer(h.games,0,10000000)||!integer(h.wins,0,h.games)||!string(h.outcome,80)||!string(h.reason,1000))fail();
        return {date:h.date,games:h.games,wins:h.wins,outcome:h.outcome,reason:h.reason};
      })};
    }
    function validate(x){
      if(!keys(x,['format','version','policy','deck','profile','stats','halves'])||x.format!==format||![1,2].includes(x.version)||x.policy!==policy||!keys(x.deck,['name','cards'])||!string(x.deck.name,120)||!x.deck.name.trim())fail();
      const rows=cardsOf(x.deck.cards),halves=x.halves;
      if(x.version===1&&halves!==undefined)fail();
      if(x.version===2&&(!Array.isArray(halves)||!halves.length||halves.length>rows.length||new Set(halves.map(h=>h?.id)).size!==halves.length||halves.some(h=>!keys(h,['id','count','left'])||!rows.some(r=>r.id===h.id&&r.count===h.count)||!integer(h.left,0,h.count))))fail();
      return {format,version:x.version,policy,deck:{name:x.deck.name,cards:rows},profile:cleanProfile(x.profile),stats:cleanStats(x.stats),...(x.version===2?{halves:halves.map(h=>({id:h.id,count:h.count,left:h.left}))}:{})};
    }
    function parse(raw){if(typeof raw!=='string'||raw.length>maxSize)fail();return validate(JSON.parse(raw));}
    function encode(deck,adopted,g){
      if(!adopted)throw Error('育成済みのAIを選んでください');
      return validate({format,version:adopted.halves?.length?2:1,policy,deck:{name:deck.name,cards:deckRows(deck)},profile:adopted.profile,...(adopted.halves?.length?{halves:adopted.halves}:{}),stats:{games:g.games,wins:g.wins,adoptions:g.adoptions,evaluations:g.evaluations,history:g.history}});
    }
    function lookup(deck){try{const raw=storage.getItem(key(deck));if(!raw)return null;const data=parse(raw);return signature(data.deck.cards)===signature(deckRows(deck))?data:null;}catch{return null;}}
    function preview(raw,cards,plans,id){
      const data=parse(raw);
      const builder={id,name:data.deck.name,cards:Object.fromEntries(data.deck.cards.map(r=>[r.id,r.count]))};
      const entries=saved.matchEntries(builder,cards,plans);
      const combined=entries.filter(e=>plans.get(String(e.referenceOfficialCardId))?.facts?.combinedStadium);
      if(combined.length!==(data.halves?.length||0)||combined.some(e=>!data.halves?.some(h=>h.id===String(e.referenceOfficialCardId)&&h.count===e.count)))throw Error('複合スタジアムの左右の枚数が一致しません');
      const deck={id,name:builder.name,cards:entries};
      if(signature(data.deck.cards)!==signature(deckRows(deck)))fail();
      return {data,builder,deck};
    }
    function restore(raw,cards,plans,id){
      if(!string(id,100)||!id)fail();
      const {data,builder,deck}=preview(raw,cards,plans,id),current=saved.read(storage);
      if(current.decks.some(d=>d.id===id)||storage.getItem(key(deck))!==null)throw Error('既存データを上書きできません');
      const sharedKey=key(deck);
      storage.setItem(sharedKey,JSON.stringify(data));
      try{storage.setItem(saved.key,JSON.stringify({...current,decks:[...current.decks,builder]}));}
      catch(e){storage.removeItem(sharedKey);throw e;}
      return deck;
    }
    return {parse,encode,lookup,preview,restore,maxSize};
  }
  // AI_BACKUP_END
  const deckTransfer=()=>createDeckAITransfer(window.PokecaDeckStorage.read,window.PokecaSavedDecks);
  let trainingBusy=false,trainingStop=false;
  const trainingYield=()=>new Promise(resolve=>setTimeout(resolve,0));
  function refreshTrainingSelection(){
    const select=$('ai-training-mode');if(!select)return;
    const enabled=Boolean(aiTraining.adopted());select.options[1].disabled=!enabled;if(!enabled&&select.value==='trained')select.value='standard';
  }
  function installTrainingControls(){
    const home=$('deck-home'),confirm=$('deck-home-confirm');if(!home||!confirm)return;
    const onlineLaunch=button('通信対戦',()=>{onlineMenu();});onlineLaunch.id='online-battle-open';home.insertBefore(onlineLaunch,$('deck-home-grid'));
    if(!showAITraining){
      const label=document.createElement('div');label.className='match-ai-choice';
      const title=document.createElement('strong');title.textContent=validationUI?'対戦AI：標準AI（検証用）':'対戦AI：AIプロ';
      label.append(title);
      if(!validationUI){
        const note=document.createElement('small');note.id='ai-pro-disclosure';note.textContent='相手の手札・山札・裏向きのサイドも参照します。通信対戦では使用しません。';
        label.append(note);
      }
      confirm.insertBefore(label,$('deck-home-match-status'));
      return;
    }
    const label=document.createElement('label');label.className='match-ai-choice';const title=document.createElement('strong');title.textContent='対戦AIを選ぶ';label.append(title);
    const select=document.createElement('select');select.id='ai-training-mode';select.append(new Option('標準AI','standard'),new Option('育成AI','trained'),new Option('改善AI（試験版）','trial'));select.options[2].disabled=typeof Pokeca.choosePreparationCandidate!=='function';label.append(select);
    select.append(new Option('デッキ専用育成AI（未育成）','deck-trained'));select.options[3].disabled=true;select.append(new Option('共有・復元AI（未登録）','shared-trained'));select.options[4].disabled=true;
    confirm.insertBefore(label,$('deck-home-match-status'));refreshTrainingSelection();
    const launch=button('AI育成・練習する',()=>{void openTraining();});launch.id='ai-training-open';home.insertBefore(launch,$('deck-home-grid'));
    const specialist=button('デッキ専用AIを育てる',()=>{void openDeckTraining();});specialist.id='ai-deck-training-open';home.insertBefore(specialist,$('deck-home-grid'));
    const transfer=button('育成AIのバックアップ・共有',()=>{void openDeckAITransfer();});transfer.id='ai-deck-transfer-open';home.insertBefore(transfer,$('deck-home-grid'));
    const duel=button('育成AI同士の自動対戦',()=>{void openAIDuel();});duel.id='ai-duel-open';home.insertBefore(duel,$('deck-home-grid'));
    window.addEventListener('hashchange',()=>{if(location.hash==='#battle'&&trainingBusy)trainingStop=true;});
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&trainingBusy)trainingStop=true;});
  }
  async function openTraining(){
    if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||$('ai-training-dialog'))return;
    const dialog=document.createElement('dialog');dialog.id='ai-training-dialog';dialog.className='ai-training-sheet';
    dialog.innerHTML='<h2>育成AI</h2><section id="ai-growth-panel" aria-label="育成状況"></section><p id="ai-training-summary"></p><section id="ai-training-setup"><h3>練習・検証デッキ</h3><p class="ai-training-hint">異なる構成の4デッキを選択</p><div id="ai-training-decks"></div></section><section id="ai-training-picker" hidden aria-label="保存済みデッキ選択"><div class="ai-training-picker-head"><h3 id="ai-training-picker-title"></h3><button type="button" id="ai-training-picker-back">戻る</button></div><div id="ai-training-picker-list"></div></section><p id="ai-training-progress" role="status">デッキ確認中</p><div class="ai-training-footer"><button id="ai-training-stop">閉じる</button><button class="primary" id="ai-training-start" disabled>練習する</button></div>';
    document.body.append(dialog);dialog.showModal();const status=$('ai-training-progress'),start=$('ai-training-start'),stop=$('ai-training-stop');
    function renderGrowth(){
      const g=aiTraining.growthView(),panel=$('ai-growth-panel');panel.replaceChildren();
      let destination=panel;
      const add=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;destination.append(el);return el;};
      add('h3','育成AI Lv.'+g.level);
      add('p','累計比較対戦 '+g.games+'戦 ｜ 候補勝率 '+(g.games?(100*g.wins/g.games).toFixed(1)+'%（'+g.wins+'勝）':'未測定')+' ｜ 改善採用 '+g.adoptions+'回');
      const expanded=add('details','');const summary=document.createElement('summary');summary.textContent='育成状況の詳細';expanded.append(summary);destination=expanded;
      add('p','現在の判断設定（強さの点数ではありません）');
      ['進化判断','ベンチ展開','エネルギー配分'].forEach((label,i)=>{
        const key=['evolution','bench','energy'][i],m=g.profile[key],row=add('p',label+'：'+['標準','攻撃準備優先','HP優先'][m]+' ／ 再現盤面 '+(g.checks[i]?.after?'合格':'未達'));
        row.style.margin='4px 0';
      });
      if(g.legacy)add('p','以前の育成AIを引き継ぎ済み。過去の累計は復元できないため新規記録から集計します。');
      add('small','完了した候補評価のみ集計。候補勝率は現在の育成AI単独の勝率ではありません。Lvは採用回数に連動します。');
      if(g.warning)add('p','成長記録を端末に保存できませんでした。');
      const details=add('details','');const title=document.createElement('summary');title.textContent='最近の育成履歴';details.append(title);
      for(const h of g.history){const p=document.createElement('p');p.textContent=new Date(h.date).toLocaleString()+' '+h.outcome+' '+(h.games?h.wins+'/'+h.games+'勝 ':'')+h.reason;details.append(p);}
    }
    renderGrowth();
    const old=aiTraining.adopted();$('ai-training-summary').textContent=old?'育成AI v'+old.profile.version+' 保存済み：練習 '+old.results.training.wins+'/4、未使用 '+old.results.heldout.wins+'/4':'標準AIを使用中・育成AI未保存';
    const close=()=>{if(trainingBusy){trainingStop=true;stop.disabled=true;status.textContent='停止処理中';}else dialog.close();};
    stop.onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    try{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();await window.PokecaDeckStorage.refresh();if(!dialog.open)return;
      // Keep every saved identity visible. Eligibility and composition uniqueness
      // govern starting training, not whether a saved deck appears in the picker.
      const rows=saved.read().decks.map(d=>{
        const row={id:d.id,name:String(d.name||'名称未設定'),total:saved.total(d),art:saved.representative(d,cards,plans)?.url||'ui/card-back.svg',deck:null,signature:null,reason:''};
        try{
          const entries=saved.matchEntries(d,cards,plans);
          if(entries.some(e=>plans.get(String(e.referenceOfficialCardId))?.facts?.combinedStadium))throw Error('複合スタジアムはデッキ専用AIから育成してください');
          row.deck={id:d.id,name:row.name,cards:entries};row.signature=aiTraining.deckSignature(row.deck);
        }catch(e){row.deck=null;row.reason=String(e.message||e);}
        return row;
      });
      const defaults=[...new Map(rows.map((r,i)=>({r,i})).filter(x=>x.r.deck).map(x=>[x.r.signature,x.i])).values()];
      const selected=Array.from({length:4},(_,i)=>defaults[i]??null);
      const names=['練習用1','練習用2','未使用テスト用1','未使用テスト用2'];
      const setup=$('ai-training-setup'),picker=$('ai-training-picker'),list=$('ai-training-picker-list');
      let active=null;
      const chosenRows=()=>selected.map(i=>i===null?null:rows[i]);
      const eligible=()=>{const chosen=chosenRows();return chosen.every(r=>r?.deck)&&new Set(chosen.map(r=>r.signature)).size===4;};
      const fields=names.map((name,i)=>{
        const field=document.createElement('button');field.type='button';field.className='ai-training-slot';field.dataset.slot=String(i);field.setAttribute('aria-label',name+'のデッキを選ぶ');field.onclick=()=>openPicker(i);$('ai-training-decks').append(field);return field;
      });
      function deckArt(row){const img=document.createElement('img');img.src=row?.art||'ui/card-back.svg';img.alt='';img.loading='lazy';return img;}
      function renderFields(){
        fields.forEach((field,i)=>{const r=chosenRows()[i],label=document.createElement('span'),name=document.createElement('strong'),value=document.createElement('span'),count=document.createElement('small'),arrow=document.createElement('span');name.textContent=names[i];value.textContent=r?.name||'デッキを選ぶ';count.textContent=r?r.total+'/60枚':'';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');label.append(name,value,count);field.replaceChildren(deckArt(r),label,arrow);});
      }
      function refreshSelection(){
        renderFields();start.disabled=trainingBusy||active!==null||!eligible();
        status.textContent='保存 '+rows.length+'件 ／ 育成可能 '+rows.filter(r=>r.deck).length+'件。'+(eligible()?'準備完了':defaults.length<4?'構成が異なる4デッキが必要です':'4枠を選択してください');
      }
      function closePicker(){const i=active;active=null;picker.hidden=true;setup.hidden=false;refreshSelection();fields[i]?.focus();}
      $('ai-training-picker-back').onclick=closePicker;
      function openPicker(i){
        if(trainingBusy)return;active=i;setup.hidden=true;picker.hidden=false;start.disabled=true;
        $('ai-training-picker-title').textContent=names[i]+'を選択';list.replaceChildren();
        for(const [j,r] of rows.entries()){
          const choice=document.createElement('button');choice.type='button';choice.className='ai-training-choice';choice.dataset.deckId=r.id;choice.disabled=!r.deck;choice.setAttribute('aria-pressed',String(selected[i]===j));
          const detail=document.createElement('span'),title=document.createElement('strong'),count=document.createElement('small'),note=document.createElement('small');
          title.textContent=r.name;count.textContent=r.total+'/60枚';const other=selected.findIndex((k,n)=>n!==i&&k!==null&&rows[k].signature===r.signature);
          note.textContent=!r.deck?r.reason:selected[i]===j?'✓ 選択中':other>=0?names[other]+'と入れ替え':'選択可能';
          detail.append(title,count,note);choice.append(deckArt(r),detail);
          choice.onclick=()=>{if(!r.deck)return;if(other>=0)selected[other]=selected[i];selected[i]=j;closePicker();};list.append(choice);
        }
        if(!rows.length)list.textContent='保存済みデッキがありません';
        $('ai-training-picker-back').focus();
      }
      refreshSelection();
      start.onclick=async()=>{
        if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||active!==null||!eligible())return;
        const chosen=chosenRows().map(r=>r.deck);
        trainingBusy=true;trainingStop=false;start.disabled=true;stop.textContent='途中停止';fields.forEach(f=>f.disabled=true);
        try{
          const current=aiTraining.adopted()?.profile||aiTraining.standard();
          // Fresh practice seeds; matched candidates reuse the same seed and opening.
          const seeds=Array.from({length:4},()=>Math.floor(Math.random()*4294967296)>>>0);
          status.textContent='練習対戦開始（最大16戦）';
          const result=await aiTraining.search({engine:Pokeca,decks:chosen,current,seedFor:i=>seeds[i],cancelled:()=>trainingStop||location.hash==='#battle',yieldNow:trainingYield,onEvaluation:renderGrowth,onCandidate:(i,total)=>{status.textContent='候補 '+i+'/'+total+' の比較を開始';},progress:(n,total,results,i,candidates)=>{status.textContent='候補 '+i+'/'+candidates+'：比較対戦 '+n+'/'+total+' 戦完了';}});
          if(trainingStop)throw Error('AI_TRAIN_CANCELLED');
          if(result.accepted){const s=aiTraining.adopt(result);status.textContent='合格・育成AIを保存しました。'+s.improvement+' / 練習 '+s.results.training.wins+'/4・未使用 '+s.results.heldout.wins+'/4';refreshTrainingSelection();renderGrowth();}
          else status.textContent='採用せず：'+result.reason+'。以前の設定を保持します。';
        }catch(e){status.textContent=e.message==='AI_TRAIN_CANCELLED'?'途中停止しました。保存済みAIは変更していません。':'練習停止：'+e.message+'。保存済みAIは変更していません。';}
        finally{trainingBusy=false;start.disabled=!eligible();stop.disabled=false;stop.textContent='閉じる';fields.forEach(f=>f.disabled=false);if(location.hash==='#battle')resumeReferenceAI();}
      };
    }catch(e){status.textContent='デッキ確認失敗：'+e.message;}
  }
  // AI_DECK_CHOICES_BEGIN
  function trainingHalfRows(deck,plans){
    return deck.cards.flatMap(e=>{const combined=plans.get(String(e.referenceOfficialCardId))?.facts?.combinedStadium;return combined?[{id:String(e.referenceOfficialCardId),name:e.name,count:e.count,leftNumber:combined.left?.collectorNumber||'左',rightNumber:combined.right?.collectorNumber||'右'}]:[];});
  }
  function applyTrainingHalves(deck,plans,halves=[]){
    const required=trainingHalfRows(deck,plans);
    if(!Array.isArray(halves)||halves.length!==required.length||new Set(halves.map(h=>h.id)).size!==halves.length||required.some(r=>!halves.some(h=>h.id===r.id&&h.count===r.count&&Number.isInteger(h.left)&&h.left>=0&&h.left<=r.count)))throw Error('複合スタジアムの左右の枚数を確認してください');
    return {...deck,cards:deck.cards.flatMap(e=>{const h=halves.find(h=>h.id===String(e.referenceOfficialCardId));return h?[['left',h.left],['right',e.count-h.left]].filter(([,count])=>count>0).map(([referenceCombinedHalf,count])=>({...e,count,referenceCombinedHalf})):[{...e}];})};
  }
  function collectTrainingDecks(saved,cards,plans,validate,signature){
    return saved.read().decks.map(d=>{
      const name=String(d.name||'名称未設定');
      try{
        const entries=saved.matchEntries(d,cards,plans);
        const deck={id:d.id,name,cards:entries};validate(deck);
        return {name,deck,combined:trainingHalfRows(deck,plans),signature:signature(deck),reason:''};
      }catch(e){
        const details=[String(e.message||e)];
        try{const info=saved.diagnoseDeck(d,cards,plans);for(const issue of info.issues)details.push(issue.name+' ×'+issue.count+' [ID '+issue.id+']：'+saved.diagnosisReason(issue.reason));}catch{}
        return {name,deck:null,reason:[...new Set(details)].join(' ／ ')};
      }
    });
  }
  // AI_DECK_CHOICES_END
  async function openDeckTraining(){
    if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||$('ai-deck-training-dialog'))return;
    const dialog=document.createElement('dialog');dialog.id='ai-deck-training-dialog';dialog.className='ai-training-sheet';
    dialog.innerHTML='<h2>デッキ専用育成AI</h2><details class="ai-specialist-help"><summary>育成方法</summary><p>同じ乱数・先攻後攻で現在のAIと比較し、練習相手と未使用検証相手の両方で改善した場合だけ保存します。対象と相手の同構成対戦も可能です。</p></details><section id="ai-specialist-setup"><h3>育成デッキ・対戦相手</h3><div id="ai-deck-training-fields"></div><div id="ai-deck-training-halves"></div><details id="ai-deck-training-unavailable" hidden><summary id="ai-deck-training-unavailable-summary"></summary><div id="ai-deck-training-reasons"></div></details><p id="ai-deck-training-growth"></p></section><section id="ai-specialist-picker" hidden aria-label="保存済みデッキ選択"><div class="ai-training-picker-head"><h3 id="ai-specialist-picker-title"></h3><button type="button" id="ai-specialist-picker-back">戻る</button></div><div id="ai-specialist-picker-list"></div></section><p id="ai-deck-training-status" role="status">デッキ確認中</p><div class="ai-training-footer"><button id="ai-deck-training-stop">閉じる</button><button class="primary" id="ai-deck-training-start" disabled>育成する</button></div>';
    document.body.append(dialog);dialog.showModal();
    const status=$('ai-deck-training-status'),start=$('ai-deck-training-start'),stop=$('ai-deck-training-stop'),growth=$('ai-deck-training-growth');
    const close=()=>{if(trainingBusy){trainingStop=true;stop.disabled=true;status.textContent='停止処理中';}else dialog.close();};
    stop.onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    try{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();await window.PokecaDeckStorage.refresh();if(!dialog.open)return;
      const savedRows=saved.read().decks;
      const rows=collectTrainingDecks(saved,cards,plans,deckTraining,aiTraining.deckSignature).map((r,i)=>({...r,id:savedRows[i].id,total:saved.total(savedRows[i]),art:saved.representative(savedRows[i],cards,plans)?.url||'ui/card-back.svg'}));
      const ready=rows.map((r,i)=>({...r,index:i})).filter(r=>r.deck);
      const unique=[...new Map(ready.map(r=>[r.signature,r])).values()];
      const unavailable=rows.filter(r=>!r.deck);
      const detail=$('ai-deck-training-unavailable');detail.hidden=!unavailable.length;detail.open=false;
      $('ai-deck-training-unavailable-summary').textContent='育成できないデッキ '+unavailable.length+'件（理由を表示）';
      for(const r of unavailable){const p=document.createElement('p');p.textContent=r.name+'：'+r.reason;$('ai-deck-training-reasons').append(p);}
      if(!rows.length){status.textContent='保存済みデッキがありません・対戦可能なデッキがありません';return;}
      const names=['育てるデッキ','練習相手','未使用検証相手'];
      const selected=names.map((_,i)=>unique[i]?.index??(unique.length===2&&i===2?unique[0].index:null));
      const setup=$('ai-specialist-setup'),picker=$('ai-specialist-picker'),list=$('ai-specialist-picker-list');
      let active=null;
      const fields=names.map((name,i)=>{const field=document.createElement('button');field.type='button';field.className='ai-training-slot';field.dataset.slot=String(i);field.setAttribute('aria-label',name+'を選ぶ');field.onclick=()=>openPicker(i);$('ai-deck-training-fields').append(field);return field;});
      const chosen=()=>selected.map(i=>i===null?null:rows[i]?.deck||null);
      function art(row){const img=document.createElement('img');img.src=row?.art||'ui/card-back.svg';img.alt='';img.loading='lazy';return img;}
      function renderFields(){fields.forEach((field,i)=>{const r=selected[i]===null?null:rows[selected[i]],label=document.createElement('span'),name=document.createElement('strong'),value=document.createElement('span'),count=document.createElement('small'),arrow=document.createElement('span');name.textContent=names[i];value.textContent=r?.name||'デッキを選ぶ';count.textContent=r?r.total+'/60枚':'';arrow.textContent='›';arrow.setAttribute('aria-hidden','true');label.append(name,value,count);field.replaceChildren(art(r),label,arrow);});}
      function closePicker(){const i=active;active=null;picker.hidden=true;setup.hidden=false;renderFields();renderHalves();refresh();fields[i]?.focus();}
      $('ai-specialist-picker-back').onclick=closePicker;
      function openPicker(i){
        if(trainingBusy)return;active=i;setup.hidden=true;picker.hidden=false;start.disabled=true;list.replaceChildren();$('ai-specialist-picker-title').textContent=names[i]+'を選択';
        for(const [j,r] of rows.entries()){
          const choice=document.createElement('button');choice.type='button';choice.className='ai-training-choice';choice.dataset.deckId=r.id;choice.disabled=!r.deck;choice.setAttribute('aria-pressed',String(selected[i]===j));
          const detail=document.createElement('span'),name=document.createElement('strong'),count=document.createElement('small'),note=document.createElement('small');
          const other=i===1?2:i===2?1:-1;
          const swap=other>=0&&selected[other]!==null&&rows[selected[other]].signature===r.signature;
          name.textContent=r.name;count.textContent=r.total+'/60枚';note.textContent=!r.deck?'育成不可':selected[i]===j?'✓ 選択中':swap?names[other]+'と入替':'選択可能';
          if(!r.deck){choice.title=r.reason;const reason=document.createElement('small');reason.textContent=r.reason;detail.append(name,count,note,reason);}else detail.append(name,count,note);
          choice.append(art(r),detail);
          choice.onclick=()=>{if(!r.deck||trainingBusy)return;if(swap)selected[other]=selected[i];selected[i]=j;closePicker();};list.append(choice);
        }
        $('ai-specialist-picker-back').focus();
      }
      const halfValues=new Map(),halfPanel=$('ai-deck-training-halves');
      const halfKey=(i,d,h)=>JSON.stringify([i,d.id,h.id,h.count]);
      function choicesFor(d,i){return trainingHalfRows(d,plans).map(h=>({id:h.id,count:h.count,left:halfValues.get(halfKey(i,d,h))}));}
      function renderHalves(){halfPanel.replaceChildren();chosen().forEach((d,i)=>{if(!d)return;for(const h of trainingHalfRows(d,plans)){const key=halfKey(i,d,h),prior=i===0?deckTraining(d).adopted()?.halves?.find(x=>x.id===h.id&&x.count===h.count):null;if(!halfValues.has(key)&&prior)halfValues.set(key,prior.left);const label=document.createElement('label');label.style.cssText='display:grid;gap:4px;margin-top:8px';label.textContent=['育成対象','練習相手','検証相手'][i]+'：'+d.name+' / '+h.name+'（'+h.count+'枚）';const select=document.createElement('select');select.style.cssText='min-height:44px;width:100%';select.append(new Option('左右の枚数を指定',''));for(let left=0;left<=h.count;left++)select.append(new Option('左 '+h.leftNumber+' '+left+'枚・右 '+h.rightNumber+' '+(h.count-left)+'枚',String(left)));select.value=halfValues.has(key)?String(halfValues.get(key)):'';select.onchange=()=>{if(select.value==='')halfValues.delete(key);else halfValues.set(key,Number(select.value));refresh();};label.append(select);halfPanel.append(label);}});}
      const halvesReady=list=>list.every((d,i)=>d&&choicesFor(d,i).every(h=>Number.isInteger(h.left)));
      const render=()=>{const target=chosen()[0];if(!target){growth.textContent='育てるデッキを選択してください';return;}const core=deckTraining(target),g=core.growthView();growth.textContent=target.name+'：Lv.'+g.level+' / 候補比較 '+g.games+'戦 / '+(g.games?(100*g.wins/g.games).toFixed(1)+'%':'未測定')+' / 採用 '+g.adoptions+'回'+(core.adopted()?' / 対戦利用可能':' / 未育成')+'。候補勝率は現行AIの勝率ではありません。';};
      const refresh=()=>{render();const list=chosen(),distinct=list.every(Boolean)&&aiTraining.deckSignature(list[1])!==aiTraining.deckSignature(list[2]),ok=distinct&&halvesReady(list);start.disabled=trainingBusy||active!==null||!ok;status.textContent='保存 '+rows.length+'件 ／ 育成可能 '+ready.length+'件。'+(ok?'準備完了':!ready.length?'対戦可能なデッキがありません':unique.length<2?'育成には構成が異なる相手2デッキが必要です':distinct?'複合スタジアムの左右を指定してください':'練習相手と未使用検証相手を異なる構成にしてください');};
      renderFields();renderHalves();refresh();
      start.onclick=async()=>{
        if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||active!==null)return;
        const list=chosen();if(!list.every(Boolean)||!halvesReady(list)||aiTraining.deckSignature(list[1])===aiTraining.deckSignature(list[2]))return;
        const halves=list.map(choicesFor),resolved=list.map((d,i)=>applyTrainingHalves(d,plans,halves[i]));
        const core=deckTraining(list[0]),current=core.adopted()?.profile||core.standard(),seeds=Array.from(crypto.getRandomValues(new Uint32Array(4)));
        trainingBusy=true;trainingStop=false;start.disabled=true;stop.textContent='途中停止';[...fields,...halfPanel.querySelectorAll('select')].forEach(f=>f.disabled=true);
        try{
          const result=await core.search({engine:Pokeca,decks:resolved,current,seedFor:i=>seeds[i],cancelled:()=>trainingStop||location.hash==='#battle',yieldNow:trainingYield,onEvaluation:render,progress:(n,total,_r,i,count)=>{status.textContent='候補 '+i+'/'+count+'：比較 '+n+'/'+total+'戦';}});
          if(trainingStop)throw Error('AI_TRAIN_CANCELLED');
          if(result.accepted){const s=core.adopt({...result,halves:halves[0]});status.textContent='採用：練習 '+s.results.training.wins+'/4（旧 '+s.results.training.referenceWins+'/4）、検証 '+s.results.heldout.wins+'/4（旧 '+s.results.heldout.referenceWins+'/4）';}else status.textContent='不採用：'+result.reason;
          render();
        }catch(e){status.textContent=e.message==='AI_TRAIN_CANCELLED'?'途中停止・既存AI維持':'育成停止：'+e.message;}
        finally{trainingBusy=false;stop.disabled=false;stop.textContent='閉じる';[...fields,...halfPanel.querySelectorAll('select')].forEach(f=>f.disabled=false);const list=chosen();start.disabled=!list.every(Boolean)||!halvesReady(list)||aiTraining.deckSignature(list[1])===aiTraining.deckSignature(list[2]);if(location.hash==='#battle')resumeReferenceAI();}
      };
    }catch(e){status.textContent='デッキ確認失敗：'+e.message;}
  }
  async function openDeckAITransfer(){
    if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||$('ai-deck-transfer-dialog'))return;
    const dialog=document.createElement('dialog');dialog.id='ai-deck-transfer-dialog';dialog.style.cssText='width:min(90vw,420px);max-height:85vh;overflow:auto;padding:16px';
    dialog.innerHTML='<h2>育成AIのバックアップ・共有</h2><p>公式カードIDと枚数（60枚）、判断設定、育成記録をJSONにまとめます。</p><label>書き出すデッキ<select id="ai-transfer-deck"></select></label><button id="ai-transfer-export" disabled>JSONを書き出す</button><hr><label>受け取ったJSON<input id="ai-transfer-file" type="file" accept=".json,application/json"></label><p id="ai-transfer-preview"></p><button id="ai-transfer-import" disabled>デッキ60枚とAIを追加</button><p id="ai-transfer-status" role="status">デッキ確認中</p><button id="ai-transfer-close">閉じる</button>';
    document.body.append(dialog);dialog.showModal();dialog.addEventListener('close',()=>dialog.remove(),{once:true});$('ai-transfer-close').onclick=()=>dialog.close();
    const transfer=deckTransfer(),status=$('ai-transfer-status'),select=$('ai-transfer-deck'),exportButton=$('ai-transfer-export'),importButton=$('ai-transfer-import'),file=$('ai-transfer-file'),preview=$('ai-transfer-preview');
    let pending=null,fileSeq=0;
    try{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();await window.PokecaDeckStorage.refresh();if(!dialog.open)return;
      const exports=[];
      for(const d of saved.read().decks){try{
        const deck={id:d.id,name:d.name,cards:saved.matchEntries(d,cards,plans)};
        const core=deckTraining(deck),adopted=core.adopted(),shared=transfer.lookup(deck);
        if(adopted)exports.push({deck,data:transfer.encode(deck,adopted,core.growthView())});
        else if(shared)exports.push({deck,data:shared});
      }catch{}}
      exports.forEach((r,i)=>select.append(new Option(r.deck.name,String(i))));exportButton.disabled=!exports.length;
      status.textContent=exports.length?'書き出し可能 '+exports.length+'件':'育成済みAIなし・ファイル読み込みは可能';
      exportButton.onclick=()=>{
        const row=exports[Number(select.value)];if(!row)return;
        const blob=new Blob([JSON.stringify(row.data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download=(row.deck.name.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,60)||'deck')+'-ai.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
        status.textContent='60枚とAI設定を含むJSONを書き出しました';
      };
      file.onchange=async()=>{
        const seq=++fileSeq;pending=null;importButton.disabled=true;preview.textContent='';
        try{const f=file.files?.[0];if(!f)return;if(f.size>transfer.maxSize)throw Error('ファイルが大きすぎます');const raw=await f.text();if(seq!==fileSeq||!dialog.open)return;
          const checked=transfer.preview(raw,cards,plans,'preview');pending=raw;preview.textContent=checked.data.deck.name+'：60枚・'+checked.data.deck.cards.length+'種類。申告育成記録 '+checked.data.stats.games+'戦。既存デッキとは別に追加します。';importButton.disabled=false;status.textContent='形式と公式カードを照合済み。育成実績は未検証です。';
        }catch(e){if(seq===fileSeq)status.textContent='読み込み不可：'+e.message;}
      };
      importButton.onclick=async()=>{
        if(!pending)return;
        importButton.disabled=true;
        try{const raw=pending,id=crypto.randomUUID();const deck=await window.PokecaDeckStorage.mutate(staged=>createDeckAITransfer(staged,saved).restore(raw,cards,plans,id));pending=null;importButton.disabled=true;file.value='';preview.textContent='';status.textContent=deck.name+'：60枚と共有AIを追加しました。対戦時に共有・復元AIを選択できます。';window.dispatchEvent(new Event('pokeca-deck-ai-imported'));}
        catch(e){status.textContent='復元失敗：'+e.message;importButton.disabled=!pending;}
      };
    }catch(e){status.textContent='デッキ確認失敗：'+e.message;}
  }
  // AI_DUEL_BEGIN
  async function runDeckAIDuel({engine,choose,players,games=4,seedFor,cancelled=()=>false,yieldNow=()=>Promise.resolve(),progress=()=>{}}){
    if(![2,4,10].includes(games)||!Array.isArray(players)||players.length!==2||players[0].key===players[1].key)throw Error('異なるAIを2つ選択してください');
    for(const p of players){
      if(!p.deck?.cards?.length||p.deck.cards.reduce((s,c)=>s+c.count,0)!==60||p.profile?.version!==1||!['evolution','bench','energy'].every(k=>Number.isInteger(p.profile[k])&&p.profile[k]>=0&&p.profile[k]<=2))throw Error('60枚と有効なAI設定が必要です');
    }
    const check=()=>{if(cancelled())throw Error('AI_DUEL_CANCELLED');};
    const report={version:1,createdAt:Date.now(),players:players.map(p=>({name:p.deck.name,source:p.source,profile:{...p.profile},cards:p.deck.cards.map(c=>({id:String(c.referenceOfficialCardId),count:c.count,...(c.referenceCombinedHalf?{half:c.referenceCombinedHalf}:{})}))})),requested:games,wins:[0,0],unfinished:0,results:[]};
    const rnd=seed=>{let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};};
    for(let i=0;i<games;i++){
      check();
      const seed= i%2===0 ? seedFor(i/2)>>>0 : report.results[i-1].seed;
      const firstPlayer=i%2===0?'you':'ai';
      const result={seed,first:firstPlayer==='you'?0:1,winner:null,actions:0};
      try{
        const built=engine.createReferenceValidationMatch({decks:players.map(p=>p.deck)},{rng:rnd(seed),firstPlayer,firstDeck:0});
        if(!built.ok)throw Error('対戦開始失敗：'+built.stage);
        let game=built.game;
        const port=engine.createUIPort({getGame:()=>game,setGame:x=>{game=x;}});
        if(!port.loadGame(game).ok)throw Error('対戦盤面検証失敗');
        for(let step=0;step<=400;step++){
          check();
          const state=port.getSnapshot();
          if(state.status==='finished'){
            if(!['you','ai'].includes(state.winner))throw Error('勝者未確定');
            result.winner=state.winner==='you'?0:1;
            break;
          }
          if(step===400)throw Error('手数上限');
          const actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;
          if(!['you','ai'].includes(actor))throw Error('行動者不明');
          const dispatched=await engine.chooseAndDispatch(port,actor,input=>{
            const legalActions=input.legalActions.filter(a=>a.type!=='draw');
            if(!legalActions.length)throw Error('合法手なし');
            return choose({...input,legalActions},players[actor==='you'?0:1].profile);
          });
          if(!dispatched.ok||dispatched.aiDiagnostic?.truncated)throw Error('対戦処理未完了：'+(dispatched.errors||[]).join(' / '));
          result.actions++;await yieldNow();
        }
      }catch(e){if(e.message==='AI_DUEL_CANCELLED')throw e;result.error=String(e.message||e).slice(0,300);}
      check();
      if(result.winner===null)report.unfinished++;else report.wins[result.winner]++;
      report.results.push(result);progress(report);await yieldNow();
    }
    check();return report;
  }
  // AI_DUEL_END
  const aiDuelHistoryKey='pokeca-ai-duel-history-v1';
  function readAIDuelHistory(){try{const rows=JSON.parse(localStorage.getItem(aiDuelHistoryKey)||'[]');return Array.isArray(rows)?rows.filter(x=>x?.version===1&&Array.isArray(x.players)&&x.players.length===2&&Array.isArray(x.wins)&&x.wins.length===2&&Array.isArray(x.results)).slice(0,10):[];}catch{return [];}}
  async function openAIDuel(){
    if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||document.querySelector('dialog[open]'))return;
    const dialog=document.createElement('dialog');dialog.id='ai-duel-dialog';dialog.style.cssText='width:min(90vw,420px);max-height:85vh;overflow:auto;padding:16px';
    dialog.innerHTML='<h2>AI同士の対戦</h2><p>保存済みの通常対戦可能なデッキを標準AI・育成AI・共有AIで対戦させます。先攻・後攻を同数にして自動対戦します。育成設定は変更しません。</p><label>AI A<select id="ai-duel-a"></select></label><label>AI B<select id="ai-duel-b"></select></label><label>対戦数<select id="ai-duel-games"><option value="2">2戦</option><option value="4" selected>4戦</option><option value="10">10戦</option></select></label><div id="ai-duel-halves"></div><details id="ai-duel-unavailable" hidden><summary>使用できないデッキ</summary><div id="ai-duel-reasons"></div></details><p id="ai-duel-status" role="status">デッキ確認中</p><button id="ai-duel-start" disabled>自動対戦開始</button> <button id="ai-duel-stop">閉じる</button><p id="ai-duel-score"></p><button id="ai-duel-export" disabled>結果JSONを書き出す</button><details><summary>最近のAI対戦結果</summary><div id="ai-duel-history"></div></details>';
    document.body.append(dialog);dialog.showModal();
    const a=$('ai-duel-a'),b=$('ai-duel-b'),games=$('ai-duel-games'),status=$('ai-duel-status'),start=$('ai-duel-start'),stop=$('ai-duel-stop'),score=$('ai-duel-score'),exportButton=$('ai-duel-export'),historyPanel=$('ai-duel-history');
    let last=null;
    const resultText=r=>r.players[0].name+' '+r.wins[0]+'勝 ／ '+r.players[1].name+' '+r.wins[1]+'勝 ／ 未完走 '+r.unfinished+'戦';
    function renderHistory(){historyPanel.replaceChildren();for(const r of readAIDuelHistory()){const p=document.createElement('p');p.textContent=new Date(r.createdAt).toLocaleString()+' '+resultText(r);const btn=button('結果JSON',()=>downloadJSON(r,'pokeca-ai-duel-'+r.createdAt+'.json'));historyPanel.append(p,btn);}}
    renderHistory();
    const close=()=>{if(trainingBusy){trainingStop=true;stop.disabled=true;status.textContent='停止処理中';}else dialog.close();};
    stop.onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    exportButton.onclick=()=>{if(last)downloadJSON(last,'pokeca-ai-duel-'+last.createdAt+'.json');};
    try{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();await window.PokecaDeckStorage.refresh();if(!dialog.open)return;
      const rows=collectTrainingDecks(saved,cards,plans,deckTraining,aiTraining.deckSignature),options=[];
      const blocked=rows.filter(r=>!r.deck);
      $('ai-duel-unavailable').hidden=!blocked.length;
      for(const r of blocked){const p=document.createElement('p');p.textContent=r.name+'：'+r.reason;$('ai-duel-reasons').append(p);}
      for(const r of rows){
        if(!r.deck){options.push({label:r.name+'（対戦不可）',reason:r.reason});continue;}
        const deck=r.deck,core=deckTraining(deck),local=core.adopted(),shared=deckTransfer().lookup(deck);
        options.push({key:JSON.stringify([deck.id,'standard']),deck,source:'標準AI',profile:core.standard(),label:deck.name+'（標準AI）'});
        if(local)options.push({key:JSON.stringify([deck.id,'local']),deck,source:'育成済み',profile:local.profile,halves:local.halves||[],label:deck.name+'（育成AI Lv.'+core.growthView().level+'）'});
        if(shared)options.push({key:JSON.stringify([deck.id,'shared']),deck,source:'共有・申告成績未検証',profile:shared.profile,halves:shared.halves||[],label:deck.name+'（共有AI）'});
      }
      const ready=options.map((p,i)=>({p,i})).filter(r=>r.p.deck);
      for(const field of [a,b]){field.style.cssText='width:100%;min-height:44px;font-size:16px';field.append(new Option('選択してください',''));options.forEach((p,i)=>{const o=new Option(p.label,String(i));o.disabled=!p.deck;field.append(o);});}
      a.value=ready[0]?String(ready[0].i):'';b.value=ready[1]?String(ready[1].i):'';
      const chosen=()=>[a,b].map(f=>f.value===''?null:options[Number(f.value)]||null),halfValues=new Map(),panel=$('ai-duel-halves');
      const halfKey=(p,i,h)=>JSON.stringify([i,p.key,h.id,h.count]);
      const halvesFor=(p,i)=>trainingHalfRows(p.deck,plans).map(h=>({id:h.id,count:h.count,left:p.halves?.find(x=>x.id===h.id&&x.count===h.count)?.left??halfValues.get(halfKey(p,i,h))}));
      const readyHalves=ps=>ps.every((p,i)=>p?.deck&&halvesFor(p,i).every(h=>Number.isInteger(h.left)));
      function renderHalves(){panel.replaceChildren();chosen().forEach((p,i)=>{if(!p?.deck)return;for(const h of trainingHalfRows(p.deck,plans)){const fixed=p.halves?.find(x=>x.id===h.id&&x.count===h.count),key=halfKey(p,i,h);const label=document.createElement('label');label.textContent=(i?'AI B':'AI A')+'：'+h.name+'（'+h.count+'枚）';const field=document.createElement('select');field.style.cssText='width:100%;min-height:44px';field.append(new Option('左右の枚数を指定',''));for(let n=0;n<=h.count;n++)field.append(new Option('左 '+n+'枚・右 '+(h.count-n)+'枚',String(n)));field.value=fixed?String(fixed.left):halfValues.has(key)?String(halfValues.get(key)):'';field.disabled=Boolean(fixed);field.onchange=()=>{if(field.value==='')halfValues.delete(key);else halfValues.set(key,Number(field.value));refresh();};label.append(field);panel.append(label);}});}
      const refresh=()=>{const ps=chosen(),distinct=ps.every(p=>p?.deck)&&a.value!==b.value;start.disabled=!distinct||!readyHalves(ps);status.textContent=ready.length<2?'対戦可能なAIが2つ必要です':!distinct?'異なるAIを選んでください':!readyHalves(ps)?'複合スタジアムの左右を指定してください':'準備完了';};
      a.onchange=b.onchange=()=>{renderHalves();refresh();};renderHalves();refresh();
      start.onclick=async()=>{
        if(trainingBusy||aiPracticeRunning||location.hash==='#battle'||start.disabled)return;
        const ps=chosen();if(!readyHalves(ps)||a.value===b.value)return;
        const players=ps.map((p,i)=>({...p,deck:applyTrainingHalves(p.deck,plans,halvesFor(p,i))})),count=Number(games.value);
        const seeds=crypto.getRandomValues(new Uint32Array(count/2));
        trainingBusy=true;trainingStop=false;start.disabled=true;stop.textContent='途中停止';[a,b,games,...panel.querySelectorAll('select')].forEach(x=>x.disabled=true);
        last=null;exportButton.disabled=true;score.textContent='';status.textContent='自動対戦開始';
        try{
          const report=await runDeckAIDuel({engine:Pokeca,choose:aiTraining.choose,players,games:count,seedFor:i=>seeds[i],cancelled:()=>trainingStop||location.hash==='#battle',yieldNow:trainingYield,progress:r=>{status.textContent=r.results.length+'/'+count+'戦完了';score.textContent=resultText(r);}});
          last=report;exportButton.disabled=false;score.textContent=resultText(report);
          try{localStorage.setItem(aiDuelHistoryKey,JSON.stringify([report,...readAIDuelHistory()].slice(0,10)));renderHistory();status.textContent=report.unfinished?'対戦終了・未完走あり（勝敗に含めません）':'全対戦完走・結果保存済み';}
          catch{status.textContent='対戦終了・端末保存失敗。結果JSONを書き出せます。';}
        }catch(e){status.textContent=e.message==='AI_DUEL_CANCELLED'?'途中停止・育成設定は変更していません。途中結果は保存しません。':'対戦停止：'+e.message;}
        finally{trainingBusy=false;stop.disabled=false;stop.textContent='閉じる';[a,b,games].forEach(x=>x.disabled=false);renderHalves();start.disabled=!chosen().every(p=>p?.deck)||a.value===b.value||!readyHalves(chosen());if(location.hash==='#battle')resumeReferenceAI();}
      };
    }catch(e){status.textContent='デッキ確認失敗：'+e.message;}
  }
  const metrics={moves:0,shuffles:0,animationErrors:0};
  let animationsEnabled=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  let opponentReplay=null,concessionInProgress=false;
  const OPPONENT_REPLAY_SPEED_KEY='pokeca-opponent-replay-speed-v1';
  const OPPONENT_REPLAY_SPEEDS=Object.freeze({
    fastest:Object.freeze({label:'最速',description:'演出待ちなし',name:0,action:0,result:0}),
    fast:Object.freeze({label:'速い',description:'1行動 約3秒',name:800,action:700,result:1500}),
    slow:Object.freeze({label:'遅い',description:'1行動 約5秒',name:1200,action:1200,result:2600})
  });
  let opponentReplaySpeed='fast';
  try{const savedSpeed=localStorage.getItem(OPPONENT_REPLAY_SPEED_KEY);if(Object.hasOwn(OPPONENT_REPLAY_SPEEDS,savedSpeed))opponentReplaySpeed=savedSpeed;}catch{}
  function setOpponentReplaySpeed(key){
    if(!Object.hasOwn(OPPONENT_REPLAY_SPEEDS,key))return;
    opponentReplaySpeed=key;
    $('opponent-speed-quick').value=key;
    try{localStorage.setItem(OPPONENT_REPLAY_SPEED_KEY,key);}catch{toast('速度を変更しましたが端末に保存できません');return;}
    toast('相手の行動速度：'+OPPONENT_REPLAY_SPEEDS[key].label+(opponentReplay?'（次の行動から）':''));
  }
  $('opponent-speed-quick').value=opponentReplaySpeed;
  $('opponent-speed-quick').addEventListener('change',event=>setOpponentReplaySpeed(event.target.value));
  function opponentReplaySpeedMenu(){
    openSheet('相手の行動速度','<p>相手の行動表示の時間を調整します。AIの判断・カード効果は変わりません。</p><div id="opponent-speed-choices" class="menu-list"></div><p>アニメーションがオフの場合は演出待ちなしになります。</p>');
    const list=$('opponent-speed-choices');
    for(const [key,preset] of Object.entries(OPPONENT_REPLAY_SPEEDS)){
      const option=button(preset.label+'（'+preset.description+'）',()=>{
        closeSheet();setOpponentReplaySpeed(key);
      },{className:key===opponentReplaySpeed?'primary':''});
      option.setAttribute('aria-pressed',String(key===opponentReplaySpeed));option.dataset.replaySpeed=key;list.append(option);
    }
  }
  const sheet=$('sheet');
  const tableUI=window.PokecaTableUI,cardZoom=tableUI.installZoom(document);
  function japaneseError(value){
    const msg=String(value ?? '操作できません');
    const known=[
      [/Normal energy attachment already used this turn/i,'この番はすでにエネルギーを1枚つけています'],
      [/Not this player's turn|Only the current player may draw through this action|Action player is not the current turn player/i,'今は自分の番ではありません'],
      [/First player cannot attack on the first turn/i,'先攻最初の番はワザを使えません'],
      [/An attack has already been used this turn/i,'この番はすでにワザを使っています'],
      [/Attack energy cost is not satisfied|Insufficient Energy|Missing required .* Energy/i,'ワザに必要なエネルギーが足りません'],
      [/Selected hand card does not exist|Hand card not found/i,'選択した手札が見つかりません'],
      [/Normal energy attachment/i,'エネルギーをつけられません'],
      [/RETURN_ENERGY_TARGET_MISMATCH/i,'エネルギーをもどす場合は、ダメージを与える相手のベンチポケモンを選んでください'],
      [/RETURN_ENERGY_EXACT_UNITS|INSUFFICIENT_SELECTED_ENERGY_UNITS|REDUNDANT_SELF_ENERGY|INVALID_ENERGY_EFFECT_SELECTION/i,'エネルギーは合計で必要な個数ぶん選んでください'],
      [/RETURN_ENERGY_NOT_ATTACHED|INVALID_SELF_ENERGY_SELECTION/i,'選んだエネルギーがついていません'],
      [/INVALID_REFERENCE_SELECTION|INVALID_SELECTION|INVALID_DEPENDENT_SELECTION/i,'選択内容を確認してください'],
      [/No legal|Illegal action|Action is not legal/i,'この操作はできません']
    ];
    for(const [pattern,label] of known)if(pattern.test(msg))return label;
    return msg;
  }
  // Battle messages live in the hand-heading status line: always visible,
  // never covering the hand or buttons, and kept until the next successful
  // action so they can be read (or photographed) at leisure. The floating
  // toast remains for non-battle screens, open dialogs, and long messages.
  function battleStatusActive(){return location.hash==='#battle'&&!document.getElementById('battle-setup-screen');}
  function setHandStatus(text,kind){handStatusOverride=text?{text,kind:kind||'info'}:null;updateHandScrollHint();}
  function clearHandStatus(kind){if(handStatusOverride&&(!kind||handStatusOverride.kind===kind)){handStatusOverride=null;updateHandScrollHint();}}
  function showFloatingToast(msg,ms){const el=$('toast');el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),ms);}
  function toast(text,kind='info'){const msg=japaneseError(text);$('toast').textContent=msg;
    if(battleStatusActive()){setHandStatus(msg,kind);
      if(document.querySelector('dialog[open]'))showFloatingToast(msg,2600);
      else if(msg.length>30)showFloatingToast(msg,8000);
      else{$('toast').classList.remove('visible');clearTimeout(toastTimer);}
      return;}
    showFloatingToast(msg,Math.min(8000,Math.max(2600,msg.length*140)));}
  let refreshImageSheet=null;
  function closeSheet(){refreshImageSheet=null;if(sheet.open)sheet.close();if(typeof prizeDialogOpen!=='undefined')prizeDialogOpen=false;}
  // A tap on the dimmed backdrop closes information sheets, but not confirmation dialogs.
  // Require pointer down and up to both be outside to avoid dismissing during a swipe.
  let sheetBackdropDown=false;
  sheet.addEventListener('pointerdown',event=>{
    const rect=sheet.getBoundingClientRect();
    sheetBackdropDown=event.target===sheet&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom);
  });
  sheet.addEventListener('pointerup',event=>{
    const rect=sheet.getBoundingClientRect();
    const outside=event.target===sheet&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom);
    if(sheetBackdropDown&&outside&&sheet.open)closeSheet();
    sheetBackdropDown=false;
  });
  sheet.addEventListener('pointercancel',()=>{sheetBackdropDown=false;});
  function openSheet(title,html){window.PokecaRtcQr?.dispose();refreshImageSheet=null;$('sheet-title').textContent=title;$('sheet-content').innerHTML=html;if(!sheet.open)sheet.showModal();}
  // A separate modal preserves the exact selection DOM, selected IDs, promise
  // and scroll position. It reads only the current player's authorized view.
  function addHandReview(){
    if($('selection-hand-review-open'))return;
    const host=$('sheet-content').querySelector('.deck-selection-summary')||$('sheet-content');
    const trigger=button('手札を確認する',()=>showSelectionHandReview());
    trigger.id='selection-hand-review-open';trigger.className='selection-hand-review-open';
    if(host.id==='sheet-content')host.prepend(trigger);else host.append(trigger);
  }
  function showSelectionHandReview(){
    if(!sheet.open||$('selection-hand-review'))return;
    const cards=mine()?.hand||[];
    const dialog=document.createElement('dialog');
    dialog.id='selection-hand-review';dialog.setAttribute('aria-labelledby','selection-hand-review-title');
    dialog.innerHTML='<h2 id="selection-hand-review-title">自分の手札（'+cards.length+'枚）</h2><p>閲覧のみ・選択内容はそのままです。カードをタップすると拡大できます。</p><div id="selection-hand-review-grid"></div><div id="selection-hand-review-detail" hidden></div><button type="button" id="selection-hand-review-back" class="primary">選択に戻る</button>';
    const grid=dialog.querySelector('#selection-hand-review-grid'),detail=dialog.querySelector('#selection-hand-review-detail'),back=dialog.querySelector('#selection-hand-review-back');
    const returnFromDetail=()=>{detail.hidden=true;detail.replaceChildren();grid.hidden=false;back.textContent='選択に戻る';};
    for(const card of cards){
      const item=button(card.name,()=>{
        detail.innerHTML='<strong>'+esc(battleCardName(card))+'</strong><div class="review-detail-art">'+cardArt(card)+'</div>';
        grid.hidden=true;detail.hidden=false;back.textContent='手札一覧に戻る';
      });
      item.className='review-hand-card';item.setAttribute('aria-label',battleCardName(card)+'・拡大');
      item.innerHTML='<span class="review-hand-art">'+cardArt(card)+'</span><span>'+esc(battleCardName(card))+'</span>';
      grid.append(item);
    }
    if(!cards.length)grid.textContent='手札はありません。';
    back.onclick=()=>{if(!detail.hidden)returnFromDetail();else dialog.close();};
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!detail.hidden)returnFromDetail();else dialog.close();});
    const closeWithParent=()=>{if(dialog.open)dialog.close();};
    sheet.addEventListener('close',closeWithParent,{once:true});
    dialog.addEventListener('close',()=>{sheet.removeEventListener('close',closeWithParent);dialog.remove();},{once:true});
    document.body.append(dialog);dialog.showModal();
  }
  function button(label,callback,options={}){const b=document.createElement('button');b.textContent=label;b.disabled=options.disabled || false;if(options.className)b.className=options.className;b.onclick=callback;return b;}
  let confirmTouchGuardUntil=0;
  function confirmAction(message){return new Promise(resolve=>{const d=$('confirm-dialog');$('confirm-message').textContent=message;let settled=false;
    const done=value=>{if(settled)return;settled=true;confirmTouchGuardUntil=Date.now()+700;suppressClick=Math.max(suppressClick,confirmTouchGuardUntil);d.close();resolve(value);};
    $('confirm-ok').onclick=()=>done(true);$('confirm-cancel').onclick=()=>done(false);d.oncancel=e=>{e.preventDefault();done(false);};d.showModal();});}
  function view(){const s=port.getView('you');if(s.status==='finished'){delete s.pendingPrizeSelection;delete s.pendingReferenceChoice;}return s;}
  function mine(){return view().players.find(p=>p.id==='you');}
  function imageURL(card){
    // Prefer the official source URL carried by the verified card record.
    // Never guess a print from its name when an official identity is present.
    const currentPrint=card.evolutionCards?.length?card.evolutionCards[card.evolutionCards.length-1]:card;
    const cardId=String(currentPrint.officialCardId ?? currentPrint.catalogCardId ?? '');
    const verifiedUrl=window.PokecaImageResolver?.resolvePreview(card) || '';
    const explicit=currentPrint.imageUrl || currentPrint.imageSourceUrl || currentPrint.images?.find(x=>x?.sourceUrl)?.sourceUrl || '';
    // A verified official print takes precedence over unverified runtime URLs.
    if(verifiedUrl)return verifiedUrl;
    const reference=card.validationReference&&Pokeca.getReferenceEffectRecord(card);
    if(reference?.source.kind==='saved-official-extension')return reference.imageSourceUrl;
    if(explicit)return ''; // Unverified state URLs cannot override the ID registry.
    // Never substitute a different official print for an identified card.
    // Unidentified practice cards may use name-based artwork only as a preview.
    if(cardId||currentPrint.set!=null||currentPrint.setCode!=null||currentPrint.cardNumber!=null)return '';
    return window.PokecaArt?.[currentPrint.name] || '';
  }
  function fallbackArt(card){return `<span class="card-fallback"><span class="symbol">${esc(symbols[card.energyType] || (card.kind==='tool'?'⌘':card.cardType==='SUPPORTER'?'♧':'◈'))}</span><strong>${esc(card.name || 'カード')}</strong><small>${card.kind==='energy'?'エネルギー':card.kind==='tool'?'どうぐ':card.basic===false?'進化':card.kind==='pokemon'?'HP '+card.hp:'カード'}</small></span>`;}
  // Original energy-card illustration for the practice deck (not an official print).
  // Energy type is explicit in the game state, so no card-name/print inference is needed.
  function energyArt(card){
    if(card.kind!=='energy')return '';
    const palette={
      '草':['#458c4b','#e2f3c6','✦'],'炎':['#d95830','#ffe0a2','●'],
      '水':['#287db6','#d2edff','◆'],'雷':['#c79b17','#fff2a0','ϟ'],
      '超':['#844da5','#ead6f6','◉'],'闘':['#a87944','#f3dec0','◆'],
      '悪':['#444654','#d4d6df','◐'],'鋼':['#65828a','#dce9ed','⬡']
    };
    const [dark,light,symbol]=palette[card.energyType]||['#657e75','#e0ebe6','◇'];
    const type=String(card.energyType||'エネルギー').replace(/[<>&"']/g,'');
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="220" height="308" viewBox="0 0 220 308"><defs><linearGradient id="g" x2=".7" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs><rect width="220" height="308" rx="12" fill="#f5f1db"/><rect x="8" y="8" width="204" height="292" rx="9" fill="url(#g)" stroke="${dark}" stroke-width="5"/><text x="110" y="37" font-size="17" font-family="sans-serif" font-weight="bold" fill="#24352d" text-anchor="middle">基本${type}エネルギー</text><circle cx="110" cy="150" r="77" fill="${dark}" stroke="#fff9e7" stroke-width="9"/><circle cx="110" cy="150" r="63" fill="none" stroke="${light}" stroke-width="3"/><text x="110" y="178" font-size="85" font-family="sans-serif" font-weight="bold" fill="#fff" text-anchor="middle">${symbol}</text><text x="110" y="278" font-size="13" font-family="sans-serif" fill="#24352d" text-anchor="middle">操作練習用イメージ</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }
  function cardArt(card,{showProvisionalTitle=true}={}){
    let display=window.PokecaImageResolver?.resolveDisplay(card);
    const extra=card.validationReference&&Pokeca.getReferenceEffectRecord(card);
    if(extra?.source.kind==='saved-official-extension')display={mode:'provisional-preview',referenceOfficialCardId:extra.officialCardId};
    const displayAttrs=`data-image-mode="${esc(display?.mode||'missing')}" data-preview-reference-id="${esc(display?.referenceOfficialCardId||'')}" title="${showProvisionalTitle&&display?.mode==='provisional-preview'?'暫定画像・正式採用版未確定':'カード画像'}"`;
    const officialBasicEnergy={'水':'https://www.pokemon-card.com/assets/images/card_images/large/ENE/046118_E_KIHONMIZUENERUGI.jpg'};
    const identifiedPrint=card.officialCardId!=null||card.catalogCardId!=null||card.set!=null||card.setCode!=null||card.cardNumber!=null;
    const energyUrl=card.kind==='energy'?(imageURL(card)||(identifiedPrint?energyArt(card):(officialBasicEnergy[card.energyType]||energyArt(card)))):'';
    if(energyUrl){
      const energyFallback=energyArt(card);
      const fallback=energyFallback&&energyFallback!==energyUrl?`<img class="art-load-fallback" src="${esc(energyFallback)}" alt="${esc(card.energyType||'')}エネルギー" draggable="false" hidden>`:`<img class="art-load-fallback" src="${esc(fixedDeckPlaceholder(card.name))}" alt="${esc(card.name)}（オリジナル仮画像）" draggable="false" hidden>`;
      return `<img ${displayAttrs} src="${esc(energyUrl)}" alt="${esc(card.energyType||'')}エネルギー" draggable="false">${fallback}`;
    }
    const url=imageURL(card);
    if(!url)return `<img src="${esc(fixedDeckPlaceholder(card.name))}" alt="${esc(card.name)}（オリジナル仮画像）" draggable="false">`;
    const identified=card.officialCardId!=null||card.catalogCardId!=null||card.evolutionCards?.some(p=>p.officialCardId!=null||p.catalogCardId!=null);
    const bundled=identified?'':(window.PokecaArt?.[card.name]||'');
    const fallback=bundled&&bundled!==url
      ?`<img class="art-load-fallback" src="${esc(bundled)}" alt="${esc(card.name)}" draggable="false" hidden>`
      :`<img class="art-load-fallback" src="${esc(fixedDeckPlaceholder(card.name))}" alt="${esc(card.name)}（オリジナル仮画像）" draggable="false" hidden>`;
    return `<img ${displayAttrs} src="${esc(url)}" alt="${esc(card.name)}" draggable="false">${fallback}`;
  }
    // Image hosts can reject hotlinks or fail offline; keep the card operable.
  document.addEventListener('error',event=>{
    const img=event.target;
    if(img?.tagName!=='IMG'||!img.nextElementSibling?.classList.contains('art-load-fallback'))return;
    const id=img.closest('[data-official-card-id]')?.dataset.officialCardId||null;
    const report=window.PokecaImageFailures||(window.PokecaImageFailures=[]);
    const entry={name:img.alt||'',officialCardId:id,sourceUrl:img.currentSrc||img.src||'',reason:'IMAGE_LOAD_ERROR'};
    if(!report.some(item=>item.sourceUrl===entry.sourceUrl&&item.officialCardId===entry.officialCardId))report.push(entry);
    const fallback=img.nextElementSibling;
    img.hidden=true;
    if(fallback.tagName==='IMG'){
      // If the bundled art also fails, retain an operable, labelled card.
      let textFallback=fallback.nextElementSibling;
      if(!textFallback||!textFallback.classList.contains('art-load-fallback')){
        textFallback=document.createElement('span');
        textFallback.className='art-load-fallback';
        textFallback.textContent=img.alt||'カード画像なし';
        fallback.insertAdjacentElement('afterend',textFallback);
      }
      textFallback.hidden=true;
    }
    fallback.hidden=false;
  },true);
  // Image decode repaints the existing node; never replace touch targets during gestures.
  document.addEventListener('load',event=>{
    if(event.target?.tagName==='IMG')event.target.dataset.imageLoad='loaded';
  },true);
  function redrawImagesWhenIdle(){
    if(drag||$('confirm-dialog').open){setTimeout(redrawImagesWhenIdle,80);return;}
    render();
  }
  function refreshCurrentImageSheet(){
    if(!sheet.open||!refreshImageSheet)return;
    const update=refreshImageSheet,scroll=($('card-gallery-grid')||$('sheet-content')).scrollTop;update();($('card-gallery-grid')||$('sheet-content')).scrollTop=scroll;
  }
    function statesFor(snapshot,id){return port.getStatusView().filter(s=>s.targetInstanceId===id);}
  function damageBadge(card){
    return card.damage?`<span class="badge damage field-damage" aria-label="ダメージ ${esc(card.damage)}">${esc(card.damage)}</span>`:'';
  }
  function badges(card,snapshot,owner){let html='';
    

    if(card.statusCondition)html+=`<span class="badge effect" data-state-card="${esc(idOf(card))}">${esc(port.getCardInfo(owner.id,idOf(card))?.specialStatus?.short || card.statusCondition)}</span>`;
    const states=statesFor(snapshot,idOf(card));for(const state of states)html+=`<span class="badge effect" role="button" aria-label="${esc(state.label)}・詳細" data-state-card="${esc(idOf(card))}">${esc(state.short)}</span>`;
    if(Object.keys(owner.turnLimits?.abilityUses || {}).some(k=>k.startsWith(idOf(card)+':')))html+='<span class="badge used">特性 使用済</span>';
    return html?`<span class="badges">${html}</span>`:'';
  }
  function attachedEnergyHTML(card){
    if(card.kind!=='pokemon'||(!card.energyCards?.length&&!card.tools?.length))return '';
    const groups=new Map();
    for(const energy of card.energyCards||[]){
      const special=energy.isSpecial===true||energy.energyType==='特殊';
      const key=special?'special:'+energy.name:'basic:'+(energy.energyType||energy.name);
      if(!groups.has(key))groups.set(key,{energy,count:0,label:special?(energy.name||'特殊エネルギー'):(energy.energyType||energy.name||'エネルギー'),special});
      groups.get(key).count++;
    }
    const thumbs=[...groups.values()].map(g=>{
      // Reuse the same verified image/fallback pipeline as the hand and board.
      const image=cardArt(g.energy);
      const fullName=g.energy.name||(g.special?'特殊エネルギー':(g.energy.energyType||'')+'エネルギー');
      const shortLabel=g.special?fullName:(g.energy.energyType||fullName);
      return `<span class="attached-energy-card${g.special?' special-energy':''}" data-attached-name="${esc(fullName)}" data-attached-count="${g.count}" data-attached-kind="${g.special?'special-energy':'energy'}" title="${esc(g.label)} ${g.count}枚" aria-label="${esc(g.label)} ${g.count}枚"><span class="attached-energy-thumb">${image}<b>${g.count}</b></span><span class="attached-energy-label">${esc(shortLabel)}</span></span>`;
    }).join('');
    const tools=(card.tools||[]).map(tool=>`<span class="attached-energy-card attached-tool-card" data-attached-name="${esc(tool.name)}" data-attached-count="1" data-attached-kind="tool" title="${esc(tool.name)}" aria-label="どうぐ：${esc(tool.name)}"><span class="attached-energy-thumb">${cardArt(tool,{showProvisionalTitle:false})}</span><span class="attached-energy-label">${esc(tool.name)}</span></span>`).join('');
    const energyCount=card.energyCards?.length||0,toolCount=card.tools?.length||0;
    return `<span class="attached-energy-strip attached-energy-images" aria-label="装着エネルギー ${energyCount}枚${toolCount?'・どうぐ '+toolCount+'枚':''}">${thumbs}${tools}</span>`;
  }
  // Render existing attachments from the actual field card, not the candidate's
  // search metadata or the energy about to be attached.
  function selectionAttachmentHTML(mon){
    const energies=mon.energyCards||[],tools=mon.tools||[],groups=new Map();
    for(const energy of energies){
      const special=energy.isSpecial===true||energy.energyType==='特殊';
      const key=special?'special:'+energy.name:'basic:'+(energy.energyType||energy.name);
      if(!groups.has(key))groups.set(key,{card:energy,count:0,label:special?energy.name:(energy.energyType||energy.name)});
      groups.get(key).count++;
    }
    const rows=[...groups.values(),...tools.map(card=>({card,count:1,label:card.name,tool:true}))];
    return '<span class="selection-attachment-heading">現在の装着</span>'+
      (rows.length?'<span class="selection-existing-attachments">'+rows.map(r=>'<span class="selection-existing-attachment" data-attached-id="'+esc(idOf(r.card))+'" data-attached-count="'+r.count+'" aria-label="'+esc(r.card.name+' '+r.count+'枚')+'"><span class="selection-existing-art">'+cardArt(r.card,{showProvisionalTitle:false})+'<b>'+r.count+'</b></span><span class="selection-existing-label">'+esc(r.label)+'</span></span>').join('')+'</span>':'<small>装着なし</small>');
  }
  function isMeowthEntryOption(option){return option.kind==='ability'&&option.referenceEffect?.plan?.mechanic==='MEOWTH_ENTRY';}
  function legalMarks(card,snapshot,owner,hand){
    if(owner.id!=='you'||snapshot.status!=='active'||snapshot.turnPlayer!=='you'||referenceStopped())return '';
    const options=hand?port.getHandOptions('you',idOf(card)):port.getPokemonActions('you',idOf(card));
    return tableUI.marks(options.filter(o=>!isMeowthEntryOption(o))).map(label=>`<span class="available-mark" data-legal-mark="${esc(label)}">${esc(label)}</span>`).join('');
  }
  function cardHTML(card,snapshot,owner,hand=false){return `<button class="card${selected===idOf(card)?' selected':''}" data-card-id="${esc(idOf(card))}" data-owner="${esc(owner.id)}" data-card-name="${esc(card.name)}" ${hand?'data-hand="true"':''}${hand&&halfLabel(card)?' data-card-half="'+esc(card.validationReference.combinedHalf)+'" data-card-display-name="'+esc(battleCardName(card))+'"':''} aria-label="${esc(battleCardName(card))}${hand?'・手札':'・HP '+Math.max(0,card.hp-(card.damage || 0))}" title="長押しで拡大">${cardArt(card)}<span class="available-marks">${legalMarks(card,snapshot,owner,hand)}</span>${hand?(halfLabel(card)?'<span class="stadium-half-badge" aria-hidden="true">'+esc(halfLabel(card))+'</span>':''):attachedEnergyHTML(card)+damageBadge(card)+(card.kind==='pokemon'?`<span class="field-hp" aria-label="残りHP ${esc(Math.max(0,Number(card.hp||0)-Number(card.damage||0)))}"><b>HP</b> <strong>${esc(Math.max(0,Number(card.hp||0)-Number(card.damage||0)))}</strong><span class="hp-total"> / ${esc(card.hp ?? '—')}</span></span>`:'')+badges(card,snapshot,owner)}</button>`;}
  function zoneHTML(player,zone,label,icon){
    const count=zone==='deck'?player.deckCount:zone==='prize'?player.prizeCount:player.discardCount;
    const back='<img class="zone-back" src="ui/card-back.svg" alt="" draggable="false">';
    const slots=player.prizeSlots||Array.from({length:6},(_,i)=>i<count);
    const art=zone==='prize'?`<span class="prize-map" aria-hidden="true">${slots.map((v,i)=>`<span data-prize-position="${i}" class="prize-position${v?'':' taken'}">${v?back:'✓'}</span>`).join('')}</span>`:zone==='deck'?back:`<span class="zone-icon">${icon}</span>`;
    return `<button class="zone ${zone}${count===0?' zone-empty':''}" data-zone="${zone}" data-zone-owner="${player.id}" aria-label="${player.id==='you'?'自分':'相手'}の${esc(label)} ${count}枚">${art}<span>${label}</span><strong>${count}</strong></button>`;
  }
  function abilityChoices(me){
    const field=[me.active,...me.bench].filter(Boolean).flatMap(mon=>port.getPokemonActions('you',idOf(mon)).filter(o=>o.kind==='ability'&&!isMeowthEntryOption(o)).map(option=>({mon,position:mon===me.active?'バトル場':'ベンチ'+(me.bench.indexOf(mon)+1),option})));
    const hand=me.hand.flatMap(mon=>port.getHandOptions('you',idOf(mon)).filter(o=>o.action?.type==='use_ability').map(o=>({mon,position:'手札',option:{...o,enabled:o.ok,disabledReasons:o.errors}})));
    return [...field,...hand];
  }
  function stadiumCardsInOrder(s){return [s.stadium,s.referenceStadiumPair].filter(Boolean).sort((a,b)=>Number(halfLabel(a)==='右')-Number(halfLabel(b)==='右'));}
  function stadiumDisplayArt(s){
    const cards=stadiumCardsInOrder(s);
    if(cards.length===2&&imageURL(cards[0])&&imageURL(cards[0])===imageURL(cards[1]))return '<span class="stadium-full-print" data-halves="left right">'+cardArt(cards[0])+'</span>';
    return cards.map(c=>'<span class="stadium-print" data-half="'+esc(c.validationReference?.combinedHalf||'')+'">'+cardArt(c)+'</span>').join('');
  }
  function stadiumEffectText(s){
    if(!s.stadium)return '';
    const states=port.getStatusView().filter(e=>e.scope==='FIELD'&&e.sourceCard===s.stadium.name);
    return states.map(e=>e.short||e.description||e.label).filter(Boolean).join(' / ')||Pokeca.getReferenceEffectRecord(s.stadium)?.text||'カード画像で効果を確認';
  }
  let resultPanelDismissed=false,resultPanelMatchId=null;
  function battleResultInfo(s){
    if(s.status!=='finished')return null;
    const title=s.winner==='you'?'あなたの勝ち':s.winner?'相手の勝ち':'引き分け';
    const concede=[...s.history].reverse().find(e=>e.type==='concede');
    let reason='対戦が終了しました';
    if(concede)reason=concede.player==='you'?'あなたが投了しました':'相手が投了しました';
    else if(s.winner){
      const win=s.players.find(p=>p.id===s.winner),lose=s.players.find(p=>p.id!==s.winner),mine=s.winner==='you';
      if(win&&win.prizeCount===0)reason=mine?'サイドをすべて取りました':'相手がサイドをすべて取りました';
      else if(lose&&!lose.active&&!lose.bench.length)reason=mine?'相手の場にポケモンがいなくなりました':'あなたの場にポケモンがいなくなりました';
      else if(lose&&lose.deckCount===0)reason=mine?'相手の山札がなくなりました':'あなたの山札がなくなりました';
    }else reason='両者が同時に勝ち条件を満たしました';
    return {title,reason};
  }
  function renderBattleResult(s){
    const panel=$('battle-result'),reopen=$('battle-result-reopen');if(!panel||!reopen)return;
    const matchId=port.getSessionId();
    if(matchId!==resultPanelMatchId){resultPanelMatchId=matchId;resultPanelDismissed=false;}
    const info=battleResultInfo(s);
    if(!info){panel.hidden=true;reopen.hidden=true;return;}
    queueMicrotask(()=>{learningRuntime?.finish(matchId);teacherRuntime?.finish(matchId);});
    if(!learningClient&&learningIdle())void warmLearningProfile();
    if(learningClient)queueMicrotask(async()=>{try{if(onlineSession?.pkg?.stage==='finished')await learningClient.finishOnline(onlineSession.pkg,window.PokecaMobileBuild);else if(!onlineSession)await learningClient.finish(matchId,s,()=>port.getResearchLog());if(learningIdle())await learningClient.flush();}catch(_){/* retain local queue */}});
    const title=$('battle-result-title');title.textContent=info.title;title.className=s.winner==='you'?'':s.winner?'lose':'draw';
    $('battle-result-reason').textContent=info.reason;
    panel.hidden=resultPanelDismissed;reopen.hidden=!resultPanelDismissed;
    $('interaction-hint').textContent='対戦は終了しています';
  }
  // Keep just the exported public report in this tab, never a resumable game.
  let lastFinishedLog=null;
  function retainFinishedLog(){
    if(view().status!=='finished')return;
    try{lastFinishedLog=matchLogFile();}catch(error){toast('ログを保持できません：'+error.message);}
  }
  async function clearFinishedBattleData(){
    if(onlineSession?.pkg?.stage==='finished'&&learningClient){await learningClient.finishOnline(onlineSession.pkg,window.PokecaMobileBuild);}
    if(rtc?.channel)try{rtc.channel.close();}catch{}
    if(rtc?.pc)try{rtc.pc.close();}catch{}
    finishResume();rtc=null;onlineSession=null;onlineSave();
    selected=null;clearGesture();closeSheet();
    loadLiveGame(Pokeca.createPracticeGame());
    idlePracticeSessionId=port.getSessionId();
    emptyBoard=true;
    try{await saveQueue;}catch{}
    // Remove every valid resume save, not just the current one: loading a
    // game mints a new session id, so superseded snapshots of this same
    // battle (e.g. the pre-concede active save) linger and would be
    // restored at boot, resurrecting the cleared battle.
    if(store){try{const saves=await store.list();for(const s of saves){if(s.valid!==false){try{await store.remove(s.matchId);}catch{}}}}catch{}}
    // Land on the empty board: the cleared state must be visible as an
    // empty board with no cards, not as the reset practice board.
    // Callers that return to the deck list set location.hash='' after.
    location.hash='#battle';
    render();
  }
  $('battle-result-view').onclick=()=>{resultPanelDismissed=true;render();};
  $('battle-result-reopen').onclick=()=>{resultPanelDismissed=false;render();};
  $('battle-result-log').onclick=()=>history();
  $('battle-result-download').onclick=()=>downloadMatchLog();
  $('battle-result-home').onclick=async()=>{retainFinishedLog();await clearFinishedBattleData();location.hash='';toast('デッキ一覧に戻りました');};
  $('battle-result-clear').onclick=async()=>{if(!await confirmAction('この対戦のデータを消しますか？ 対戦ログも残りません。'))return;await clearFinishedBattleData();toast('対戦データを消しました');};
  $('empty-board-home').onclick=()=>{location.hash='';};
  $('empty-board-practice').onclick=()=>{const result=loadLiveGame(Pokeca.createPracticeGame(1));if(result.ok){idlePracticeSessionId=port.getSessionId();render();toast('操作練習盤面を開きました');}else toast(result.errors.join(' / '));};
  $('empty-board-online').onclick=()=>onlineMenu();
  $('battle-result-rematch').onclick=async()=>{
    retainFinishedLog();
    const stored=onlineSession||onlineStored();
    if(stored){const mode=stored.mode;await clearFinishedBattleData();if(mode==='realtime')rtcMenu();else onlineMenu();return;}
    if(lastReferenceMatch){const m=lastReferenceMatch;await clearFinishedBattleData();chooseReferenceOpening(m.manifest,m.firstDeck,m.referenceIds,m.aiProfile);return;}
    await clearFinishedBattleData();location.hash='';toast('デッキを選んで対戦を始めてください');
  };
  function renderEmptyBoard(){
    $('concede-match').disabled=true;
    $('turn-label').textContent='盤面は空です';
    $('game-note').textContent='対戦データはありません';
    $('opponent-hand').innerHTML='';$('opponent-hand-count').textContent='0枚';
    for(const prefix of ['opponent','self']){
      $(prefix+'-bench').innerHTML=Array.from({length:5},()=>'<div class="bench-slot empty"></div>').join('');
      $(prefix+'-active').innerHTML='<span class="empty-message">バトル場</span>';
      const emptyPlayer={id:prefix==='self'?'you':'ai',deckCount:0,prizeCount:0,discardCount:0,prizeSlots:Array(6).fill(false)};
      $(prefix+'-left').innerHTML=zoneHTML(emptyPlayer,'prize','サイド','◇');
      $(prefix+'-right').innerHTML=zoneHTML(emptyPlayer,'deck','山札','▤')+zoneHTML(emptyPlayer,'discard','トラッシュ','↘');
      $(prefix+'-effects').replaceChildren();
    }
    $('stadium-name').textContent='スタジアムなし';$('stadium-art').innerHTML='';$('stadium').classList.remove('paired-stadium','landscape-stadium','has-stadium');$('stadium-effect-summary').textContent='';$('stadium').title='';$('stadium').setAttribute('aria-label','スタジアムの詳細');
    $('self-hand').innerHTML='';$('hand-count').textContent='0枚';updateHandScrollHint();
    $('limits').innerHTML='';
    $('history-count').textContent='0';
    $('match-log-download').disabled=true;$('match-log-download').textContent='↓ 対戦ログ';
    $('deck-home-log-download').hidden=!lastFinishedLog;
    const recent=$('recent-actions');if(recent){recent.innerHTML='直近の行動：まだありません';recent.classList.remove('recent-opponent','recent-self');}
    for(const key of ['attack-button','ability-button','draw-button','end-turn'])$(key).disabled=true;
    $('end-turn').textContent='盤面は空です';
    $('interaction-hint').textContent='対戦データはありません。デッキ一覧から対戦を始めてください';
    $('battle-result').hidden=true;$('battle-result-reopen').hidden=true;
    $('empty-board').hidden=false;
    updatePlayedCardLane();
  }
  function render(){if(render.coinHold||opponentReplay?.holdBoard)return;if(fixedImageBoard){updatePlayedCardLane();renderFixedImageBoard();return;}if(emptyBoard){renderEmptyBoard();return;}$('empty-board').hidden=true;const s=view(),you=s.players.find(p=>p.id==='you'),opp=s.players.find(p=>p.id!=='you');
    if(s.status==='finished')selected=null;
    if(!opponentReplay&&s.pendingPrizeSelection?.playerId==='you'&&!prizeDialogOpen)queueMicrotask(showPrizeChoice);
    if(!opponentReplay&&!s.pendingPrizeSelection&&s.pendingReferenceChoice?.playerId==='you'&&(!sheet.open||!$('reference-choice')))queueMicrotask(showReferenceChoice);
    if(!s.pendingPrizeSelection&&s.pendingReferenceChoice?.playerId==='ai'&&aiAutoMode&&!aiPracticeRunning)queueMicrotask(()=>{if(view().pendingReferenceChoice?.playerId==='ai'&&!aiPracticeRunning)void runOpponentPracticeTurn();});
    if(s.pendingPrizeSelection?.playerId==='ai'&&aiAutoMode&&!aiPracticeRunning&&!aiPrizeAutoAttempted){aiPrizeAutoAttempted=true;queueMicrotask(()=>{if(!aiPracticeRunning&&view().pendingPrizeSelection?.playerId==='ai')void runOpponentPracticeTurn();});}
    $('concede-match').disabled=s.status!=='active';
    $('turn-label').textContent=s.status==='finished'?'対戦終了 · '+(s.winner==='you'?'自分の勝ち':s.winner?'相手の勝ち':'引き分け'):`TURN ${s.turnNumber} · ${s.turnPlayer==='you'?'自分の番':'相手の番'}`;
    if(isProMatch())$('turn-label').textContent+=' · AIプロ';
    $('game-note').textContent=s.referenceEffectValidation?'公式効果の検証対戦・参照版／採用未確定':s.fixedDeckPractice?'固定デッキ操作練習・暫定画像／公式効果未接続':s.practiceScenario?`実証${s.practiceScenario.index+1} · ${s.practiceScenario.label}`:s.mode==='practice'?'操作練習・仮HP':s.demo?'架空カードの試験対戦・公式データではありません':'JSON試験対戦・公式検証未完了';
    $('opponent-hand').innerHTML=Array.from({length:Math.min(opp.handCount,14)},()=>'<i class="card-back"></i>').join('');$('opponent-hand-count').textContent=opp.handCount+'枚';
    for(const [prefix,p] of [['opponent',opp],['self',you]]){
      $(prefix+'-bench').innerHTML=Array.from({length:5},(_,i)=>`<div class="bench-slot${p.bench[i]?'':' empty'}" ${prefix==='self'?'data-drop-zone="bench"':''}>${p.bench[i]?cardHTML(p.bench[i],s,p):''}</div>`).join('');
      $(prefix+'-active').innerHTML=p.active?cardHTML(p.active,s,p):'<span class="empty-message">バトル場</span>';
      $(prefix+'-left').innerHTML=zoneHTML(p,'prize','サイド','◇');
      $(prefix+'-right').innerHTML=zoneHTML(p,'deck','山札','▤')+zoneHTML(p,'discard','トラッシュ','↘');
    }
    updatePlayedCardLane();
    const hand=$('self-hand'),scrollTop=hand.scrollTop,scrollLeft=hand.scrollLeft;hand.innerHTML=you.hand.map(c=>cardHTML(c,s,you,true)).join('');hand.scrollTop=scrollTop;hand.scrollLeft=scrollLeft;$('hand-count').textContent=you.handCount+'枚';updateHandScrollHint();
    const used=Object.keys(you.turnLimits?.abilityUses || {}).length;
    $('limits').innerHTML=`<span class="limit${you.normalEnergyAttached?' spent':''}">手張り ${you.normalEnergyAttached?'済':'未'}</span><span class="limit${you.turnLimits?.supporterUsed?' spent':''}">サポ ${you.turnLimits?.supporterUsed?'済':'未'}</span><span class="limit${used?' spent':''}">特性 ${used}</span><span class="limit${s.retreatUsed?' spent':''}">にげる ${s.retreatUsed?'済':'未'}</span>`;
    $('history-count').textContent=s.history.length;
    $('match-log-download').disabled=!s.history.length;
    $('match-log-download').textContent=s.mode==='practice'&&!s.referenceEffectValidation?'↓ 練習ログ':'↓ 対戦ログ';
    $('deck-home-log-download').hidden=!lastFinishedLog&&!(s.referenceEffectValidation&&s.history.length);
    let recent=$('recent-actions');
    if(!recent){recent=document.createElement('div');recent.id='recent-actions';recent.setAttribute('aria-live','polite');$('turn-label').parentElement.appendChild(recent);}
    const actions=s.history.filter(e=>!['practice_started'].includes(e.type)).slice(-12).reverse();
    const notable=actions.find(e=>!['draw','end_turn'].includes(e.type)) || actions[0];
    recent.classList.toggle('recent-opponent',notable?.player==='ai');recent.classList.toggle('recent-self',!!notable&&notable.player!=='ai');
    recent.innerHTML=notable?'<span class="recent-player">'+(notable.player==='ai'?'相手':'自分')+'</span><span class="recent-description">'+esc(eventText(notable,s.history.indexOf(notable)))+'</span><span class="recent-open">履歴 ›</span>':'直近の行動：まだありません';recent.setAttribute('role','button');recent.setAttribute('tabindex','0');recent.onclick=history;recent.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();history();}};
    // Action availability is derived from the same legal options as card taps.
    const myTurn=s.status==='active'&&s.turnPlayer==='you';
    // A finished board may have no own Pokémon left. Asking the
    // action resolver to complete impossible selections (e.g. attaching
    // energy to a nonexistent Pokémon) can throw and hide the result.
    const attackOptions=s.status==='active'&&you.active?port.getPokemonActions('you',idOf(you.active)).filter(o=>o.kind==='attack'):[];
    const abilityOptions=s.status==='active'?abilityChoices(you).map(c=>c.option):[];
    $('attack-button').disabled=!myTurn||!attackOptions.some(o=>o.enabled);
    $('ability-button').disabled=!myTurn||!abilityOptions.some(o=>o.enabled);
    $('attack-button').title=attackOptions.length?(attackOptions.some(o=>o.enabled)?'ワザを選択':'現在使えるワザはありません'):'ワザが登録されていません';
    $('ability-button').title=abilityOptions.length?(abilityOptions.some(o=>o.enabled)?'特性を選択':'現在使える特性はありません'):'手動で使う特性はありません';
    $('draw-button').disabled=s.status==='finished'||!port.canDispatch('you',{type:'draw',count:1});
    $('end-turn').disabled=s.status==='finished'||(onlineSession?(s.status!=='active'||s.turnPlayer!=='you'||!port.canDispatch('you',{type:'end_turn'})):s.turnPlayer==='ai'?(aiPracticeRunning||s.status!=='active'):!port.canDispatch('you',{type:'end_turn'}));
    $('end-turn').textContent=s.status==='finished'?'対戦終了':onlineSession?(s.turnPlayer==='you'?'番を終える →':onlineSession.mode==='realtime'?'相手の番（接続中）':'相手の番（文字列待ち）'):s.turnPlayer==='you'?'番を終える →':aiPracticeRunning?'AI思考中…':aiAutoMode?'AIの番を再開 →':'相手の番を終える →';
    if(onlineSession)$('turn-label').textContent+=' · 通信対戦'+(onlineSession.mode==='realtime'?'（'+rtcStatusText()+'）':'');
    $('stadium-name').textContent=s.stadium?s.stadium.name+(s.referenceStadiumPair?'（左右）':''):'スタジアムなし';
    $('stadium-art').innerHTML=stadiumDisplayArt(s);
    $('stadium').classList.toggle('paired-stadium',!!s.referenceStadiumPair);
    $('stadium').classList.toggle('landscape-stadium',!!s.referenceStadiumPair||!!halfLabel(s.stadium));
    $('stadium').classList.toggle('has-stadium',!!s.stadium);
    $('stadium-effect-summary').textContent=s.stadium?'タップで効果・操作':'';
    $('stadium').setAttribute('aria-label',s.stadium?s.stadium.name+'・効果と操作':'スタジアムの詳細');
    $('stadium').title=s.stadium?(Pokeca.getReferenceEffectRecord(s.stadium)?.text||stadiumEffectText(s)):'';
    for(const [prefix,p] of [['self',you],['opponent',opp]]){const states=scopedStates(p.id);$(prefix+'-effects').replaceChildren(...states.map(state=>button(state.short,()=>scopedStateDetail(p.id),{className:'scope-chip'})));}
    bindCards();highlight();
    renderBattleResult(s);
    if(referenceStopped()){for(const key of ['attack-button','ability-button','draw-button','end-turn'])$(key).disabled=true;$('interaction-hint').textContent='未接続効果で検証停止・保存状態は保持';}
    refreshCurrentImageSheet();
    if(s.practiceScenario?.focusInstanceId)document.querySelectorAll('[data-card-id]').forEach(el=>el.classList.toggle('scenario-focus',el.dataset.cardId===s.practiceScenario.focusInstanceId));
  }
  function getCard(id){for(const p of view().players){const c=[...p.hand,p.active,...p.bench,...p.discard].find(c=>idOf(c)===id);if(c)return {card:c,player:p};}return null;}
  // Measure the actual visible cards, not a guessed row count. Android can hide native scrollbars.
  function updateHandScrollHint(){
    const hand=$('self-hand'),hint=$('hand-scroll-status');if(!hand||!hint)return;
    const cards=[...hand.children],r=hand.getBoundingClientRect();
    const expanded=$('app').classList.contains('hand-expanded');
    const before=r.height?cards.filter(card=>{const c=card.getBoundingClientRect();return expanded?c.bottom<=r.top+4:c.left<r.left-2;}).length:0;
    const after=r.height?cards.filter(card=>{const c=card.getBoundingClientRect();return expanded?c.top>=r.bottom-4:c.right>r.right+2;}).length:0;
    const scrollable=!!r.height&&(expanded?hand.scrollHeight>hand.clientHeight+2:hand.scrollWidth>hand.clientWidth+2);
    if(handStatusOverride){hint.textContent=handStatusOverride.text;hint.title=handStatusOverride.text;hint.classList.remove('has-more');for(const kind of ['guide','error','info'])hint.classList.toggle('status-'+kind,handStatusOverride.kind===kind);}
    else{hint.title='';for(const kind of ['guide','error','info'])hint.classList.remove('status-'+kind);
      hint.textContent=!r.height||!cards.length?'':!scrollable?'全'+cards.length+'枚表示':after?(expanded?'↓ 下に':'→ 右に')+after+'枚':before?(expanded?'↑ 上に':'← 左に')+before+'枚':expanded?'上下にスクロール':'左右にスクロール';
      hint.classList.toggle('has-more',scrollable);}
    hand.dataset.moreBelow=String(expanded&&scrollable&&hand.scrollTop+hand.clientHeight<hand.scrollHeight-2);
    hand.dataset.moreRight=String(!expanded&&scrollable&&hand.scrollLeft+hand.clientWidth<hand.scrollWidth-2);
  }
  $('self-hand').addEventListener('scroll',updateHandScrollHint,{passive:true});
  window.addEventListener('resize',()=>requestAnimationFrame(updateHandScrollHint));
  // Ordinary hand scrolls horizontally; the overview scrolls vertically.
  const handExpand=$('hand-expand');
  if(handExpand)handExpand.onclick=()=>{
    const hand=$('self-hand'),wasExpanded=$('app').classList.contains('hand-expanded');
    if(!wasExpanded)hand.dataset.stripScroll=String(hand.scrollLeft);
    const expanded=$('app').classList.toggle('hand-expanded');
    hand.scrollTop=0;hand.scrollLeft=expanded?0:Number(hand.dataset.stripScroll||0);
    hand.setAttribute('aria-label',expanded?'自分の手札一覧・複数列・縦スクロール':'自分の手札・横スクロール');
    handExpand.setAttribute('aria-expanded',String(expanded));
    handExpand.setAttribute('aria-label',expanded?'手札を元の大きさに戻す':'手札を一覧表示');
    handExpand.textContent=expanded?'一覧を閉じる ⤡':'手札一覧 ⤢';
    requestAnimationFrame(updateHandScrollHint);
  };
  function bindCards(){document.querySelectorAll('[data-card-id]').forEach(el=>{
    el.onclick=()=>{if(Date.now()<suppressClick)return;if(view().status==='finished'){toast('対戦は終了しています');return;}const id=el.dataset.cardId;
      if(selected&&!el.dataset.hand){if(dropOn(el))return;}
      if(el.dataset.hand)selectHand(id);else pokemonMenu(id,el.dataset.owner);
    };
    el.oncontextmenu=e=>{e.preventDefault();cardZoom.open(el);};
    el.onpointerdown=e=>pointerStart(e,el);
    el.onpointermove=e=>pointerMove(e);
    el.onpointerup=e=>pointerEnd(e);
    el.onpointercancel=()=>clearGesture();
    el.onpointercancel=()=>clearGesture();
  });
    document.querySelectorAll('[data-state-card]').forEach(el=>{el.onclick=e=>{e.stopPropagation();stateDetail(el.dataset.stateCard);};});
    document.querySelectorAll('[data-zone]').forEach(el=>el.onclick=()=>{if(Date.now()<confirmTouchGuardUntil)return;zoneMenu(el.dataset.zoneOwner,el.dataset.zone);});
    document.querySelectorAll('.bench-slot.empty').forEach(el=>el.onclick=()=>{if(selected)dropOn(el);});
  }
  function selectHand(id){if(['ITEM','SUPPORTER','STADIUM'].includes(getCard(id)?.card.cardType)||halfLabel(getCard(id)?.card)||port.getHandOptions('you',id).some(o=>['use_ability','play_item','play_supporter'].includes(o.action?.type))){selected=id;highlight();clearHandStatus();$('interaction-hint').textContent='選択中：'+battleCardName(getCard(id)?.card);handMenu(id);return;}selected=selected===id?null:id;highlight();
    if(!selected){clearHandStatus();$('interaction-hint').textContent='カードをタップで操作・長押しで拡大';return;}
    const entry=getCard(id);if(!entry)return;
    $('interaction-hint').textContent='選択中：'+(entry.card.name||'カード')+'・配置先をタップ';
    const options=port.getHandActions('you',id);
    if(options.length){if(entry.card.cardType==='STADIUM'){$('interaction-hint').textContent='スタジアム欄をタップして配置';setHandStatus('スタジアム欄をタップして配置','guide');}else{$('interaction-hint').textContent='緑の対象をタップして配置';setHandStatus('緑の対象をタップして配置','guide');}}
    else if(['SUPPORTER','ITEM','STADIUM'].includes(entry.card.cardType)){clearHandStatus();handMenu(id);}
    else {$('interaction-hint').textContent='今は配置できません';setHandStatus('今は配置できません','error');}
  }
  function targets(){return selected?port.getHandActions('you',selected):[];}
  function highlight(){document.querySelectorAll('.legal-target,.drop-hover').forEach(el=>el.classList.remove('legal-target','drop-hover'));
    document.querySelectorAll('[data-card-id]').forEach(el=>el.classList.toggle('selected',!!el.dataset.hand&&el.dataset.cardId===selected));
    for(const target of targets()) {
      if(target.key==='stadium')$('stadium').classList.add('legal-target');
      else if(target.key==='bench')document.querySelectorAll('#self-bench .bench-slot.empty').forEach(el=>el.classList.add('legal-target'));
      else if(target.key==='active')$('self-active').classList.add('legal-target');
      else document.querySelectorAll('#self-active [data-card-id],#self-bench [data-card-id]').forEach(el=>{if(el.dataset.cardId===target.key)el.classList.add('legal-target');});
    }
  }
  function actionFor(el){if(!el||!selected)return null;
    const stadium=el.closest('#stadium');if(stadium)return targets().find(t=>t.key==='stadium');
    const card=el.closest('[data-card-id]');
    if(card?.dataset.owner==='you'&&!card.dataset.hand){const match=targets().find(t=>t.key===card.dataset.cardId);if(match)return match;}
    const zone=el.closest('[data-drop-zone]');
    if(zone&&zone.classList.contains('empty'))return targets().find(t=>t.key==='bench');
    if(zone?.id==='self-active')return targets().find(t=>t.key==='active');
    return null;
  }
  function dropOn(el){const option=actionFor(el);if(!option)return false;
    if(option.action.type==='play_stadium'){
      const paired=port.getHandOptions('you',selected).find(o=>o.ok&&o.requests?.some(r=>r.key==='stadiumPartner'));
      if(paired){void resolveOption(paired);return true;}
    }
    // Placement options can carry effect selections (e.g. Telepath Psychic
    // Energy searches the deck when attached). Dispatching the bare action
    // would silently resolve them with an empty selection, so route those
    // options through the same request resolution as the hand menu.
    if(option.requests?.length){selected=null;highlight();void resolveOption(option);return true;}
    const r=dispatch('you',option.action);if(r.ok){selected=null;highlight();}return r.ok;
  }
  function pointerStart(e,el){if(e.button!==0)return;suppressClick=0;
    clearTimeout(longTimer);const id=el.dataset.cardId;
    drag={pointerId:e.pointerId,x:e.clientX,y:e.clientY,el,id,hand:!!el.dataset.hand,retreatSource:!el.dataset.hand&&el.dataset.owner==='you'&&!!view().players.find(p=>p.id==='you')?.active&&idOf(view().players.find(p=>p.id==='you').active)===id,active:false,scroll:false};
    longTimer=setTimeout(()=>{if(drag&&!drag.active&&!drag.scroll){suppressClick=Date.now()+1000;cardZoom.open(el);clearGesture();suppressClick=Date.now()+500;}},480);
  }
  function pointerMove(e){if(!drag||drag.pointerId!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.active && Math.hypot(dx,dy)>8){clearTimeout(longTimer);
      // Touch swipes in the hand are scrolling, never accidental card plays.
      // Tap-to-select and tap-to-place remain available, as does mouse dragging.
      if(drag.hand&&e.pointerType!=='mouse'){drag.scroll=true;return;}
      if((!drag.hand&&!drag.retreatSource)||(!drag.retreatSource&&Math.abs(dx)>Math.abs(dy))){drag.scroll=true;return;}
      if((drag.retreatSource&&Math.hypot(dx,dy)>12)||(!drag.retreatSource&&dy<-8)){drag.active=true;if(!drag.retreatSource)selected=drag.id;highlight();suppressClick=Date.now()+1000;
        try{drag.el.setPointerCapture(e.pointerId);}catch(_){}
        const ghost=drag.el.cloneNode(true);ghost.removeAttribute('data-card-id');ghost.classList.add('drag-ghost');document.body.appendChild(ghost);drag.ghost=ghost;
      }
    }
    if(drag.active){e.preventDefault();drag.ghost.style.left=e.clientX+'px';drag.ghost.style.top=e.clientY+'px';highlight();const el=document.elementFromPoint(e.clientX,e.clientY);if(actionFor(el)) (el.closest('[data-card-id],.bench-slot,#self-active')||el).classList.add('drop-hover');}
  }
  function pointerEnd(e){clearTimeout(longTimer);if(!drag)return;
    const active=drag.active;const tapTarget=!active&&!drag.scroll&&e.pointerType==='touch'&&Date.now()>=suppressClick?(e.target.closest('[data-state-card]') || drag.el):null;if(active){const el=document.elementFromPoint(e.clientX,e.clientY);if(drag.retreatSource){const target=el?.closest('#self-bench [data-card-id]');const targetId=target?.dataset.cardId;const choices=port.getPokemonActions('you',drag.id).filter(o=>o.kind==='retreat');const option=choices.find(o=>o.action.benchInstanceId===targetId);if(option?.enabled){void resolveOption(option);}else if(option){toast('にげられません：'+(option.disabledReasons||['条件を満たしていません']).join(' / '),'error');}else toast('にげる先の自分のベンチポケモンにスライドしてください','guide');}else if(!dropOn(el)){port.dispatch('you',{type:'invalid_drop',cardId:selected,targetInstanceId:el?.closest('[data-card-id]')?.dataset.cardId || null});toast('ここには置けません。状態は変更されていません','error');}}
    const scrolled=drag.scroll;clearGesture();if(tapTarget){tapTarget.click();suppressClick=Date.now()+500;}if(active||scrolled)suppressClick=Date.now()+500;
  }
  function clearGesture(){clearTimeout(longTimer);suppressClick=Math.min(suppressClick,Date.now()+120);if(drag?.ghost)drag.ghost.remove();drag=null;document.querySelectorAll('.drop-hover').forEach(el=>el.classList.remove('drop-hover'));}
  function effectRow(state){return `<div class="effect-row"><strong>${esc(state.label)}</strong><dl class="effect-metadata"><dt>効果内容</dt><dd>${esc(state.description)}</dd><dt>発生元カード／効果</dt><dd>${esc(state.sourceCard)} / ${esc(state.sourceEffect)}</dd><dt>対象</dt><dd>${esc(state.target)}</dd><dt>開始タイミング</dt><dd>${esc(state.start)}</dd><dt>期限</dt><dd>${esc(state.duration)}</dd><dt>解除条件</dt><dd>${esc(state.removal)}</dd></dl></div>`;}
  function stateDetail(id){const found=getCard(id),info=found?port.getCardInfo(found.player.id,id):null;const states=statesFor(view(),id);openSheet('継続効果・期限',states.map(effectRow).join('')+(info?.specialStatus?effectRow(info.specialStatus):'') || '<p>現在有効な継続効果はありません。</p>');}
  function scopedStates(playerId){return port.getStatusView().filter(s=>s.scope==='PLAYER'?s.playerId===playerId:s.scope==='FIELD'&&(!s.playerIds || s.playerIds.includes(playerId)));}
  function scopedStateDetail(playerId){openSheet((playerId==='you'?'自分':'相手')+'側・場の制限',scopedStates(playerId).map(effectRow).join('') || '<p>現在有効な制限はありません。</p>');}
  function addHandActions(id,container){const card=getCard(id)?.card;
    if(view().referenceEffectValidation){
      const options=[...port.getHandOptions('you',id)].sort((a,b)=>Number(b.ok)-Number(a.ok)||Number(b.kind==='ability')-Number(a.kind==='ability'));
      for(const option of options){
        const check=option.ok, kind=option.kind;
        const label=['play_item','play_supporter'].includes(option.action.type)?'カードを使う':(kind==='ability'?'特性 · ':'')+option.label;
        const b=button(label,()=>{void resolveOption(option);},{disabled:!check});
        if(kind==='ability')b.dataset.actionKind='ability';
        b.dataset.actionType=option.action.type;container.append(b);
        if(!check){
          const reasons={BENCH_FULL:'ベンチに空きがありません',COLORLESS_MEGA_IN_PLAY_REQUIRED:'場に無色タイプのメガシンカexが必要です',ITEM_LOCKED:'相手の効果でグッズを使えません',TOOL_LOCKED:'相手の効果でどうぐをつけられません',STADIUM_LOCKED:'相手の効果でスタジアムを出せません'};
          const reason=option.errors?.find(code=>Object.hasOwn(reasons,code));
          if(reason){
            const hint=document.createElement('small');
            hint.className='action-reason';
            hint.textContent=reasons[reason];
            container.append(hint);
          }
        }
      }
      return;
    }
    if(card?.cardType==='SUPPORTER'){
      const a={type:'play_supporter',cardId:id},search=card.commands?.find(c=>c.command==='SEARCH_DECK');
      if(search){
        const deck=port.getSnapshot().players.find(p=>p.id==='you').deck;
        const candidates=deck.filter(c=>(search.filter||[]).every(f=>f.field==='cardType'&&f.operator==='EQUALS'&&c.cardType===f.value));
        const probeIds=candidates.slice(0,Math.min(search.min||0,candidates.length)).map(c=>idOf(c));
        const allowed=port.getActionExplanation('you',{...a,selectedCardIds:probeIds});
        container.append(button('カードを使う',async()=>{
          await resolveDeckSearchPlay(a,{title:'サポートの効果：山札を確認',deck,search});
        },{disabled:!allowed.ok}));
      }else{
        const explanation=port.getActionExplanation('you',a);
        container.append(button('カードを使う',()=>{const result=dispatch('you',a);if(result.ok)closeSheet();},{disabled:!explanation.ok}));
      }
    }
    for(const [kind,type,label] of [['ITEM','play_item','カードを使う'],['STADIUM','play_stadium','スタジアムを出す']])if(card?.cardType===kind){
      const a={type,cardId:id},search=card.commands?.find(c=>c.command==='SEARCH_DECK');
      if(search){
        const snapshot=port.getSnapshot(),deck=snapshot.players.find(p=>p.id==='you').deck;
        const candidates=deck.filter(c=>(search.filter||[]).every(f=>f.field==='cardType'&&f.operator==='EQUALS'&&c.cardType===f.value));
        const probeIds=candidates.slice(0,Math.min(search.min||0,candidates.length)).map(c=>idOf(c));
        const allowed=port.getActionExplanation('you',{...a,selectedCardIds:probeIds});
        container.append(button('カードを使う',async()=>{
          await resolveDeckSearchPlay(a,{title:'グッズの効果：山札を確認',deck,search});
        },{disabled:!allowed.ok}));
      }else{
        const explanation=port.getActionExplanation('you',a);
        container.append(button(label,()=>{const result=dispatch('you',a);if(result.ok)closeSheet();},{disabled:!explanation.ok}));
      }
    }
    if(view().mode==='practice')for(const [type,label] of [['return_hand_to_deck','練習操作：山札へ戻す'],['discard_card','練習操作：トラッシュへ']]){const a={type,cardId:id};container.append(button(label,()=>{dispatch('you',a);closeSheet();},{disabled:!port.canDispatch('you',a)}));}
  }
  function handMenu(id){
    if(view().turnPlayer!=='you'){toast('今は相手の番です','error');return;}
    openSheet(battleCardName(getCard(id)?.card),'<div class="menu-list" id="hand-actions"></div>');
    addHandActions(id,$('hand-actions'));
  }
  function attackCostLabel(card,index){let cost=card?.attacks?.[index]?.cost;if(Array.isArray(cost)&&cost.length===1&&cost[0]==='void'){const exact=Pokeca.getReferenceEffectRecord?.(card)?.attacks?.[index];if(exact?.name===card.attacks[index].name&&Array.isArray(exact.cost)&&exact.cost.length===0)cost=exact.cost;}if(!Array.isArray(cost))return '';const labels={C:'無色',無色:'無色'};return ' · 必要エネ '+(cost.length?cost.map(x=>labels[x]||x).join('・'):'なし');}
  function pokemonMenu(id,owner){if(owner!=='you')return;if(view().turnPlayer!=='you'){toast('今は相手の番です','error');return;}
    const options=port.getPokemonActions('you',id),entry=getCard(id);
    openSheet(entry.card.name,'<div class="menu-list" id="pokemon-actions"></div>');const container=$('pokemon-actions');
    for(const option of options.filter(o=>o.kind==='ability'&&!isMeowthEntryOption(o)||o.kind==='fossil_discard').sort((a,b)=>Number(b.enabled)-Number(a.enabled))){const b=button((option.kind==='ability'?'特性 · ':option.kind==='attack'?'ワザ · ':'')+option.label+(option.kind==='attack'?attackCostLabel(entry.card,option.action.attackIndex??0):'')+(option.used?' · 使用済':''),()=>resolveOption(option),{disabled:!option.enabled});b.dataset.actionKind='ability';container.append(b);}
    // If the action adapter omits a declared ability, expose a guarded
    // engine-validated action instead of silently showing only card info.
    // This does not authorize an ability or bypass Rule Engine legality.
    const declared=Array.isArray(entry?.card?.abilities)?entry.card.abilities:[];
    for(const ability of declared.filter(a=>a?.type==='DECLARED'&&typeof a.id==='string'&&!options.some(o=>o.kind==='ability'&&o.action?.abilityId===a.id))){
      const action={type:'use_ability',sourceInstanceId:id,abilityId:ability.id};
      const explanation=port.getActionExplanation('you',action);
      const abilityButton=button('特性 · '+(ability.name||ability.id),()=>{
        const check=port.getActionExplanation('you',action);
        if(!check.ok){toast('今は特性を使えません','error');return;}
        const result=dispatch('you',action);if(result.ok)closeSheet();
      },{disabled:!explanation.ok||!!ability.target});abilityButton.dataset.actionKind='ability';container.append(abilityButton);
      if(ability.target){const targetButton=button('特性の対象を選ぶ',async()=>{
        // Only offer engine-declared legal candidates; never infer targets from card text.
        const legal=port.getPokemonActions('you',id).filter(o=>o.kind==='ability'&&o.action?.abilityId===ability.id&&o.enabled);
        if(!legal.length){toast('この特性の合法な対象候補がありません','error');return;}
        await resolveOption(legal[0]);
      },{disabled:!port.getPokemonActions('you',id).some(o=>o.kind==='ability'&&o.action?.abilityId===ability.id&&o.enabled)});targetButton.dataset.actionKind='ability';container.append(targetButton);}
    }
    // Keep attacks accessible without making attack descriptions the default tap action.
    const attackOptions=options.filter(o=>o.kind==='attack');
    if(attackOptions.length){const attackMenu=button('ワザを使う',()=>{openSheet(entry.card.name,'<div class="menu-list" id="attack-actions"></div>');for(const option of attackOptions){const b=button(option.label+attackCostLabel(entry.card,option.action.attackIndex??0),()=>resolveOption(option),{disabled:!option.enabled});b.dataset.actionKind='attack';b.dataset.attackIndex=String(option.action.attackIndex??0);$('attack-actions').append(b);}});attackMenu.dataset.actionKind='attack-menu';container.append(attackMenu);}
    const retreatOptions=options.filter(o=>o.kind==='retreat');
    if(retreatOptions.length){const enabled=retreatOptions.filter(o=>o.enabled);container.append(button('にげる',async()=>{
      const bench=view().players.find(p=>p.id==='you').bench;
      const ids=await selectCards({title:'にげる先のベンチを選ぶ',min:1,max:1,candidates:bench.filter(card=>enabled.some(o=>o.action.benchInstanceId===idOf(card))),visible:bench,boardTargets:true,attachmentGrid:true});if(!ids)return;
      const chosen=enabled.find(o=>o.action.benchInstanceId===ids[0]);resolveOption(chosen);
    },{disabled:!enabled.length}));}
    // Short taps show actions. Long presses show the card art.
    if(!container.children.length)container.append(document.createTextNode('現在使える操作はありません'));
  }
  async function resolveOption(option,settings={}){
    const source=playedCardSource('you',option.action);
    const preview=source?showPlayedCard('you',source):null;
    try{return await resolveAction(option,settings);}
    finally{if(preview)clearPlayedCard('you',preview);}
  }
  async function resolveAction(option,{entryConfirmed=false}={}){let action=clone(option.action);
    if(option.energyRequest){const ids=await selectCards({title:'にげるためのエネルギーを選ぶ',...option.energyRequest});if(!ids)return;action.energyIds=ids;}
    if(option.targets){const id=await selectCards({title:'特性の対象を選ぶ',min:1,max:1,candidates:option.targets.map(id=>{const state=view();const owner=state.players.find(p=>idOf(p.active)===id||p.bench.some(b=>idOf(b)===id));const index=owner?.bench.findIndex(b=>idOf(b)===id)??-1;const mon=owner?.active&&idOf(owner.active)===id?owner.active:owner?.bench[index];return {id,name:(owner?.id==='you'?'自分':'相手')+' '+(index>=0?'ベンチ'+(index+1):'バトル場')+' · '+(mon?.name||getCard(id)?.card.name||id)+(mon?.hp!=null?' · 残りHP '+Math.max(0,Number(mon.hp)-Number(mon.damage||0)):'')};})});if(!id)return;action.targetIds=id;}
    const counterMove=(option.requests||[]).some(r=>r.kind==='COUNT'&&r.key==='count')&&['source','target'].every(key=>(option.requests||[]).some(r=>r.key===key));
    // All bench targeting goes through the engine-provided legal candidate list.
    // Never permit free-form damage or counter placement from the UI.
    for(const originalRequest of option.requests || []) {
      const request=Pokeca.resolveReferenceRequest(originalRequest,option.requests,action.selections);
      if(request.min===0&&request.max===0&&!request.inspection?.cards.length){if(request.kind==='POKEMON')action.targetIds=[];else{action.selections||={};action.selections[request.key]=[];}continue;}
      if(request.kind==='COUNTERS'){const allocation=await selectReferenceCounters(request);if(!allocation)return;action.selections||={};action.selections[request.key]=allocation;continue;}
      if(request.kind==='COUNT'){const choice=await selectCards({title:'のせ替えるダメカンの数',min:1,max:1,candidates:Array.from({length:Math.max(0,request.max-request.min+1)},(_,i)=>({id:String(i+request.min),name:(i+request.min)+'個'})),counterPreview:counterMove?{source:action.selections?.source?.[0],target:action.selections?.target?.[0]}:null});if(!choice)return;action.selections||={};action.selections[request.key]=Number(choice[0]);continue;}
      const visual=request.inspection?.privateTo==='you'?request.inspection.cards:null;
      const eligibility=request.candidates.map(c=>({...c,id:c.instanceId||idOf(c)}));
      // Deck-top family: the order cards are tapped in becomes the order
      // on top of (or at the bottom of) the deck, so say so on the sheet
      // and badge each selected card with its position.
      const effectPlan=option.referenceEffect?.plan||
        (playedCardSource('you',action)&&Pokeca.getReferenceEffectRecord(playedCardSource('you',action))?.mainPlan);
      const deckTop=(()=>{
        if(request.key==='mode'&&effectPlan?.mechanic==='TRAINER_TOP_ORDER_OR_BOTTOM')
          return {title:'山札の上に戻すか、下に置くか',hint:'見たカードを好きな順で山札の上に戻すか、切って山札の下に置くかを選びます。'};
        if(request.key==='mode'&&effectPlan?.mechanic==='ATTACK_CHOSEN_DECK_ORDER')
          return {title:'どちらの山札を並べ替えるか',hint:'選んだ山札の上を見て、好きな順番に並べ替えます。'};
        if(request.key==='peekShuffle')
          return {title:'相手の山札を切るか選ぶ',hint:'見たカードをそのまま山札の上に戻すか、山札を切るかを選びます。'};
        if(request.key!=='cards')return null;
        if(effectPlan?.mechanic==='DECK_ORDER_SELECT'&&effectPlan.search)
          return {title:'山札の上に置くカードを順に選ぶ',ordered:'top',
            hint:'タップした順に山札の上へ置きます。1枚目が一番上、2枚目がその次です。'};
        if(effectPlan?.mechanic==='DECK_ORDER_SELECT')
          return {title:(effectPlan.side==='opponent'?'相手の':'')+'山札の上を順に並べ替える',ordered:'top',
            hint:'タップした順が山札の上の順番になります。1枚目が一番上です。'};
        if(effectPlan?.mechanic==='TRAINER_TOP_ORDER_OR_BOTTOM')
          return {title:'山札の上に戻す順に選ぶ',ordered:'top',
            hint:'タップした順に山札の上へ戻します。1枚目が一番上です。'};
        if(effectPlan?.mechanic==='SUPPORTER_ORDERED_BOTTOM_DRAW')
          return {title:'山札の下に戻す手札を順に選ぶ',ordered:'bottom',
            hint:'タップした順に山札の下へ置きます。最後に選んだカードが一番下です。'};
        if(effectPlan?.mechanic==='ABILITY_TOP_CARD_OPERATION'&&effectPlan.mode==='swap')
          return {title:'山札の上と入れ替える手札を選ぶ',hint:'選んだ手札を山札の一番上に置き、山札の一番上を手札に加えます。'};
        if(effectPlan?.mechanic==='ABILITY_TOP_CARD_OPERATION'&&effectPlan.mode==='peekDiscard')
          return {title:'山札の一番上をトラッシュするか選ぶ',hint:'選ぶとトラッシュします。選ばなければそのまま山札の上に戻します。'};
        if(effectPlan?.mechanic==='STADIUM_ACTIVE'&&effectPlan.mode==='handTop')
          return {title:'山札の上に置く手札を選ぶ',hint:'選んだ手札を山札の一番上に置きます。'};
        return null;
      })();
      const title=deckTop?.title||(visual?'自分だけが見られる山札':request.key==='attachTo'?'エネルギーをつける先を選ぶ':
        request.key==='energy'&&eligibility.some(c=>c.containerId)?'移動元のエネルギーを選ぶ':request.key==='stadiumPartner'?'組み合わせるもう片方を選ぶ':'効果の対象を選ぶ');
      const fieldOnly=!visual&&eligibility.length>0&&eligibility.every(c=>fieldTarget(idOf(c)));
      const owners=new Set(eligibility.map(c=>fieldTarget(idOf(c))?.owner.id));
      const fieldCards=fieldOnly&&counterMove?view().players.filter(p=>owners.has(p.id)).flatMap(p=>[p.active,...p.bench].filter(Boolean)):null;
      const attachmentGrid=fieldOnly;
      const selectedForAttachment=request.key==='attachTo'&&attachmentGrid&&Array.isArray(action.selections?.cards)&&Array.isArray(action.selections?.toHand)?action.selections.cards.filter(id=>!action.selections.toHand.includes(id)):[];
      const attachmentSource=(option.requests||[]).find(r=>r.key==='cards');
      const attachmentPreview=selectedForAttachment.length===1?[...(attachmentSource?.inspection?.cards||[]),...(attachmentSource?.candidates||[])].find(c=>idOf(c)===selectedForAttachment[0]||c.instanceId===selectedForAttachment[0]):null;
      const attachments=!visual&&eligibility.length>0?eligibility.map(c=>attachmentTarget(c)):[];
      const opponentAttachments=attachments.length>0&&attachments.every(f=>f?.owner.id==='ai');
      const hammer=opponentAttachments&&playedCardSource('you',action)?.name==='クラッシュハンマー';
      const akamatsuHand=request.key==='toHand'&&playedCardSource('you',action)?.name==='アカマツ';
      const unitsRule=(request.constraints||[]).find(r=>r.kind==='exactUnits');
      const selectionHint=deckTop?.hint||(akamatsuHand?(action.selections?.cards?.length===2?'選んだエネルギーは手札に加えます。もう1枚はポケモンにつけます。':'選んだエネルギーは手札に加えます。'):unitsRule?`合計${unitsRule.target}個ぶんのエネルギーを選ぶ${unitsRule.optional?'・選ばなければ追加効果なし':''}`:null);
      const stepTitle=akamatsuHand?'手札に加えるエネルギーを選ぶ':counterMove&&request.key==='source'?'ダメカンを取り除くポケモン':counterMove&&request.key==='target'?'ダメカンをのせるポケモン':hammer?'トラッシュする相手のエネルギーを選ぶ':opponentAttachments?'相手のポケモンについているカードを選ぶ':request.key==='returnMode'?'追加効果を使いますか？':request.key==='energy'&&(option.requests||[]).some(r=>r.key==='returnTarget')?'山札にもどすエネルギーを選ぶ':request.key==='returnTarget'?'ダメージを与える相手のベンチポケモンを選ぶ':title;
      // A gated optional effect (のぞむ chosen) must not be silently declined
      // again on the Energy sheet: require the exact units before confirming.
      const unitsRequired=!!unitsRule&&(originalRequest.dependencies||[]).some(d=>d.kind==='requiresSelection');
      const choices=await selectCards({title:stepTitle,min:request.min,max:request.max,constraints:request.constraints,unitsRequired,
        candidates:eligibility,visible:visual||fieldCards||eligibility,boardTargets:fieldOnly,attachmentGrid,attachmentPreview,selectionHint,orderedSelection:deckTop?.ordered||null,attachmentHint:hammer?'コインがオモテなら、選んだエネルギーをトラッシュします。':null,
        privateDeck:!!visual||(!fieldOnly&&eligibility.length>0&&!eligibility.every(c=>c.containerId))});
      if(!choices)return;
      if(request.kind==='POKEMON')action.targetIds=choices;else{action.selections ||= {};action.selections[request.key]=choices;}
    }
    if(option.kind==='retreat'&&!await confirmAction(`エネルギー${action.energyIds.length}枚をトラッシュして、選んだベンチへにげます。実行しますか？`)){closeSheet();return;}
    if(option.kind==='attack'&&!await confirmAction('「'+option.label+'」を使います。よろしいですか？')){closeSheet();return;}
    if(option.kind==='fossil_discard'&&!await confirmAction('この化石とついているカードをトラッシュしますか？')){closeSheet();return;}
    if(option.kind==='ability'&&!entryConfirmed&&!await confirmAction('特性「'+option.label+'」を使います。よろしいですか？')){closeSheet();return;}
    const previousHistoryLength=view().history.length;
    closeSheet();const used=dispatch('you',action);
    if(used.ok&&render.coinWait)await render.coinWait;
    if(used.ok&&action.type==='use_ability'){
      const peek=view().history.slice(previousHistoryLength).find(entry=>
        entry.details?.mechanic==='ABILITY_HAND_PEEK_DISCARD'&&entry.details.privateTo==='you'&&entry.details.cardName);
      if(peek){
        openSheet('自分の山札の一番上','<p id="private-deck-peek"></p>');
        $('private-deck-peek').textContent=[peek.details.cardName,peek.details.cardNumber].filter(Boolean).join(' ');
      }
    }
    if(used.ok&&option.kind==='attack'&&view().status==='active'&&view().turnPlayer==='you'&&!view().pendingPrizeSelection&&!view().pendingReferenceChoice&&view().referenceRepeatAttack?.phase!=='ready'){
      const ended=dispatch('you',{type:'end_turn'});
      if(!ended.ok)toast('ワザは使用済みです。番の終了を確認してください','error');
      else if(aiAutoMode&&view().turnPlayer==='ai')void runOpponentPracticeTurn();
    }
  }
  function selectionDisplayName(card,choice){
    const label=card.label||card.name||choice?.name||'カード';
    const half=halfLabel(card)||halfLabel(choice);
    return half&&!label.endsWith('（'+half+'）')?label+'（'+half+'）':label;
  }
  function selectionArt(candidate){
    if(candidate.validationReference||candidate.officialCardId!=null||candidate.catalogCardId!=null)return cardArt(candidate);
    const visible=getCard(candidate.instanceId||candidate.id)?.card;
    return visible||candidate.kind||candidate.cardType?cardArt(visible||candidate):fallbackArt(candidate);
  }
  function fieldTarget(id){
    if(id==null)return null;
    for(const owner of view().players){
      const index=owner.bench.findIndex(c=>idOf(c)===id);
      const mon=index>=0?owner.bench[index]:idOf(owner.active)===id?owner.active:null;
      if(mon)return {owner,mon,index,position:index<0?'バトル場':'ベンチ '+(index+1)};
    }
    return null;
  }
  function counterMovePreview(pair,count){
    const source=fieldTarget(pair?.source),target=fieldTarget(pair?.target);
    if(!source||!target)return '';
    const n=Number(count)||0;
    const renderSide=(f,delta)=>{
      const damage=Number(f.mon.damage||0),next=Math.max(0,damage+delta),hp=Number(f.mon.hp||0);
      return '<div class="counter-preview-side"><strong>'+esc(f.mon.name)+'</strong><small>'+esc((f.owner.id==='you'?'自分':'相手')+' '+f.position)+'</small><b>ダメカン '+damage/10+' → '+next/10+'個</b><span>残りHP '+Math.max(0,hp-damage)+' → '+Math.max(0,hp-next)+'</span>'+(n&&delta>0&&hp>0&&next>=hp?'<em>きぜつの可能性</em>':'')+'</div>';
    };
    return '<div class="counter-preview-pair">'+renderSide(source,-n*10)+'<span aria-hidden="true">→</span>'+renderSide(target,n*10)+'</div><small>効果が防がれない場合の予測です。確定後の結果は対戦処理に従います。</small>';
  }
  // Resolve physical attachment IDs from the visible board, even when the
  // engine request omits containerId. Never match by name or energy type.
  function attachmentTarget(candidate,state=view()){
    const id=candidate.instanceId||idOf(candidate);
    if(!id)return null;
    for(const owner of state.players)for(const [index,mon] of [owner.active,...owner.bench].entries()){
      if(!mon)continue;
      for(const zone of ['energyCards','tools']){
        const attached=(mon[zone]||[]).find(c=>idOf(c)===id);
        if(attached)return {owner,mon,attached,zone,index:index-1,position:index===0?'バトル場':'ベンチ '+index};
      }
    }
    return null;
  }
  function attachmentOwnerLabel(f){return (f.owner.id==='you'?'自分':'相手')+' '+f.position+' · '+f.mon.name;}
  function selectionContext(candidate){
    const attached=attachmentTarget(candidate);
    if(attached)return attachmentOwnerLabel(attached);
    const id=candidate.containerId||candidate.id||candidate.instanceId;
    for(const owner of view().players){
      const index=owner.bench.findIndex(card=>idOf(card)===id);
      const mon=index>=0?owner.bench[index]:idOf(owner.active)===id?owner.active:null;
      if(!mon)continue;
      const counts=new Map();
      for(const energy of mon.energyCards||[]){
        const type=energy.isSpecial?energy.name:energy.energyType||energy.name;
        counts.set(type,(counts.get(type)||0)+1);
      }
      const summary=[...counts].map(([type,count])=>type+' ×'+count).join('・')||'エネルギーなし';
      return (owner.id==='you'?'自分':'相手')+' '+(index<0?'バトル場':'ベンチ '+(index+1))+' · '+mon.name+' · '+summary;
    }
    return '';
  }
  function selectCards({title,min,max,candidates,visible=candidates,constraints=[],privateDeck=false,boardTargets=false,counterPreview=null,attachmentGrid=false,attachmentPreview=null,attachmentHint=null,selectionHint=null,unitsRequired=false,orderedSelection=null}) {return new Promise(resolve=>{
    const selectedIds=new Set(), choices=new Map(candidates.map(card=>[idOf(card),card]));
    const state=view(), attachmentById=new Map(visible.map(c=>[idOf(c),attachmentTarget(choices.get(idOf(c))||c,state)]));
    const grouped=visible.length>0&&visible.every(c=>attachmentById.get(idOf(c)));
    // Attachment selection always uses the existing compact five-column picker.
    if(grouped)privateDeck=true;
    const groups=new Map();
    if(grouped)for(const card of visible){
      const f=attachmentById.get(idOf(card)),key=idOf(f.mon);
      if(!groups.has(key))groups.set(key,{f,cards:[]});
      groups.get(key).cards.push(card);
    }
    const ordered=grouped?[...groups.values()].flatMap(g=>g.cards):visible;
    let settled=false;
    const done=value=>{
      if(settled)return;
      settled=true;
      sheet.removeEventListener('close',cancel);
      $('selection-cards')?.replaceChildren();
      if(sheet.open){sheet.addEventListener('close',()=>resolve(value),{once:true});sheet.close();}
      else resolve(value);
    };
    const cancel=()=>done(null);
    const grid='<div class="selection-grid" id="selection-cards"></div>';
    const footer=`<div class="selection-footer"><span id="selection-count">0/${max}</span><button id="selection-confirm" class="primary" ${min?'disabled':''}>決定</button></div>`;
    const range=min===max?max+'枚選ぶ':min===0?max+'枚まで選ぶ':min+'〜'+max+'枚選ぶ';
    // One/two-option prompts (e.g. のぞむ/のぞまない, or a single
    // cannot-use reason) render as large full-width buttons instead of
    // small card-shaped tiles. This takes priority over the compact
    // deck-picker layout, which the engine requests for these
    // pseudo-card options as well.
    const isRealCardChoice=c=>!!(c.validationReference||c.officialCardId!=null||c.catalogCardId!=null||c.kind||c.cardType||getCard(c.instanceId||c.id)?.card);
    const binaryChoice=!boardTargets&&!counterPreview&&min===1&&max===1&&candidates.length>=1&&candidates.length<=2&&candidates.every(c=>!isRealCardChoice(c));
    const compact=!binaryChoice&&(privateDeck||boardTargets||!!counterPreview);
    openSheet(title,compact?`<div id="deck-selection-panel" class="${grouped?'attachment-owner-panel':boardTargets?'board-target-panel'+(attachmentGrid?' attachment-grid-panel':''):counterPreview?'counter-count-panel':''}"><div class="deck-selection-summary"><strong>${max===0?'カードを確認':range}</strong><span id="deck-selection-count" aria-live="polite">選択中 0 / ${max}</span><small>${selectionHint?esc(selectionHint):counterPreview?'移動するダメカンの個数を選ぶ':grouped?(attachmentHint||'装着先のポケモンを確認して、カードを選ぶ・長押しで拡大'):boardTargets?'場の位置・ダメカン・現在の装着を確認・長押しで拡大':'薄いカードは選択不可・長押しで拡大'}</small>${attachmentPreview?'<div class="selection-attachment-preview"><span class="selection-attachment-art">'+selectionArt(attachmentPreview)+'</span><strong>つけるカード：'+esc(attachmentPreview.name)+'</strong></div>':''}</div>${grid}${counterPreview?'<div id="counter-move-preview" aria-live="polite"></div>':''}${footer}</div>`:grid+footer);
    if(binaryChoice)$('selection-cards').classList.add('binary-choice-grid');
    addHandReview();
    sheet.addEventListener('close',cancel);
    const unitsRule=(constraints||[]).find(r=>r.kind==='exactUnits');
    function update(){
      const chosenUnits=unitsRule?[...selectedIds].reduce((n,id)=>n+(Number(choices.get(id)?.[unitsRule.field])||0),0):0;
      $('selection-count').textContent=unitsRule?chosenUnits+'/'+unitsRule.target+'個ぶん':selectedIds.size+'/'+max;
      if(compact)$('deck-selection-count').textContent=counterPreview?'選択中 '+([...selectedIds][0]||'0')+'個':unitsRule?'選択中 '+chosenUnits+' / '+unitsRule.target+'個ぶん':'選択中 '+selectedIds.size+' / '+max;
      if(counterPreview)$('counter-move-preview').innerHTML=counterMovePreview(counterPreview,[...selectedIds][0]);
      const unitsComplete=!unitsRule||(!unitsRequired&&unitsRule.optional&&chosenUnits===0)||(chosenUnits>=unitsRule.target&&[...selectedIds].every(id=>chosenUnits-(Number(choices.get(id)?.[unitsRule.field])||0)<unitsRule.target));
      $('selection-confirm').disabled=selectedIds.size<min||!unitsComplete;
      // Confirming an optional Energy selection with nothing chosen declines
      // the extra effect; say so on the button instead of a plain 決定.
      if(unitsRule&&unitsRule.optional&&!unitsRequired)$('selection-confirm').textContent=chosenUnits===0?'追加効果なしで決定':'決定';
      for(const item of $('selection-cards').querySelectorAll('button')){
        const id=item.dataset.selectionId,chosen=selectedIds.has(id);
        item.setAttribute('aria-pressed',String(chosen));
        item.disabled=!chosen&&(!choices.has(id)||max===0||(max>1&&selectedIds.size>=max)||
          !Pokeca.isSelectionAllowed(candidates,[...(max===1?[]:selectedIds),id],constraints));
        if(!binaryChoice&&(privateDeck||boardTargets)){item.closest('.deck-selection-tile').dataset.selected=String(chosen);
          // Ordered deck-top/bottom placement: badge the tap order so the
          // resulting deck order is visible before confirming.
          const order=chosen?[...selectedIds].indexOf(id):-1;
          item.querySelector('.deck-selection-check').textContent=!chosen?'':orderedSelection?
            (order+1)+'枚目'+(orderedSelection==='top'&&order===0?'・一番上':orderedSelection==='bottom'&&order===selectedIds.size-1&&selectedIds.size===max?'・一番下':'')+' ✓':'✓ 選択中';}
      }
    }
    let lastHolder=null;
    for(const card of ordered){
      const id=idOf(card),choice=choices.get(id),label=selectionDisplayName(card,choice);
      const attached=attachmentById.get(id);
      if(grouped&&lastHolder!==idOf(attached.mon)){
        lastHolder=idOf(attached.mon);
        const header=document.createElement('div');header.className='attachment-owner-header';
        header.dataset.holderId=lastHolder;header.dataset.fieldOwner=attached.owner.id;
        header.innerHTML='<span class="attachment-owner-art">'+cardArt(attached.mon)+'</span><div><strong>'+esc((attached.owner.id==='you'?'自分':'相手')+' '+attached.position)+'</strong><span>'+esc(attached.mon.name)+'</span><small>エネルギー '+(attached.mon.energyCards?.length||0)+'枚・どうぐ '+(attached.mon.tools?.length||0)+'枚</small></div>';
        $('selection-cards').append(header);
      }
      const context=selectionContext(choice||card);
      const item=button(label,()=>{
        if(selectedIds.has(id))selectedIds.delete(id);
        else {if(max===1)selectedIds.clear();selectedIds.add(id);}
        update();
      });
      item.dataset.selectionId=id;
      item.className=binaryChoice?'binary-choice-button':'selection-card-art';
      item.setAttribute('aria-label',[label,context,choice?'':'閲覧のみ'].filter(Boolean).join(' · '));
      item.innerHTML=binaryChoice?'<span class="binary-choice-label">'+esc(label)+'</span><span class="binary-choice-check" aria-hidden="true">✓ 選択中</span>':counterPreview?esc(label):privateDeck||boardTargets?'<span class="deck-selection-art">'+selectionArt(card)+'</span>':selectionArt(card);
      if(!compact&&!binaryChoice&&(context||!choice)){
        item.classList.add('selection-with-context');
        const note=document.createElement('span');
        note.className='selection-target-context';
        note.textContent=context||'閲覧のみ';
        item.append(note);
      }
      if(!binaryChoice&&(privateDeck||boardTargets)){
        // Keep the original legal IDs and native disabled state. The wrapper
        // also receives long presses on disabled cards for read-only zoom.
        const tile=document.createElement('div');
        tile.className='deck-selection-tile selection-card-art';
        tile.dataset.eligible=String(!!choice);
        tile.dataset.cardName=label;
        const name=document.createElement('span');name.className='deck-selection-name';name.textContent=label;
        const check=document.createElement('span');check.className='deck-selection-check';check.setAttribute('aria-hidden','true');
        if(boardTargets){const f=fieldTarget(id);if(f){tile.dataset.zoomCardId=id;tile.dataset.fieldOwner=f.owner.id;tile.dataset.fieldPosition=f.index<0?'active':'bench';const position=document.createElement('span');position.className='board-target-position';position.textContent=(f.owner.id==='you'?'自分':'相手')+' '+f.position;item.prepend(position);const damage=document.createElement('span');damage.className='board-target-damage';damage.textContent='ダメカン '+Number(f.mon.damage||0)/10+'個';const hp=document.createElement('span');hp.className='board-target-hp';hp.textContent='HP '+Math.max(0,Number(f.mon.hp||0)-Number(f.mon.damage||0))+'/'+(f.mon.hp??'—');item.append(damage,hp);if(attachmentGrid){const attachments=document.createElement('span');attachments.className='selection-attachments';attachments.innerHTML=selectionAttachmentHTML(f.mon);item.append(attachments);}if(choice?.benchDamagePrevention){const note=document.createElement('span');note.className='selection-protection-note';note.textContent=choice.benchDamagePrevention==='TERA_BENCH_PROTECTION'?'テラスタルのルールでベンチダメージを受けない':'ベンチダメージを受けない効果がある';item.append(note);tile.dataset.benchDamagePrevention=choice.benchDamagePrevention;}name.textContent=f.mon.name;}}
        if(attached){tile.dataset.holderId=idOf(attached.mon);tile.dataset.fieldOwner=attached.owner.id;const note=document.createElement('span');note.className='selection-target-context';note.textContent=attachmentOwnerLabel(attached);item.append(note);}
        item.append(name,check);tile.append(item);$('selection-cards').append(tile);
      }else $('selection-cards').append(item);
    }
    $('selection-confirm').onclick=()=>done([...selectedIds]);
    update();
  });}
  async function resolveDeckSearchPlay(action,search){
    const source=playedCardSource('you',action);
    const preview=source?showPlayedCard('you',source):null;
    try{
      const ids=await selectDeckSearch(search);
      if(ids===null)return;
      if(dispatch('you',{...action,selectedCardIds:ids}).ok)closeSheet();
    }finally{if(preview)clearPlayedCard('you',preview);}
  }
  function selectDeckSearch({title,deck,search}) {
    const filters=search.filter||[];
    if(!Array.isArray(filters)||!filters.every(f=>f.field==='cardType'&&f.operator==='EQUALS')){toast('この検索条件はまだ未対応です');return Promise.resolve(null);}
    const eligible=deck.filter(c=>filters.every(f=>c.cardType===f.value));
    const minimum=Math.min(search.min||0,eligible.length),maximum=search.max||1;
    return selectCards({title,min:minimum,max:maximum,candidates:eligible.map(card=>({...card,id:idOf(card)})),visible:deck,privateDeck:true});
  }

  function referenceStopped(){return view().referenceEffectValidation&&window.PokecaReferenceValidationStop?.matchId===port.getSessionId();}
  function referenceStop(errors,blockedEffects=[]){
    if(!view().referenceEffectValidation)return;
    for(const error of errors||[])if(error.startsWith('UNCONNECTED_EFFECT:')){try{blockedEffects.push(JSON.parse(error.slice('UNCONNECTED_EFFECT:'.length)));}catch{}}
    if(!blockedEffects.length)return;
    const report={matchId:port.getSessionId(),stage:'UNCONNECTED_EFFECT',blockedEffects};window.PokecaReferenceValidationStop=report;aiAutoMode=false;
    try{localStorage.setItem('pokeca-reference-stop:'+report.matchId,JSON.stringify(report));}catch{}
    openSheet('未接続の公式効果で検証停止',`<p>未確認の効果を仮実装せず、この検証を停止しました。対戦状態と履歴は保持しています。</p>${blockedEffects.map(b=>'<p>'+esc(b.cardName)+' / 公式参照ID '+esc(b.officialCardId)+' / '+esc(b.effectName)+'<br>'+esc(b.reason)+'</p>').join('')}`);
    render();
  }
  function resumeReferenceAI(){queueMicrotask(()=>{if(emptyBoard)return;const state=view(),actor=state.pendingPrizeSelection?.playerId||state.pendingReferenceChoice?.playerId||state.turnPlayer;if(state.referenceEffectValidation&&state.status==='active'&&actor==='ai'&&aiAutoMode&&!aiPracticeRunning&&!referenceStopped())void runOpponentPracticeTurn();});}
  const playedCards=new Map();
  const playedCardActions=new Set(['play_item','play_supporter','play_stadium','attach_tool']);
  function playedCardSource(playerId,action){
    if(!playedCardActions.has(action.type))return;
    const id=action.cardId ?? action.cardInstanceId ?? action.sourceInstanceId;
    return game.players.find(player=>player.id===playerId)?.hand.find(card=>idOf(card)===id);
  }
  function updatePlayedCardLane(){
    for(const [playerId,side] of [['you','self'],['ai','opponent']]){
      const lane=$(side+'-played-card'),entry=fixedImageBoard?null:playedCards.get(playerId);
      if(lane.dataset.playedCardId===(idOf(entry?.card)||'')&&lane.classList.contains('settling')===!!entry?.timer)continue;
      lane.dataset.playedCardId=idOf(entry?.card)||'';
      lane.classList.toggle('occupied',!!entry);
      lane.classList.toggle('settling',!!entry?.timer);
      lane.innerHTML=entry?cardArt(entry.card,{showProvisionalTitle:false}):'';
    }
  }
  function clearPlayedCard(playerId,entry=playedCards.get(playerId)){
    if(!entry||playedCards.get(playerId)!==entry)return;
    clearTimeout(entry.timer);
    playedCards.delete(playerId);
    updatePlayedCardLane();
  }
  function showPlayedCard(playerId,card){
    clearPlayedCard(playerId);
    const entry={card,timer:null};
    playedCards.set(playerId,entry);
    if(!opponentReplay?.holdBoard)updatePlayedCardLane();
    return entry;
  }
  function dispatchWithPlayedCard(playerId,action,options){
    if(!opponentReplay&&isAttackAction(action))return dispatchHoldingAttack(view(),commit);
    return commit();
    function commit(){
    const source=playedCardSource(playerId,action);
    const result=port.dispatch(playerId,action,options);
    if(result.ok&&source){
      const entry=showPlayedCard(playerId,source);
      entry.timer=setTimeout(()=>clearPlayedCard(playerId,entry),1800);
      if(!opponentReplay?.holdBoard)updatePlayedCardLane();
    }
    return result;
    }
  }
  // Only the player's own verified REVEAL effect may expose the opponent's hand.
  // The ordinary opponent-hand display stays face down.
  function showVerifiedOpponentHandReveal(playerId,previousHistoryLength){
    if(playerId!=='you')return;
    const snapshot=port.getSnapshot();
    const event=snapshot.history.slice(previousHistoryLength).find(entry=>
      entry.player==='you'&&entry.details?.command==='REVEAL'&&
      entry.details.privateTo==='you'&&entry.details.fromZone==='hand');
    if(!event)return;
    const opponent=snapshot.players.find(p=>p.id!=='you');
    const ids=event.details.cardIds||[];
    const cards=opponent?.hand.filter(card=>ids.includes(idOf(card)))||[];
    if(cards.length!==ids.length)return;
    showCardGallery('相手の手札を確認',cards,'効果によって公開されたカード・長押しで拡大');
  }
  // These optional prompts are opened only after a successful own-turn hand
  // placement/evolution. All candidates and the final dispatch remain engine validated.
  async function offerImmediateHandPlacement(action){
    const state=view();
    if(state.status!=='active'||state.turnPlayer!=='you'||state.pendingPrizeSelection||state.pendingReferenceChoice||opponentReplay||sheet.open||$('confirm-dialog').open)return;
    const targetId=action.type==='evolve'?action.targetInstanceId:action.cardId;
    const own=state.players.find(p=>p.id==='you'),mon=[own.active,...own.bench].find(c=>idOf(c)===targetId);
    if(!mon)return;
    if(action.type==='bench_basic'&&own.bench.some(c=>idOf(c)===targetId)){
      const entry=port.getPokemonActions('you',targetId).find(o=>o.enabled&&isMeowthEntryOption(o));
      if(entry){
        if(await confirmAction('ニャースexを手札からベンチに出しました。特性「おくのてキャッチ」を使いますか？')){
          const current=port.getPokemonActions('you',targetId).find(o=>o.enabled&&isMeowthEntryOption(o));
          if(current)await resolveOption(current,{entryConfirmed:true});
        }
        return;
      }
    }
    if(Pokeca.getReferenceEffectRecord(state.stadium)?.mainPlan?.mechanic!=='STADIUM_GRASS_EVOLUTION')return;
    const next=own.hand.filter(c=>port.getHandActions('you',idOf(c)).some(o=>o.action.type==='evolve'&&o.action.targetInstanceId===targetId));
    if(!next.length)return;
    const selectedEvolution=await selectCards({title:'活力の森：'+mon.name+'を続けて進化する（任意）',min:0,max:1,candidates:next,selectionHint:'手札から次の進化カードを選べます。進化しない場合はキャンセルしてください。'});
    if(!selectedEvolution?.length)return;
    const legal=port.getHandActions('you',selectedEvolution[0]).find(o=>o.action.type==='evolve'&&o.action.targetInstanceId===targetId);
    if(legal)dispatch('you',legal.action);
  }
  function dispatch(playerId,action){if(render.coinHold)return {ok:false,errors:['コイントス中です']};if(emptyBoard)return {ok:false,errors:['盤面は空です']};if(opponentReplay)return {ok:false,errors:['相手の行動を表示中です']};if(referenceStopped())return {ok:false,errors:['未接続効果のため検証を停止中です']};if(fixedImageBoard)return {ok:false,errors:['画像確認盤面では対戦操作できません']};const before=view();const previousHistoryLength=before.history.length;if(playerId==='you'&&before.turnPlayer!=='you'&&action.type!=='take_prizes'&&!(action.type==='resolve_reference_choice'&&before.pendingReferenceChoice?.playerId==='you')){toast('今は相手の番です。自分のカードは操作できません','error');return {ok:false,errors:['相手の番です']};}const onlineBeforeHash=onlineSession&&playerId==='you'?Pokeca.onlineBattle.canonicalHashOfLocal(port.getSnapshot(),onlineSession.seat):null;const result=dispatchWithPlayedCard(playerId,action);
    if(!result.ok){referenceStop(result.errors);toast((result.errors || ['操作できません']).map(e=>e==='Action player is not the current turn player'?'今は相手の番です':e).join(' / '),'error');return result;}
    if(onlineBeforeHash!==null)onlineRecordAction(action,onlineBeforeHash);
    selected=null;highlight();clearHandStatus();$('interaction-hint').textContent='カードをタップで操作・長押しで拡大';
    if(result.persistenceError)toast('自動保存できませんでした。メニューから再開用JSONを書き出してください','error');
    if(result.viewError)toast('処理は確定しました。表示を再読み込みしてください','error');
    try{animateEvents(before,view(),isAttackAction(action));}catch(_){metrics.animationErrors++;}
    showVerifiedOpponentHandReveal(playerId,previousHistoryLength);
    if(playerId==='you'&&['bench_basic','evolve'].includes(action.type))queueMicrotask(()=>{void offerImmediateHandPlacement(action).catch(error=>toast('登場時・進化時の確認：'+error.message,'error'));});
    if(render.coinWait)render.coinWait.then(resumeReferenceAI);else resumeReferenceAI();
    return result;
  }
  function anchor(owner,zone){return document.querySelector(`[data-zone-owner="${owner}"][data-zone="${zone}"]`) || (owner==='you'?$('self-hand'):$('opponent-hand'));}
  function fly(from,to){metrics.moves++;if(!animationsEnabled||!from||!to)return;const a=from.getBoundingClientRect(),b=to.getBoundingClientRect(),el=document.createElement('div');el.className='flying-card';el.style.left=a.x+a.width/2+'px';el.style.top=a.y+a.height/2+'px';$('animation-layer').append(el);
    try{const animation=el.animate([{transform:'translate(-50%,-50%) scale(.7)',opacity:.8},{transform:`translate(${b.x+b.width/2-a.x-a.width/2}px,${b.y+b.height/2-a.y-a.height/2}px) scale(.8)`,opacity:0}],{duration:260,easing:'ease-out'});animation.finished.catch(()=>{}).finally(()=>el.remove());}catch(_){el.remove();metrics.animationErrors++;}
  }
  function animateCounterMove(from,to,count){
    if(!animationsEnabled||!from||!to||count<=0||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect(),el=document.createElement('div');
    el.className='flying-counter';el.textContent='+'+count+'個';el.style.left=a.x+a.width/2+'px';el.style.top=a.y+a.height/2+'px';$('animation-layer').append(el);
    try{const animation=el.animate([{transform:'translate(-50%,-50%)',opacity:1},{transform:'translate(calc(-50% + '+(b.x+b.width/2-a.x-a.width/2)+'px),calc(-50% + '+(b.y+b.height/2-a.y-a.height/2)+'px))',opacity:1}],{duration:420,easing:'ease-in-out'});animation.finished.catch(()=>{}).finally(()=>el.remove());}catch(_){el.remove();metrics.animationErrors++;}
  }
  // Present only the authoritative coin outcomes, never generate a second toss for an effect.
  function showCoinResults(results,label='コイントス',suffix='',host=document.body){
    if(!results.length)return;
    const node=document.createElement('div');node.className='coin-result-overlay';
    node.setAttribute('role','status');node.setAttribute('aria-live','polite');
    const heading=document.createElement('strong');heading.textContent=label;node.append(heading);
    const coins=document.createElement('div');coins.className='coin-result-faces';node.append(coins);
    const face=heads=>{const el=document.createElement('span');el.className='coin-result-face';el.dataset.face=heads?'heads':'tails';el.textContent=heads?'オモテ':'ウラ';return el;};
    const animate=animationsEnabled&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reveal=()=>{
      node.classList.remove('coin-result-motion');
      coins.removeAttribute('aria-hidden');coins.replaceChildren(...results.map(face));
      node.dataset.coinResults=results.map(v=>v?'heads':'tails').join(',');
      if(suffix){const detail=document.createElement('span');detail.textContent=suffix;node.append(detail);}
      if(host===document.body)setTimeout(()=>node.remove(),suffix?1900:1150);
    };
    if(animate){
      node.classList.add('coin-result-motion');coins.setAttribute('aria-hidden','true');
      // Every toss starts with the same two physical faces and the same spin.
      // Only the final landing angle depends on the authoritative outcome.
      for(const heads of results){
        const coin=document.createElement('span');coin.className='coin-result-coin';
        coin.style.setProperty('--coin-landing',heads?'1080deg':'900deg');
        coin.append(face(true),face(false));coins.append(coin);
      }
    }
    host.querySelector(':scope > .coin-result-overlay')?.remove();
    host.append(node);
    const animations=animate?node.getAnimations({subtree:true}):[];
    let finished;
    if(animations.length)finished=Promise.allSettled(animations.map(animation=>animation.finished)).then(reveal);
    else{reveal();finished=Promise.resolve();}
    return {node,finished};
  }
  function attackRolls(events){
    return events.filter(e=>(e.details?.command||e.type)==='COIN_FLIP'&&typeof e.details?.heads==='boolean'&&!e.details.redacted&&(!e.details.privateTo||e.details.privateTo==='you')).map(e=>e.details.heads);
  }
  function tossSummary(name,rolls){
    const n=rolls.filter(Boolean).length;
    return 'オモテ '+n+'回・ウラ '+(rolls.length-n)+'回'+(name==='マシンガンコンボ'?'｜200＋50×'+n+'＝'+(200+n*50)+'（補正前）':'');
  }
  function attackPresentation(before,after){
    const events=after.history.slice(before.history.length);
    const rolls=attackRolls(events);
    if(!rolls.length)return null;
    const checkup=events.filter(e=>e.details?.command==='CHECKUP_COIN_FLIP'&&typeof e.details.heads==='boolean').map(e=>e.details.heads);
    const name=events.find(e=>e.type==='attack')?.details?.attackName||'ワザのコイントス';
    const session=port.getSessionId();
    return (async()=>{
      const motion=animationsEnabled&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Reveal only the current toss. In particular the length of an
      // until-tails sequence must not give away the result during the spin.
      const sequential=motion&&rolls.length<=12;
      let heads=0;
      for(let i=0;i<rolls.length;i++){
        if(port.getSessionId()!==session)return;
        if(rolls[i])heads++;
        const last=i===rolls.length-1;
        if(!sequential&&!last)continue;
        const shown=showCoinResults(sequential?[rolls[i]]:rolls.slice(-6),name+(sequential?'・'+(i+1)+'回目':''),last?tossSummary(name,rolls):'オモテ '+heads+'回');
        shown.node.style.zIndex='10000';
        await shown.finished;
        await new Promise(resolve=>setTimeout(resolve,last?1600:300));
        shown.node.remove();
      }
      if(checkup.length&&port.getSessionId()===session){
        const check=showCoinResults(checkup,'ポケモンチェック');
        await check.finished;
      }
    })().catch(()=>{metrics.animationErrors++;});
  }
  function isAttackAction(action){
    return ['attack','attack_turn','effect_attack'].includes(action.type)||action.type==='resolve_reference_choice'&&action.retryDecision!==undefined;
  }
  function dispatchHoldingAttack(before,commit){
    const session=port.getSessionId();
    render.coinHold=true;
    let wait;
    try{
      const result=commit();
      if(result.ok)wait=attackPresentation(before,view());
      return result;
    }finally{
      const release=()=>{
        render.coinHold=false;render.coinWait=null;
        if(port.getSessionId()===session)render();
      };
      if(wait)render.coinWait=wait.finally(release);
      else release();
    }
  }
  function animateEvents(before,after,attack=false){
    const events=after.history.slice(before.history.length);
    const outcomes=events.filter(event=>['COIN_FLIP','CHECKUP_COIN_FLIP'].includes(event.details?.command||event.type)&&typeof event.details?.heads==='boolean').map(event=>event.details.heads);
    if(!attack&&outcomes.length)showCoinResults(outcomes);
    if(attack&&!attackRolls(events).length&&outcomes.length)showCoinResults(outcomes);
    for(const event of events){
    const d=event.details || {},command=d.command || event.type,owner=event.player || after.turnPlayer;
    if(['DRAW','ADD_TO_HAND','draw'].includes(command))fly(anchor(owner,'deck'),owner==='you'?$('self-hand'):$('opponent-hand'));
    if(command==='return_to_deck')fly($(owner==='you'?'self-hand':'opponent-hand'),anchor(owner,'deck'));
    if(['discard','supporter_used'].includes(command))fly($(owner==='you'?'self-hand':'opponent-hand'),anchor(owner,'discard'));
    if(command==='knockout'){const recipient=d.playerId || owner;fly(anchor(recipient,'prize'),recipient==='you'?$('self-hand'):$('opponent-hand'));fly($(d.targetPlayerId==='you'?'self-active':'opponent-active'),anchor(d.targetPlayerId,'discard'));}
    if(['attach_energy','attach_tool','bench_basic','evolve'].includes(command)){
      const me=after.players.find(p=>p.id===owner);
      if(!me)continue;
      const targetId=d.targetInstanceId || (command==='bench_basic'?d.cardId:d.target==='active'?idOf(me.active):Number.isInteger(d.target)?idOf(me.bench[d.target]):null);
      const target=targetId?document.querySelector('[data-card-id="'+CSS.escape(targetId)+'"]'):null;
      const prefix=owner==='you'?'self':'opponent';fly($(prefix+'-hand'),target || $(prefix+'-active'));
    }
    if(['SWITCH','FORCE_SWITCH'].includes(command)){const moved=after.players.find(p=>idOf(p.active)===d.activeInstanceId)?.id || owner;const prefix=moved==='you'?'self':'opponent';fly($(prefix+'-active'),$(prefix+'-bench'));fly($(prefix+'-bench'),$(prefix+'-active'));}
    if(command==='MOVE_DAMAGE_COUNTERS'&&!d.prevented){const source=before.players.flatMap(p=>[p.active,...p.bench]).find(c=>idOf(c)===d.sourceInstanceId),target=before.players.flatMap(p=>[p.active,...p.bench]).find(c=>idOf(c)===d.targetInstanceId),next=after.players.flatMap(p=>[p.active,...p.bench]).find(c=>idOf(c)===d.targetInstanceId);if(source&&target&&next&&Number(next.damage||0)>Number(target.damage||0)){const from=document.querySelector('[data-card-id="'+CSS.escape(d.sourceInstanceId)+'"]'),to=document.querySelector('[data-card-id="'+CSS.escape(d.targetInstanceId)+'"]');animateCounterMove(from,to,Math.min(Number(d.counterCount||0),(Number(next.damage||0)-Number(target.damage||0))/10));}}
    if(command==='SHUFFLE_DECK'){metrics.shuffles++;const el=anchor(owner,'deck');if(animationsEnabled&&el){el.classList.remove('shuffle-flash');void el.offsetWidth;el.classList.add('shuffle-flash');setTimeout(()=>el.classList.remove('shuffle-flash'),450);}}
  }}
  // Presentation boundary: resolve hidden identities ONLY after an explicit, viewer-visible REVEAL.
  // Counts come from committed movement receipts, never a search candidate list or pending choice.
  function receiptIndex(state,includeHidden=false,map=new Map()){
    const add=card=>{if(!card||typeof card!=='object')return;const id=idOf(card);if(id&&typeof card.name==='string')map.set(id,card);
      for(const key of ['energyCards','tools','evolutionCards'])for(const child of card[key]||[])add(child);};
    for(const p of state.players||[]){for(const card of [p.active,...(p.bench||[]),...(p.discard||[]),...(p.id==='you'||includeHidden?p.hand||[]:[]),...(includeHidden?p.deck||[]:[]),...(includeHidden?p.prizeCards||[]:[])])add(card);}
    add(state.stadium);return map;
  }
  function publicEffectReceipt(event,visible,resolveRevealed,previous=null,fieldIdentity=null){
    const d=event.details||{},c=d.command||event.type,owner=event.player==='ai'?'相手':'自分';
    const none={text:'',cards:[],kind:c};
    const row=(text,cards=[])=>({text,cards,kind:c});
    const ids=Array.isArray(d.cardIds)?d.cardIds:[];
    const count=ids.length||([d.count,d.selectedCount].find(n=>Number.isSafeInteger(n)&&n>=0)??(Array.isArray(d.cardIds)?0:null));
    const concealed=d.redacted||d.privateTo&&d.privateTo!=='you';
    const name=id=>visible.get(id)?.name;
    const named=(list)=>list.map(x=>x.name).join('、');
    const revealAllowed=x=>{const q=x?.details||{};return (q.command||x?.type)==='REVEAL'&&!q.reference&&!q.redacted&&(!q.privateTo||q.privateTo==='you')&&(!q.toPlayer||q.toPlayer==='you'||x.player==='you');};
    const revealCards=x=>{
      if(!revealAllowed(x))return [];
      const q=x.details||{},out=new Map();
      for(const item of [...(Array.isArray(q.cards)?q.cards:[]),...(q.card?[q.card]:[])]){
        const id=idOf(item);if(id&&typeof item.name==='string')out.set(id,resolveRevealed(id)||item);
      }
      for(const id of Array.isArray(q.cardIds)?q.cardIds:[]){const card=resolveRevealed(id);if(card)out.set(id,card);}
      return [...out.values()];
    };
    if(d.reference===true)return none; // plan marker, not an executed effect
    if(c==='REVEAL'){
      if(!revealAllowed(event))return row(owner+'だけが確認（非公開）');
      const cards=revealCards(event);
      if(cards.length)return row('公開：'+named(cards),cards);
      if(d.nameOnly===true&&typeof d.name==='string')return row('公開した名前：'+d.name);
      return row('カードを公開'+(count!==null?'（'+count+'枚）':''));
    }
    if(c==='concede')return row(owner+'が投了した');
    if(c==='DRAW'||c==='draw')return row(owner+'が山札から'+(count===null?'カードを':count+'枚')+'引いた');
    if(c==='ADD_TO_HAND'||c==='RETURN_TO_HAND'){
      // A prior public reveal is evidence only for the very next matching transfer.
      // Never carry reveal permission across unrelated actions or future draws.
      const allowed=!concealed&&previous?.player===event.player?revealCards(previous):[];
      const proven=new Map(allowed.map(card=>[idOf(card),card]));
      const cards=concealed?[]:ids.map(id=>proven.get(id)||(['discard','attached','field','evolution','knockout'].includes(d.fromZone)?visible.get(id):null)).filter(Boolean);
      const origin={deck:'山札',discard:'トラッシュ',prize:'サイド',attached:'ついているカード',field:'場',evolution:'進化元',knockout:'きぜつしたポケモン'}[String(d.fromZone||'').toLowerCase()];
      const verb=c==='RETURN_TO_HAND'?'手札に戻した':'手札に加えた';
      const prefix=owner+'が'+(origin?origin+'から':'');
      return row(prefix+(count===null?'カードを':count+'枚')+verb+(cards.length?'：'+named(cards):''),cards);
    }
    if(c==='SEARCH_DECK')return row(count===null?'山札を検索':'山札から'+count+'枚選んだ');
    if(c==='RETURN_TO_DECK'||c==='return_to_deck')return row(owner+'が'+(count===null?'カードを':count+'枚')+'山札に戻した');
    if(c==='SHUFFLE_DECK'||c==='shuffle')return row(owner+'が山札を切った');
    // All remaining names must come from a public zone or a public action receipt.
    if(concealed&&c!=='DISCARD'&&c!=='discard')return none;
    const fieldName=id=>fieldIdentity?.get(id)?.name||name(id);
    const target=fieldName(d.targetInstanceId),source=fieldName(d.sourceInstanceId);
    if(c==='DISCARD'||c==='discard'){
      const cards=ids.map(id=>visible.get(id)).filter(Boolean);
      return row((source?source+'から ':owner+'が ')+(cards.length?named(cards)+(count!==null&&count>cards.length?' ほか'+(count-cards.length)+'枚':''):(count===null?'カード':count+'枚'))+'をトラッシュ',cards);
    }
    if(c==='ATTACH_ENERGY'||c==='MOVE_ENERGY'||c==='attach_energy'){
      const card=visible.get(d.energyId||d.cardId),type=card?.name||(typeof d.energyType==='string'?d.energyType+'エネルギー':'エネルギー');
      return row((source?source+'から ':'')+type+(target?' → '+target:'をつけた'),card?[card]:[]);
    }
    if(c==='DAMAGE'&&Number.isFinite(d.amount)&&target)return row(target+'に'+d.amount+'ダメージ');
    if(c==='PREVENT_DAMAGE'&&target)return row(target+'はダメージを受けなかった'+(d.mechanic==='TERA_BENCH_PROTECTION'?'（テラスタルのルール）':['BENCH_DAMAGE_PROTECTION','TEAM_BENCH_PROTECTION','BENCH_NON_RULE_PROTECTION','ENERGY_BENCH_GUARD'].includes(d.mechanic)?'（ベンチを守る効果）':''));
    if(c==='HEAL'&&Number.isFinite(d.amount)&&target)return row(target+'のHPを'+d.amount+'回復');
    if(c==='PLACE_DAMAGE_COUNTERS'&&Number.isFinite(d.counterCount)&&target)return row(target+'にダメカン'+d.counterCount+'個');
    if(c==='MOVE_DAMAGE_COUNTERS'&&Number.isFinite(d.counterCount)&&target)return row((source?source+'から ':'')+target+'へダメカン'+d.counterCount+'個');
    if(c==='knockout'){
      const card=fieldIdentity?.get(d.cardId)||visible.get(d.cardId);return row((card?.name||'ポケモン')+'がきぜつ');
    }
    if(c==='take_prizes'||c==='TAKE_PRIZES')return row(owner+'がサイドを'+(count===null?'取得':count+'枚取った'));
    if(['COIN_FLIP','CHECKUP_COIN_FLIP'].includes(c)&&typeof d.heads==='boolean')return row('コイン：'+(d.heads?'オモテ':'ウラ'));
    if(['SWITCH','FORCE_SWITCH'].includes(c)&&name(d.activeInstanceId))return row(name(d.activeInstanceId)+'がバトル場へ');
    if(c==='APPLY_STATUS'&&target){const status={POISONED:'どく',BURNED:'やけど',ASLEEP:'ねむり',PARALYZED:'マヒ',CONFUSED:'こんらん'}[d.status||d.statusCondition];if(status)return row(target+'が'+status);}
    return none;
  }
  function receiptContext(state,prior=null,raw=game){
    const visible=receiptIndex(state,false,prior?receiptIndex(prior):new Map());
    // A field instance keeps the Basic card ID across evolution. Once knocked
    // out, the physical Basic in discard has the same ID but a different name.
    // Keep public field identities separate from physical-card lookups.
    const fieldIdentity=prior?new Map():null;
    if(fieldIdentity)for(const snapshot of [prior,state])for(const p of snapshot.players||[])for(const card of [p.active,...(p.bench||[])])if(card&&idOf(card))fieldIdentity.set(idOf(card),card);
    // Lazy identity lookup is called solely for explicitly disclosed card IDs.
    let index=null;return {visible,fieldIdentity,resolveRevealed:id=>(index||=receiptIndex(raw,true)).get(id)};
  }
  function publicHistoryReceipt(event,index,context){
    const raw=Number.isInteger(index)?game.history[index]:null;
    // Use raw private movement receipts for counts only. A redacted view alone loses the count.
    const current=raw||event,previous=Number.isInteger(index)&&index>0?game.history[index-1]:null;
    return publicEffectReceipt(current,context.visible,context.resolveRevealed,previous);
  }
  function eventText(event,index=null,context=null){
    if(event.type==='attack'&&event.details?.attackName==='マシンガンコンボ'&&Number.isInteger(index)&&!event.details.redacted){
      const events=game.history;
      let start=index;
      while(start>0&&events[start-1].turnNumber===event.turnNumber&&events[start-1].player===event.player&&events[start-1].type==='effect_command')start--;
      const rolls=attackRolls(events.slice(start,index));
      if(rolls.length)return 'マシンガンコンボ：'+tossSummary(event.details.attackName,rolls);
    }
    const receipt=publicHistoryReceipt(event,index,context||receiptContext(view()));
    if(receipt.text)return receipt.text;
    const original=event.details||{},c=original.command||event.type;
    if(original.redacted||original.privateTo&&original.privateTo!=='you')return '非公開の効果を処理';
    // Legacy events: only public source names on known played-card/declared-ability events.
    const publicSource=['evolve','ability_used','attack','attach_energy','attach_tool','item_used','supporter_used','stadium_played','bench_basic','play_active_basic'].includes(c);
    const d={...original,name:publicSource?original.name:undefined,cardName:publicSource?original.cardName:undefined,cards:undefined};
    if((c==='COIN_FLIP'||c==='CHECKUP_COIN_FLIP')&&typeof d.heads==='boolean')return 'コイン：'+(d.heads?'オモテ':'ウラ');
    // Reference command markers describe the plan, not a second toss or a successful discard.
    if(d.reference===true&&c==='COIN_FLIP'&&typeof d.heads!=='boolean')return 'コイン効果の処理';
    if(d.reference===true&&c==='DISCARD'&&!d.cardIds&&!d.targetInstanceId&&d.count===undefined)return 'トラッシュ効果を判定（結果は盤面を確認）';
    if(Array.isArray(d.initialCoinResults))return '最初のコイン：'+d.initialCoinResults.map(heads=>heads?'オモテ':'ウラ').join('、');
    if(c==='ATTACK_FAILED')return 'ワザは失敗した';
    if(c==='demo_judge_hand_reset')return (d.targetPlayerId==='ai'?'相手':'自分')+'の手札を山札に戻してシャッフル → '+d.drawn+'枚引いた（戻した枚数 '+d.returned+'枚）';
    const labels={MODIFY_MAX_HP:'最大HPが増加',ATTACH_ENERGY:'エネルギーを付けた',MOVE_ENERGY:'エネルギーを付け替えた',DISCARD:'トラッシュした',RETURN_TO_HAND:'手札に戻した',RETURN_TO_DECK:'山札に戻した',HEAL:'ダメージを回復した',COIN_FLIP:'コインを投げた',MODIFY_DAMAGE:'ダメージを変更した',APPLY_STATUS:'特殊状態にした',DAMAGE:'ダメージ',PLACE_DAMAGE_COUNTERS:'ダメカン配置',DRAW:'ドロー',draw:'ドロー',SEARCH_DECK:'山札を検索',REVEAL:'カードを公開',ADD_TO_HAND:'山札から手札へ',SHUFFLE_DECK:'山札をシャッフル',ADD_STATE:'継続状態を付与',REMOVE_STATE:'継続状態を解除',PREVENT_DAMAGE:'ダメージ防止',PREVENT_EFFECT:'効果防止',attach_energy:'エネルギーを付けた',attach_tool:'どうぐ装着',evolve:'進化',ability_used:'特性使用',attack:'ワザ使用',end_turn:'ターン終了',retreat:'にげる',knockout:'きぜつ・サイド取得',SWITCH:'いれかえ',FORCE_SWITCH:'強制いれかえ',discard:'トラッシュ',return_to_deck:'山札へ戻す',bench_basic:'ベンチに出す',play_active_basic:'バトル場へ',supporter_used:'サポート使用',item_used:'グッズ使用',stadium_played:'スタジアム配置',practice_started:'操作練習開始'};
    const amount=d.counterCount!==undefined?d.counterCount+'個':d.amount!==undefined?d.amount+(['DAMAGE','HEAL','MODIFY_DAMAGE','MODIFY_MAX_HP'].includes(c)?' HP':''):d.count!==undefined?d.count+'枚':d.cardIds?d.cardIds.length+'枚':'';
    const targetName=c!=='evolve'&&d.targetInstanceId&&(context||receiptContext(view())).visible.get(d.targetInstanceId)?.name;
    const target=targetName?' → '+targetName:'';
    return (Object.hasOwn(labels,c)?labels[c]:'カードの効果を処理した')+(d.name?' · '+d.name:'')+(d.cardName?' · '+d.cardName:'')+(d.cards?.length?' · '+d.cards.map(c=>c.name).join(' / '):'')+(amount?' · '+amount:'')+target+(d.prevented?'（防止）':'');
  }
  function matchLogFile(){
    const s=view(),context=receiptContext(s),matchId=String(port.getSessionId()||'match').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80);
    if(!s.history.length&&s.status!=='finished')throw Error('まだ書き出せるログがありません');
    const practice=s.mode==='practice'&&!s.referenceEffectValidation;
    const kind=onlineSession?'online-match':s.referenceEffectValidation?'reference-match':practice?'practice':'test-match';
    const date=new Date().toISOString(),stamp=date.replace(/[:.]/g,'-');
    const log={schemaVersion:2,matchId,exportedAt:date,matchKind:kind,aiMode:onlineSession?'human':isProMatch()?'pro':'standard',...(onlineSession?{aiDecisions:[]}:isProMatch()?{aiPolicyVersion:proVersion,aiDecisions:clone(proReceipts)}:{aiDecisions:standardReceiptSession===port.getSessionId()?clone(standardReceipts):[]}),mode:s.mode,status:s.status,winner:s.winner,events:s.history.map((e,i)=>({turnNumber:e.turnNumber,player:e.player,type:e.type,summary:eventText(e,i,context)}))};
    return {text:JSON.stringify(log,null,2),filename:'pokeca-'+kind+'-log-'+stamp+'-'+matchId+'.json',practice};
  }
  function downloadMatchLog(saved=null){
    try{
      const {text,filename,practice}=saved?.filename?saved:matchLogFile();
      const blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      toast((practice?'操作練習':'対戦')+'ログのダウンロードを開始しました');
    }catch(error){toast('ログを書き出せません：'+error.message);}
  }
  async function copyMatchLog(){
    try{
      const {text}=matchLogFile();
      if(!navigator.clipboard?.writeText)throw Error('コピー非対応');
      await navigator.clipboard.writeText(text);
      toast('ログをコピーしました。ChatGPTの入力欄に貼り付けてください');
    }catch(error){toast('コピーできません。ダウンロードしたJSONをChatGPTに添付してください');}
  }
  async function shareMatchLog(){
    try{
      const {text,filename}=matchLogFile(),file=new File([text],filename,{type:'application/json'});
      if(!navigator.share||!navigator.canShare?.({files:[file]})){
        toast('ファイル共有非対応です。JSONをダウンロードしてChatGPTに添付してください');return;
      }
      await navigator.share({files:[file],title:'ポケカ対戦ログ'});
    }catch(error){if(error?.name!=='AbortError')toast('共有できません。JSONをダウンロードしてChatGPTに添付してください');}
  }
  function history(){
    const s=view(),events=s.history.slice().reverse(),groups=[],context=receiptContext(s),indices=new Map(s.history.map((e,i)=>[e,i]));
    const describe=e=>eventText(e,indices.get(e),context);
    for(const e of events){
      const turn=e.turnNumber ?? 0,player=e.player==='ai'?'相手':'自分',key=turn+':'+player;
      let group=groups.find(g=>g.key===key);
      if(!group){group={key,turn,player,events:[]};groups.push(group);}
      group.events.push(e);
    }
    const relevant=e=>!['draw','end_turn','practice_started'].includes(e.type);
    const highlights=events.filter(relevant).slice(0,7);
    const logClass=e=>e.player==='ai'?'log-opponent':'log-self';
    const overview=highlights.length?highlights.map(e=>'<div class="log-highlight '+logClass(e)+'"><span class="log-player">'+(e.player==='ai'?'相手':'自分')+'</span><span class="log-description">'+esc(describe(e))+'</span></div>').join(''):'<p>まだ主な行動はありません。</p>';
    const rows=groups.map((g,i)=>'<details class="log-turn '+(g.player==='相手'?'log-turn-opponent':'log-turn-self')+'" '+(i<2?'open':'')+'><summary><strong>ターン '+esc(g.turn)+' · '+g.player+'</strong><span>'+g.events.length+'件</span></summary><ol class="log-events">'+g.events.map(e=>'<li class="'+(relevant(e)?'log-important':'log-minor')+' '+logClass(e)+'"><span class="log-event-label">'+(e.player==='ai'?'相手':'自分')+'</span><span>'+esc(describe(e))+'</span></li>').join('')+'</ol></details>').join('');
    openSheet('対戦履歴',`${validationUI?winLinePanel():''}<button type="button" class="primary" id="export-log" style="width:100%">↓ ログをダウンロード（JSON）</button><div class="menu-list"><button type="button" id="copy-match-log">ログをコピー（ChatGPTに貼り付け）</button><button type="button" id="share-match-log">ログファイルを共有</button></div><p>ChatGPTには保存したJSONを添付、またはコピーしたログを貼り付けてください。</p><div class="log-overview"><strong>直近の主な行動</strong>${overview}</div><div class="log-heading">ターンごとの履歴 <small>タップで開閉</small></div><div class="log-turns">${rows}</div>${validationUI?'<details class="log-export"><summary>研究用（開発者向け）</summary><div class="menu-list">':''}${validationUI?'<button id="research-open">操作前後・研究履歴を確認</button><button id="export-research">研究ログJSONを書き出す（非公開情報を含む）</button>':''}${validationUI?'</div></details>':''}`);
    if(validationUI){$('research-open').onclick=researchHistory;$('export-research').onclick=()=>downloadJSON(port.getResearchLog(),'pokeca-research-'+port.getResearchLog().matchId+'.json');}
    $('export-log').onclick=downloadMatchLog;
    $('copy-match-log').onclick=copyMatchLog;
    $('share-match-log').onclick=shareMatchLog;
  }
  function researchHistory(){const log=port.getResearchLog();openSheet('操作前後・研究履歴',`<p>対戦ID：${esc(log.matchId)}。評価値は未設定です。</p><div id="research-steps" class="menu-list"></div>`);for(const step of log.steps){$('research-steps').append(button(`TURN ${step.turnNumber} · ${step.playerId} · ${step.action.type} · ${step.legality}`,()=>researchStep(step.sequence)));}}
  function researchStep(sequence){const step=port.getResearchStep(sequence);if(!step)return;
    const summary=state=>state.players.map(p=>({player:p.id,active:p.active?{name:p.active.name,id:idOf(p.active),damage:p.active.damage}:null,bench:p.bench.map(c=>({name:c.name,id:idOf(c),damage:c.damage})),handCount:p.hand.length,deckCount:p.deck.length,prizes:p.prizes}));
    openSheet('この1手の変化（閲覧専用）',`<p>${esc(step.action.type)} · ${esc(step.legality)} / 評価：未設定</p><h3>操作前</h3><pre>${esc(JSON.stringify(summary(step.beforeState),null,2))}</pre><h3>操作後</h3><pre>${esc(JSON.stringify(summary(step.afterState),null,2))}</pre><p>変化した箇所：${esc(step.changes.map(c=>c.path.join('.')).join(' / ') || 'なし')}</p><p>予定Effect Command：${esc((step.plannedEffectCommands || []).map(c=>c.command).join(' → ') || 'なし')}</p><p>確定Effect Command：${esc(step.effectCommands.map(c=>c.command).join(' → ') || 'なし')}</p><p>判定段階：${esc(step.result.stage)} / ${esc(step.result.errors.join(' / ') || '成功')}</p>`);
  }
  async function savesMenu(){openSheet('中断・再開／保存データ','<p>再開用JSONはGame Stateと研究履歴を含みます。対戦ログの書き出しとは別形式です。山札・相手手札など非公開情報も含むため、保管先に注意してください。</p><div class="menu-list" id="save-actions"></div><label>再開用JSONを読み込む<input type="file" id="resume-file" accept="application/json,.json"></label><div class="menu-list" id="saved-matches"></div>');
    $('save-actions').append(button('端末への保存を再試行',async()=>{try{await saveSession(true);toast('端末への保存を確認しました');}catch(error){toast('保存できません：'+error.message+'。再開用JSONを書き出してください');}}));
    $('save-actions').append(button('再開用JSONを書き出す',()=>{try{const saved=proResumeSnapshot();downloadJSON(saved,'pokeca-resume-'+saved.matchId+'.json');toast('再開用JSONの書き出しを開始しました。端末のダウンロードを確認してください');}catch(error){toast('JSONを書き出せません：'+error.message);}}));
    const list=store?await store.list():[];
    for(const item of list){$('saved-matches').append(button(item.valid?`再開：TURN ${item.turnNumber} · ${item.status} · ${item.matchId}`:`破損・未対応の保存（保持中）：${item.matchId}`,async()=>{if(!await confirmAction('選んだ対戦の保存状態へ切り替えますか？'))return;try{const result=await restoreStoredGame(await store.read(item.matchId));if(!result.ok)throw Error(result.errors.join(' / '));selected=null;closeSheet();toast('保存した対戦を再開しました');if(view().turnPlayer==='ai'&&aiAutoMode)void runOpponentPracticeTurn();}catch(error){toast('再開できません：'+error.message);}},{disabled:!item.valid}));}
    $('resume-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>25*1024*1024)throw Error('ファイルが大きすぎます');const saved=JSON.parse(await file.text());if(!await confirmAction('再開用JSONの状態へ切り替えますか？'))return;const result=restoreLiveGame(saved);if(!result.ok)throw Error(result.errors.join(' / '));selected=null;closeSheet();toast('再開用JSONを復元しました');}catch(error){toast('復元できません：'+error.message);}};
  }
  function saveSafely(){void saveSession().catch(error=>{toast('保存失敗：'+error.message+'。再開用JSONを書き出してください');});}
  async function protectBeforeNewMatch(){try{await saveSession(true);return true;}catch(error){toast('前の対戦を保存できないため切替を中止しました。再開用JSONを書き出してください：'+error.message);return false;}}
  let prizeDialogOpen=false;
  sheet.addEventListener('close',()=>{if(!sheet.open)window.PokecaRtcQr?.dispose();prizeDialogOpen=false;if($('app').classList.contains('preparing-match')){$('app').classList.remove('preparing-match');location.hash='';return;}if(view().referenceEffectValidation&&(view().pendingReferenceChoice?.playerId==='you'||view().pendingPrizeSelection?.playerId==='you'))queueMicrotask(()=>{if(!sheet.open)render();});});
  function showPrizeChoice(){
    const state=view(),pending=state.pendingPrizeSelection;
    if(!pending||pending.playerId!=='you'||prizeDialogOpen)return;
    prizeDialogOpen=true;
    const p=state.players.find(x=>x.id==='you');
    const slots=p.prizeSlots||Array.from({length:p.prizeCount},(_,i)=>i);
    const chosen=new Set();
    openSheet('サイドを選ぶ',`<p>好きな位置から ${pending.count} 枚選んでください。中身は選択するまで見えません。</p><div id="prize-picks" class="discard-grid"></div><p id="prize-count"></p><div id="prize-submit"></div>`);
    const list=$('prize-picks'),counter=$('prize-count'),submit=$('prize-submit');
    const paint=()=>{
      list.innerHTML='';
      slots.forEach((id,i)=>{
        const b=document.createElement('button');b.className='discard-card';b.style.cssText='min-height:90px;cursor:pointer;'+(chosen.has(i)?'outline:3px solid #2b7653;':'');
        b.innerHTML=id?'<img class="prize-pick-back" src="ui/card-back.svg" alt=""><span>サイド '+(i+1)+(chosen.has(i)?' ✓':'')+'</span>':'取得済み';b.disabled=!id;b.setAttribute('aria-label',id?'サイド '+(i+1):'取得済み');
        b.onclick=()=>{if(chosen.has(i))chosen.delete(i);else if(chosen.size<pending.count)chosen.add(i);paint();};
        list.appendChild(b);
      });
      counter.textContent=chosen.size+' / '+pending.count+'枚 選択中';
      submit.innerHTML='';
      const confirm=button('選んだサイドを手札に加える',()=>{
        const result=dispatch('you',{type:'take_prizes',slots:[...chosen]});
        if(result.ok){prizeDialogOpen=false;closeSheet();render();}
        else{const error=(result.errors||['サイドを取得できません']).join(' / ');counter.textContent='取得できません：'+error;}
      },{disabled:chosen.size!==pending.count});
      confirm.className='primary';confirm.style.cssText='width:100%;min-height:48px;font-weight:700;';submit.append(confirm);
    };
    paint();
  }
  // Only callers with an already-authorized card list may open this gallery.
  function showCardGallery(title,cards,description='',attributes=card=>'data-gallery-card-id="'+esc(idOf(card))+'"'){
    openSheet(title,`<div id="deck-selection-panel" class="card-gallery-panel"><div class="deck-selection-summary"><strong>${cards.length}枚</strong><small>${esc(description||'長押しで拡大')}</small></div><div id="card-gallery-grid" class="compact-card-grid">${cards.map(card=>`<div class="deck-selection-tile gallery-tile discard-card" ${attributes(card)} aria-label="${esc(battleCardName(card))}"><div class="deck-selection-art">${cardArt(card)}</div><span class="deck-selection-name">${esc(battleCardName(card))}</span></div>`).join('')||'<p class="gallery-empty">カードはありません</p>'}</div></div>`);
  }
  function zoneMenu(owner,zone){if(fixedImageBoard){showFixedImageZone(owner,zone);return;}const p=view().players.find(p=>p.id===owner);
    if(zone==='discard'){showCardGallery((owner==='you'?'自分':'相手')+'のトラッシュ',p.discard);refreshImageSheet=()=>zoneMenu(owner,zone);return;}
    if(zone==='prize'){if(owner==='you'&&view().pendingPrizeSelection){prizeDialogOpen=false;showPrizeChoice();return;}openSheet('サイド',`<p>残り ${p.prizeCount}枚。サイド内容は非公開です。取得はエンジンのきぜつ処理に従います。</p>`);return;}
    openSheet((owner==='you'?'自分':'相手')+'の山札',`<p>${p.deckCount}枚 · 通常時の内容は非公開です。ワザの検索時に専用画面を開きます。</p><div id="deck-actions" class="menu-list"></div>`);
    if(owner==='you'&&view().mode==='practice')$('deck-actions').append(button('練習操作：山札一覧（公開）',()=>practiceDeckList(owner)));
    if(owner==='you'&&view().mode==='practice')$('deck-actions').append(button('練習操作：シャッフル',()=>{dispatch('you',{type:'shuffle'});closeSheet();},{disabled:!port.canDispatch('you',{type:'shuffle'})}));
  }
  function practiceDeckList(owner){
    if(owner!=='you'||view().mode!=='practice')return;
    const cards=port.getSnapshot().players.find(p=>p.id===owner).deck;
    showCardGallery('操作練習・自分の山札一覧',cards,'操作練習でのみ公開・長押しで拡大');
    refreshImageSheet=()=>practiceDeckList(owner);
  }
  // A touch-end may open an overlay before Chrome emits its compatibility click.
  // Suppress only that follow-up click; a genuine new pointer-down clears the guard.
  document.addEventListener('pointerdown',()=>{suppressClick=0;confirmTouchGuardUntil=0;},true);
  document.addEventListener('click',e=>{if(e.isTrusted&&e.detail>0&&Date.now()<suppressClick){e.preventDefault();e.stopImmediatePropagation();}},true);
  $('sheet-close').onclick=()=>closeSheet();
  $('history-open').onclick=history;
  $('match-log-download').onclick=downloadMatchLog;
  $('deck-home-log-download').onclick=()=>downloadMatchLog(emptyBoard||!view().history.length?lastFinishedLog:null);
  function quickAction(kind){
    const state=view(),me=state.players.find(p=>p.id==='you');
    if(state.status!=='active'||state.turnPlayer!=='you'){toast('今は自分の操作ができません','error');return;}
    const mons=kind==='attack'?[me.active].filter(Boolean):[me.active,...me.bench].filter(Boolean);
    const actions=kind==='ability'?abilityChoices(me):mons.flatMap(mon=>port.getPokemonActions('you',idOf(mon)).filter(o=>o.kind===kind).map(o=>({mon,option:o})));
    openSheet(kind==='attack'?'ワザを選ぶ':'特性を選ぶ','<div id="quick-actions" class="menu-list"></div>');
    const list=$('quick-actions');
    if(!actions.length){list.textContent=kind==='attack'?'使えるワザが登録されていません':'手動で使う特性はありません';return;}
    for(const {mon,position,option} of actions){
      const label=(position?'['+position+'] ':'')+(mon.name||'ポケモン')+' · '+option.label+(option.used?'（使用済み）':'');
      const actionButton=button(label,()=>resolveOption(option),{disabled:!option.enabled});
      actionButton.dataset.actionKind=kind;list.append(actionButton);
    }
  }
  $('attack-button').onclick=()=>quickAction('attack');
  $('ability-button').onclick=()=>quickAction('ability');
  $('draw-button').onclick=()=>dispatch('you',{type:'draw',count:1});
  // Opt-in AI practice: legal actions are selected from the existing AI Port,
  // never applied directly to Game State. Manual opponent control remains available.
  let aiAutoMode=true;
  // Online async battle (file-exchange lockstep). onlineSession holds the
  // canonical package plus this device's seat ('host'|'guest'); the live
  // board always shows the local seat as 'you' (guest plays mirrored state).
  let onlineSession=null;
  const aiPauseKey=()=>'pokeca-ai-paused:'+port.getSessionId();
  function restoreAIAutoMode(){
    if(view().fixedDeckPractice)return false;
    try{return localStorage.getItem(aiPauseKey())!=='off';}
    catch{return true;}
  }
  let aiPracticeRunning=false;
  // Session-only performance evidence: never written to the saved match.
  function showAiPerformance(message){
    // The header and turnbar have fixed heights: never insert a multiline report there.
    let button=$('ai-performance');
    if(!button){
      button=document.createElement('button');
      button.id='ai-performance';
      button.type='button';
      button.textContent='AI計測';
      button.setAttribute('aria-label','直近のAI計測結果を表示してコピー');
      button.style.cssText='font-size:10px;min-height:23px;padding:1px 6px;white-space:nowrap;flex-shrink:0';
      button.addEventListener('click',async()=>{
        const report=button.dataset.report||'計測結果はまだありません';
        try{
          if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');
          await navigator.clipboard.writeText(report);
          toast('AI計測結果をコピーしました');
        }catch(_){
          window.prompt('AI計測結果を長押しでコピーしてください',report);
        }
      });
      $('turn-label').insertAdjacentElement('afterend',button);
    }
    button.dataset.report=message;
    button.title=message;
  }

  // Replay only an accepted AI dispatch, without revealing searches, hand or prize contents.
  // The canonical state and persistence commit immediately; only the board paint is delayed.
  const opponentActionLabels={play_item:'グッズを使用',play_supporter:'サポートを使用',play_stadium:'スタジアムを出す',attach_tool:'ポケモンのどうぐをつける',attach_energy:'エネルギーをつける',bench_basic:'ベンチに出す',play_active_basic:'バトル場に出す',evolve:'進化する',use_ability:'特性を使う',attack:'ワザを使う',attack_turn:'ワザを使う',retreat:'にげる',end_turn:'相手の番が終了',take_prizes:'サイドを取る',resolve_reference_choice:'効果を解決する',draw:'山札を引く',shuffle:'山札をシャッフル'};
  const publicHandActions=new Set(['play_item','play_supporter','play_stadium','attach_tool','attach_energy','bench_basic','play_active_basic','evolve']);
  function opponentActionTitle(action,state=game){
    const p=state.players.find(p=>p.id==='ai');
    const field=[p.active,...p.bench].filter(Boolean);
    const sourceId=action.sourceInstanceId??action.pokemonId??action.targetInstanceId;
    const source=field.find(c=>idOf(c)===sourceId);
    const label=opponentActionLabels[action.type]||'カードの効果を処理';
    if(publicHandActions.has(action.type)){
      const id=action.cardId??action.cardInstanceId??action.energyId??action.sourceInstanceId;
      const card=p.hand.find(c=>idOf(c)===id)??(Number.isInteger(action.cardIndex)?p.hand[action.cardIndex]:null);
      return {name:card?.name||label,label,card};
    }
    if(action.type==='attack'||action.type==='attack_turn'){
      const mon=source||p.active;
      return {name:mon?.name||label,label:label+(mon?.attacks?.[action.attackIndex??0]?.name?'：'+mon.attacks[action.attackIndex??0].name:''),card:mon};
    }
    if(action.type==='use_ability'&&source){
      const ability=source.abilities?.find(a=>(a.effectId??a.id)===action.abilityId);
      return {name:source.name,label:label+(ability?.name?'：'+ability.name:''),card:source};
    }
    if(action.type==='retreat'&&p.active)return {name:p.active.name,label,card:p.active};
    return {name:label,label,card:null};
  }
  function publicBoardDelta(before,after,raw=game){
    const changes=[],targets=new Set(),cards=new Map(),groups=new Map(),context=receiptContext(after,before,raw);
    const events=raw.history.slice(before.history.length);
    const receipts=events.map((event,i)=>publicEffectReceipt(event,context.visible,context.resolveRevealed,i?events[i-1]:null,context.fieldIdentity));
    const kinds=new Set(receipts.filter(r=>r.text).map(r=>r.kind));
    for(const receipt of receipts){
      if(!receipt.text||receipt.kind==='SEARCH_DECK'&&kinds.has('ADD_TO_HAND')||['SHUFFLE_DECK','shuffle','REVEAL'].includes(receipt.kind)&&receipt.text.endsWith('非公開）'))continue;
      if(receipt.kind==='REVEAL'&&receipt.cards.length&&receipts.some(r=>r.kind==='ADD_TO_HAND'&&receipt.cards.every(c=>r.cards.some(x=>idOf(x)===idOf(c)))))continue;
      if(!['SHUFFLE_DECK','shuffle'].includes(receipt.kind))changes.push(receipt.text);
      const groupLabel={DISCARD:'トラッシュしたカード',discard:'トラッシュしたカード',ADD_TO_HAND:'手札に加えたカード',RETURN_TO_HAND:'手札に戻したカード',REVEAL:'公開したカード',ATTACH_ENERGY:'つけたエネルギー',attach_energy:'つけたエネルギー',MOVE_ENERGY:'移動したエネルギー'}[receipt.kind];
      for(const card of receipt.cards){
        cards.set(idOf(card),card);
        if(groupLabel){if(!groups.has(groupLabel))groups.set(groupLabel,new Map());groups.get(groupLabel).set(idOf(card),card);}
      }
    }
    for(const p of after.players){
      const old=before.players.find(x=>x.id===p.id);
      if(!old)continue;
      const owner=p.id==='you'?'自分':'相手';
      if(old.prizeCount>p.prizeCount&&!kinds.has('take_prizes')&&!kinds.has('TAKE_PRIZES'))changes.push(owner+'がサイドを'+(old.prizeCount-p.prizeCount)+'枚取った');
      if(old.handCount!==p.handCount&&!['ADD_TO_HAND','RETURN_TO_HAND','DRAW','draw','RETURN_TO_DECK','return_to_deck','DISCARD','discard'].some(k=>kinds.has(k)))changes.push(owner+'の手札 '+old.handCount+'→'+p.handCount+'枚');
      const oldField=[old.active,...old.bench].filter(Boolean);
      const newField=[p.active,...p.bench].filter(Boolean);
      if(idOf(old.active)!==idOf(p.active)&&p.active){changes.push(owner+'のバトル場：'+p.active.name);targets.add(idOf(p.active));}
      for(const card of newField){
        const prior=oldField.find(c=>idOf(c)===idOf(card)),position=card===p.active?'バトル場':'ベンチ';
        if(!prior){changes.push(owner+'の'+position+'に'+card.name+'を出した');cards.set(idOf(card),card);targets.add(idOf(card));continue;}
        if(prior.name!==card.name){changes.push(prior.name+' → '+card.name);targets.add(idOf(card));}
        if(Number(prior.damage||0)!==Number(card.damage||0)){if(!['DAMAGE','HEAL','PLACE_DAMAGE_COUNTERS','MOVE_DAMAGE_COUNTERS'].some(k=>kinds.has(k)))changes.push(card.name+' ダメカン '+Number(prior.damage||0)/10+'→'+Number(card.damage||0)/10+'個');targets.add(idOf(card));}
        const energy=c=>(c.energyCards||c.energies||[]).length;
        if(energy(prior)!==energy(card)){if(!['ATTACH_ENERGY','MOVE_ENERGY','attach_energy'].some(k=>kinds.has(k)))for(const attached of card.energyCards||[])if(!(prior.energyCards||[]).some(e=>idOf(e)===idOf(attached))){changes.push(attached.name+' → '+card.name);cards.set(idOf(attached),attached);}targets.add(idOf(card));}
        if(JSON.stringify(prior)!==JSON.stringify(card))targets.add(idOf(card));
      }
      for(const prior of oldField)if(!newField.some(c=>idOf(c)===idOf(prior))&&!kinds.has('knockout'))changes.push(owner+'の場から '+prior.name+' が離れた');
    }
    if(idOf(before.stadium)!==idOf(after.stadium))changes.push(after.stadium?'スタジアム：'+after.stadium.name:'スタジアムなし');
    if(before.turnPlayer!==after.turnPlayer)changes.push(after.turnPlayer==='you'?'自分の番へ':'相手の番へ');
    if(after.status==='finished')changes.push('対戦終了');
    return {text:changes.length?[...new Set(changes)].join('\n'):'効果処理完了',targets,cards:[...cards.values()],groups:[...groups].map(([label,entries])=>({label,cards:[...entries.values()]}))};
  }
  function opponentReplayNode(){
    let node=$('opponent-action-replay');
    if(!node){
      node=document.createElement('div');node.id='opponent-action-replay';node.hidden=true;
      node.setAttribute('role','status');node.setAttribute('aria-live','polite');
      document.body.append(node);
    }
    return node;
  }
  // Capture the chosen pace for this action so its phases and final fade stay synchronized.
  const replayDelay=(replay,phase)=>new Promise(resolve=>{
    const finish=()=>{if(replay.cancelDelay===cancel)replay.cancelDelay=null;resolve();};
    const timer=setTimeout(finish,OPPONENT_REPLAY_SPEEDS[replay.speed][phase]);
    const cancel=()=>{clearTimeout(timer);finish();};
    replay.cancelDelay=cancel;
  });
  function showOpponentReplayStage(replay,phase,lines){
    if(opponentReplay!==replay||port.getSessionId()!==replay.session)return false;
    delete opponentReplayNode().dataset.online;
    return paintOpponentReplayStage(replay,phase,lines);
  }
  function paintOpponentReplayStage(replay,phase,lines){
    const node=opponentReplayNode();node.hidden=false;node.dataset.speed=replay.speed;node.dataset.phase=phase;
    // Card source is captured before dispatch, but rendered only after a successful public action.
    // Keep the same image element through all phases; never render private search or prize choices.
    if(phase==='name'){
      node.replaceChildren();node.classList.toggle('has-replay-card',!!replay.card);
      if(replay.card){
        const art=document.createElement('div');art.className='opponent-replay-art';
        art.dataset.replayCardId=idOf(replay.card)||'';art.dataset.replayCardName=replay.card.name;
        art.innerHTML=cardArt(replay.card);node.append(art);
      }
      const copy=document.createElement('div');copy.className='opponent-replay-copy';node.append(copy);
    }
    const copy=node.querySelector('.opponent-replay-copy');
    if(!copy)return false;
    // Append each line once so the previous words and art remain stable.
    if(phase==='name'){
      const eyebrow=document.createElement('small');eyebrow.textContent='相手の行動';
      const name=document.createElement('strong');name.textContent=lines[0].replace(/^相手：/,'');
      copy.append(eyebrow,name);
    }
    if(phase==='action'&&copy.querySelector('strong')?.textContent!==replay.label){
      const action=document.createElement('span');action.className='opponent-replay-action';action.textContent=replay.label;
      copy.append(action);
    }
    if(phase==='result'&&lines[2]){
      const result=document.createElement('span');result.className='opponent-replay-result';result.textContent=lines[2];copy.append(result);
      const groups=replay.resultGroups||[];
      for(const group of groups){
        const section=document.createElement('div');section.className='opponent-replay-public-group';section.dataset.resultLabel=group.label;
        const label=document.createElement('div');label.className='opponent-replay-group-label';label.textContent=group.label+'（'+group.cards.length+'枚）';section.append(label);
        const strip=document.createElement('div');strip.className='opponent-replay-public-cards';
        for(const card of group.cards.slice(0,5)){
          const item=document.createElement('div');item.className='opponent-replay-card-item';
          const art=document.createElement('div');art.className='opponent-replay-public-card';art.setAttribute('aria-label',card.name);art.innerHTML=cardArt(card);
          const name=document.createElement('div');name.className='opponent-replay-card-name';name.textContent=card.name;item.append(art,name);strip.append(item);
        }
        if(group.cards.length>5){const extra=document.createElement('div');extra.textContent='ほか'+(group.cards.length-5)+'枚';strip.append(extra);}
        section.append(strip);copy.append(section);
      }
    }
    return true;
  }
  function clearOpponentReplay(replay){
    if(opponentReplay!==replay)return;
    opponentReplay=null;replay.cancelDelay?.();
    const node=$('opponent-action-replay');if(node){node.hidden=true;node.replaceChildren();node.classList.remove('has-replay-card');delete node.dataset.phase;delete node.dataset.speed;}
    document.querySelectorAll('.opponent-action-changed').forEach(el=>el.classList.remove('opponent-action-changed'));
    clearPlayedCard('ai');
    render();
  }
  function dispatchOpponentWithReplay(playerId,action,options,session){
    if(port.getSessionId()!==session||game.status!=='active')return {ok:false,errors:['対戦が終了または切り替わりました']};
    if(location.hash!=='#battle'||opponentReplaySpeed==='fastest'||!animationsEnabled||matchMedia('(prefers-reduced-motion: reduce)').matches)return dispatchWithPlayedCard(playerId,action,options);
    const before=view(),title=opponentActionTitle(action),replay={session,holdBoard:true,done:null,card:title.card||null,label:title.label,speed:opponentReplaySpeed};
    opponentReplay=replay;
    let result;
    try{result=dispatchWithPlayedCard(playerId,action,options);}catch(error){clearOpponentReplay(replay);throw error;}
    if(!result.ok){clearOpponentReplay(replay);return result;}
    const after=view();
    replay.done=(async()=>{
      try{
        if(!showOpponentReplayStage(replay,'name',['相手：'+title.name]))return;
        await replayDelay(replay,'name');
        if(!showOpponentReplayStage(replay,'action',['相手：'+title.name,title.label]))return;
        await replayDelay(replay,'action');
        if(opponentReplay!==replay||port.getSessionId()!==session)return;
        if(isAttackAction(action))await attackPresentation(before,after);
        if(opponentReplay!==replay||port.getSessionId()!==session)return;
        replay.holdBoard=false;render();
        const delta=publicBoardDelta(before,after),sourceId=idOf(replay.card);
        replay.resultGroups=delta.groups.map(g=>({...g,cards:g.cards.filter(c=>idOf(c)!==sourceId)})).filter(g=>g.cards.length);
        const groupedIds=new Set(replay.resultGroups.flatMap(g=>g.cards.map(idOf)));
        const other=delta.cards.filter(c=>idOf(c)!==sourceId&&!groupedIds.has(idOf(c)));
        if(other.length)replay.resultGroups.push({label:'効果の対象',cards:other});
        for(const id of delta.targets)if(id!=null)document.querySelector('[data-card-id="'+CSS.escape(id)+'"]')?.classList.add('opponent-action-changed');
        if(!showOpponentReplayStage(replay,'result',['相手：'+title.name,title.label,delta.text]))return;
        try{animateEvents(before,after,isAttackAction(action));}catch(_){metrics.animationErrors++;}
        await replayDelay(replay,'result');
      }catch(_){metrics.animationErrors++;}
      finally{clearOpponentReplay(replay);}
    })();
    return result;
  }
  // Lock board/menu input during the brief visual gap between accepted state and paint.
  for(const type of ['pointerdown','pointerup','click','keydown','contextmenu'])document.addEventListener(type,event=>{
    if(render.coinHold){event.preventDefault();event.stopImmediatePropagation();return;}
    if(opponentReplay&&event.target instanceof Element&&event.target.closest('#app,#sheet,#confirm-dialog')&&!event.target.closest('#battle-home,#opponent-speed-quick,#concede-match')&&!(concessionInProgress&&event.target.closest('#confirm-dialog'))){event.preventDefault();event.stopImmediatePropagation();}
  },true);

  let aiPrizeAutoAttempted=false;
  async function runOpponentPracticeTurn(){
    if(emptyBoard)return;
    if(onlineSession)return;
    if(referenceStopped()||game.status!=='active')return;
    if(aiPracticeRunning||trainingBusy)return;
    if(view().turnPlayer!=='ai'&&view().pendingPrizeSelection?.playerId!=='ai'&&view().pendingReferenceChoice?.playerId!=='ai'){toast('相手の番になってから実行してください','error');return;}
    aiPracticeRunning=true;
    const aiStartedAt=performance.now(),session=port.getSessionId();
    render();
    // Let Android paint the busy state before the synchronous AI action loop.
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    try{
      const result=await Pokeca.runAITurn({...port,dispatch:(playerId,action,options)=>{
        proDispatch=isProMatch()||!!learningClient;
        try{
          const result=dispatchOpponentWithReplay(playerId,action,options,session);
          try{learningClient?.confirmed(session,action,result,port.getView('ai'));}catch(_){}
          return result;
        }finally{
          if(proDispatch){proDispatch=false;saveSafely();}
        }
      }},'ai',{
        ...(isProMatch()?{maxActions:200}:{}),
        policy:async({legalActions,observation,menuMs})=>{
          await (opponentReplay?.done||render.coinWait);
          if(port.getSessionId()!==session||game.status!=='active')throw Error('対戦が終了または切り替わりました');
          const withoutDraw=legalActions.filter(action=>action.type!=='draw');
          const originalCandidates=isProMatch()&&!withoutDraw.length?legalActions:withoutDraw;
          const gateStarted=performance.now();
          // The deterministic gate is shared by both live AI modes; a
          // time-limited scan makes only proven losses unavailable.
          const safety=Pokeca.publicTerminalSafety(observation,'ai',originalCandidates,{expired:()=>performance.now()-gateStarted>=120});
          const candidates=safety.actions;
          menuMs+=performance.now()-gateStarted;
          if(safety.win&&!isProMatch())return standardChoice({legalActions:[safety.win],observation},session);
          const input={legalActions:candidates,observation};
          if(isProMatch())return chooseProAction(observation,candidates,session,menuMs);
          if(!showAITraining)return standardChoice(input,session);
          if(aiTraining.trialMatch(port.getSessionId())&&typeof Pokeca.choosePreparationCandidate==='function')return Pokeca.choosePreparationCandidate(input);
          const profile=aiTraining.matchProfile(port.getSessionId());
          if(!profile.evolution&&!profile.bench&&!profile.energy)return standardChoice(input,session);
          return aiTraining.choose(input,profile);
        }
      });
      await (opponentReplay?.done||render.coinWait);
      if(port.getSessionId()!==session||game.history.at(-1)?.type==='concede')return;
      const elapsedSeconds=((performance.now()-aiStartedAt)/1000).toFixed(1);
      const perf=result.phaseTotals;
      showAiPerformance('AI直近：'+elapsedSeconds+'秒 / '+result.actions+'手 / 最長'+result.slowestActionMs+'ms（'+(result.slowestActionType||'不明')+'）'+(perf?' / 探索'+Math.round(perf.searchMs)+'ms・選択'+Math.round(perf.decisionMs)+'ms・実行'+Math.round(perf.dispatchMs)+'ms・候補最大'+perf.maxCandidates+(perf.truncated?'（候補上限）':''):'')+(result.ok?'':' / 停止'));
      // Successful turns already have board/replay feedback. Keep diagnostics opt-in.
      if(!result.ok) {if(result.stage==='unconnected_effect')referenceStop(result.errors,result.blockedEffects||[]);const reason=(result.errors||[result.stage]).join(' / ');toast('AI停止（'+elapsedSeconds+'秒）：'+reason+'。右下の「AIの番を再開」で再試行できます','error');}
    }catch(error){
      if(port.getSessionId()!==session||game.history.at(-1)?.type==='concede')return;
      showAiPerformance('AI停止：'+((performance.now()-aiStartedAt)/1000).toFixed(1)+'秒 / '+String(error?.message||error));
      toast('AI停止：'+error.message,'error');
    }
    finally{stopProWorker();await (opponentReplay?.done||render.coinWait);aiPracticeRunning=false;if(view().pendingPrizeSelection?.playerId!=='ai')aiPrizeAutoAttempted=false;render();}
  }
  // Session control uses the existing audited resume API, not a card effect or direct mutation of live game.
  function finishByConcession(port){
    const envelope=port.getResumeSnapshot(),before=envelope.game,copy=x=>JSON.parse(JSON.stringify(x));
    if(before.status!=='active'||!before.players.some(p=>p.id==='you'))return {ok:false,errors:['対戦はすでに終了しています']};
    const after=copy(before);after.status='finished';after.winner=after.players.find(p=>p.id!=='you').id;
    delete after.referenceRepeatAttack;
    const event={turnNumber:after.turnNumber,player:'you',type:'concede',details:{winner:after.winner}};
    after.history.push(event);
    // Match the existing research log diff contract, including key order and removed keys.
    const diff=(a,b,path=[])=>{
      if(JSON.stringify(a)===JSON.stringify(b))return [];
      if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b))return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>diff(a[k],b[k],[...path,k]));
      return [{path,operation:a===undefined?'add':b===undefined?'remove':'replace',...(a===undefined?{}:{before:copy(a)}),...(b===undefined?{}:{after:copy(b)})}];
    };
    envelope.research.steps.push({sequence:envelope.research.steps.length+1,timestamp:new Date().toISOString(),turnNumber:before.turnNumber,playerId:'you',action:{type:'concede'},usedCard:null,targets:[],beforeState:copy(before),afterState:copy(after),changes:diff(before,after),events:[copy(event)],plannedEffectCommands:[],effectCommands:[],result:{ok:true,stage:'committed',errors:[]},legality:'LEGAL',evaluation:null,origin:'HUMAN'});
    envelope.game=after;
    // The port validates identity, game state, research continuity and recalculation before replacing live state.
    return port.restoreSession(envelope);
  }
  $('concede-match').onclick=async()=>{
    if(emptyBoard||concessionInProgress||fixedImageBoard||game.status!=='active')return;
    if(onlineSession){await onlineConcede();return;}
    concessionInProgress=true;const session=port.getSessionId();
    try{
      if(!await confirmAction('投了してこの対戦を終了しますか？'))return;
      if(port.getSessionId()!==session||game.status!=='active')return;
      const result=finishByConcession(port);
      if(!result.ok)throw Error(result.errors.join(' / '));
      if(opponentReplay)clearOpponentReplay(opponentReplay);
      for(const owner of playedCards.keys())clearPlayedCard(owner);
      selected=null;clearGesture();closeSheet();
      if($('app').classList.contains('hand-expanded'))handExpand.click();
      await saveSession(true);
      toast('投了しました');
    }catch(error){toast('投了・保存処理：'+error.message);}
    finally{concessionInProgress=false;render();}
  };
  $('end-turn').onclick=async()=>{if(emptyBoard)return;const s=view();if(s.status==='finished')return;if(onlineSession){if(s.turnPlayer!=='you'){toast(onlineSession.mode==='realtime'?'相手の番です。相手の手を待ってください':'相手の番です。対戦の続きの文字列が届くのを待ってください','guide');return;}if(await confirmAction('自分の番を終了しますか？'))dispatch('you',{type:'end_turn'});return;}if(s.turnPlayer==='ai'&&aiAutoMode){if(!aiPracticeRunning)void runOpponentPracticeTurn();return;}if(s.turnPlayer==='ai'&&aiPracticeRunning)return;if(await confirmAction((s.turnPlayer==='you'?'自分':'相手')+'の番を終了しますか？')){
    const result=dispatch(s.turnPlayer,{type:'end_turn'});
    if(result.ok&&aiAutoMode&&s.turnPlayer==='you'&&view().turnPlayer==='ai'&&view().status==='active')void runOpponentPracticeTurn();
  }};
  function stadiumDetailHTML(s){
    const record=s.stadium&&Pokeca.getReferenceEffectRecord(s.stadium);
    return s.stadium?'<section id="stadium-current-detail"><strong>'+esc(s.stadium.name+(s.referenceStadiumPair?'（左＋右）':''))+'</strong><div class="detail-art stadium-detail-art">'+stadiumDisplayArt(s)+'</div><p>'+esc(record?.text||stadiumEffectText(s))+'</p>'+((record?.rulesText||[]).map(t=>'<p>'+esc(t)+'</p>').join(''))+'</section>':'';
  }
  // Long press is read-only: full-size art and verified effect text together.
  function showStadiumReadOnly(){const s=view();if(!s.stadium)return;openSheet('スタジアムの詳細',stadiumDetailHTML(s));}
  let stadiumPressTimer=null,stadiumLongPressed=false;
  $('stadium').addEventListener('pointerdown',event=>{if(event.pointerType==='mouse'&&event.button!==0)return;stadiumLongPressed=false;clearTimeout(stadiumPressTimer);stadiumPressTimer=setTimeout(()=>{if(!view().stadium)return;stadiumLongPressed=true;suppressClick=Date.now()+600;showStadiumReadOnly();},480);});
  for(const eventName of ['pointerup','pointercancel','pointerleave'])$('stadium').addEventListener(eventName,()=>clearTimeout(stadiumPressTimer));
  $('stadium').addEventListener('contextmenu',event=>{event.preventDefault();if(view().stadium&&!stadiumLongPressed){stadiumLongPressed=true;showStadiumReadOnly();}});
  $('stadium').onclick=()=>{
    if(stadiumLongPressed){stadiumLongPressed=false;return;}
    if(selected&&dropOn($('stadium')))return;
    const stadiumCards=mine().hand.flatMap(card=>{
      const option=port.getHandOptions('you',idOf(card)).find(o=>o.action?.type==='play_stadium');
      return option?[{card,option}]:[];
    });
    openSheet('スタジアム',stadiumDetailHTML(view())+'<div id="stadium-actions" class="menu-list"></div>');
    const container=$('stadium-actions');
    for(const {card,option} of stadiumCards){
      const paired=Boolean(halfLabel(card));
      const action=paired?option.action:{type:'play_stadium',cardId:idOf(card)};
      const check=paired?option:port.getActionExplanation('you',action);
      const put=button(battleCardName(card)+'を置く',()=>{
        if(paired){void resolveOption(option);return;}
        if(dispatch('you',action).ok)closeSheet();
      },{disabled:!check.ok});
      put.dataset.stadiumCardId=idOf(card);
      container.append(put);
    }
    if(!stadiumCards.length)container.append(document.createTextNode('手札にスタジアムはありません'));
  };
  $('practice-info').onclick=()=>openSheet('この盤面について','<p>実証5件と操作練習を行うローカル盤面です。公式デッキではありません。実証カードのHPは仮設定です。</p><p>進化・どうぐ・宣言型特性は「練習」カードの明示データで確認できます。提供されていない公式カード効果は実装していません。</p><p>ドラッグはカードを上へ動かして開始します。横方向は手札スクロール、タップ後に緑の対象をタップしても同じ操作ができます。</p>');
  function setupRng(seed){let state=seed>>>0;return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};}
  async function chooseDemoOpening(){
    // Preview and final match share the exact shuffle sequence; no state is committed until confirmation.
    const seed=(Math.random()*4294967296)>>>0;
    const create=choices=>Pokeca.createDemoMatch({rng:setupRng(seed),autoBenchBasics:false,...choices});
    battleSetupScreen({
      title:'対戦準備（架空カード試験）',opponentLabel:'AI',
      firstPlayerStep:true,
      coin:()=>(crypto.getRandomValues(new Uint32Array(1))[0]&1)===0,
      onCancel:()=>{},
      confirmLabel:'この配置で対戦開始',
      prepare:fp=>{
        const preview=create({firstPlayer:fp,bonusDraws:{you:0}});
        if(!preview.ok)throw Error(preview.stage);
        const aiSide=preview.game.players.find(p=>p.id==='ai');
        return {
          attempts:preview.openingAttempts.you,
          opponentMulligans:preview.mulligans.ai,
          opponentReveals:preview.mulliganReveals.ai,
          bonusMax:preview.bonus.actor==='you'?preview.bonus.max:0,
          poolFor:n=>[...preview.openingPools.you.seven,...preview.openingPools.you.bonusCandidates.slice(0,n)],
          opponentPlacement:{active:aiSide.active,bench:aiSide.bench}
        };
      },
      onDone:async({firstPlayer:fp,bonusDraw,placement})=>{
        try{
          const result=create({firstPlayer:fp,startingActive:{you:placement.active},startingBench:{you:placement.bench},bonusDraws:{you:bonusDraw}});
          if(!result.ok)throw Error(result.stage);
          if(!await protectBeforeNewMatch())return;
          const loaded=loadLiveGame(result.game);
          if(!loaded.ok)throw Error(loaded.errors.join(' / '));
          selected=null;closeSheet();toast('対戦準備完了：選んだ配置で開始しました');
          if(view().turnPlayer==='ai'&&aiAutoMode)void runOpponentPracticeTurn();
        }catch(error){toast('対戦準備エラー：'+error.message);}
      }
    });
  }
  async function startDeveloperDemo(){
    if(!await confirmAction('架空カード60枚の対戦準備を開始します。最初のたねポケモンは自分で選びます。'))return;
    try{await chooseDemoOpening();}catch(error){toast('対戦準備を開始できません：'+error.message);}
  }
  const validationUI = new URLSearchParams(location.search).get('validation') === '1';
  if(validationUI){$('demo-open').hidden=false;$('demo-open').style.removeProperty('display');$('demo-open').onclick=()=>{void referenceValidationMenu({fixedPair:true}).catch(error=>toast('固定デッキを読み込めません：'+error.message));};$('empty-board-practice').hidden=false;}
  let fixedImageBoard=null;
  // Source-backed, image-only representative prints for the fixed-deck list.
  // These IDs are NOT adopted card identities and must never enter the game state.
  // Visual-only bindings may choose an evidenced representative without adopting its identity.
  // Numberless energies and name aliases stay outside the strict official-ID registry.
  function fixedDeckPreview(card){
    if(typeof card==='object'&&card){
      if(card.officialCardId!=null)return window.PokecaImageResolver?.resolve(card)||'';
      return window.PokecaImageResolver?.resolvePreview(card)||'';
    }
    return window.PokecaImageResolver?.resolvePreview({name:card})||'';
  }
  async function referenceValidationMenu({fixedPair=false}={}){
    await imageRegistryReady;
    const response=await fetch('./data/fixed-test-decks.json',{cache:'no-store'});if(!response.ok)throw Error('FIXED_DECK_HTTP');
    const manifest=await response.json(),coverage=Pokeca.getReferenceEffectCoverage();
    const pending=coverage.defaults.filter(r=>r.unconnected.length||!r.mainConnected);
    openSheet(fixedPair?'固定デッキでAI対戦（検証用）':'公式効果の検証対戦',`${fixedPair?'<p>自分が使う60枚を選んでください。もう一方の60枚はAIが使います。画像は公式証跡のある暫定プレビューです。</p>':''}<p>固定120枚の参照版を使用します。正式採用版の確定数は0枚のままです。印刷版IDで照合した効果だけを実行し、未接続のカード効果が必要なら停止します。</p><p>参照台帳 ${coverage.prints}印刷版 / 未接続を含む ${pending.length}/45種類</p><div class="menu-list" id="reference-match-choices"></div><details><summary>未接続の効果</summary>${pending.map(r=>'<p>'+esc(r.name)+' / '+esc(r.officialCardId)+' / '+esc(r.unconnected.join('・')||'カード固有効果')+'</p>').join('')}</details>`);
    manifest.decks.forEach((deck,firstDeck)=>{$('reference-match-choices').append(button(deck.name+'でAI対戦を準備（検証用）',async()=>{
      try{
        if(aiPracticeRunning)throw Error('AI操作が完了するまで待ってください');
        if(!await confirmAction('現在の対戦を保存して、参照版の対戦準備を開始しますか？ 最初の7枚から配置を選びます。'))return;
        chooseReferenceOpening(manifest,firstDeck);
      }catch(e){toast('効果検証を開始できません：'+e.message);}
    }));});
  }
  // AUTO_STADIUM_HALVES_BEGIN
  function resolveStadiumHalves(manifest,referenceIds={}){
    if(!manifest.decks.some(deck=>deck.cards.some(row=>row.category==='stadium'&&!row.referenceCombinedHalf)))return manifest;
    const pairedIds=new Set(Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records.filter(row=>row.facts?.combinedStadium).map(row=>String(row.officialCardId)));
    // The official recipe has one ID and one total for a two-sided stadium.
    // Keep explicit halves (e.g. trained/shared AI) unchanged; when the
    // recipe has no half metadata, balance the total, with an odd copy left.
    // Resolve before shuffling and never mutate a saved deck or its counts.
    const identity=entry=>String(entry.referenceOfficialCardId||referenceIds[entry.name]||'');
    const decks=manifest.decks.map(deck=>{
      const balance=new Map();
      for(const entry of deck.cards){
        const id=identity(entry);
        if(!pairedIds.has(id))continue;
        const state=balance.get(id)||{left:0,right:0};
        if(entry.referenceCombinedHalf==='left'||entry.referenceCombinedHalf==='right')state[entry.referenceCombinedHalf]+=entry.count;
        balance.set(id,state);
      }
      return {...deck,cards:deck.cards.flatMap(entry=>{
        const id=identity(entry);
        if(!pairedIds.has(id)||entry.referenceCombinedHalf)return [entry];
        if(!Number.isSafeInteger(entry.count)||entry.count<1||entry.count>60)throw Error('複合スタジアムの枚数が不正です');
        const state=balance.get(id),left=Math.max(0,Math.min(entry.count,Math.ceil((state.right-state.left+entry.count)/2)));
        state.left+=left;state.right+=entry.count-left;
        return [['left',left],['right',entry.count-left]].filter(([,count])=>count>0).map(([referenceCombinedHalf,count])=>({...entry,count,referenceCombinedHalf}));
      })};
    });
    return {...manifest,decks};
  }
  // AUTO_STADIUM_HALVES_END
  let lastReferenceMatch=null;
  async function chooseReferenceOpening(manifest,firstDeck,referenceIds={},aiProfile=aiTraining.standard()){
    lastReferenceMatch={manifest,firstDeck,referenceIds,aiProfile};
    if(!await protectBeforeNewMatch())return;
    if(window.PokecaUpdates&&!await window.PokecaUpdates.ensureLatestForNewMatch())return;
    // Diagnostic fixtures keep their explicit first-player behavior.
    if(validationUI)return prepareReferenceOpening(manifest,firstDeck,referenceIds,aiProfile,'you');
    return prepareReferenceOpening(manifest,firstDeck,referenceIds,aiProfile,null);
  }
  function prepareReferenceOpening(manifest,firstDeck,referenceIds,aiProfile,firstPlayer){
    manifest=resolveStadiumHalves(manifest,referenceIds);
    // Recreate from the same private seed so preview and commit share physical IDs,
    // opening attempts, mulligans, prizes and the AI's automatic placement.
    const seed=(Math.random()*4294967296)>>>0;
    const create=choices=>Pokeca.createReferenceValidationMatch(manifest,{referenceIds,rng:setupRng(seed),firstDeck,startingBench:{you:[]},...choices});
    let preview=null;
    battleSetupScreen({
      title:'対戦準備',opponentLabel:'AI',awaitDone:true,
      firstPlayerStep:firstPlayer===null,firstPlayer,
      coin:()=>(crypto.getRandomValues(new Uint32Array(1))[0]&1)===0,
      onCancel:()=>{},
      confirmLabel:'この配置で対戦開始',
      prepare:fp=>{
        // The AI takes its full bonus draw; the player's choice is made on
        // the setup screen, so preview with the player's draw at 0.
        preview=create({firstPlayer:fp,bonusDraws:{you:0}});
        if(!preview.ok)throw Error(preview.stage);
        const aiSide=preview.game.players.find(p=>p.id==='ai');
        return {
          attempts:preview.openingAttempts.you,
          opponentMulligans:preview.mulligans.ai,
          opponentReveals:preview.mulliganReveals.ai,
          bonusMax:preview.bonus.actor==='you'?preview.bonus.max:0,
          poolFor:n=>[...preview.openingPools.you.seven,...preview.openingPools.you.bonusCandidates.slice(0,n)],
          opponentPlacement:{active:aiSide.active,bench:aiSide.bench}
        };
      },
      onDone:async({firstPlayer:fp,bonusDraw,placement})=>{
        if(aiPracticeRunning)return;
        try{
          if(window.PokecaUpdates&&!await window.PokecaUpdates.ensureLatestForNewMatch()){closeSheet();render();return;}
          const prepared=validationUI?null:await warmForNewMatch();
          if(aiPracticeRunning){closeSheet();render();return;}
          if(window.PokecaUpdates&&!await window.PokecaUpdates.ensureLatestForNewMatch()){closeSheet();render();return;}
          if(aiPracticeRunning||trainingBusy){closeSheet();render();return;}
          const candidate=create({firstPlayer:fp,startingActive:{you:placement.active},startingBench:{you:placement.bench},bonusDraws:{you:bonusDraw}});
          if(!candidate.ok)throw Error(candidate.stage);
          fixedImageBoard=null;$('app').classList.remove('fixed-image-board');$('fixed-image-controls')?.remove();$('demo-open').disabled=false;
          selected=null;clearGesture();window.PokecaReferenceValidationStop=null;
          const config=aiProfile==='pro'?{version:proVersion,turnNumber:null,thinkMs:0}:null;
          const loaded=loadLiveGame(candidate.game);if(!loaded.ok)throw Error(loaded.errors.join(' / '));
          if(!validationUI)adoptNewMatchLearning(prepared);
          if(!config&&!showAITraining){
            const match=port.getSessionId();learningRuntime?.begin(match);
            const policy=learningRuntime?.version(match),tag='standard:'+learningEngine+(policy&&policy!==learningBasePolicy?':'+policy:'');
            try{learningClient?.begin(match,learningEngine,tag);}catch(_){}
            await saveSession(true);
          }
          if(config&&teacherRuntime&&teacherKey&&!onlineSession){
            const match=port.getSessionId();
            teacherRuntime.begin(match);
            const version=teacherRuntime.version(match);
            const tag=proTag(teacherKey,version);
            try{learningClient?.begin(match,teacherKey.engineVersion,tag);}catch(_){}
          }
          if(config){
            const match=port.getSessionId();
            const approved=!!teacherRuntime&&!!teacherKey&&teacherRuntime.version(match)!==teacherKey.basePolicy;
            window.PokecaNewMatchLearning={match,engineVersion:teacherKey?.engineVersion||null,policyVersion:teacherRuntime?.version(match)||null,approved,refresh:teacherProfileRefresh};
            if(learningOriginAllowed(location.origin)&&navigator.onLine!==false&&!approved)
              toast('承認済みの学習を取得できませんでした。この対戦は基礎AIで開始します。次の対戦で再確認します。');
            proConfig=config;proSession=match;proReceipts=[];await saveSession(true);
          }
          else{try{aiTraining.setMatch(port.getSessionId(),aiProfile);}catch(e){toast('育成AI設定を保存できないため標準AIを使用します');}}
          aiAutoMode=true;closeSheet();render();
          resumeReferenceAI();
        }catch(error){toast('対戦準備エラー：'+error.message);}
      }
    });
  }
  function compactChoiceSheet(title,description='カードをタップ・長押しで拡大',gridId='reference-choice'){
    openSheet(title,`<div id="deck-selection-panel"><div class="deck-selection-summary"><small>${esc(description)}</small></div><div class="selection-grid compact-card-grid" id="${gridId}"></div><div class="selection-footer" id="compact-choice-footer"></div></div>`);
  }
  function appendCompactChoice(card,item,gridId='reference-choice'){
    if(!card){$('compact-choice-footer').append(item);return;}
    const tile=document.createElement('div');tile.className='deck-selection-tile selection-card-art';tile.dataset.cardName=selectionDisplayName(card);
    item.className='selection-card-art';item.setAttribute('aria-label',selectionDisplayName(card));
    item.innerHTML='<span class="deck-selection-art">'+selectionArt(card)+'</span><span class="deck-selection-name">'+esc(selectionDisplayName(card))+'</span>';
    tile.append(item);$(gridId).append(tile);
  }
  function showReferenceChoice(){
    const state=view(),choice=state.pendingReferenceChoice;if(!choice||choice.playerId!=='you'||state.pendingPrizeSelection)return;
    renderReferenceChoice(choice,state);
    if(sheet.open&&$('reference-choice'))addHandReview();
  }
  function selectionFieldStateNote(targetId){
    const field=fieldTarget(targetId);
    if(!field)return null;
    const mon=field.mon,hpLeft=Math.max(0,Number(mon.hp||0)-Number(mon.damage||0));
    const energyCount=(mon.energyCards||[]).length,toolNames=(mon.tools||[]).map(t=>t.name);
    const text=(field.owner.id==='you'?'自分':'相手')+' '+field.position+' ・残りHP '+hpLeft+'/'+(mon.hp??'—')+(energyCount?' ・エネ'+energyCount+'枚':'')+(toolNames.length?' ・'+toolNames.join('、'):'');
    const note=document.createElement('span');note.className='selection-choice-note';note.textContent=text;
    return {note,text};
  }
  function renderReferenceChoice(choice,state){
    if(choice.kind==='COIN_POST_SELECTION'){
      const owner=state.players.find(side=>side.id===choice.playerId);
      const titles={
        deckRoute:'山札からつけるエネルギーを選ぶ',
        discardRoute:'トラッシュからつけるエネルギーを選ぶ',
        selfEnergyDiscard:'自分のポケモンのエネルギーを選ぶ',
        opponentEnergyDiscard:'相手のポケモンのエネルギーを選ぶ',
        recover:'トラッシュから手札に加えるカードを選ぶ',
        visibleDeck:'山札にもどすカードを選ぶ',
      };
      openSheet(titles[choice.mode]||'オモテを見ずにカードを選ぶ','<div class="menu-list" id="reference-choice"></div>');
      choice.options.forEach((value,index)=>{
        const entry=choice.inspection?.find(item=>(item.value??item.id)===value);
        const recovered=choice.mode==='recover'?owner.discard.find(card=>idOf(card)===value):null;
        const label=value===null?'選択を終了':entry?.targetName?entry.energyName+' → '+entry.targetName:
          entry?.energyName||entry?.name||recovered?.name||'裏向きのカード '+(index+1);
        const option=button(label,()=>{
          if(dispatch('you',{type:'resolve_reference_choice',coinSelection:value}).ok){closeSheet();render();}
        });
        option.dataset.postCoinOption=String(index);
        $('reference-choice').append(option);
      });
      return;
    }
    if(choice.kind==='ROTOM_EXCESS_TOOL'){
      const target=state.players.flatMap(side=>[side.active,...side.bench]).find(card=>card&&idOf(card)===choice.targetInstanceId);
      openSheet('トラッシュするポケモンのどうぐを選ぶ','<div class="menu-list" id="reference-choice"></div>');
      for(const toolId of choice.options){
        const tool=target?.tools?.find(card=>idOf(card)===toolId);
        $('reference-choice').append(button(tool?.name||'ポケモンのどうぐ',()=>{
          if(dispatch('you',{type:'resolve_reference_choice',toolId}).ok){closeSheet();render();}
        }));
      }
      return;
    }
    if(choice.kind==='ATTACK_TRAINER_COIN_CHOICE'){
      openSheet('ゆさぶるこぶし：オモテ','<p>カードの効果を解決します。</p><div class="menu-list" id="reference-choice"></div>');
      $('reference-choice').append(button('効果を解決する',()=>{void resolveAction({kind:'trainer',action:{type:'resolve_reference_choice',trainerCardId:choice.base.cardId,...(choice.base.selections?{selections:choice.base.selections}:{})},requests:choice.requests});}));
      return;
    }
    if(choice.kind==='TOOL_RETRY_BADGE'){
      openSheet('リトライバッジ','<p id="retry-coin-results"></p><div class="menu-list" id="reference-choice"></div>');
      $('retry-coin-results').textContent='コインの結果：'+choice.results.map(v=>v?'オモテ':'ウラ').join('・');
      for(const decision of choice.options)$('reference-choice').append(button(decision==='retry'?'すべて投げなおす':'この結果を使う',()=>{
        if(dispatch('you',{type:'resolve_reference_choice',retryDecision:decision}).ok){closeSheet();render();}
      }));
      return;
    }
    if(choice.kind==='ATTACK_BOTH_HAND_ENERGY'){
      const owner=port.getSnapshot().players.find(p=>p.id==='you'),field=[owner.active,...owner.bench].filter(Boolean);
      openSheet('ハッピープレゼント（残り'+(3-choice.picked.length)+'枚まで）','<div class="menu-list" id="reference-choice"></div>');
      for(const value of choice.options){
        const pair=value===null?null:JSON.parse(value),energy=pair&&owner.hand.find(c=>idOf(c)===pair[0]),target=pair&&field.find(c=>idOf(c)===pair[1]);
        $('reference-choice').append(button(value===null?'選択を終了':(energy?.name||'エネルギー')+' → '+(target?.name||'ポケモン'),()=>{if(dispatch('you',{type:'resolve_reference_choice',routeChoice:value}).ok){closeSheet();render();}}));
      }return;
    }
    if(choice.kind==='ATTACK_DEFERRED_COPY_CHOICE'){
      openSheet(choice.stage==='pick'?'コピーする効果を選ぶ':'コピーした効果の対象を選ぶ','<div id="copy-revealed"></div><div class="menu-list" id="reference-choice"></div>');
      const revealed=$('copy-revealed');for(const card of choice.revealed||[]){const row=document.createElement('div');row.textContent=card.name;revealed.append(row);}
      if(choice.stage==='pick'){for(const value of choice.options){const entry=choice.entries.find(x=>x.key===value);$('reference-choice').append(button(value===null?'コピーしない':entry.name+'：'+entry.effectName,()=>{if(dispatch('you',{type:'resolve_reference_choice',copyChoice:value}).ok){closeSheet();render();}}));}}
      else $('reference-choice').append(button('効果を解決する',()=>{void resolveAction({kind:'attack',action:{type:'resolve_reference_choice',copyChoice:'apply'},requests:choice.requests});}));
      return;
    }
    if(choice.kind==='ATTACK_COIN_SELF_SWAP'||choice.kind==='ATTACK_PRIVATE_DECK_CHOICE'||choice.kind==='DECK_POKEMON_SEARCH'){
      const order=choice.kind==='ATTACK_PRIVATE_DECK_CHOICE'&&choice.mode==='order';
      const owner=port.getSnapshot().players.find(player=>player.id==='you');
      const title=choice.kind==='ATTACK_COIN_SELF_SWAP'?'どっきりへんしん：山札から選ぶ':choice.kind==='ATTACK_PRIVATE_DECK_CHOICE'?(order?(choice.ownerId==='you'?'':'相手の')+'山札を上から順に選ぶ（'+(choice.picked.length+1)+'枚目'+(choice.picked.length===0?'・一番上':'')+'）':'山札から好きなカードを選ぶ（残り'+(choice.limit-choice.picked.length)+'枚まで）'):choice.searchMode?(choice.searchMode==='energy'?'山札から基本エネルギーを選ぶ':choice.searchMode==='bench'?'山札からベンチに出すポケモンを選ぶ':'山札から好きなカードを選ぶ')+'（残り'+choice.remaining+'枚まで）':'山札からポケモンを選ぶ';
      compactChoiceSheet(title);
      for(const value of choice.options){
        const card=order?choice.revealed.find(c=>c.id===value):owner.deck.find(c=>idOf(c)===value);
        if(!card&&value!==null)continue;
        const item=button(card?.name||(choice.kind==='ATTACK_COIN_SELF_SWAP'?'選ばない':order?'選択を終了して山札を切る':'選ばずに山札を切る'),()=>{if(dispatch('you',{type:'resolve_reference_choice',deckCardId:value}).ok){closeSheet();render();}});
        if(card)item.dataset.selectionId=value;
        appendCompactChoice(card,item);
      }
      return;
    }
    if(['ATTACK_COIN_STATUS_CHOICE','ABILITY_COIN_CHOOSE_STATUS'].includes(choice.kind)){
      const labels={POISONED:'どく',BURNED:'やけど',ASLEEP:'ねむり',PARALYZED:'マヒ',CONFUSED:'こんらん'};
      openSheet('オモテ：相手の特殊状態を選ぶ','<div class="menu-list" id="reference-choice"></div>');
      for(const value of choice.options){
        const label=labels[value];
        if(!label)continue;
        $('reference-choice').append(button(label,()=>{
          if(dispatch('you',{type:'resolve_reference_choice',statusChoice:value}).ok){closeSheet();render();}
        }));
      }
      return;
    }
    if(choice.kind==='ABILITY_DRAW_OPTIONAL_BOTTOM'){
      const own=port.getSnapshot().players.find(p=>p.id==='you');
      openSheet('山札の下に戻すカードを選ぶ','<div class="menu-list" id="reference-choice"></div>');
      for(const value of choice.options){
        const card=own.hand.find(c=>idOf(c)===value);
        if(!card&&value!==null)continue;
        const item=button(card?.name||'戻さない',()=>{
          if(dispatch('you',{type:'resolve_reference_choice',handCardId:value}).ok){closeSheet();render();}
        });
        if(card)item.dataset.selectionId=value;
        $('reference-choice').append(item);
      }
      return;
    }
    if(choice.kind==='TRAINER_OPPONENT_TOP_BENCH'){
      compactChoiceSheet('公開した相手の山札からベンチに出す','薄いカードは選択不可・長押しで拡大','revealed-opponent-top');$('compact-choice-footer').id='reference-choice';
      for(const card of choice.revealed){
        const picked=choice.picked.includes(card.id),available=choice.options.includes(card.id);
        const label=card.name+(picked?'（選択済み）':available?'':'（選択不可）');
        const item=button(label,()=>{
          if(dispatch('you',{type:'resolve_reference_choice',deckCardId:card.id}).ok){closeSheet();render();}
        },{disabled:!available});
        item.dataset.selectionId=card.id;item.setAttribute('aria-label',label);
        appendCompactChoice(card,item,'revealed-opponent-top');if(picked)item.querySelector('.deck-selection-name').textContent=selectionDisplayName(card)+' ✓';
      }
      if(choice.options.includes(null))$('reference-choice').append(button('選択を終了して山札を切る',()=>{
        if(dispatch('you',{type:'resolve_reference_choice',deckCardId:null}).ok){closeSheet();render();}
      }));
      return;
    }
    if(['PASSIVE_ACTIVE_HIT_DISCARD_ENERGY','PASSIVE_ACTIVE_KO_ENERGY_ROUTE'].includes(choice.kind)){
  const route=choice.kind==='PASSIVE_ACTIVE_KO_ENERGY_ROUTE';
  const source=getCard(route?choice.holderId:choice.attackerId)?.card;
  openSheet(route?'フォトンコード：基本雷エネルギーを選ぶ（2枚まで）':'こうらのトゲ：相手のエネルギーをトラッシュ','<div class="selection-grid" id="reference-choice"></div>');
  for(const value of choice.options){
    const energy=(source?.energyCards||[]).find(e=>idOf(e)===value.energyId);
    const target=route&&value.benchInstanceId?getCard(value.benchInstanceId)?.card:null;
    if(value.energyId!==null&&(!energy||route&&!target))continue;
    const label=value.energyId===null?'選択を終了':energy.name+(target?' → '+target.name:' をトラッシュ');
    const b=button(label,()=>{if(dispatch('you',{type:'resolve_reference_choice',...value}).ok){closeSheet();render();}});
    b.setAttribute('aria-label',label);
    if(energy){b.className='selection-card-art';b.dataset.selectionId=value.energyId;b.innerHTML=selectionArt(energy)+(target?selectionArt(target):'');const note=document.createElement('span');note.className='selection-choice-note';note.textContent=label;b.append(note);}
    $('reference-choice').append(b);
  }
  return;
}
    if(choice.kind==='PASSIVE_TEAM_KO_ENERGY_RETURN'){
    openSheet('ダイバーキャッチ：基本水エネルギーを手札にもどす','<div class="menu-list" id="reference-choice"></div>');
    for(const value of choice.options)$('reference-choice').append(button(value==='use'?'使う':'使わない',()=>{if(dispatch('you',{type:'resolve_reference_choice',recoveryDecision:value}).ok){closeSheet();render();}}));
    return;
   }
   if(choice.kind==='PASSIVE_HIT_NAMED_BENCH'){
    compactChoiceSheet('山札からドガースを選ぶ');
    const own=port.getSnapshot().players.find(p=>p.id==='you');
    for(const value of choice.options){
     const card=value===null?null:own.deck.find(c=>idOf(c)===value);
     if(!card&&value!==null)continue;
     const item=button(card?.name||'選択を終了して山札を切る',()=>{if(dispatch('you',{type:'resolve_reference_choice',deckCardId:value}).ok){closeSheet();render();}});
     if(card){item.className='selection-card-art';item.dataset.selectionId=value;item.setAttribute('aria-label',card.name);item.innerHTML=selectionArt(card);appendCompactChoice(card,item);}
     else $('reference-choice').append(item);
    }
    return;
   }
    if(choice.kind==='ABILITY_COIN_ROUTE_ENERGY'){
      openSheet('オモテ：相手のバトルポケモンのエネルギーを選ぶ','<div class="selection-grid" id="reference-choice"></div>');
      const energies=getCard(choice.targetInstanceId)?.card?.energyCards||[];
      for(const energyId of choice.options){
        const energy=energies.find(card=>idOf(card)===energyId);
        if(!energy)continue;
        const item=button(energy.name,()=>{
          if(dispatch('you',{type:'resolve_reference_choice',energyId}).ok){closeSheet();render();}
        });
        item.className='selection-card-art';item.dataset.selectionId=energyId;
        item.setAttribute('aria-label',energy.name);item.innerHTML=selectionArt(energy);
        $('reference-choice').append(item);
      }
      return;
    }
    if(choice.kind==='TRAINER_COIN_ENERGY'){
      const search=choice.energyId===null;
      const owner=port.getSnapshot().players.find(player=>player.id==='you');
      if(search)compactChoiceSheet('山札から基本エネルギーを選ぶ');else openSheet('エネルギーをつけるポケモンを選ぶ','<div class="selection-grid" id="reference-choice"></div>');
      for(const value of choice.options){
        const card=search?owner.deck.find(c=>idOf(c)===value):getCard(value)?.card;
        if(!card&&value!==null)continue;
        const label=card?.name||'選ばずに山札を切る';
        const item=button(label,()=>{
          if(dispatch('you',{type:'resolve_reference_choice',...(search?{deckCardId:value}:{targetInstanceId:value})}).ok){closeSheet();render();}
        });
        if(card){item.className='selection-card-art';item.dataset.selectionId=value;item.setAttribute('aria-label',label);item.innerHTML=selectionArt(card);}
        if(search)appendCompactChoice(card,item);else $('reference-choice').append(item);
      }
      return;
    }
    if(choice.kind==='TRAINER_HAND_TRIM'||choice.kind==='TRAINER_COIN_COUNTER'){
      const handTrim=choice.kind==='TRAINER_HAND_TRIM';
      const owner=port.getSnapshot().players.find(player=>player.id==='you');
      openSheet(handTrim?(choice.destination==='deck'?'山札にもどす手札を選ぶ':'トラッシュする手札を選ぶ'):'ダメカンをのせるポケモンを選ぶ','<div class="selection-grid" id="reference-choice"></div>');
      for(const value of choice.options){
        const card=handTrim?owner.hand.find(c=>idOf(c)===value):getCard(value)?.card;
        if(!card)continue;
        const item=button(card.name,()=>{
          const action={type:'resolve_reference_choice',...(handTrim?{handCardId:value}:{targetInstanceId:value})};
          if(dispatch('you',action).ok){closeSheet();render();}
        });
        item.className='selection-card-art';item.dataset.selectionId=value;item.setAttribute('aria-label',card.name);item.innerHTML=selectionArt(card);
        if(!handTrim){const st=selectionFieldStateNote(value);if(st){item.append(st.note);item.setAttribute('aria-label',card.name+'（'+st.text+'）');}}
        $('reference-choice').append(item);
      }
      return;
    }
    const mulligan=choice.kind==='MULLIGAN';
    openSheet(mulligan?'引き直し':'効果の対象を選ぶ',`<div class="${mulligan?'menu-list':'selection-grid'}" id="reference-choice"></div>`);
    for(const value of choice.options){
      const movesEnergy=choice.kind==='CIRCULATOR';
      const targetId=movesEnergy?value.benchInstanceId:value;
      const target=mulligan?null:getCard(targetId)?.card;
      const energy=movesEnergy?state.players.flatMap(p=>[p.active,...p.bench].filter(Boolean)).flatMap(c=>c.energyCards||[]).find(c=>idOf(c)===value.energyId):null;
      const label=mulligan?'引き直しにより追加で'+value+'枚引く':(energy?energy.name+' を ':'')+(target?.name||'ポケモン')+(energy?' へ移す':'');
      const b=button(label,()=>{
        const result=dispatch('you',{type:'resolve_reference_choice',...(mulligan?{drawCount:value}:movesEnergy?value:{benchInstanceId:value})});
        if(result.ok){closeSheet();render();}
      });
      if(target){
        b.className='selection-card-art';b.setAttribute('aria-label',label);
        if(fieldTarget(targetId))b.dataset.zoomCardId=targetId;
        b.innerHTML=selectionArt(target);
        if(energy){const description=document.createElement('span');description.className='selection-choice-note';description.textContent=energy.name;b.append(description);}
        else{const st=selectionFieldStateNote(targetId);if(st){b.append(st.note);b.setAttribute('aria-label',label+'（'+st.text+'）');}}
      }
      $('reference-choice').append(b);
    }
  }
  function selectReferenceCounters(request){return new Promise(resolve=>{
    const required=request.min;
    const repeated=request.allocationUnit==='selection',unit=request.damagePerSelection;
    if(!Number.isSafeInteger(required)||required<=0||request.max!==required||!request.candidates?.length||repeated&&(!Number.isSafeInteger(unit)||unit<=0)){resolve(null);return;}
    const allocation=Object.fromEntries(request.candidates.map(c=>[c.id,0]));
    const title=repeated?'相手のポケモンを'+required+'回選ぶ':'ダメカン'+required+'個をのせる';
    const description=repeated?'同じポケモンを複数回選べます。1回につき'+unit+'ダメージ。弱点・抵抗力を計算せず、選択確定後にまとめてダメージを与えます。':'合計'+required+'個を指定してください。対象はエンジンが許可したポケモンだけです。';
    openSheet(title,'<p>'+description+'</p><small>配分後は効果適用前の予測です。実際のダメージやきぜつは防御効果などを反映して確定します。</small><p id="reference-counter-progress" role="status" aria-live="polite"></p><div id="reference-counter-choices"></div><div id="reference-counter-submit"></div>');
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;sheet.removeEventListener('close',onClose);closeSheet();resolve(value);};
    const cancel=()=>finish(null);
    // Ignore a queued close event from an earlier dialog session after reopening.
    const onClose=()=>{if(!sheet.open)cancel();};
    sheet.addEventListener('close',onClose);
    const paint=()=>{
      const total=Object.values(allocation).reduce((a,b)=>a+b,0);
      const suffix=repeated?'回':'個';
      $('reference-counter-progress').textContent='選択 '+total+' / '+required+suffix+'（残り '+(required-total)+suffix+'）';
      $('reference-counter-choices').replaceChildren();
      for(const c of request.candidates){
        const row=document.createElement('div');row.className='counter-target';
        const art=document.createElement('span');art.className='selection-card-art';art.innerHTML=selectionArt(c);
        const target=fieldTarget(c.id),mon=target?.mon||c;
        const position=target?(target.owner.id==='you'?'自分':'相手')+' '+target.position:'対象';
        const count=allocation[c.id],added=count*(repeated?unit:10);
        const damage=Number(mon.damage||0),hp=Number(mon.hp||0),next=damage+added;
        row.dataset.targetId=c.id;row.dataset.selected=String(count>0);
        const details=document.createElement('div');details.className='counter-target-details';
        const line=(tag,cls,text)=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;details.append(el);};
        line('small','counter-target-position',position);
        line('strong','counter-target-name',mon.name||c.name);
        line('span','counter-target-current','現在：'+damage+'ダメージ'+(hp>0?'・残りHP '+Math.max(0,hp-damage)+' / '+hp:''));
        line('b','counter-target-added',repeated?count+'回・追加 '+added+'ダメージ':count+'個・追加 '+added+'ダメージ');
        line('span','counter-target-preview','配分後（予測）：'+next+'ダメージ'+(hp>0?'・残りHP '+Math.max(0,hp-next):'')+(count>0&&hp>0&&next>=hp?'・きぜつの可能性':''));
        const attachments=[...(mon.energyCards||[]),...(mon.tools||[])].map(card=>card.name).filter(Boolean);
        if(attachments.length)line('small','counter-target-attachments','ついているカード：'+attachments.join('、'));
        art.innerHTML=selectionArt(mon);
        row.append(art,details);
        const minus=button('−',()=>{if(allocation[c.id]>0){allocation[c.id]--;paint();}},{disabled:count===0});
        const plus=button('＋',()=>{if(Object.values(allocation).reduce((a,b)=>a+b,0)<required){allocation[c.id]++;paint();}},{disabled:total>=required});
        minus.setAttribute('aria-label',position+' '+c.name+'の選択を1'+suffix+'減らす');
        plus.setAttribute('aria-label',position+' '+c.name+'の選択を1'+suffix+'増やす');
        const controls=document.createElement('div');controls.className='counter-target-controls';controls.append(minus,plus);row.append(controls);$('reference-counter-choices').append(row);
      }
      $('reference-counter-submit').replaceChildren(button('この配分で決定',()=>{if(total===required)finish({...allocation});},{disabled:total!==required}),button('キャンセル',cancel));
    };paint();
  });}
  async function fixedPracticeMenu(){
    await imageRegistryReady;
    if(window.PokecaImageRegistryStatus.state!=='ready')throw Error('画像証跡を読み込めません');
    const responses=await Promise.all(['./data/fixed-test-decks.json','./data/fixed-deck-practice-facts.json'].map(url=>fetch(url,{cache:'no-store'})));
    if(responses.some(r=>!r.ok))throw Error('操作練習データを読み込めません');
    const [manifest,facts]=await Promise.all(responses.map(r=>r.json()));
    openSheet('固定2デッキ・操作練習','<p>暫定画像と参照版の基本情報を使用します。正式採用版は未確定。公式ワザ・特性・トレーナー効果・特殊エネルギー効果は未接続です。既存エンジンの配置・手張り・進化・移動・ターン更新・保存を使う操作練習です。</p><div class="menu-list" id="fixed-practice-choices"></div>');
    manifest.decks.forEach((deck,firstDeck)=>$('fixed-practice-choices').append(button(deck.name+'を自分側で操作練習',async()=>{
      try{
      if(aiPracticeRunning){toast('AI操作完了後に開始してください');return;}
      const candidate=window.PokecaFixedDeckPractice.create(manifest,facts,Pokeca,{firstDeck});
      if(!await confirmAction('現在の対戦を保存し、暫定画像の固定デッキ操作練習を開始しますか？ 公式効果は未接続です。'))return;
      if(!await protectBeforeNewMatch())return;
      fixedImageBoard=null;$('app').classList.remove('fixed-image-board');$('fixed-image-controls')?.remove();$('demo-open').disabled=false;
      aiAutoMode=false;selected=null;clearGesture();
      const loaded=loadLiveGame(candidate);
      if(!loaded.ok)throw Error(loaded.errors.join(' / '));
      closeSheet();toast('固定デッキ操作練習・公式効果は未接続です');
      }catch(error){toast('固定デッキ操作練習を開始できません：'+error.message);}
    })));
  }
  async function openFixedImageBoard(){
    if(aiPracticeRunning)throw Error('AI操作完了後に画像確認を開始してください');
    await imageRegistryReady;
    if(window.PokecaImageRegistryStatus.state!=='ready')throw Error('画像証跡を読み込めません');
    const response=await fetch('./data/fixed-test-decks.json',{cache:'no-store'});
    if(!response.ok)throw Error('FIXED_DECK_HTTP_'+response.status);
    const data=await response.json();
    if(data.decks?.length!==2||data.decks.some(d=>d.cards.reduce((n,c)=>n+c.count,0)!==60))throw Error('FIXED_DECK_COUNT');
    fixedImageBoard={offset:0,decks:data.decks.map((d,i)=>({name:d.name,id:i?'ai':'you',cards:d.cards.flatMap((c,j)=>Array.from({length:c.count},(_,k)=>({...c,id:`preview-${i}-${j}-${k}`})))}))};
    closeSheet();$('app').classList.add('fixed-image-board');render();
  }
  function fixedImageCards(deck){const n=fixedImageBoard.offset;return [...deck.cards.slice(n),...deck.cards.slice(0,n)];}
  function renderFixedImageBoard(){
    $('empty-board').hidden=true;
    $('turn-label').textContent='固定120枚・画像確認';$('game-note').textContent='暫定画像・正式採用版未確定';
    $('opponent-hand').innerHTML='';$('opponent-hand-count').textContent='7枚';
    const imageCard=(c,zone)=>`<div class="card fixed-image-card" data-preview-card="${esc(c.id)}" data-preview-zone="${zone}" aria-label="${esc(c.name)}">${cardArt(c)}</div>`;
    for(const [prefix,deck] of [['self',fixedImageBoard.decks[0]],['opponent',fixedImageBoard.decks[1]]]){
      const cards=fixedImageCards(deck);
      $(prefix+'-active').innerHTML=imageCard(cards[0],'active');
      $(prefix+'-bench').innerHTML=cards.slice(1,6).map(c=>`<div class="bench-slot">${imageCard(c,'bench')}</div>`).join('');
      $(prefix+'-left').innerHTML='';
      $(prefix+'-right').innerHTML=zoneHTML({id:deck.id,deckCount:60,discardCount:47},'deck','画像一覧','▤')+zoneHTML({id:deck.id,discardCount:47},'discard','トラッシュ','↘');
      $(prefix+'-effects').innerHTML='';
    }
    const cards=fixedImageCards(fixedImageBoard.decks[0]);
    $('self-hand').innerHTML=cards.slice(6,13).map(c=>imageCard(c,'hand')).join('');$('hand-count').textContent='7枚';
    $('limits').textContent='画像確認専用・対戦操作なし';$('stadium-art').innerHTML='';$('stadium-name').textContent='画像確認専用';
    for(const id of ['attack-button','ability-button','draw-button','end-turn','demo-open'])$(id).disabled=true;
    $('interaction-hint').textContent='暫定画像・採用版と効果は未確定';
    let controls=$('fixed-image-controls');
    if(!controls){controls=document.createElement('div');controls.id='fixed-image-controls';document.querySelector('.actionbar').append(controls);}
    controls.replaceChildren(button('次の配置で画像確認',()=>{fixedImageBoard.offset=(fixedImageBoard.offset+1)%60;render();}),button('試験対戦に戻る',()=>{fixedImageBoard=null;$('app').classList.remove('fixed-image-board');controls.remove();$('demo-open').disabled=false;render();}));
    document.querySelectorAll('[data-zone]').forEach(el=>el.onclick=()=>showFixedImageZone(el.dataset.zoneOwner,el.dataset.zone));
  }
  function showFixedImageZone(owner,zone){
    const deck=fixedImageBoard.decks.find(d=>d.id===owner),cards=zone==='discard'?fixedImageCards(deck).slice(13):deck.cards;
    openSheet(zone==='discard'?'画像確認・トラッシュ':'画像確認・デッキ一覧',`<p>暫定画像・正式採用版未確定。画像確認用の配置であり、対戦状態には保存されません。</p><div class="discard-grid">${cards.map(c=>`<div class="discard-card" data-preview-card="${esc(c.id)}" data-preview-zone="${zone}" aria-label="${esc(c.name)}">${cardArt(c)}</div>`).join('')}</div>`);
  }
  // Original, clearly marked placeholder art for fixed-deck cards without a usable image.
  // No official image, text, print ID, HP, or effects are inferred.
  function fixedDeckPlaceholder(name){
    const safe=String(name||'カード');
    const kind=/エネルギー/.test(safe)?'エネルギー':/ex$/.test(safe)?'ポケモン（仮）':'カード（仮）';
    const escaped=safe.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    const lines=Array.from(escaped.matchAll(/.{1,9}/gu),m=>m[0]).slice(0,4);
    const labels=lines.map((line,i)=>'<text x="110" y="'+(140+i*26)+'" font-size="18" font-weight="bold" text-anchor="middle" fill="#152a39">'+line+'</text>').join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="220" height="308" viewBox="0 0 220 308"><rect width="220" height="308" rx="12" fill="#edf1f5"/><rect x="8" y="8" width="204" height="292" rx="9" fill="#fff" stroke="#60798c" stroke-width="3"/><rect x="14" y="14" width="192" height="38" rx="5" fill="#27465c"/><text x="110" y="39" font-size="15" font-weight="bold" text-anchor="middle" fill="#fff">オリジナル仮カード</text><rect x="23" y="69" width="174" height="157" rx="8" fill="#dce7ee"/>'+labels+'<text x="110" y="256" font-size="14" text-anchor="middle" fill="#27465c">'+kind+'</text><text x="110" y="283" font-size="12" text-anchor="middle" fill="#536b7c">公式画像ではありません</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }
  async function fixedDeckMenu(){
    try{
      await imageRegistryReady;
      const response=await fetch('./data/fixed-test-decks.json',{cache:'no-store'});
      if(!response.ok)throw Error('HTTP '+response.status);
      const data=await response.json();
      if(!Array.isArray(data.decks)||data.decks.length!==2||data.decks.some(d=>d.cards.reduce((sum,c)=>sum+c.count,0)!==60))throw Error('60枚検証に失敗');
      const imageRegistryNames=new Set(Object.values(window.PokecaVerifiedArt||{}).map(x=>x.name));
      const imageRegistryCount=window.PokecaImageResolver?.count?.()||0;
      const uniqueNames=[...new Set(data.decks.flatMap(d=>d.cards.map(c=>c.name)))];
      const imageCandidates=uniqueNames.filter(name=>fixedDeckPreview(name));
      const noImageNames=uniqueNames.filter(name=>!imageCandidates.includes(name));
      const imageStatus='<p>画像候補 '+imageCandidates.length+'/45種類・未登録 '+noImageNames.length+'種類 / 登録済み公式印刷版 '+imageRegistryCount+'件。画像候補は実際の読み込み成功・利用許諾・印刷版確定を意味しません。</p>';
      const summary=data.decks.map(deck=>`<section class="effect-row"><h3>${esc(deck.name)}</h3><p>登録 ${deck.total}枚・${deck.cards.length}種類</p><div class="deck-manifest-list">${deck.cards.map((c,i)=>{
        const source=fixedDeckPreview(c),url=source||fixedDeckPlaceholder(c.name);
        const kind=source?(c.identityStatus==='CONFIRMED'&&c.set&&c.cardNumber?'official':'candidate'):'placeholder';
        const fallback=source?`<img class="art-load-fallback" src="${esc(fixedDeckPlaceholder(c.name))}" alt="${esc(c.name)}（オリジナル仮画像）" style="width:56px;height:76px;object-fit:contain" draggable="false" hidden>`:'';
        return `<div data-deck-id="${esc(deck.id)}" data-entry-index="${i}" data-card-name="${esc(c.name)}" data-official-card-id="${esc(c.officialCardId||'')}" data-image-kind="${kind}" style="display:flex;align-items:center;gap:8px;min-height:78px"><span class="deck-art" style="display:inline-flex;width:56px;height:76px;flex-shrink:0"><img data-image-primary="true" src="${esc(url)}" alt="${esc(c.name)}" loading="eager" decoding="async" style="width:56px;height:76px;object-fit:contain">${fallback}</span><span><b>${c.count}枚</b> ${esc(c.name)}<small>${kind==='official'?'印刷版確定':kind==='candidate'?'候補プレビュー・印刷版未確定':'仮画像・印刷版未確定'}</small></span></div>`;
      }).join('')}</div></section>`).join('');
      openSheet('固定2デッキ・構成確認',`<p>印刷版ID未確定の画像は候補プレビュー／仮画像です。公式120枚表示合格とは扱いません。</p><p>固定120枚・画像表示検査 <strong id="deck-image-check">検査中</strong></p>${imageStatus}<p>実対戦への読み込み・公式効果は未接続です。既存の試験対戦セーブは変更しません。</p>${summary}`);
      const missing=[...new Set(data.decks.flatMap(d=>d.cards.map(c=>c.name)))];
      // Read-only formal-catalog candidates: never used as adopted print IDs or engine effects.
      try{
        const candidatesResponse=await fetch('./data/fixed-deck-formal-1945-pokemon-candidates.json',{cache:'no-store'});
        if(candidatesResponse.ok){
          const candidateData=await candidatesResponse.json();
          if(candidateData.status==='CANDIDATES_ONLY_NOT_ADOPTED'&&candidateData.adoptedOfficialPrintIds===0&&Array.isArray(candidateData.candidates)){
            const byName=new Map(candidateData.candidates.map(c=>[c.name,c]));
            const names=missing.filter(name=>byName.has(name));
            const matched=names.filter(name=>byName.get(name).matchCount>0);
            const count=matched.reduce((sum,name)=>sum+byName.get(name).matchCount,0);
            const detail=document.createElement('details');
            const heading=document.createElement('summary');
            heading.textContent=`正式1945件のポケモン識別候補：${matched.length}/${names.length}種類・${count}印刷版（未採用）`;
            detail.append(heading);
            const list=document.createElement('div');
            for(const name of names){
              const item=byName.get(name);
              const line=document.createElement('p');
              line.textContent=`${name}：${item.matchCount}候補${item.matchCount?' / 公式ID '+item.officialCardIds.join(', '):' / 該当候補なし'}`;
              list.append(line);
            }
            detail.append(list);
            $('sheet-content').append(detail);
          }
        }
      }catch(error){console.warn('Candidate reference unavailable',error);}
      const availableRecords=window.PokecaFixed120VerifiedRecords||{};
      const unresolved=missing.filter(name=>{
        const record=availableRecords[name];
        const deckEntry=data.decks.flatMap(deck=>deck.cards).find(card=>card.name===name);
        const kindByCategory={pokemon:'pokemon',energy:'energy',goods:'trainer',support:'trainer',supporter:'trainer',item:'trainer',tool:'tool',stadium:'stadium'};
        return !(record?.verified===true&&record.name===name&&record.officialCardId&&
          !String(record.officialCardId).startsWith('SYNTHETIC_')&&
          record.kind===kindByCategory[deckEntry?.category]&&
          (record.kind!=='pokemon'||(Number.isInteger(record.hp)&&record.hp>0&&typeof record.basic==='boolean'&&Array.isArray(record.attacks)))&&
          record.engineReadable===true&&record.effectStatus==='verified'&&
          typeof record.sourceEvidence==='string'&&record.sourceEvidence.length>0&&
          !record.sourceEvidence.startsWith('TEST_ONLY_'));
      });
      const status=document.createElement('p');
      status.textContent=`対戦データ接続：${missing.length-unresolved.length}/${missing.length}種類 / 未接続 ${unresolved.length}種類。未接続カードは公式効果を推測して使用しません。`;
      $('sheet-content').append(status);
      const diagnostics=button('画像診断を一括保存（JSON）',()=>{
        const cards=data.decks.flatMap(deck=>deck.cards.map(card=>({...card,deck:deck.name,deckId:deck.id})));
        const unique=[...new Set(cards.map(card=>card.name))];
        const report={schemaVersion:2,printDisplay:window.PokecaFixedDeckImageStatus||null,createdAt:new Date().toISOString(),decks:data.decks.map(deck=>({name:deck.name,total:deck.total})),physicalCards:cards.reduce((sum,card)=>sum+card.count,0),uniqueNames:unique.length,registeredImages:window.PokecaImageResolver?.count()||0,unresolvedEngineNames:unresolved,missingPreviewNames:unique.filter(name=>!(fixedDeckPreview(name)||window.PokecaImageResolver?.resolvePreview({name})||window.PokecaArt?.[name])),loadFailures:window.PokecaImageFailures||[],cards};
        const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
        const link=document.createElement('a');link.href=url;link.download='pokeca-image-diagnostics.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      });
      $('sheet-content').insertBefore(diagnostics,status.nextSibling);
      if(unresolved.length===0){
        const start=button('固定120枚で対戦開始',async()=>{
          try{
            const result=window.PokecaFixed120.createMatch(data,availableRecords,Pokeca);
            if(!result.ok)throw Error('対戦準備不可：'+result.stage+(result.errors?.length?' / '+result.errors.join(' / '):''));
            if(!await confirmAction('固定120枚の対戦を開始しますか？ 現在の対戦は自動保存されます。'))return;
            if(!await protectBeforeNewMatch())return;
            const loaded=loadLiveGame(result.game);
            if(!loaded.ok)throw Error(loaded.errors.join(' / '));
            selected=null;closeSheet();toast('固定120枚の対戦を開始しました');
            if(view().turnPlayer==='ai'&&aiAutoMode)void runOpponentPracticeTurn();
          }catch(error){toast('固定対戦開始不可：'+error.message);}
        });
        $('sheet-content').insertBefore(start,status.nextSibling);
      }
      // Force all image checks to start even for cards below the mobile viewport.
      // Lazy loading previously left the diagnostics permanently incomplete.
      const rows=[...$('sheet-content').querySelectorAll('.deck-manifest-list > div')];
      const imgs=rows.map(row=>row.querySelector('[data-image-primary]'));
      const cards=data.decks.flatMap(deck=>deck.cards);
      const update=()=>{
        if(!rows[0]?.isConnected)return;
        const measured=rows.map((row,i)=>{
          const img=imgs[i],card=cards[i],exact=window.PokecaImageResolver.resolve(card);
          const observation={sourceUrl:img.currentSrc||img.src,decoded:img.complete&&img.naturalWidth>0,visible:!img.hidden&&getComputedStyle(img).display!=='none'};
          return {...window.PokecaFixedDeckImageAudit.entry(card,exact?{...card,imageSourceUrl:exact}:null,observation),deckId:row.dataset.deckId,entryIndex:Number(row.dataset.entryIndex),imageKind:row.dataset.imageKind};
        });
        window.PokecaFixedDeckImageStatus=window.PokecaFixedDeckImageAudit.summarize(measured);
        const settled=imgs.filter(img=>img.complete).length,failed=imgs.filter(img=>img.complete&&!img.naturalWidth).length;
        const node=$('deck-image-check');
        if(node){
          const {officialDisplayedCopies,candidatePreviewCopies}=window.PokecaFixedDeckImageStatus;
          const shown=officialDisplayedCopies+candidatePreviewCopies;
          const missingNames=new Set(measured.filter(row=>!row.officialDisplayedCopies&&!row.candidatePreview).map(row=>row.name));
          node.textContent=`公式画像の読み込み ${shown}/120枚・${uniqueNames.length-missingNames.size}/${uniqueNames.length}種類 / 採用版確定の表示 ${officialDisplayedCopies}/120枚 / 画像読込失敗 ${failed} / 検査済 ${settled}/${imgs.length}`;
        }
      };
      for(const img of imgs){img.addEventListener('load',update);img.addEventListener('error',()=>queueMicrotask(update));}
      requestAnimationFrame(update);

    }catch(error){toast('デッキ構成を読み込めません：'+error.message);}
  }
  async function officialImageGallery(){
    await imageRegistryReady;
    if(window.PokecaImageRegistryStatus.state!=='ready')throw Error('公式画像台帳を読み込めません');
    const references=window.PokecaImageResolver.listReferences();
    const pageSize=24;
    let page=0;
    openSheet('公式カード画像一覧','<label>カード名・公式ID <input id="official-image-query" type="search" autocomplete="off"></label><p id="official-image-count" role="status"></p><div id="official-image-pages"></div><div class="discard-grid" id="official-image-results"></div>');
    const input=$('official-image-query');
    function show(){
      const query=input.value.trim();
      const found=query?references.filter(card=>card.name.includes(query)||card.officialCardId===query):references;
      const lastPage=Math.max(0,Math.ceil(found.length/pageSize)-1);
      page=Math.min(page,lastPage);
      $('official-image-count').textContent=`${found.length}件 / 台帳 ${references.length}件 · ${page+1}/${lastPage+1}ページ`;
      $('official-image-pages').replaceChildren(
        button('前のページ',()=>{page--;show();},{disabled:page===0}),
        button('次のページ',()=>{page++;show();},{disabled:page===lastPage})
      );
      $('official-image-results').innerHTML=found.slice(page*pageSize,(page+1)*pageSize).map(card=>
        `<div><div class="discard-card" data-official-card-id="${esc(card.officialCardId)}">${cardArt(card)}</div><small>${esc(card.name)}<br>${esc([card.set,card.cardNumber].filter(Boolean).join(' '))} · ${esc(card.officialCardId)}</small></div>`
      ).join('');
    }
    input.addEventListener('input',()=>{page=0;show();});
    show();
  }
  $('menu-open').onclick=()=>{openSheet('プレイメニュー','<div class="menu-list" id="practice-menu"></div>');const list=$('practice-menu');
    if(validationUI){
    list.append(button('固定デッキでAI対戦（検証用）',()=>{void referenceValidationMenu({fixedPair:true}).catch(e=>toast(e.message));}));
    list.append(button('公式効果の検証対戦（参照版・未接続効果で停止）',()=>{void referenceValidationMenu().catch(e=>toast(e.message));}));
    list.append(button('固定2デッキで操作練習（公式効果未接続）',()=>{void fixedPracticeMenu().catch(error=>toast(error.message));}));
    list.append(button('固定120枚の画像確認盤面',()=>{void openFixedImageBoard().catch(error=>toast(error.message));}));
    list.append(button('固定2デッキ（各60枚）を確認',()=>{void fixedDeckMenu();}));
    }
    list.append(button('対戦ログをダウンロード（JSON）',downloadMatchLog,{disabled:emptyBoard||!view().history.length}));
    if(learningClient)list.append(button('AI学習記録・共有状況',async()=>{
      try{
        const stats=await learningClient.stats();
        const pin=isProMatch()?teacherRuntime?.checkpoint(port.getSessionId()):null;
        const pinLabel=isProMatch()?'<p>現在のプロAI：'+(pin?.manifest?'承認済み学習を適用中':'承認済み学習なし・基礎AI')+'</p>':'';
        openSheet('AI学習記録',pinLabel+'<p>端末保存 '+stats.count+'戦 ／ '+Math.ceil((stats.archiveBytes+(stats.reserveBytes||0))/1024)+'KB</p><p>未同期 '+stats.pending+'戦 ／ '+Math.ceil(stats.pendingBytes/1024)+'KB</p>'+(stats.tactical?'<p>判断解析（端末内） '+stats.tactical.done+'戦 ／ 待ち '+stats.tactical.pending+'戦 ／ 保留 '+stats.tactical.held+'戦<br>学習材料 '+stats.tactical.materials+'件（まだ承認前）</p>':'')+'<p>'+esc(stats.last)+'</p><div class="menu-list" id="shared-learning-menu"></div>');
        const menu=$('shared-learning-menu');
        if(stats.unsaved)menu.append(button('未保存記録を書き出す',()=>{const blob=learningClient.exportUnsaved();if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='pokeca-learning-unsaved.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}));
        const paused=localStorage.getItem('pokeca-learning-paused')==='yes';
        menu.append(button(paused?'学習記録を再開':'学習記録を停止',()=>{learningClient.pause(!paused);closeSheet();toast(paused?'次の対戦から学習記録を再開します':'学習記録を停止しました');}));
      }catch(e){toast('学習記録を確認できません：'+e.message);}
    }));

    list.append(button('通信対戦',()=>{closeSheet();onlineMenu();}));
    list.append(button('盤面をクリア（空にする）',async()=>{const message=view().status==='active'?'対戦を破棄して盤面を空にしますか？ 対戦データも消えます。':'盤面を空にしますか？ 対戦データも消えます。';if(!await confirmAction(message))return;await clearFinishedBattleData();toast('盤面を空にしました');},{disabled:emptyBoard}));
    list.append(button('投了して対戦を終了する',()=>{closeSheet();$('concede-match').click();},{disabled:emptyBoard||view().status!=='active'}));
    list.append(button('公式カード画像一覧',()=>{void officialImageGallery().catch(error=>toast(error.message));}));
    list.append(button(animationsEnabled?'アニメーション：オン（タップでオフ）':'アニメーション：オフ（タップでオン）',()=>{animationsEnabled=!animationsEnabled;closeSheet();}));
    list.append(button('相手の行動速度：'+OPPONENT_REPLAY_SPEEDS[opponentReplaySpeed].label,opponentReplaySpeedMenu));
    list.append(button('中断・再開／保存データ',savesMenu));
    list.append(button('最新版を確認・更新',()=>{closeSheet();if(window.PokecaUpdates)void window.PokecaUpdates.checkForUpdate({userInitiated:true});else toast('更新の準備中です。少し待ってからもう一度お試しください');}));
    list.append(button(aiAutoMode?'AI自動応答：オン（タップでオフ）':'AI自動応答：オフ（タップでオン）',()=>{
      aiAutoMode=!aiAutoMode;
      try{if(aiAutoMode)localStorage.removeItem(aiPauseKey());else localStorage.setItem(aiPauseKey(),'off');}catch{}
      closeSheet();toast(aiAutoMode?'AI自動応答を有効にしました':'AI自動応答を無効にしました');
      if(aiAutoMode&&view().turnPlayer==='ai')void runOpponentPracticeTurn();
    },{disabled:!!onlineSession}));
    list.append(button('相手AIの番を実行（練習版）',()=>{closeSheet();void runOpponentPracticeTurn();},{disabled:emptyBoard||view().turnPlayer!=='ai'||aiPracticeRunning||!!onlineSession}));
    if(validationUI){
    list.append(button('開発用：架空カードのAI試験対戦',()=>{void startDeveloperDemo();}));
    list.append(button('公式証跡つき参照デッキJSONを開く',()=>{
      openSheet('公式証跡つき参照デッキ', '<p>取込済みの公式参照版IDを指定した2デッキ各60枚のJSONを選んでください。正式採用版の認定とは別の検証対戦です。未対応の印刷版や効果は開始できません。</p><input id="reference-deck-import" type="file" accept="application/json,.json"><p id="reference-import-status" role="status"></p><div id="reference-import-choices" class="menu-list"></div>');
      $('reference-deck-import').onchange=async e=>{
        try{const file=e.target.files?.[0];if(!file)return;if(file.size>1024*1024)throw Error('JSONが大きすぎます');const input=JSON.parse(await file.text()),manifest=resolveStadiumHalves({decks:input.decks},input.referenceIds||{});
          const check=Pokeca.createReferenceValidationMatch(manifest,{referenceIds:input.referenceIds||{},startingBench:{you:[]}});if(!check.ok)throw Error(check.stage);
          $('reference-import-status').textContent='取込可能な公式参照版を確認しました。使用するデッキを選んでください。';$('reference-import-choices').replaceChildren();
          manifest.decks.forEach((deck,i)=>$('reference-import-choices').append(button(deck.name||'デッキ'+(i+1),async()=>{if(!await confirmAction('現在の対戦を保存して、参照デッキの手動準備を始めますか？'))return;chooseReferenceOpening(manifest,i,input.referenceIds||{});})));
        }catch(error){$('reference-import-status').textContent='開始できません：'+error.message;$('reference-import-choices').replaceChildren();}
      };
    }));
    list.append(button('60枚デッキJSONで試験対戦開始',()=>{
      openSheet('60枚デッキの試験対戦',`<p>各カードに verified:true を持つ60枚JSONを入力できます。ただしJSONの自己申告フラグだけでは公式証跡を確認できません。この機能は試験用であり、公式デッキ・本番検証済みとは認定しません。固定2デッキ45種類の本番カード識別は未完了です。</p><label>自分のデッキJSON<input id="match-deck-you" type="file" accept="application/json,.json"></label><label>AIのデッキJSON<input id="match-deck-ai" type="file" accept="application/json,.json"></label><label>先攻プレイヤー<select id="match-first-player"><option value="you">自分が先攻</option><option value="ai">AIが先攻</option></select></label><label><input id="match-auto-bench" type="checkbox" checked> 試験用：初期手札のたねをベンチへ自動配置（最大5匹）</label><div class="menu-list"><button id="match-start-verified">検証して対戦開始</button></div>`);
      $('match-start-verified').onclick=async()=>{
        try{
          const read=async id=>{const file=$(id).files?.[0];if(!file)throw Error('自分とAIの両方のJSONを指定してください');if(file.size>1024*1024)throw Error('デッキJSONが大きすぎます');const data=JSON.parse(await file.text());return Array.isArray(data)?data:data.deck;};
          const you=await read('match-deck-you'),ai=await read('match-deck-ai');
          const result=Pokeca.createMatchFromVerifiedDecks({you,ai,maxOpeningAttempts:100,firstPlayer:$('match-first-player').value,autoBenchBasics:$('match-auto-bench').checked});
          if(!result.ok)throw Error('初期手札にたねポケモンが出ませんでした。'+result.stage);
          if(!await confirmAction('自己申告JSONによる試験対戦を開始しますか？ 公式カードの検証済み判定ではありません。現在の対戦は自動保存されます。'))return;
          if(!await protectBeforeNewMatch())return;const loaded=loadLiveGame(result.game);if(!loaded.ok)throw Error(loaded.errors.join(' / '));
          selected=null;closeSheet();toast('60枚JSONによる試験対戦を開始しました');
          if(view().turnPlayer==='ai'&&aiAutoMode)void runOpponentPracticeTurn();
        }catch(error){toast('対戦開始不可：'+error.message);}
      };
    }));
    }
    list.append(button('公式コード取り込み',()=>{location.href='deck-code-import.html';}));
    if(validationUI)Pokeca.listPracticeScenarios().forEach(({index,label})=>list.append(button(label+'の実証を準備',async()=>{if(await confirmAction('現在の対戦を保存して、新しい実証盤面を準備します。保存失敗時は先に再開用JSONを書き出してください。')){if(!await protectBeforeNewMatch())return;closeSheet();selected=null;clearGesture();const result=loadLiveGame(Pokeca.createPracticeGame(index));if(result.ok){idlePracticeSessionId=port.getSessionId();toast(`実証${index+1}：${label}を準備しました`);}else toast(result.errors.join(' / '));}})));
  };
  // ===== Online async battle (file-exchange lockstep) =====
  const ONLINE_STORAGE_KEY='pokeca-online-session';
  const OB=()=>Pokeca.onlineBattle;
  function onlineSave(){try{if(onlineSession)localStorage.setItem(ONLINE_STORAGE_KEY,JSON.stringify(onlineSession));else localStorage.removeItem(ONLINE_STORAGE_KEY);}catch{}}
  function onlineStored(){try{const v=JSON.parse(localStorage.getItem(ONLINE_STORAGE_KEY)||'null');return v&&v.pkg&&['host','guest'].includes(v.seat)?v:null;}catch{return null;}}
  function onlineNow(){return new Date().toISOString();}
  function onlineFilename(pkg){return 'pokeca-online-'+pkg.matchId+'-'+pkg.actions.length+'.json';}
  // The continuation travels mainly as a copy-paste string: the same
  // package JSON encoded as base64url with a marker prefix, so it can be
  // pasted through LINE or chat like the realtime connection code.
  // Saving/sharing the JSON data stays available as a fallback.
  const ONLINE_CODE_PREFIX='POKECA-BATTLE-1:';
  function onlineEncodeCode(pkg){
    const bytes=new TextEncoder().encode(JSON.stringify(pkg));
    let binary='';const chunk=0x8000;
    for(let i=0;i<bytes.length;i+=chunk)binary+=String.fromCharCode(...bytes.subarray(i,i+chunk));
    return ONLINE_CODE_PREFIX+btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  function onlineDecodeCode(text){
    const raw=String(text||'').trim();
    if(!raw)throw Error('文字列が空です。相手から受け取った文字列を貼り付けてください');
    if(raw.startsWith('{')){try{return JSON.parse(raw);}catch{throw Error('文字列が壊れているか、途中までしか貼れていません。最初から最後まで貼り直してください');}}
    const body=raw.startsWith(ONLINE_CODE_PREFIX)?raw.slice(ONLINE_CODE_PREFIX.length):raw;
    const compact=body.replace(/\s+/g,'');
    if(!/^[A-Za-z0-9_-]+$/.test(compact))throw Error('この文字列は対戦の続きの文字列ではないようです。相手から受け取った文字列を貼り直してください');
    try{
      const b64=compact.replace(/-/g,'+').replace(/_/g,'/');
      const binary=atob(b64+'='.repeat((4-b64.length%4)%4));
      const bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    }catch{throw Error('文字列が壊れているか、途中までしか貼れていません。最初から最後まで貼り直してください');}
  }
  function onlinePlainError(error){
    const message=String(error?.message||error||'');
    if(message.includes('ONLINE_VERSION')||message.includes('ONLINE_ENGINE_CONTRACT')||message.includes('ONLINE_CATALOG_MISMATCH'))return 'アプリの版が合わないため取り込めません。両方とも最新版に更新してから、もう一度送り直してください';
    if(message.includes('ONLINE_HASH')||message.includes('ONLINE_INITIAL_HASH')||message.includes('ONLINE_HEAD_HASH')||message.includes('ONLINE_ILLEGAL_ACTION')||message.includes('ONLINE_ACTOR_MISMATCH'))return '対戦の記録が食い違っています。最新の文字列を送り合って確認してください';
    if(message.startsWith('ONLINE_'))return 'この文字列は対戦の続きとして使えません。相手から受け取った最新の文字列を貼り直してください';
    return message;
  }
  function onlineSeatPlayer(seat){return seat==='host'?OB().HOST:OB().GUEST;}
  function onlineRecordAction(action,beforeHash){
    const ob=OB();
    if(beforeHash!==onlineSession.pkg.headHash){
      if(onlineSession.mode==='realtime'){toast('通信対戦の状態が一致しません。最新の文字列を取り込み直してください');onlineSession=null;onlineSave();return;}
      // String-exchange battles recover by importing the opponent's latest
      // string; keep the stored session so the battle is not orphaned.
      toast('通信対戦の状態が一致しません。最新の文字列を取り込み直してください');
      setTimeout(()=>onlineImportSheet(),0);
      return;
    }
    try{
      const canonicalState=ob.toCanonicalState(port.getSnapshot(),onlineSession.seat);
      onlineSession={...onlineSession,pkg:ob.appendCanonicalAction(onlineSession.pkg,onlineSeatPlayer(onlineSession.seat),ob.toCanonicalAction(action,onlineSession.seat),canonicalState,onlineNow())};
      onlineSave();
      if(canonicalState.status==='finished'&&learningClient)void learningClient.finishOnline(onlineSession.pkg,window.PokecaMobileBuild).then(()=>learningClient.flush()).catch(()=>{});
      const actor=canonicalState.status==='finished'?null:ob.actorOf(canonicalState);
      if(onlineSession.mode==='realtime'){
        rtcSendLocal();
        if(canonicalState.status==='finished')toast('対戦が終了しました');
        return;
      }
      // Defer: choice-sheet handlers close the sheet right after dispatch
      // returns, which would hide the export prompt opened synchronously.
      if(canonicalState.status==='finished'){toast('対戦が終了しました。結果を相手に送ってください');setTimeout(()=>onlineExportSheet('対戦終了：結果の文字列を相手に送ってください'),0);}
      else if(actor!==onlineSeatPlayer(onlineSession.seat))setTimeout(()=>onlineExportSheet('相手の番です。対戦の続きの文字列を相手に送ってください'),0);
    }catch(error){toast('通信対戦の記録に失敗しました：'+error.message);}
  }
  async function onlineConcede(){
    if(!onlineSession||game.status!=='active')return;
    if(!await confirmAction(onlineSession.mode==='realtime'?'通信対戦を投了しますか？':'通信対戦を投了しますか？ 投了を記録した文字列を相手に送る必要があります。'))return;
    try{
      const ob=OB(),player=onlineSeatPlayer(onlineSession.seat);
      const canonicalState=ob.toCanonicalState(port.getSnapshot(),onlineSession.seat);
      ob.applyConcession(canonicalState,player);
      onlineSession={...onlineSession,pkg:ob.appendCanonicalAction(onlineSession.pkg,player,{type:'concede'},canonicalState,onlineNow())};
      onlineSave();
      await onlineLoad(onlineSession.pkg,onlineSession.seat,{protect:false});
      if(onlineSession.mode==='realtime'){rtcSendLocal();toast('投了しました');return;}
      toast('投了しました。結果の文字列を相手に送ってください');
      onlineExportSheet('投了しました。結果の文字列を相手に送ってください');
    }catch(error){toast('投了できません：'+error.message);}
  }
  function onlineReattach(){
    const stored=onlineStored();if(!stored)return;
    try{
      const ob=OB();ob.validatePackage(stored.pkg);
      if(stored.pkg.stage==='invitation')return;
      if(ob.canonicalHashOfLocal(port.getSnapshot(),stored.seat)!==stored.pkg.headHash)return;
      // Reload through loadGame so the restored object is not marked as a
      // live-coin game (online coins must stay on the seeded RNG).
      const reloaded=port.loadGame(port.getSnapshot());if(!reloaded.ok)return;
      onlineSession=stored;aiAutoMode=false;
      if(stored.mode==='realtime'){rtcEnsureSession(stored.seat);rtc.session.setPackage(stored.pkg);}
      render();
      // A page reload (or the OS killing and reopening the app) restores
      // the board but silently drops the connection: without a prompt the
      // battle screen just sits there, unconnected, with no way forward.
      // Surface the recovery dialog right away on the battle screen.
      if(stored.mode==='realtime'&&stored.pkg.stage==='playing')showResume();
    }catch{}
  }
  // Rebuild receipts locally from the verified action chain. No DOM, timer,
  // session storage or network changes while the package is being validated.
  function onlineReplayFrames(pkg,seat,cursor){
    const ob=OB(),key=seat+'/'+pkg.matchId+'/'+pkg.initialHash;
    const continued=cursor?.key===key&&cursor.count<=pkg.actions.length&&
      (cursor.count?pkg.actions[cursor.count-1].hashAfter:pkg.initialHash)===cursor.hash;
    const start=continued?cursor.count:Math.max(0,pkg.actions.length-12);
    const frames=[];
    const {game:canonical}=ob.replay(pkg,{
      capture:entry=>entry.seq>start&&entry.player!==onlineSeatPlayer(seat),
      observe(entry,prior,current){
        try{
          const before=ob.toLocalState(prior,seat),after=ob.toLocalState(current,seat);
          const action=ob.toCanonicalAction(entry.action,seat);
          const publicView=state=>Pokeca.createUIPort({getGame:()=>state}).getView('you');
          const title=opponentActionTitle(action,before);
          const delta=publicBoardDelta(publicView(before),publicView(after),after);
          if(action.type==='use_ability'){
            const ids=new Set([...(action.targetIds||[]),...(action.selections?.target||[]),...(action.selections?.attachTo||[])]);
            const targets=before.players.flatMap(p=>[p.active,...p.bench]).filter(c=>c&&ids.has(idOf(c)));
            if(targets.length)title.label+=' → '+targets.map(c=>c.name).join('、');
          }
          frames.push({...title,text:delta.text,resultGroups:delta.groups});
        }catch(error){console.warn('通信対戦の行動表示をスキップ',error.name);}
      }
    });
    return {canonical,frames,continued,cursor:{key,count:pkg.actions.length,hash:pkg.headHash}};
  }
  let onlineCursor=null,onlineTimer=null;
  const onlineQueue=[];
  function presentOnlineFrames(batch){
    if(!batch.continued){
      clearTimeout(onlineTimer);onlineTimer=null;onlineQueue.length=0;
      const node=$('opponent-action-replay');
      if(node?.dataset.online){node.hidden=true;node.replaceChildren();delete node.dataset.online;}
    }
    onlineCursor=batch.cursor;
    onlineQueue.push(...batch.frames);
    if(onlineTimer||!onlineQueue.length)return;
    function advance(){
      onlineTimer=null;
      if(opponentReplay||!onlineSession||onlineCursor.key!==onlineSession.seat+'/'+onlineSession.pkg.matchId+'/'+onlineSession.pkg.initialHash){
        onlineQueue.length=0;
        const old=$('opponent-action-replay');
        if(old?.dataset.online){old.hidden=true;old.replaceChildren();delete old.dataset.online;}
        return;
      }
      const node=opponentReplayNode(),frame=onlineQueue.shift();
      if(!frame){node.hidden=true;node.replaceChildren();delete node.dataset.online;return;}
      node.dataset.online='true';
      frame.speed=opponentReplaySpeed;
      const lines=[frame.name,frame.label,frame.text];
      for(const phase of ['name','action','result'])paintOpponentReplayStage(frame,phase,lines);
      onlineTimer=setTimeout(advance,onlineQueue.length>2?1800:3200);
    }
    advance();
  }
  async function onlineLoad(pkg,seat,{protect=true}={}){
    const ob=OB();
    const batch=onlineReplayFrames(pkg,seat,onlineCursor),canonical=batch.canonical;
    if(protect&&!await protectBeforeNewMatch())return false;
    const loaded=port.loadGame(ob.toLocalState(canonical,seat));
    if(!loaded.ok)throw Error(loaded.errors.join(' / '));
    if(ob.canonicalHashOfLocal(port.getSnapshot(),seat)!==pkg.headHash)throw Error('盤面の照合に失敗しました');
    onlineSession={pkg,seat,mode:onlineSession?.mode||'file'};aiAutoMode=false;onlineSave();
    selected=null;clearGesture();closeSheet();render();
    location.hash='#battle';
    presentOnlineFrames(batch);
    return true;
  }
  async function onlineRoute(pkg,seat){
    const ob=OB();
    if(pkg.stage==='accepted'){
      onlineSession={pkg,seat,mode:onlineSession?.mode||'file'};onlineSave();
      if(seat==='host')onlineHostFinalizeFlow(pkg,onlineSession.mode);
      else onlineExportSheet('参加応答ファイルができました。ホストに送ってください');
      return;
    }
    const {nextActor,finished,winner}=ob.replay(pkg);
    onlineSession={pkg,seat,mode:onlineSession?.mode||'file'};onlineSave();
    if(finished){
      await onlineLoad(pkg,seat);
      toast(winner===onlineSeatPlayer(seat)?'通信対戦：あなたの勝ちです':'通信対戦：相手の勝ちです');
      return;
    }
    if(ob.seatOf(nextActor)===seat){
      await onlineLoad(pkg,seat);
      toast('あなたの番です');
    }else{
      await onlineLoad(pkg,seat);
      onlineWaitingSheet(pkg,seat);
    }
  }
  // Deck names often reveal the deck's contents, so the opponent's deck name
  // is never shown. The viewer's own deck name is resolved locally by deck id
  // (shared packages carry only a generic label).
  function onlineOwnDeckName(pkg,seat){
    try{
      const own=pkg.decks[seat];
      const found=window.PokecaSavedDecks?.read().decks.find(d=>d.id===own.id);
      if(found?.name)return found.name;
      return own.name&&own.name!=='デッキ'?own.name:'あなたのデッキ';
    }catch{return 'あなたのデッキ';}
  }
  function onlineMatchupLine(pkg,seat){
    const opp=pkg.decks[seat==='host'?'guest':'host'];
    return 'あなた：'+onlineOwnDeckName(pkg,seat)+' 対 '+(opp?'相手のデッキ':'（相手の参加待ち）');
  }
  function onlineStatusLine(pkg,seat){
    if(pkg.stage==='accepted')return seat==='host'?'あなたの配置待ちです':'相手の配置待ちです';
    try{
      const {game,nextActor,finished,winner}=OB().replay(pkg);
      if(finished)return '対戦終了：'+(winner===onlineSeatPlayer(seat)?'あなたの勝ち':'相手の勝ち');
      return 'ターン'+game.turnNumber+'・'+(OB().seatOf(nextActor)===seat?'あなたの番':'相手の番（文字列待ち）')+'・'+pkg.actions.length+'手';
    }catch(error){return '状態を確認できません：'+error.message;}
  }
  function onlineExportSheet(message){
    if(!onlineSession)return;
    const pkg=onlineSession.pkg,seat=onlineSession.seat;
    const invitation=pkg.stage==='invitation';
    const code=onlineEncodeCode(pkg);
    openSheet(invitation?'相手に送る招待の文字列':'対戦の続きを送る',`<ol class="rtc-steps"><li class="now">1 文字列を送る</li><li>2 相手が手を打つ</li><li>3 返ってきた文字列を取り込む</li></ol><p>${esc(message)}</p><p>${esc(onlineStatusLine(pkg,seat))}</p><label class="rtc-field">相手に送る文字列<textarea id="online-code-out" rows="5" readonly>${esc(code)}</textarea></label><div class="menu-list"><button type="button" id="online-code-copy" class="primary rtc-big">文字列をコピーする</button><button type="button" id="online-code-share" class="rtc-big">文字列を共有する（LINEなど）</button></div><p id="online-code-note" role="status">コピーした文字列を、LINEなどで相手に送ってください。相手が取り込んで手を打つと、続きの文字列が戻ってきます。</p><details class="rtc-raw"><summary>うまくいかないとき（データとして保存する）</summary><p class="rtc-help">保存を選ぶと、スマホのダウンロードフォルダに入ります。相手は「対戦の続きを取り込む」からそのデータを選べます。</p><div class="menu-list"><button type="button" id="online-share">データとして共有する</button><button type="button" id="online-download">データとして保存する</button></div></details><div class="menu-list"><button type="button" id="online-view">盤面を見る</button></div>`);
    const selectCode=()=>{const area=$('online-code-out');area.focus();area.select();if(area.setSelectionRange)area.setSelectionRange(0,area.value.length);};
    $('online-code-out').onclick=selectCode;
    $('online-code-copy').onclick=async()=>{
      const ok=await rtcCopyText(code,$('online-code-out'));
      if(ok){toast('文字列をコピーしました');$('online-code-note').textContent='コピーしました。LINEなどで相手に送ってください。';}
      else{selectCode();$('online-code-note').textContent='自動でコピーできませんでした。文字列を長押しで選択してコピーしてください。';toast('文字列を長押しで選択してコピーしてください');}
    };
    $('online-code-share').onclick=async()=>{
      try{
        if(!navigator.share){const ok=await rtcCopyText(code,$('online-code-out'));if(ok){toast('文字列をコピーしました');$('online-code-note').textContent='コピーしました。LINEなどで相手に送ってください。';}else{selectCode();$('online-code-note').textContent='自動でコピーできませんでした。文字列を長押しで選択してコピーしてください。';}return;}
        await navigator.share({title:'ポケカ通信対戦',text:(invitation?'通信対戦の招待の文字列です。アプリの「対戦の続きを取り込む」に貼り付けてください。':'対戦の続きの文字列です。アプリの「対戦の続きを取り込む」に貼り付けてください。')+'\n'+code});
      }catch(error){if(error?.name!=='AbortError')toast('共有できません：'+error.message);}
    };
    $('online-download').onclick=()=>{downloadJSON(pkg,onlineFilename(pkg));toast('対戦の続きのデータを保存しました。ダウンロードフォルダを確認してください');};
    $('online-share').onclick=async()=>{
      try{
        const file=new File([JSON.stringify(pkg,null,2)],onlineFilename(pkg),{type:'application/json'});
        if(!navigator.share||!navigator.canShare?.({files:[file]})){downloadJSON(pkg,onlineFilename(pkg));toast('データの共有に対応していないため保存しました。ダウンロードフォルダを確認してください');return;}
        await navigator.share({files:[file],title:'ポケカ通信対戦の続き'});
      }catch(error){if(error?.name!=='AbortError')toast('共有できません：'+error.message);}
    };
    $('online-view').onclick=async()=>{try{await onlineLoad(pkg,seat);if(OB().seatOf(OB().replay(pkg).nextActor)!==seat&&pkg.stage==='playing')toast('相手の番です。盤面の確認のみできます');}catch(error){toast(error.message);}};
  }
  function onlineWaitingSheet(pkg,seat){
    openSheet('対戦の続きを送る',`<ol class="rtc-steps"><li class="now">1 文字列を送る</li><li>2 相手が手を打つ</li><li>3 返ってきた文字列を取り込む</li></ol><p>相手の番です。まず「対戦の続きを送る」を押して、文字列を相手に送ってください。</p><p>相手から続きの文字列が届いたら、「対戦の続きを取り込む」から貼り付けてください。</p><p>${esc(onlineStatusLine(pkg,seat))}</p><div class="menu-list"><button type="button" id="online-wait-export" class="primary rtc-big">対戦の続きを送る</button><button type="button" id="online-wait-import" class="rtc-big">対戦の続きを取り込む</button><button type="button" id="online-wait-view">盤面を見る</button></div>`);
    $('online-wait-view').onclick=async()=>{try{await onlineLoad(pkg,seat);toast('相手の番です。盤面の確認のみできます');}catch(error){toast(error.message);}};
    $('online-wait-import').onclick=()=>onlineImportSheet();
    $('online-wait-export').onclick=()=>{onlineSession={pkg,seat};onlineSave();onlineExportSheet('対戦の続きの文字列を相手に送ってください');};
  }
  function onlineStoredFinished(stored){try{return !!stored&&stored.pkg.stage!=='invitation'&&OB().replay(stored.pkg).finished;}catch{return false;}}
  function onlineMenu(){
    if(learningIdle())void warmLearningProfile();
    const stored=onlineSession||onlineStored();
    const finished=onlineStoredFinished(stored);
    const status=stored?`<p>${finished?'終了した対戦':'進行中'}：${esc(onlineMatchupLine(stored.pkg,stored.seat))}／あなたは${stored.seat==='host'?'ホスト':'ゲスト'}</p><p>${esc(stored.pkg.stage==='invitation'?'相手の参加待ちです。「対戦の続きを送る」から招待の文字列を相手に送ってください':onlineStatusLine(stored.pkg,stored.seat))}</p>`:'<p>離れた相手と対戦できます。サーバーは使いません。</p>';
    // The string-exchange creation entry is hidden: realtime is the
    // supported way to start an online battle. The string-exchange code
    // stays so battles already in progress can be resumed and finished;
    // their import entry appears only while such a battle exists.
    const stringContinuation=!!stored&&stored.mode!=='realtime'&&!finished;
    openSheet('通信対戦',`${status}<div class="menu-list">${stored?`<button type="button" id="online-resume" class="primary">${finished?'結果を見る':'進行中の対戦を開く'}</button>`:''}<button type="button" id="online-realtime" class="primary rtc-big">リアルタイム対戦（その場で対戦）</button>${stringContinuation?'<button type="button" id="online-import">対戦の続きを取り込む</button>':''}${stored?`<button type="button" id="online-discard">${finished?'終了した対戦のデータを消す':'進行中の通信対戦を破棄する'}</button>`:''}</div><p class="rtc-help">リアルタイム対戦は、リンクを送り合ってその場で対戦できます。</p>`);
    if(stored)$('online-resume').onclick=async()=>{try{if(stored.mode==='realtime'){rtcMenu();return;}if(stored.pkg.stage==='invitation'){onlineSession=stored;onlineSave();onlineExportSheet('招待の文字列を相手に送ってください');}else await onlineRoute(stored.pkg,stored.seat);}catch(error){toast(error.message);}};
    $('online-realtime').onclick=()=>rtcMenu();
    if(stringContinuation)$('online-import').onclick=()=>onlineImportSheet();
    if(stored)$('online-discard').onclick=async()=>{if(finished){if(!await confirmAction('終了した対戦のデータを消しますか？ 対戦ログも残りません。'))return;await clearFinishedBattleData();toast('対戦データを消しました');closeSheet();return;}if(!await confirmAction('進行中の通信対戦を破棄しますか？ 相手との対戦は続けられなくなります。'))return;await clearFinishedBattleData();toast('通信対戦を破棄しました');closeSheet();};
  }
  async function onlineDeckSpec(deck){
    const {cards,plans}=await window.PokecaSavedDecks.loadCatalog();
    const diagnosis=window.PokecaSavedDecks.diagnoseDeck(deck,cards,plans);
    if(diagnosis.issues.length)throw Error(deck.name+'：未対応カードがあります（'+diagnosis.issues.map(i=>i.name).join('／')+'）');
    const entries=window.PokecaSavedDecks.matchEntries(deck,cards,plans);
    return resolveStadiumHalves({decks:[{id:deck.id,name:deck.name,cards:entries}]}).decks[0];
  }
  function deckPickArt(card){
    // Resolve through the verified image registry first, then the catalog
    // URL deck-home already uses. A missing or broken image leaves the
    // button fully usable with its name and count.
    const print={officialCardId:card.id,name:card.name,set:card.pack,cardNumber:card.number};
    const src=window.PokecaImageResolver?.resolvePreview(print)||card.url||'';
    if(!src)return null;
    const img=document.createElement('img');
    img.src=src;img.alt=card.name;img.loading='lazy';img.draggable=false;
    img.onerror=()=>{img.remove();};
    return img;
  }
  function onlineDeckPicker(title,onPick){
    const saved=window.PokecaSavedDecks;
    const decks=saved.read().decks;
    openSheet(title,'<p>対戦に使うデッキを押してください。押すと次の画面へ進みます。</p><div class="menu-list" id="online-deck-list"></div><p id="online-deck-status" role="status"></p>');
    const list=$('online-deck-list');
    if(!decks.length){$('online-deck-status').textContent='保存済みデッキがありません。先にデッキを作成してください。';return;}
    const artSlots=[];
    for(const deck of decks){
      const pick=document.createElement('button');
      pick.type='button';pick.className='deck-pick rtc-big';
      pick.innerHTML='<span class="deck-pick-art" aria-hidden="true"></span><span class="deck-pick-text"><strong>'+esc(deck.name)+'</strong><span class="deck-pick-meta">'+saved.total(deck)+'/60枚</span></span>';
      pick.onclick=async()=>{
        try{for(const b of list.querySelectorAll('button'))b.disabled=true;$('online-deck-status').textContent='「'+deck.name+'」を確認中…';const spec=await onlineDeckSpec(deck);await onPick(spec);}
        catch(error){for(const b of list.querySelectorAll('button'))b.disabled=false;$('online-deck-status').textContent='このデッキは使えません：'+error.message;}
      };
      list.append(pick);
      artSlots.push({deck,art:pick.querySelector('.deck-pick-art'),meta:pick.querySelector('.deck-pick-meta')});
    }
    // Representative art is decorative: fill it in once the catalog is
    // ready, without delaying or blocking deck selection. One retry covers
    // transient fetch failures on busy devices.
    const fillArt=attempt=>saved.loadCatalog().then(({cards,plans})=>{
      for(const {deck,art,meta} of artSlots){
        if(!art.isConnected)continue;
        const rep=saved.representative(deck,cards,plans);
        if(!rep)continue;
        const img=deckPickArt(rep);
        if(img)art.append(img);
        meta.textContent=saved.total(deck)+'/60枚・代表：'+rep.name;
      }
    }).catch(()=>{if(attempt<1)setTimeout(()=>fillArt(attempt+1),800);});
    fillArt(0);
  }
  // Official opening flow on the battle screen:
  //   1. declare mulligans (each Basic-less hand is revealed to the opponent)
  //   2. choose the bonus draw (with the reason shown)
  //   3. place Active/Bench from the kept seven plus bonus cards
  // Battle-screen setup: coin/first-player, mulligan declarations with
  // revealed hands, bonus draw, then placement — all on a battle-screen
  // layout (opponent zone, stadium, own zone, hand), not a chain of
  // sheets. cfg.prepare(firstPlayer) supplies the deterministic setup
  // data once the first player is known.
  function battleSetupScreen(cfg){
    closeSheet();
    document.getElementById('battle-setup-screen')?.remove();
    const openingActiveAllowed=c=>c.kind==='pokemon'&&(c.basic===true||Pokeca.getReferenceEffectRecord(c)?.abilities?.some(a=>a.plan?.mechanic==='PASSIVE_OPENING_ACTIVE_EXCEPTION'));
    const screen=document.createElement('div');
    screen.id='battle-setup-screen';screen.className='setup-screen';screen.setAttribute('role','dialog');screen.setAttribute('aria-label',cfg.title);
    screen.innerHTML=`<header class="setup-head"><strong>${esc(cfg.title)}</strong><span id="setup-step"></span>${cfg.onCancel?'<button type="button" id="setup-cancel">準備をやめる</button>':''}</header>
    <section class="setup-zone setup-opponent"><h3>${esc(cfg.opponentLabel)}</h3><p id="setup-opponent-info"></p><div id="setup-opponent-board" class="setup-board"></div><div id="setup-opponent-reveals"></div></section>
    <div class="setup-stadium">STADIUM</div>
    <section class="setup-zone setup-own"><h3>自分</h3><div id="setup-own-board" class="setup-board"></div></section>
    <section class="setup-guide"><div id="setup-coin"></div><p id="setup-guide-text" role="status"></p><div id="setup-actions" class="menu-list"></div></section>
    <section class="setup-hand"><h3 id="setup-hand-title">手札</h3><div id="setup-hand-cards" class="setup-hand-cards"></div></section>`;
    document.body.append(screen);
    const el=id=>screen.querySelector('#'+id);
    if(cfg.onCancel)el('setup-cancel').onclick=()=>{screen.remove();cfg.onCancel();};
    const cardTile=(card,{position='',bonus=false,disabled=false}={})=>{
      const tile=document.createElement('button');
      tile.type='button';tile.className='setup-card';tile.dataset.setupCard=card.id;
      tile.dataset.position=position;tile.disabled=disabled;
      tile.setAttribute('aria-label',battleCardName(card)+(position?'、'+position:'')+(bonus?'、追加ドロー':''));
      tile.innerHTML='<span class="setup-card-art">'+cardArt(card)+'</span><span class="setup-card-name">'+esc(battleCardName(card))+'</span>'+(position?'<span class="setup-card-position">'+esc(position)+'</span>':'')+(bonus?'<span class="setup-card-bonus">追加</span>':'');
      return tile;
    };
    const slotHtml=(card,label)=>card?('<span class="setup-slot filled"><span class="setup-card-art">'+cardArt(card)+'</span><span class="setup-card-name">'+esc(battleCardName(card))+'</span></span>'):('<span class="setup-slot">'+esc(label)+'</span>');
    const paintBoard=(host,placement,revealed)=>{
      const bench=placement?.bench||[];
      host.innerHTML='<div class="setup-active">'+slotHtml(revealed?placement?.active:null,placement?'配置済み':'バトル場')+'</div><div class="setup-bench">'+Array.from({length:5},(_,i)=>slotHtml(revealed?bench[i]:null,(revealed||!placement)?'ベンチ':'配置済み')).join('')+'</div>';
    };
    const state={firstPlayer:cfg.firstPlayer||null,data:null,attemptIndex:0,declared:0,bonusDraw:0,activeId:null,benchIds:new Set(),mode:'active'};
    let starting=false;
    const finish=()=>{
      if(starting)return;
      starting=true;
      const setup={firstPlayer:state.firstPlayer,mulligans:state.declared,bonusDraw:state.bonusDraw,placement:cfg.placementRequired===false?null:{active:state.activeId,bench:[...state.benchIds]}};
      if(!cfg.awaitDone){screen.remove();cfg.onDone(setup);return;}
      // The previous match is still underneath while release/profile checks run.
      // Keep it covered and prevent duplicate starts until the new match commits.
      screen.setAttribute('aria-busy','true');
      screen.querySelectorAll('button').forEach(button=>button.disabled=true);
      el('setup-guide-text').textContent='最新版と学習内容を確認しています…';
      Promise.resolve().then(()=>cfg.onDone(setup)).catch(error=>toast('対戦準備エラー：'+error.message)).finally(()=>screen.remove());
    };
    const steps=()=>{
      const list=[];
      if(cfg.firstPlayerStep)list.push(['first','先攻・後攻']);
      if(cfg.revealOnly){list.push(['revealPlacement','配置の公開']);return list;}
      if(!cfg.skipDeclare)list.push(['declare','引き直し']);
      if(state.data?.opponentReveals?.length)list.push(['reveal','相手の引き直し']);
      if(state.data?.bonusMax>0)list.push(['bonus','追加ドロー']);
      if(cfg.placementRequired!==false)list.push(['placement','配置']);
      if(state.data?.opponentPlacement)list.push(['revealPlacement','配置の公開']);
      return list;
    };
    const setStep=(key)=>{
      const list=steps(),index=list.findIndex(([k])=>k===key);
      el('setup-step').textContent=list.map(([k,label],i)=>(i===index?'▶':'')+(i+1)+' '+label).join(' → ');
    };
    const opponentInfo=()=>{
      const d=state.data;
      if(!d)return '';
      const parts=[];
      if(d.opponentMulligans!==null&&d.opponentMulligans!==undefined)parts.push('引き直し：'+d.opponentMulligans+'回');
      if(d.opponentPlacement)parts.push('配置済み');
      return parts.join('・');
    };
    const paintOpponent=(revealed)=>{
      el('setup-opponent-info').textContent=opponentInfo();
      paintBoard(el('setup-opponent-board'),state.data?.opponentPlacement||null,revealed);
    };
    // Keep the first/second outcome readable until the battle starts
    // without covering anything: the toss display shrinks to a compact
    // in-flow summary in the guide area, and flows without a local
    // toss (online guest/finalize) show the same small summary line.
    const paintFirstSummary=()=>{
      const host=el('setup-coin');
      const node=host.querySelector(':scope > .coin-result-overlay');
      if(node){node.classList.add('coin-result-compact');return;}
      if(!state.firstPlayer)return;
      host.innerHTML='';
      const bar=document.createElement('div');
      bar.className='setup-first-summary';
      bar.textContent='開始順：'+(state.firstPlayer==='you'?'自分が先攻':'相手が先攻');
      host.append(bar);
    };
    const paintOwn=()=>{
      const pool=state.data?state.data.poolFor(state.bonusDraw):[];
      const byId=new Map(pool.map(c=>[c.id,c]));
      paintBoard(el('setup-own-board'),state.activeId?{active:byId.get(state.activeId),bench:[...state.benchIds].map(id=>byId.get(id))}:null,true);
    };
    const showHand=(cards,{interactive=false,bonusIds=new Set()}={})=>{
      const host=el('setup-hand-cards');host.innerHTML='';
      el('setup-hand-title').textContent='手札（'+cards.length+'枚）';
      for(const card of cards){
        const position=state.activeId===card.id?'バトル場':state.benchIds.has(card.id)?'ベンチ':'';
        const basic=card.kind==='pokemon'&&card.basic===true;
        const tile=cardTile(card,{position,bonus:bonusIds.has(card.id),disabled:!interactive||(state.mode==='active'?!openingActiveAllowed(card):!basic)||(state.mode==='bench'&&!state.benchIds.has(card.id)&&state.benchIds.size>=5)});
        if(interactive)tile.onclick=()=>{
          if(state.mode==='active'){
            if(state.activeId===card.id)state.activeId=null;
            else{state.benchIds.delete(card.id);state.activeId=card.id;state.mode='bench';}
          }else if(state.benchIds.has(card.id))state.benchIds.delete(card.id);
          else if(state.benchIds.size<5){if(state.activeId===card.id)state.activeId=null;state.benchIds.add(card.id);}
          stepPlacement();
        };
        host.append(tile);
      }
    };
    const actions=(buttons)=>{
      const host=el('setup-actions');host.innerHTML='';
      for(const [label,fn,opts={}] of buttons){
        const b=document.createElement('button');b.type='button';b.textContent=label;
        if(opts.id)b.id=opts.id;if(opts.primary)b.className='primary rtc-big';b.disabled=!!opts.disabled;
        if(opts.data)for(const [k,v] of Object.entries(opts.data))b.dataset[k]=v;
        b.onclick=fn;host.append(b);
      }
    };
    const prepare=()=>{
      try{state.data=cfg.prepare(state.firstPlayer);}
      catch(error){screen.remove();toast('対戦準備エラー：'+error.message);return false;}
      return true;
    };
    const stepFirst=()=>{
      setStep('first');paintOpponent(false);paintOwn();showHand([]);
      el('setup-guide-text').textContent='先攻・後攻を決めます。';
      const choose=(firstPlayer,coinHeads)=>{
        state.firstPlayer=firstPlayer;
        const result=firstPlayer==='you'?'自分が先攻':'相手が先攻';
        const proceed=()=>{if(prepare())stepDeclare();};
        if(coinHeads!==null&&coinHeads!==undefined){
          el('setup-guide-text').textContent='コイントス中…';
          const shown=showCoinResults([coinHeads],'先攻・後攻のコイントス',result,el('setup-coin'));
          el('setup-coin').scrollIntoView({block:'center'});
          shown.finished.then(()=>{state.firstSummary='コイントスの結果：'+result;paintFirstSummary();proceed();});
        }else{state.firstSummary='開始順：'+result;paintFirstSummary();proceed();}
      };
      actions([
        ['コイントスで決める',()=>{const heads=cfg.coin?cfg.coin():Math.random()<0.5;choose(heads?'you':'ai',heads);},{id:'setup-first-coin',primary:true}],
        ['自分が先攻',()=>choose('you',null),{id:'setup-first-you'}],
        ['相手が先攻',()=>choose('ai',null),{id:'setup-first-opponent'}]
      ]);
    };
    const stepDeclare=()=>{
      setStep('declare');paintOpponent(false);paintOwn();
      const hand=state.data.attempts[state.attemptIndex];
      const hasBasic=hand.some(openingActiveAllowed);
      showHand(hand);
      el('setup-guide-text').textContent=(state.attemptIndex===0&&state.firstSummary?state.firstSummary+'。':'')+(state.attemptIndex===0?'最初の手札です。':'引き直し'+state.attemptIndex+'回目の手札です。')+(hasBasic?'たねポケモンがいます。この手札で進みます。':'手札にたねポケモンがいません。この手札を相手に見せて引き直してください。');
      actions(hasBasic
        ?[['この手札で進む',()=>{state.declared=state.attemptIndex;stepReveal();},{id:'mulligan-keep',primary:true}]]
        :[['たねポケモンがいないので引き直す',()=>{state.attemptIndex++;stepDeclare();},{id:'mulligan-declare',primary:true}]]);
    };
    const stepReveal=()=>{
      const reveals=state.data.opponentReveals||[];
      if(!reveals.length){stepBonus();return;}
      setStep('reveal');paintOpponent(false);
      el('setup-opponent-reveals').innerHTML=reveals.map((hand,i)=>'<p>'+esc(cfg.opponentLabel)+'が引き直した手札'+(reveals.length>1?'（'+(i+1)+'回目）':'')+'</p><div class="setup-reveal-cards">'+hand.map(card=>'<span class="setup-card"><span class="setup-card-art">'+cardArt(card)+'</span><span class="setup-card-name">'+esc(battleCardName(card))+'</span></span>').join('')+'</div>').join('');
      el('setup-guide-text').textContent=cfg.opponentLabel+'が、たねポケモンがいない手札を見せて引き直しました。';
      screen.scrollTop=0;
      actions([['確認した',()=>{el('setup-opponent-reveals').innerHTML='';stepBonus();},{id:'setup-reveal-ok',primary:true}]]);
    };
    const stepBonus=()=>{
      const max=state.data.bonusMax||0;
      if(!max){state.bonusDraw=0;stepPlacement();return;}
      setStep('bonus');paintOpponent(false);paintOwn();
      showHand(state.data.attempts[state.data.attempts.length-1]);
      el('setup-guide-text').textContent=cfg.opponentLabel+'が'+state.data.opponentMulligans+'回引き直したため、追加で'+max+'枚まで引けます。引いたカードは配置にも使えます。';
      actions(Array.from({length:max+1},(_,n)=>[n+'枚引く',()=>{state.bonusDraw=n;stepPlacement();},{data:{bonusDraw:String(n)}}]));
    };
    const stepPlacement=()=>{
      if(cfg.placementRequired===false){finish();return;}
      setStep('placement');paintOpponent(false);paintOwn();
      const pool=state.data.poolFor(state.bonusDraw);
      const bonusIds=new Set(pool.slice(7).map(c=>c.id));
      showHand(pool,{interactive:true,bonusIds});
      el('setup-guide-text').textContent=!state.activeId?'バトル場に出すたねポケモンを1匹タップしてください（必須）':state.mode==='bench'?'ベンチに出したいポケモンをタップしてください（出さなくてもOK）':'バトル場を変更できます';
      actions([
        ['バトル場を選ぶ',()=>{state.mode='active';stepPlacement();},{id:'setup-mode-active'}],
        ['ベンチを選ぶ',()=>{state.mode='bench';stepPlacement();},{id:'setup-mode-bench'}],
        ['やり直す',()=>{state.activeId=null;state.benchIds.clear();state.mode='active';stepPlacement();},{id:'setup-clear'}],
        [state.activeId?'配置を確定':'バトル場を選んでください',()=>{if(state.activeId)stepRevealPlacement();},{id:'setup-confirm',primary:true,disabled:!state.activeId}]
      ]);
    };
    const stepRevealPlacement=()=>{
      if(!state.data.opponentPlacement){finish();return;}
      setStep('revealPlacement');paintOpponent(true);paintOwn();
      el('setup-guide-text').textContent=cfg.opponentLabel+'の配置です。';
      actions([[cfg.confirmLabel||'対戦開始',()=>finish(),{id:'setup-start',primary:true}]]);
    };
    if(cfg.revealOnly){
      if(prepare()){paintFirstSummary();state.activeId=cfg.ownPlacement?.active||null;state.benchIds=new Set(cfg.ownPlacement?.bench||[]);state.bonusDraw=cfg.ownBonusDraw||0;stepRevealPlacement();}
    }else if(cfg.firstPlayerStep)stepFirst();
    else if(prepare()){
      paintFirstSummary();
      if(cfg.skipDeclare){state.declared=state.data.attempts.length-1;stepReveal();}
      else stepDeclare();
    }
  }
  function onlinePlacementCards(pkg,seat){
    const ob=OB();
    const preview=seat==='guest'?ob.previewOpening(pkg,'guest',pkg.decks.guest):ob.previewOpening(pkg,'host');
    const bonus=seat==='guest'?pkg.bonusDraws.guest:pkg.bonusDraws.host;
    const pool=[...preview.seven,...preview.bonusCandidates.slice(0,bonus)];
    const byId=new Map(pool.map(c=>[c.id,c]));
    const placement=seat==='guest'?pkg.placements.guest:pkg.placements.host;
    return {active:byId.get(placement.active),bench:placement.bench.map(id=>byId.get(id))};
  }
  function onlineHostCreateFlow(spec,mode){
    const ob=OB();
    const seed=crypto.getRandomValues(new Uint32Array(1))[0]>>>0;
    battleSetupScreen({
      title:mode==='realtime'?'リアルタイム対戦：対戦準備':'通信対戦：対戦準備',
      opponentLabel:'相手',firstPlayerStep:true,placementRequired:false,
      onCancel:()=>mode==='realtime'?rtcMenu():onlineMenu(),
      coin:()=>ob.setupRng(seed)()<0.5,
      prepare:fp=>{
        const draft={decks:{host:ob.canonicalDeck(spec)},seed,firstPlayer:fp==='you'?ob.HOST:ob.GUEST};
        const preview=ob.previewOpening(draft,'host');
        return {attempts:preview.attempts,opponentMulligans:null,opponentReveals:[],bonusMax:0,poolFor:()=>preview.seven,opponentPlacement:null};
      },
      onDone:async({firstPlayer,mulligans})=>{
        try{
          const pkg=ob.createInvitation({hostDeck:spec,seed,firstPlayer:firstPlayer==='you'?ob.HOST:ob.GUEST,hostMulligans:mulligans,matchId:'online-'+seed.toString(36)+'-'+Date.now().toString(36),now:onlineNow()});
          onlineSession={pkg,seat:'host',mode};onlineSave();
          if(mode==='realtime'){
            rtcEnsureSession('host');rtc.session.setPackage(pkg);
            const payload=await rtcHostOffer();
            const showInvite=async()=>{const fresh=await rtcHostOffer();rtcSignalSheet({title:'リアルタイム対戦：招待',body:'近くならQRを見せ、離れている場合は文字列かリンクを送ってください。送れたら「送ったので次へ」を押してください。',payload:fresh,applyLabel:'応答を取り込む',onApply:text=>rtcHostApplyAnswer(text),onRegenerate:()=>showInvite().catch(error=>toast(error.message)),role:'host'});};
            rtcSignalSheet({title:'リアルタイム対戦：招待',body:'近くならQRを見せ、離れている場合は文字列かリンクを送ってください。送れたら「送ったので次へ」を押してください。',payload,applyLabel:'応答を取り込む',onApply:text=>rtcHostApplyAnswer(text),onRegenerate:()=>showInvite().catch(error=>toast(error.message)),role:'host'});
          }else{
            onlineExportSheet('招待ファイルができました。対戦相手に送ってください');
          }
        }catch(error){toast('対戦を作れません：'+error.message);}
      }
    });
  }
  function onlineGuestSetupFlow(pkg,spec,mode){
    const ob=OB();
    battleSetupScreen({
      title:mode==='realtime'?'リアルタイム対戦：対戦準備':'通信対戦：対戦準備',
      opponentLabel:'相手',firstPlayer:pkg.firstPlayer===ob.GUEST?'you':'ai',
      onCancel:()=>mode==='realtime'?rtcMenu():onlineMenu(),
      confirmLabel:'配置を確定',
      prepare:()=>{
        const preview=ob.previewOpening(pkg,'guest',ob.canonicalDeck(spec));
        return {attempts:preview.attempts,opponentMulligans:pkg.mulligans.host,opponentReveals:pkg.mulliganReveals.host,bonusMax:preview.bonus.actor===ob.GUEST?preview.bonus.max:0,poolFor:n=>[...preview.seven,...preview.bonusCandidates.slice(0,n)],opponentPlacement:null};
      },
      onDone:async({mulligans,bonusDraw,placement})=>{
        try{
          const accepted=ob.acceptInvitation(pkg,{guestDeck:spec,guestMulligans:mulligans,guestBonusDraw:bonusDraw,guestPlacement:placement,now:onlineNow()});
          onlineSession={pkg:accepted,seat:'guest',mode};onlineSave();
          if(mode==='realtime'){
            rtc.session.setPackage(accepted);rtc.session.announce();
            openSheet('リアルタイム対戦','<p>配置が終わりました。ホストの配置を待っています…</p><p>ホストの配置が終わると、相手の配置が公開されて対戦が始まります。</p><div class="menu-list"><button type="button" id="rtc-discard">進行中の通信対戦を破棄する</button></div>');
            $('rtc-discard').onclick=()=>rtcDiscardSession();
          }else{
            onlineExportSheet('参加応答ファイルができました。ホストに送ってください');
          }
        }catch(error){toast('参加できません：'+error.message);}
      }
    });
  }
  function onlineHostFinalizeFlow(pkg,mode){
    if(document.getElementById('battle-setup-screen'))return;
    const ob=OB();
    battleSetupScreen({
      title:mode==='realtime'?'リアルタイム対戦：対戦準備':'通信対戦：対戦準備',
      opponentLabel:'相手',firstPlayer:pkg.firstPlayer===ob.HOST?'you':'ai',skipDeclare:true,
      onCancel:()=>mode==='realtime'?rtcMenu():onlineMenu(),
      confirmLabel:'対戦開始',
      prepare:()=>{
        const preview=ob.previewOpening(pkg,'host');
        return {attempts:preview.attempts,opponentMulligans:pkg.mulligans.guest,opponentReveals:pkg.mulliganReveals.guest,bonusMax:preview.bonus.actor===ob.HOST?preview.bonus.max:0,poolFor:n=>[...preview.seven,...preview.bonusCandidates.slice(0,n)],opponentPlacement:onlinePlacementCards(pkg,'guest')};
      },
      onDone:async({bonusDraw,placement})=>{
        try{
          const started=ob.finalizeInvitation(pkg,{hostBonusDraw:bonusDraw,hostPlacement:placement,now:onlineNow()});
          onlineSession={pkg:started,seat:'host',mode};onlineSave();
          if(mode==='realtime'){
            rtcEnsureSession('host');rtc.session.setPackage(started);rtc.session.announce();
            await onlineLoad(started,'host',{protect:false});
            toast('対戦開始です');
          }else{
            await onlineRoute(started,'host');
            onlineExportSheet('対戦開始ファイルができました。ゲストに送ってください');
          }
        }catch(error){toast('対戦を始められません：'+error.message);}
      }
    });
  }
  function onlineGuestStartReveal(pkg,mode){
    const ob=OB();
    battleSetupScreen({
      title:mode==='realtime'?'リアルタイム対戦：対戦準備':'通信対戦：対戦準備',
      opponentLabel:'相手',firstPlayer:pkg.firstPlayer===ob.GUEST?'you':'ai',revealOnly:true,
      ownPlacement:pkg.placements.guest,ownBonusDraw:pkg.bonusDraws.guest,
      onCancel:()=>mode==='realtime'?rtcMenu():onlineMenu(),
      confirmLabel:'対戦開始',
      prepare:()=>{
        const preview=ob.previewOpening(pkg,'guest',pkg.decks.guest);
        return {attempts:preview.attempts,opponentMulligans:pkg.mulligans.host,opponentReveals:[],bonusMax:0,poolFor:n=>[...preview.seven,...preview.bonusCandidates.slice(0,n)],opponentPlacement:onlinePlacementCards(pkg,'host')};
      },
      onDone:async()=>{
        onlineSession={pkg,seat:'guest',mode};onlineSave();
        await onlineRoute(pkg,'guest');
      }
    });
  }
  function onlineCreateHost(){
    onlineDeckPicker('通信対戦：自分のデッキ',spec=>onlineHostCreateFlow(spec,'file'));
  }
  function onlineImportSheet(){
    openSheet('対戦の続きを取り込む','<ol class="rtc-steps"><li class="now">1 文字列を貼り付ける</li><li>2 取り込む</li><li>3 対戦の続きが始まる</li></ol><p>相手から受け取った最新の文字列を、下の欄に貼り付けてください。</p><label class="rtc-field">相手から受け取った文字列を貼り付け<textarea id="online-code-in" rows="5" placeholder="ここに貼り付け"></textarea></label><div class="menu-list"><button type="button" id="online-code-import" class="primary rtc-big">取り込む</button></div><p id="online-import-status" role="status"></p><details class="rtc-raw"><summary>うまくいかないとき（保存したデータから取り込む）</summary><p class="rtc-help">相手からデータとして受け取った場合は、ここで選んでください。相手から受け取った最新のデータを選んでください。</p><input id="online-import-file" type="file" accept="application/json,.json"></details>');
    const importPackage=async pkg=>{OB().validatePackage(pkg);await onlineImported(pkg);};
    $('online-code-import').onclick=async()=>{
      const status=$('online-import-status');
      try{await importPackage(onlineDecodeCode($('online-code-in').value));}
      catch(error){status.textContent='取り込めません：'+onlinePlainError(error);}
    };
    $('online-import-file').onchange=async e=>{
      const status=$('online-import-status');
      try{
        const file=e.target.files?.[0];if(!file)return;
        if(file.size>2*1024*1024)throw Error('データが大きすぎます。相手から受け取った最新の文字列を貼り付けてください');
        let pkg;try{pkg=JSON.parse(await file.text());}catch{throw Error('このデータは対戦の続きとして使えません。相手から受け取った最新の文字列を貼り付けてください');}
        await importPackage(pkg);
      }catch(error){status.textContent='取り込めません：'+onlinePlainError(error);}
    };
  }
  async function onlineImported(pkg){
    const ob=OB();
    if(pkg.stage==='invitation'){onlineGuestAccept(pkg);return;}
    const stored=onlineStored();
    if(stored&&stored.pkg.matchId===pkg.matchId){
      if(pkg.stage==='accepted'&&stored.seat==='host'){onlineHostFinalizeFlow(pkg,'file');return;}
      if(pkg.stage==='playing'&&stored.seat==='guest'&&stored.pkg.stage==='accepted'){onlineGuestStartReveal(pkg,'file');return;}
      if(pkg.actions.length<stored.pkg.actions.length)throw Error('受け取った文字列が手元の対戦より古いです。相手に最新の文字列を送ってもらってください');
      if(pkg.actions.length===stored.pkg.actions.length&&stored.pkg.headHash&&pkg.headHash!==stored.pkg.headHash)throw Error('対戦の記録が食い違っています。最新の文字列を送り合って確認してください');
      await onlineRoute(pkg,stored.seat);return;
    }
    openSheet('通信対戦：席の確認',`<p>この対戦の続きを受け取りました。あなたはどちらですか？</p><p>ホストのデッキ 対 ゲストのデッキ・${pkg.actions.length}手</p><div class="menu-list"><button type="button" id="online-seat-host">ホスト（対戦を作った側）</button><button type="button" id="online-seat-guest">ゲスト（招待を受けた側）</button></div>`);
    $('online-seat-host').onclick=()=>onlineRoute(pkg,'host').catch(error=>toast(error.message));
    $('online-seat-guest').onclick=()=>onlineRoute(pkg,'guest').catch(error=>toast(error.message));
  }
  function onlineGuestAccept(pkg){
    const ob=OB();
    openSheet('通信対戦への招待',`<p>相手のデッキは対戦が始まるまで分かりません。</p><p>開始順：${pkg.firstPlayer===ob.HOST?'相手が先攻':'あなたが先攻'}</p><p>相手は${pkg.mulligans.host}回引き直しました。</p><div class="menu-list"><button type="button" id="online-accept" class="primary">デッキを選んで参加する</button></div>`);
    $('online-accept').onclick=()=>{
      onlineDeckPicker('通信対戦：自分のデッキ',spec=>onlineGuestSetupFlow(pkg,spec,'file'));
    };
  }
  // ===== Online realtime battle (WebRTC P2P, manual signaling) =====
  const RT=()=>Pokeca.onlineRealtime;
  const RTC_TURN_KEY='pokeca-rtc-turn';
  let rtc=null; // {pc, channel, session, phase, seat}
  let rtcPhaseTimer=null;
  function rtcTurnConfig(){try{return JSON.parse(localStorage.getItem(RTC_TURN_KEY)||'null');}catch{return null;}}
  // Connection phases shown to the player: waiting for the answer ->
  // connecting -> connected / failed. ICE can sit in 'checking' forever
  // on some networks, so a connecting phase older than the timeout is
  // reported as failed with next-step guidance instead of an endless
  // "connecting" label.
  function rtcConnectTimeoutMs(){const v=Number(window.__POKECA_RTC_TIMEOUT_MS__);return Number.isFinite(v)&&v>0?v:25000;}
  function rtcDisconnectGraceMs(){const v=Number(window.__POKECA_RTC_DISCONNECT_GRACE_MS__);return Number.isFinite(v)&&v>0?v:10000;}
  function rtcPhaseText(){
    if(!rtc)return '未接続';
    if(rtc.phase==='connected'){
      // Never claim playable until the hello/sync handshake confirms both
      // boards agree; sync failures stay visible instead of a stale OK.
      if(rtc.sync==='error')return '同期エラー（再同期を試みています）';
      if(rtc.sync!=='ok')return 'つながりました（同期中…）';
      return 'つながりました（対戦できます）';
    }
    return {waiting:rtc.seat==='guest'?'応答を送りました（接続待ち）':'応答待ち',connecting:'つないでいます…',disconnected:'切断中（再接続できます）',failed:'つながりませんでした'}[rtc.phase]||'未接続';
  }
  function rtcStatusText(){return rtcPhaseText();}
  function rtcClearConnectTimers(){
    if(!rtc)return;
    if(rtc.connectTimer){clearTimeout(rtc.connectTimer);rtc.connectTimer=null;}
    if(rtc.disconnectTimer){clearTimeout(rtc.disconnectTimer);rtc.disconnectTimer=null;}
  }
  function rtcStartConnectTimer(){
    if(!rtc)return;
    const owner=rtc;
    if(owner.connectTimer)clearTimeout(owner.connectTimer);
    owner.connectTimer=setTimeout(()=>{
      if(rtc!==owner||owner.phase!=='connecting')return;
      rtcSetPhase('failed','相手とつながる前に時間が過ぎました。相手が応答を取り込んでいるか、回線の状態を確認してください。');
      toast('接続できませんでした。案内を確認してください');
    },rtcConnectTimeoutMs());
  }
  function rtcStartDisconnectGrace(){
    if(!rtc)return;
    const owner=rtc;
    // Always (re)arm. A stale handle must never block the safety net:
    // when a disconnect flapped through 'connecting' before this timer
    // fired, its callback no-oped but left the handle set, and a later
    // disconnect then never got a grace timer at all, leaving the phase
    // parked at 'disconnected' forever with no recovery dialog.
    if(owner.disconnectTimer)clearTimeout(owner.disconnectTimer);
    const timer=setTimeout(()=>{
      if(owner.disconnectTimer!==timer)return;
      owner.disconnectTimer=null;
      if(rtc!==owner||owner.phase!=='disconnected')return;
      rtcSetPhase('failed','接続が切れたまま戻りませんでした。再接続をお試しください。');
    },rtcDisconnectGraceMs());
    owner.disconnectTimer=timer;
  }
  function rtcSetPhase(phase,reason){
    if(!rtc)return;
    rtc.phase=phase;
    if(reason!==undefined)rtc.phaseReason=reason;
    // Every entry into 'disconnected' arms the grace countdown, whatever
    // path led here, so the recovery dialog is guaranteed to surface.
    if(phase==='disconnected')rtcStartDisconnectGrace();
    if(phase==='connected'||phase==='failed')rtcClearConnectTimers();
    rtcRenderPhase();
    render();
    if(phase==='failed'&&onlineSession?.mode==='realtime'&&onlineSession.pkg.stage==='playing'){
      if(resumeFlow){
        if(resumeFlow.attempt===rtc.pc)resumeFlow.retry();
      }else if(location.hash==='#battle')showResume();
    }
  }
  // Live-update the signal sheet's status line, waiting text, and the
  // failure guidance block. Safe to call when the sheet is closed.
  function rtcRenderPhase(){
    const status=$('rtc-status');
    if(status)status.textContent=rtcPhaseText();
    if(!rtc)return;
    const waiting=$('rtc-waiting');
    if(waiting){
      const guest=rtc.seat==='guest';
      waiting.textContent={
        waiting:guest?'ホストが応答を取り込むと自動で接続されます。接続されたら招待が届きます。':'まだ接続していません。相手がリンクを開いて応答を返してくれるのを待っています。',
        connecting:'相手とつないでいます…',
        connected:'つながりました。対戦が始まります。',
        disconnected:'接続が切れました。戻るか確認しています…',
        failed:'つながりませんでした。下の案内を確認してください。'
      }[rtc.phase]||waiting.textContent;
    }
    const failure=$('rtc-failure');
    if(failure){
      const show=rtc.phase==='failed'||rtc.phase==='disconnected';
      failure.hidden=!show;
      if(show){
        const reason=$('rtc-failure-reason');
        if(reason)reason.textContent=(rtc.phaseReason||'直接接続できませんでした。')+(rtcTurnConfig()?'':' 回線によっては中継（TURN）設定でつながる場合があります。');
      }
    }
  }
  function rtcEnsureSession(seat){
    if(rtc&&rtc.seat===seat)return rtc;
    const session=RT().createSession({seat,send:text=>{
      if(rtc?.channel?.readyState==='open')rtc.channel.send(text);
    },onEvent:rtcOnEvent});
    rtc={pc:null,channel:null,session,phase:'idle',phaseReason:'',connectTimer:null,disconnectTimer:null,lastCandidates:null,offerText:'',sync:'pending',seat};
    if(onlineSession?.pkg)session.setPackage(onlineSession.pkg);
    return rtc;
  }
  // A transient ICE interruption often leaves the same data channel
  // open. Its open event will not fire a second time.
  function rtcProbe(){
    if(!rtc||rtc.channel?.readyState!=='open'||rtc.channel.bufferedAmount>65536)return;
    try{
      if(!rtc.session.probe()&&rtc.interrupted){
        rtc.interrupted=false;
        rtcSetPhase('connected','');
        rtc.session.onConnected();
      }
    }catch{rtc.interrupted=true;rtcSetPhase('disconnected');rtcStartDisconnectGrace();}
  }
  function rtcRecover(pc){
    if(!rtc||rtc.pc!==pc||!rtc.interrupted)return;
    if(rtc.channel?.readyState==='open'){
      rtc.sync='pending';
      rtcProbe();
    }else if(rtc.seat==='host'&&rtc.channel?.readyState==='closed'&&
             pc.connectionState==='connected'&&!rtc.reopening&&onlineSession?.pkg?.stage==='playing'){
      rtc.reopening=true;
      try{rtcWireChannel(pc.createDataChannel('pokeca-online'));}
      catch{rtcSetPhase('failed','通信路を復元できませんでした。再接続をお試しください。');}
    }
  }
  window.addEventListener('online',rtcProbe);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)rtcProbe();});
  function rtcSendLocal(){
    if(!rtc||!onlineSession)return;
    try{
      if(!rtc.interrupted&&rtc.channel?.readyState==='open')rtc.session.localPackageUpdated(onlineSession.pkg);
      else{rtc.session.setPackage(onlineSession.pkg);toast('未接続のため手は端末に記録しました。再接続すると相手と同期します');}
    }catch(error){rtc.interrupted=true;rtcSetPhase('disconnected');rtcStartDisconnectGrace();rtcProbe();toast('送信できません：'+error.message);}
  }
  async function rtcOnEvent(event){
    try{
      if(event.type==='verified'){
        if(rtc&&(rtc.interrupted||rtc.sync==='pending')){
          rtc.interrupted=false;rtc.sync='ok';rtcSetPhase('connected','');finishResume();
        }
        return;
      }
      if(event.type==='status'){if(rtc){if(event.status==='connected'){rtc.sync='pending';rtcSetPhase('connected');}else if(rtc.phase!=='failed')rtcSetPhase('disconnected');}render();return;}
      if(event.type==='error'){if(rtc)rtc.sync='error';toast('通信対戦の同期エラー：'+event.code+'。再接続をお試しください');render();
        // A diverged lockstep game can never proceed on its own: surface
        // the same recovery dialog a connection failure would, so the
        // player can resync or leave instead of staring at a dead board.
        if(event.code==='RTC_DIVERGED'&&onlineSession?.mode==='realtime'&&onlineSession.pkg?.stage==='playing'&&location.hash==='#battle')showResume();
        return;}
      if(event.type==='invitation'){onlineSession={pkg:event.pkg,seat:'guest',mode:'realtime'};onlineSave();rtcGuestAccept(event.pkg);return;}
      if(event.type==='package'||event.type==='ready'){
        if(!rtc)return;
        rtc.sync='ok';
        if(rtc.interrupted){rtc.interrupted=false;rtcSetPhase('connected','');}
        const seat=rtc.seat;
        const previousStage=onlineSession?.pkg?.stage;
        onlineSession={pkg:event.pkg,seat,mode:'realtime'};onlineSave();
        if(event.pkg.stage==='accepted'&&seat==='host'){onlineHostFinalizeFlow(event.pkg,'realtime');return;}
        if((event.pkg.stage==='playing'||event.pkg.stage==='finished')&&seat==='guest'&&previousStage==='accepted'){onlineGuestStartReveal(event.pkg,'realtime');return;}
        if(event.pkg.stage==='playing'||event.pkg.stage==='finished'){
          const current=onlineSession.pkg;
          if(event.reason==='resume'&&location.hash==='#battle'&&OB().canonicalHashOfLocal(port.getSnapshot(),seat)===current.headHash){
            finishResume();render();toast('つながりました。対戦を続けられます');return;
          }
          await onlineLoad(current,seat,{protect:false});
          finishResume();
          if(event.reason==='accept')toast('相手が参加しました。対戦開始です');
          else if(event.reason==='sync')toast('対戦の同期が完了しました');
        }
      }
    }catch(error){toast('通信対戦エラー：'+error.message);}
  }
  function rtcWireChannel(channel){
    rtc.channel=channel;
    const owner=rtc,pc=rtc.pc;
    const current=()=>rtc===owner&&rtc.pc===pc&&rtc.channel===channel;
    channel.onopen=()=>{
      if(!current())return;
      owner.reopening=false;owner.interrupted=false;
      owner.sync='pending';rtcSetPhase('connected','');owner.session.onConnected({resume:owner.manualResume});owner.manualResume=false;
      const tick=()=>{
        if(!current()||channel.readyState!=='open')return;
        if(onlineSession?.pkg?.stage==='playing')rtcProbe();
        setTimeout(tick,15000);
      };
      setTimeout(tick,15000);
    };
    channel.onclose=()=>{
      if(!current())return;
      owner.interrupted=true;
      owner.session.onDisconnected();
      if(pc.connectionState==='connected'||owner.phase!=='failed'){
        rtcSetPhase('disconnected');rtcStartDisconnectGrace();
        if(!owner.reopening)setTimeout(()=>{if(current())rtcRecover(pc);},300);
      }
      if(pc.connectionState!=='closed')toast('相手との接続を確認しています。対戦は端末に保存されています');
    };
    channel.onerror=()=>{if(rtc&&rtc.channel===channel)rtcSetPhase('failed','接続でエラーが発生しました。再接続をお試しください。');render();};
    channel.onmessage=event=>{if(!rtc||rtc.channel!==channel)return;try{rtc.session.receive(String(event.data));}catch(error){if(rtc)rtc.sync='error';if(resumeFlow){resumeFlow.retry();return;}toast('受信データを確認できません：'+error.message);render();}};
  }
  function rtcNewPeer(seat){
    rtcEnsureSession(seat);
    rtcClearConnectTimers();
    rtc.manualResume=onlineSession?.mode==='realtime'&&onlineSession.pkg.stage==='playing'&&onlineSession.seat===seat;
    rtc.channel=null;rtc.interrupted=false;rtc.reopening=false;
    if(rtc.pc)try{rtc.pc.close();}catch{}
    // iceCandidatePoolSize pre-gathers candidates so the srflx candidate
    // is ready sooner on slow devices; on a home Wi-Fi it is often the
    // only path that works when .local host names do not resolve.
    const pc=new RTCPeerConnection({iceServers:RT().buildIceServers(rtcTurnConfig()),iceCandidatePoolSize:2});
    rtc.pc=pc;rtc.channel=null;rtc.phase='waiting';rtc.phaseReason='';rtc.localKinds=null;rtc.remoteKinds=null;
    if(resumeFlow&&rtc.manualResume)resumeFlow.attempt=pc;
    const failDirect=()=>{
      const hint=RT().connectionGuidance?.(rtc.localKinds,rtc.remoteKinds)||'';
      rtcSetPhase('failed','直接接続できませんでした。'+(hint||'回線の組み合わせによっては中継（TURN）設定が必要です。'));
      toast('直接接続できませんでした。案内を確認してください');
    };
    const noteDisconnected=()=>{if(rtc.phase==='connected'||rtc.phase==='connecting'){
      rtc.interrupted=rtc.interrupted||rtc.channel?.readyState==='open';
      rtcSetPhase('disconnected');rtcStartDisconnectGrace();
    }};
    pc.oniceconnectionstatechange=()=>{
      if(!rtc||rtc.pc!==pc)return;
      const state=pc.iceConnectionState;
      if(state==='checking'){if(rtc.phase!=='connected'){rtcSetPhase('connecting');rtcStartConnectTimer();}}
      else if(state==='connected'||state==='completed'){rtcRecover(pc);}
      else if(state==='disconnected')noteDisconnected();
      else if(state==='failed')failDirect();
      else if(state==='closed'){if(rtc.phase!=='failed'&&rtc.phase!=='idle'){rtc.interrupted=true;rtcSetPhase('disconnected');rtcStartDisconnectGrace();}}
    };
    pc.onconnectionstatechange=()=>{
      if(!rtc||rtc.pc!==pc)return;
      const state=pc.connectionState;
      if(state==='connecting'){if(rtc.phase==='waiting'||rtc.phase==='disconnected'){rtcSetPhase('connecting');rtcStartConnectTimer();}}
      else if(state==='connected'){rtcRecover(pc);}
      else if(state==='disconnected')noteDisconnected();
      else if(state==='failed')failDirect();
    };
    pc.ondatachannel=event=>{if(rtc?.pc===pc&&seat==='guest')rtcWireChannel(event.channel);};
    rtcRenderPhase();
    return pc;
  }
  async function rtcGatheredDescription(pc){
    // Wait for gathering to finish so the exchanged string carries every
    // candidate. The old fixed 6s cap could cut off the srflx candidate
    // on a slow device / slow STUN reply, leaving only .local host names
    // that the peer may not resolve on the same Wi-Fi. Finish early once
    // a usable non-mDNS candidate exists and gathering goes quiet, but
    // keep waiting (up to the cap) while only .local names are present.
    if(pc.iceGatheringState!=='complete'){
      await new Promise(resolve=>{
        let done=false,quietTimer=null;
        const finish=()=>{if(done)return;done=true;clearTimeout(capTimer);clearTimeout(quietTimer);pc.removeEventListener('icegatheringstatechange',check);pc.removeEventListener('icecandidate',onCandidate);resolve();};
        const usable=()=>{const kinds=RT().candidateSummary(pc.localDescription?.sdp||'');return kinds.srflx>0||kinds.relay>0||kinds.hostIp>0;};
        const armQuiet=()=>{clearTimeout(quietTimer);if(usable())quietTimer=setTimeout(finish,1200);};
        const check=()=>{if(pc.iceGatheringState==='complete')finish();};
        const onCandidate=event=>{if(!event.candidate)finish();else armQuiet();};
        const capTimer=setTimeout(finish,12000);
        pc.addEventListener('icegatheringstatechange',check);
        pc.addEventListener('icecandidate',onCandidate);
        armQuiet();
      });
    }
    if(rtc&&rtc.pc===pc)rtc.localKinds=RT().candidateSummary(pc.localDescription?.sdp||'');
    return pc.localDescription;
  }
  async function rtcHostOffer(options={}){
    let pc;
    if(options.restart&&rtc?.pc&&rtc.pc.connectionState==='connected'&&rtc.channel?.readyState==='open'){
      // Re-offer on the same PeerConnection with an ICE restart: the
      // data channel and session survive, only connectivity is redone.
      pc=rtc.pc;
      rtcClearConnectTimers();
      rtcSetPhase('waiting','');
      await pc.setLocalDescription(await pc.createOffer({iceRestart:true}));
    }else{
      pc=rtcNewPeer('host');
      rtcWireChannel(pc.createDataChannel('pokeca-online'));
      await pc.setLocalDescription(await pc.createOffer());
    }
    const description=await rtcGatheredDescription(pc);
    rtc.offerId=Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>b.toString(16).padStart(2,'0')).join('');
    rtc.lastCandidates=RT().signalCandidates(description.sdp);
    return RT().encodeSignal({role:'offer',sdp:description,matchId:onlineSession?.pkg?.matchId,offerId:rtc.offerId});
  }
  async function rtcHostApplyAnswer(text){
    if(!rtc?.pc)throw Error('先に接続情報を作ってください');
    const signal=RT().decodeSignal(text,'answer');
    rtc.remoteKinds=signal.candidateKinds||null;
    if(signal.candidates===0)throw Error('相手の応答に接続候補が含まれていないため、このままではつながりません。相手に別の回線で応答を作り直してもらうか、中継（TURN）設定をお使いください');
    const guard=RT().answerApplicationError({signalingState:rtc.pc.signalingState,expectedMatchId:onlineSession?.pkg?.matchId||null,signalMatchId:signal.matchId,expectedOfferId:rtc.offerId||null,signalOfferId:signal.offerId});
    if(guard)throw Error(guard);
    try{
      await rtc.pc.setRemoteDescription(signal.sdp);
    }catch{
      throw Error('この応答は取り込み済みか、古い招待への応答です。新しい招待を作り直してください');
    }
    if(rtc.channel?.readyState!=='open'){rtcSetPhase('connecting');rtcStartConnectTimer();}
  }
  async function rtcGuestAnswer(text){
    const signal=RT().decodeSignal(text,'offer');
    if(signal.candidates===0)throw Error('この招待には接続候補が含まれていないため、このままではつながりません。ホストに招待を作り直してもらうか、中継（TURN）設定をお使いください');
    const pc=rtcNewPeer('guest');
    rtc.remoteKinds=signal.candidateKinds||null;
    rtc.offerText=text;
    await pc.setRemoteDescription(signal.sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    const description=await rtcGatheredDescription(pc);
    rtc.lastCandidates=RT().signalCandidates(description.sdp);
    rtcSetPhase('waiting','');
    return RT().encodeSignal({role:'answer',sdp:description,matchId:signal.matchId,offerId:signal.offerId});
  }
  async function rtcDiscardSession(){
    if(!await confirmAction('進行中の通信対戦を破棄しますか？ 相手との対戦は続けられなくなります。'))return;
    rtcClearConnectTimers();
    await clearFinishedBattleData();
    toast('通信対戦を破棄しました');closeSheet();
  }
  // Copy with an iOS Safari fallback: navigator.clipboard is unavailable
  // or rejects outside a direct user gesture on some iOS versions, so fall
  // back to selecting the textarea and document.execCommand('copy').
  async function rtcCopyText(text,textarea){
    try{
      if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}
      throw Error('clipboard unavailable');
    }catch{
      try{
        textarea.focus();textarea.select();
        if(textarea.setSelectionRange)textarea.setSelectionRange(0,textarea.value.length);
        return document.execCommand('copy');
      }catch{return false;}
    }
  }
  const rtcAddressWarning='<p class="rtc-qr-warning">QRコード・文字列・リンクには接続先のアドレスが含まれます。対戦相手だけに見せてください。</p>';
  function rtcSignalSheet({title,body,payload,applyLabel,onApply,onRegenerate,role='host'}){
    // A host sheet must always show an offer backed by a live local offer.
    // If the PeerConnection was recreated (reload, app switch), regenerate
    // the invitation instead of displaying a stale payload.
    if(onRegenerate&&rtc?.pc&&rtc.pc.signalingState!=='have-local-offer'){onRegenerate();return;}
    const url=RT().signalUrl(location.href,payload);
    const guest=role==='guest';
    const hasSession=!!(onlineSession||onlineStored());
    const sendLabel=guest?'応答リンクを共有（LINEなど）':'接続リンクを共有（LINEなど）';
    const copyLabel=guest?'応答をコピー':'接続情報をコピー';
    const step2Title=guest?'2 接続を待つ':'2 応答を取り込む';
    const waitingText=guest?'ホストが応答を取り込むと自動で接続されます。接続されたら招待が届きます。':'まだ接続していません。相手がリンクを開いて応答を返してくれるのを待っています。';
    const noCandidates=rtc?.lastCandidates===0?'<p id="rtc-nocand">この端末の接続候補が作れませんでした。このままではつながりにくいため、別の回線で試すか、中継（TURN）設定をお使いください。</p>':'';
    openSheet(title,`<ol class="rtc-steps"><li class="now" id="rtc-step1-label">1 ${guest?'応答を送る':'接続情報を送る'}</li><li id="rtc-step2-label">${esc(step2Title)}</li></ol><p id="rtc-body">${esc(body)}</p><p>接続状態：<span id="rtc-status">${esc(rtcStatusText())}</span></p>${noCandidates}${rtcAddressWarning}<section id="rtc-step1"><div class="menu-list"><button type="button" id="rtc-copy-main" class="primary rtc-big">${esc(copyLabel)}</button><button type="button" id="rtc-share" class="rtc-big">${esc(sendLabel)}</button></div><details class="rtc-raw"><summary>うまくいかないとき（接続情報を直接送る）</summary><label class="rtc-field">接続情報<textarea id="rtc-out" rows="4" readonly>${esc(payload)}</textarea></label><div class="menu-list"><button type="button" id="rtc-copy">接続情報をコピー</button></div></details><div class="menu-list"><button type="button" id="rtc-next" class="primary rtc-big">${guest?'送ったので次へ':'送ったので次へ（応答を取り込む）'}</button></div></section><section id="rtc-step2" hidden><p id="rtc-waiting">${esc(waitingText)}</p>${guest?'':'<label class="rtc-field">相手から返ってきた応答<textarea id="rtc-in" rows="4" placeholder="ここに貼り付け"></textarea></label><div class="menu-list"><button type="button" id="rtc-apply" class="primary rtc-big">'+esc(applyLabel)+'</button><button type="button" id="rtc-in-clear">貼り付け欄を一括クリア</button></div>'}<div class="menu-list"><button type="button" id="rtc-back">接続情報をもう一度送る</button></div></section><section id="rtc-failure" hidden><p id="rtc-failure-reason" role="alert"></p><div class="menu-list"><button type="button" id="rtc-failure-retry" class="primary rtc-big">${guest?'応答を作り直す':'招待を作り直す'}</button><button type="button" id="rtc-failure-turn">中継（TURN）設定</button></div></section><p id="rtc-note" role="status"></p><div class="menu-list">${onRegenerate?'<button type="button" id="rtc-regenerate">招待を作り直す</button>':''}<button type="button" id="rtc-close">盤面に戻る</button>${hasSession?'<button type="button" id="rtc-discard">進行中の通信対戦を破棄する</button>':''}</div><p class="rtc-help">回線によっては直接繋がらない場合があります。その場合は招待を作り直すか、別の回線（Wi-Fiなど）でお試しください。</p>`);
    window.PokecaRtcQr?.display($('rtc-step1'),payload,guest?'answer':'offer');
    const stopScan=guest?null:window.PokecaRtcQr?.scanner($('rtc-in'),$('rtc-apply'),'answer');
    const retryConnection=async()=>{
      if(guest){
        if(!rtc?.offerText){rtcGuestJoin();return;}
        const fresh=await rtcGuestAnswer(rtc.offerText);
        rtcSignalSheet({title,body,payload:fresh,applyLabel,onApply,onRegenerate,role});
        return;
      }
      if(onRegenerate){onRegenerate();return;}
      rtcSignalSheet({title,body,payload,applyLabel,onApply,onRegenerate,role});
    };
    $('rtc-failure-retry').onclick=()=>retryConnection().catch(error=>toast('作り直せません：'+error.message));
    $('rtc-failure-turn').onclick=()=>rtcTurnSettings(()=>retryConnection().catch(error=>toast('作り直せません：'+error.message)));
    rtcRenderPhase();
    if(rtcPhaseTimer)clearInterval(rtcPhaseTimer);
    rtcPhaseTimer=setInterval(()=>{if(!$('rtc-status')){clearInterval(rtcPhaseTimer);rtcPhaseTimer=null;return;}rtcRenderPhase();},500);
    const showStep=step=>{
      stopScan?.();
      $('rtc-step1').hidden=step!==1;$('rtc-step2').hidden=step!==2;
      $('rtc-step1-label').classList.toggle('now',step===1);
      $('rtc-step2-label').classList.toggle('now',step===2);
      $('rtc-body').textContent=step===1?body:(guest?'あとはホストが応答を取り込むだけです。接続されたら招待が届きます。':'相手の応答QRを読み取るか、応答を貼り付けて「応答を取り込む」を押してください。');
    };
    $('rtc-next').onclick=()=>showStep(2);
    $('rtc-back').onclick=()=>showStep(1);
    if(hasSession)$('rtc-discard').onclick=()=>rtcDiscardSession();
    if(onRegenerate)$('rtc-regenerate').onclick=()=>onRegenerate();
    $('rtc-out').onclick=()=>{$('rtc-out').select();if($('rtc-out').setSelectionRange)$('rtc-out').setSelectionRange(0,$('rtc-out').value.length);};
    $('rtc-copy').onclick=async()=>{
      const ok=await rtcCopyText(payload,$('rtc-out'));
      if(ok){toast('接続情報をコピーしました');$('rtc-note').textContent='接続情報をコピーしました。相手に送ってください。';}
      else{$('rtc-out').focus();$('rtc-out').select();if($('rtc-out').setSelectionRange)$('rtc-out').setSelectionRange(0,$('rtc-out').value.length);$('rtc-note').textContent='自動でコピーできませんでした。文字列を長押しで選択してコピーしてください。';toast('文字列を長押しで選択してコピーしてください');}
    };
    // The main copy action copies the bare signal string, not the URL:
    // chat apps wrap a pasted URL into one link object, which makes
    // re-copying the payload error-prone. Sharing keeps the link form.
    $('rtc-copy-main').onclick=async()=>{
      const ok=await rtcCopyText(payload,$('rtc-out'));
      if(ok){toast('接続情報をコピーしました');$('rtc-note').textContent='接続情報をコピーしました。相手に送ってください。';}
      else{$('rtc-out').focus();$('rtc-out').select();if($('rtc-out').setSelectionRange)$('rtc-out').setSelectionRange(0,$('rtc-out').value.length);$('rtc-note').textContent='自動でコピーできませんでした。文字列を長押しで選択してコピーしてください。';toast('文字列を長押しで選択してコピーしてください');}
    };
    $('rtc-share').onclick=async()=>{
      try{
        if(!navigator.share){const ok=await rtcCopyText(url,$('rtc-out'));toast(ok?'共有リンクをコピーしました':'文字列を長押しで選択してコピーしてください');if(ok)showStep(2);return;}
        await navigator.share({title:'ポケカ通信対戦（リアルタイム）',text:guest?'リアルタイム通信対戦の応答です。':'リアルタイム通信対戦の招待です。リンクを開いて接続してください。',url});
        showStep(2);
      }catch(error){if(error?.name!=='AbortError')toast('共有できません：'+error.message);}
    };
    if(!guest){
      $('rtc-in-clear').onclick=()=>{$('rtc-in').value='';$('rtc-in').focus();$('rtc-note').textContent='';};
      $('rtc-apply').onclick=async()=>{
        const text=$('rtc-in').value;
        // Lock the field the moment the import starts: ICE events can
        // show the connecting phase while setRemoteDescription is still
        // pending, and the field must already read as consumed then (a
        // second press must not look like a fresh failure either). A
        // rejected answer re-enables the field so the paste can be fixed.
        $('rtc-in').disabled=true;$('rtc-apply').disabled=true;$('rtc-in-clear').disabled=true;
        try{
          $('rtc-note').textContent='接続しています…';
          await onApply(text);
          $('rtc-note').textContent='応答を取り込みました。相手とつないでいます…';
          rtcRenderPhase();
        }
        catch(error){
          $('rtc-in').disabled=false;$('rtc-apply').disabled=false;$('rtc-in-clear').disabled=false;
          $('rtc-note').textContent='取り込めません：'+error.message;
        }
      };
    }
    $('rtc-close').onclick=()=>closeSheet();
  }
  function rtcHostCreate(){
    onlineDeckPicker('リアルタイム対戦：自分のデッキ',spec=>onlineHostCreateFlow(spec,'realtime'));
  }
  function rtcGuestJoin(prefill=''){
    const hasSession=!!(onlineSession||onlineStored());
    openSheet('リアルタイム対戦に参加',`<ol class="rtc-steps"><li class="now">1 接続情報を取り込む</li><li>2 応答を送る</li></ol><p>相手のQRを読み取るか、受け取ったリンク・文字列を貼り付けてください。</p>${rtcAddressWarning}<label class="rtc-field">接続情報<textarea id="rtc-join-in" rows="4" placeholder="ここに貼り付け"></textarea></label><div class="menu-list"><button type="button" id="rtc-join-go" class="primary rtc-big">応答を作る</button><button type="button" id="rtc-join-clear">貼り付け欄を一括クリア</button>${hasSession?'<button type="button" id="rtc-discard">進行中の通信対戦を破棄する</button>':''}</div><p id="rtc-join-note" role="status"></p>`);
    window.PokecaRtcQr?.scanner($('rtc-join-in'),$('rtc-join-go'),'offer');
    $('rtc-join-clear').onclick=()=>{$('rtc-join-in').value='';$('rtc-join-in').focus();$('rtc-join-note').textContent='';};
    if(hasSession)$('rtc-discard').onclick=()=>rtcDiscardSession();
    if(prefill)$('rtc-join-in').value=prefill;
    $('rtc-join-go').onclick=async()=>{
      const button=$('rtc-join-go');
      button.disabled=true;
      try{
        $('rtc-join-note').textContent='応答を作っています…';
        const payload=await rtcGuestAnswer($('rtc-join-in').value);
        rtcSignalSheet({title:'リアルタイム対戦：応答',body:'近くならQRを見せ、離れている場合は文字列かリンクを送ってください。送れたら「送ったので次へ」を押してください。',payload,applyLabel:'',onApply:async()=>{},role:'guest'});
      }catch(error){if(button.isConnected){button.disabled=false;$('rtc-join-note').textContent='参加できません：'+error.message;}}
    };
  }
  function rtcGuestAccept(pkg){
    const ob=OB();
    openSheet('リアルタイム対戦への招待',`<p>相手のデッキは対戦が始まるまで分かりません。</p><p>開始順：${pkg.firstPlayer===ob.HOST?'相手が先攻':'あなたが先攻'}</p><p>相手は${pkg.mulligans.host}回引き直しました。</p><div class="menu-list"><button type="button" id="rtc-accept" class="primary">デッキを選んで参加する</button><button type="button" id="rtc-discard">進行中の通信対戦を破棄する</button></div>`);
    $('rtc-discard').onclick=()=>rtcDiscardSession();
    $('rtc-accept').onclick=()=>{
      onlineDeckPicker('リアルタイム対戦：自分のデッキ',spec=>onlineGuestSetupFlow(pkg,spec,'realtime'));
    };
  }
  // A separate dialog leaves pending card selections and the board intact.
  let resumeFlow=null;
  function finishResume(){
    if(!resumeFlow)return;
    const flow=resumeFlow;resumeFlow=null;
    clearTimeout(flow.timer);
    flow.dialog.close();flow.dialog.remove();flow.returnButton.remove();
  }
  function showResume(start=false){
    if(onlineSession?.mode!=='realtime'||onlineSession.pkg.stage!=='playing'||!rtc)return;
    if(resumeFlow?.matchId!==onlineSession.pkg.matchId)finishResume();
    if(resumeFlow){
      if(!resumeFlow.dialog.open)resumeFlow.dialog.showModal();
      if(start)resumeFlow.begin();
      return;
    }
    const dialog=document.createElement('dialog'),returnButton=document.createElement('button');
    const host=onlineSession.seat==='host',matchId=onlineSession.pkg.matchId;
    const flow=resumeFlow={dialog,returnButton,matchId};
    dialog.id='rtc-recovery';dialog.setAttribute('aria-labelledby','resume-title');
    returnButton.id='resume-return';returnButton.textContent='つなぎ直す';returnButton.hidden=true;
    document.body.append(dialog,returnButton);
    returnButton.onclick=()=>{returnButton.hidden=true;dialog.showModal();};
    dialog.oncancel=()=>{returnButton.hidden=false;};
    const active=()=>resumeFlow===flow&&onlineSession?.pkg?.matchId===matchId;
    function screen(step,title,guide,label,run,field=''){
      if(!active())return;
      clearTimeout(flow.timer);
      dialog.innerHTML=`<p class="resume-step">${step?'手順 '+step+' / 3':'通信対戦'}</p>
        <h2 id="resume-title" tabindex="-1">${title}</h2><p>${guide}</p>
        ${field?'<textarea id="resume-text" aria-label="つなぎ直し用の文字" spellcheck="false" autocapitalize="off" rows="2"></textarea>':''}
        <p id="resume-note" role="status"></p>
        ${label?'<button id="resume-next" type="button">'+label+'</button>':''}
        <button type="button" id="resume-discard">対戦をやめる（データを消す）</button>
        <button type="button" id="resume-hide" aria-label="対戦画面を見る">×</button>`;
      $('resume-hide').onclick=()=>{dialog.close();returnButton.hidden=false;};
      // Every recovery screen offers a guaranteed exit: giving up the
      // match (with confirmation and data discard) must always be
      // reachable from here, never only through the home menu.
      $('resume-discard').onclick=()=>{void rtcDiscardSession();};
      const box=$('resume-text'),button=$('resume-next'),note=$('resume-note');
      if(box&&field==='out'){box.readOnly=true;box.value=flow.text;}
      if(box&&field==='in')box.placeholder='ここを長押しして貼り付け';
      if(button)button.onclick=async()=>{
        if(button.disabled||!active())return;
        button.disabled=true;
        try{await run(box,note);}
        catch{
          if(active()&&note.isConnected)note.textContent='この対戦の最新の文字を、最初から最後まで貼り直してください。';
        }finally{button.disabled=false;}
      };
      if(dialog.open)$('resume-title').focus();
    }
    function retry(){
      flow.attempt=null;
      screen(0,'つながりませんでした','対戦は残っています。回線を確認して、もう一度お試しください。','もう一度つなぎ直す',begin);
    }
    flow.retry=retry;
    function waiting(){
      screen(3,'相手を待っています','つながると自動で対戦に戻ります。このままお待ちください。');
      flow.timer=setTimeout(()=>{if(active())retry();},60000);
    }
    function paste(){
      screen(host?3:1,host?'返事を貼り付ける':'届いた文字を貼り付ける',
        host?'相手から返事が届いたら、下の欄に貼り付けてください。':'相手から文字が届くまでお待ちください。届いたら下の欄に貼り付けてください。',
        host?'対戦に戻る':'返事を作る',async box=>{
          const text=box.value.trim();
          const signal=RT().decodeSignal(text,host?'answer':'offer');
          if(signal.matchId!==matchId||!signal.offerId)throw Error('wrong match');
          if(host){
            if(signal.offerId!==rtc.offerId)throw Error('old answer');
            await rtcHostApplyAnswer(text);
            if(active())waiting();
          }else{
            flow.text=await rtcGuestAnswer(text);
            if(active())copyStep();
          }
        },'in');
    }
    function sendStep(){
      screen(host?2:3,host?'相手に送る':'返事を送る',
        host?'いつものメッセージアプリで、コピーした文字を相手に送ってください。送ったらこの画面に戻ります。':'コピーした返事を相手に送ってください。この画面に戻って待つと、自動で対戦が再開します。',
        '送ったので次へ',host?paste:waiting);
    }
    function copyStep(){
      screen(host?1:2,host?'文字をコピーする':'返事をコピーする',
        '下のボタンで、対戦相手に送る文字をコピーします。','コピーする',async(box,note)=>{
          if(await rtcCopyText(flow.text,box)){if(active())sendStep();return;}
          note.textContent='文字を長押ししてすべてコピーし、下のボタンを押してください。';
          $('resume-next').textContent='コピーしました';
          $('resume-next').onclick=sendStep;
        },'out');
    }
    async function begin(){
      if(!active())return;
      rtc.session.setPackage(onlineSession.pkg);
      if(!host){paste();return;}
      screen(1,'文字を準備しています','このまま少しお待ちください。');
      try{flow.text=await rtcHostOffer();if(active())copyStep();}
      catch{if(active())retry();}
    }
    flow.begin=begin;
    screen(0,'接続が切れました',host?'対戦は残っています。相手とつなぎ直して、続きから遊べます。':'対戦は残っています。相手から文字が届くまでお待ちください。届いたら下のボタンを押してください。','つなぎ直す',begin);
    dialog.showModal();
    if(start)begin();
  }
  async function rtcReconnect(){
    if(!onlineSession||onlineSession.mode!=='realtime')return;
    const seat=onlineSession.seat;
    rtcEnsureSession(seat);rtc.session.setPackage(onlineSession.pkg);
    if(onlineSession.pkg.stage==='playing'){closeSheet();showResume(true);return;}
    if(seat==='host'){
      const showReconnect=async()=>{const fresh=await rtcHostOffer({restart:true});rtcSignalSheet({title:'リアルタイム対戦：再接続',body:'近くならQRを見せ、離れている場合は文字列かリンクを送ってください。送れたら「送ったので次へ」を押してください。',payload:fresh,applyLabel:'応答を取り込む',onApply:text=>rtcHostApplyAnswer(text),onRegenerate:()=>showReconnect().catch(error=>toast(error.message)),role:'host'});};
      await showReconnect();
    }else{
      rtcGuestJoin();
    }
  }
  // Optional TURN relay settings, stored per device. No relay is bundled
  // or defaulted; players who run (or subscribe to) a TURN server enter
  // it here, on both devices, and failed direct connections then retry
  // through the relay.
  function rtcTurnSettings(onBack){
    const current=rtcTurnConfig()||{};
    const urlsText=Array.isArray(current.urls)?current.urls.join(', '):(current.urls||'');
    openSheet('中継（TURN）設定',`<p>回線の組み合わせによっては、直接接続できない場合があります。その場合は中継サーバー（TURN）経由でつなげます。使う場合は、TURNサーバーのアドレスとユーザー名・パスワードを設定してください。両方の端末で同じ設定が必要です。</p><p>現在の状態：${rtcTurnConfig()?'設定済み':'未設定'}</p><label class="rtc-field">TURNサーバーのアドレス（turn: または turns: で始まる）<input id="rtc-turn-urls" type="text" placeholder="turn:example.com:3478" value="${esc(urlsText)}"></label><label class="rtc-field">ユーザー名<input id="rtc-turn-user" type="text" value="${esc(current.username||'')}"></label><label class="rtc-field">パスワード<input id="rtc-turn-pass" type="password" value="${esc(current.credential||'')}"></label><div class="menu-list"><button type="button" id="rtc-turn-save" class="primary rtc-big">保存する</button><button type="button" id="rtc-turn-clear">設定を消す</button><button type="button" id="rtc-turn-back">戻る</button></div><p id="rtc-turn-note" role="status"></p>`);
    const back=()=>{if(onBack)onBack();else rtcMenu();};
    $('rtc-turn-save').onclick=()=>{
      const urls=$('rtc-turn-urls').value.split(',').map(s=>s.trim()).filter(Boolean);
      if(!urls.length||!urls.every(u=>/^turns?:/.test(u))){$('rtc-turn-note').textContent='アドレスは turn: または turns: で始まるものを入力してください';return;}
      localStorage.setItem(RTC_TURN_KEY,JSON.stringify({urls,username:$('rtc-turn-user').value,credential:$('rtc-turn-pass').value}));
      toast('中継（TURN）設定を保存しました');
      back();
    };
    $('rtc-turn-clear').onclick=()=>{localStorage.removeItem(RTC_TURN_KEY);toast('中継（TURN）設定を消しました');back();};
    $('rtc-turn-back').onclick=back;
  }
  function rtcMenu(){
    if(learningIdle())void warmLearningProfile();
    const stored=onlineSession||onlineStored();
    const realtimeStored=stored&&stored.mode==='realtime'?stored:null;
    const finished=onlineStoredFinished(realtimeStored);
    const status=realtimeStored?`<p>${finished?'終了した対戦':'進行中'}：${esc(onlineMatchupLine(realtimeStored.pkg,realtimeStored.seat))}／あなたは${realtimeStored.seat==='host'?'ホスト':'ゲスト'}</p><p>${finished?esc(onlineStatusLine(realtimeStored.pkg,realtimeStored.seat)):'接続状態：'+esc(rtcStatusText())}</p>`:'<p>相手と直接つないで、その場で手を送り合えます。サーバーは使いません。</p>';
    openSheet('リアルタイム対戦',`${status}<div class="menu-list">${realtimeStored?`<button type="button" id="rtc-resume" class="primary">${finished?'結果を見る':'進行中の対戦を開く'}</button>${finished?'':'<button type="button" id="rtc-reconnect">再接続する</button>'}`:''}<button type="button" id="rtc-create" class="primary rtc-big">対戦を作る（招待する側）</button><button type="button" id="rtc-join">招待を受けて参加する</button><button type="button" id="rtc-turn">中継（TURN）設定${rtcTurnConfig()?'（設定済み）':''}</button>${realtimeStored?`<button type="button" id="rtc-discard">${finished?'終了した対戦のデータを消す':'進行中の通信対戦を破棄する'}</button>`:''}</div><p class="rtc-help">招待する側が接続情報を送り、相手が応答を返し、招待する側が取り込むと接続されます。画面の案内どおりに進めば大丈夫です。</p><p class="rtc-help">回線によっては直接繋がらない場合があります。その場合は招待を作り直すか、別の回線（Wi-Fiなど）でお試しください。中継（TURN）設定でつながる場合もあります。</p>`);
    $('rtc-turn').onclick=()=>rtcTurnSettings(()=>rtcMenu());
    if(realtimeStored)$('rtc-resume').onclick=async()=>{try{onlineSession=realtimeStored;rtcEnsureSession(realtimeStored.seat);rtc.session.setPackage(realtimeStored.pkg);if(realtimeStored.pkg.stage==='accepted'){if(realtimeStored.seat==='host')onlineHostFinalizeFlow(realtimeStored.pkg,'realtime');else openSheet('リアルタイム対戦','<p>配置が終わりました。ホストの配置を待っています…</p><div class="menu-list"><button type="button" id="rtc-reconnect2">再接続する</button></div>'),$('rtc-reconnect2').onclick=()=>rtcReconnect().catch(error=>toast(error.message));}else if(realtimeStored.pkg.stage==='invitation'){await rtcReconnect();}else if(await onlineLoad(realtimeStored.pkg,realtimeStored.seat)&&!rtc.channel?.readyState)showResume();}catch(error){toast(error.message);}};
    if(realtimeStored&&!finished)$('rtc-reconnect').onclick=()=>{onlineSession=realtimeStored;rtcReconnect().catch(error=>toast(error.message));};
    $('rtc-create').onclick=()=>rtcHostCreate();
    $('rtc-join').onclick=()=>rtcGuestJoin();
    if(realtimeStored)$('rtc-discard').onclick=async()=>{if(finished){if(!await confirmAction('終了した対戦のデータを消しますか？ 対戦ログも残りません。'))return;await clearFinishedBattleData();toast('対戦データを消しました');closeSheet();return;}await rtcDiscardSession();};
  }
  function loadLiveGame(snapshot){
    const result=port.loadGame(snapshot);
    if(result.ok){emptyBoard=false;Pokeca.markLiveCoinGame(game);if(onlineSession){onlineSession=null;onlineSave();}}
    return result;
  }
  // Only the device's own save can supply a pin. Imported JSON never enters here.
  async function restoreStoredGame(snapshot){
    const local=snapshot.localLearning;
    if(!local||!learningOriginAllowed(location.origin)||onlineSession)return restoreLiveGame(snapshot);
    const session=snapshot.matchId;
    const previous={learningClient,teacherRuntime,teacherKey,learningModule,learningRuntime,learningEngine,learningBasePolicy};
    try{
      const module=await import('./learning-policy-runtime.mjs');
      const client=await import('./learning-client.mjs?build='+window.PokecaMobileBuild);
      const {pin,record}=local;
      if(!/^[a-f0-9]{64}$/.test(pin.engineVersion))throw Error('invalid version');
      const pro=!!snapshot.uiAIPro;
      const baseText=pro?'pro:'+pin.engineVersion:JSON.stringify({engineVersion:pin.engineVersion,policy:'chooseTacticalCandidate'});
      const key={...(pro?{teacher:true}:{}),regulation:'H/I/J',engineVersion:pin.engineVersion,
        basePolicy:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(baseText))),x=>x.toString(16).padStart(2,'0')).join('')};
      const runtime=module.createApprovedRuntime({compatibility:key,idle:learningIdle,
        loadManifest:module.approvedProfileLoader(location,(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(1200)})),
        gate:(observation,actor,actions)=>{const t=performance.now();return Pokeca.publicTerminalSafety(observation,actor,actions,{expired:()=>performance.now()-t>=80});}});
      if(!await runtime.restore(session,pin))throw Error('invalid policy');
      const recorder=client.createLearningClient({store:client.openLearningStore(indexedDB),storage:localStorage,origin:location.origin,idle:learningIdle,tacticalCompatibility:tacticalReleaseCompatibility});
      const tag=pro?proTag(key,pin.version):'standard:'+key.engineVersion+(pin.version===key.basePolicy?'':':'+pin.version);
      if(record)recorder.restore(session,key.engineVersion,tag,record);
      learningClient=recorder;learningModule=module;
      if(pro){teacherRuntime=runtime;teacherKey=key;}else{learningRuntime=runtime;learningEngine=key.engineVersion;learningBasePolicy=key.basePolicy;}
    }catch(_){toast('学習記録を復元できません。対戦を再開します');}
    const result=restoreLiveGame(snapshot);
    if(!result.ok)({learningClient,teacherRuntime,teacherKey,learningModule,learningRuntime,learningEngine,learningBasePolicy}=previous);
    return result;
  }
  function restoreLiveGame(snapshot){
    const config=snapshot.uiAIPro;
    if(config&&!validProConfig(config))return {ok:false,errors:['AIプロの保存形式を照合できません']};
    const previous={config:proConfig,session:proSession,receipts:proReceipts,standardSession:standardReceiptSession,standardReceipts};
    proConfig=config?{version:proVersion,
      turnNumber:Number.isSafeInteger(config.turnNumber)?config.turnNumber:null,
      thinkMs:Number.isFinite(config.thinkMs)&&config.thinkMs>=0?config.thinkMs:0}:null;proSession=config?snapshot.matchId:null;proReceipts=config&&Array.isArray(config.receipts)?clone(config.receipts):[];
    standardReceiptSession=!config?snapshot.matchId:null;
    standardReceipts=!config&&Array.isArray(snapshot.uiAIStrategy?.receipts)?clone(snapshot.uiAIStrategy.receipts.filter(r=>r?.schema===1||r?.schema===2).slice(-2000)):[];
    const result=port.restoreSession(snapshot);
    if(result.ok)Pokeca.markLiveCoinGame(game);
    if(result.ok){emptyBoard=false;idlePracticeSessionId=null;if(config)proSession=port.getSessionId();else standardReceiptSession=port.getSessionId();render();onlineReattach();}
    else{proConfig=previous.config;proSession=previous.session;proReceipts=previous.receipts;standardReceiptSession=previous.standardSession;standardReceipts=previous.standardReceipts;}
    return result;
  }
  port=Pokeca.createUIPort({getGame:()=>game,setGame:next=>{game=next;},onChange:change=>{if(change.reason==='load'||change.reason==='restore')emptyBoard=false;if(change.reason==='action')idlePracticeSessionId=null;if(change.reason!=='action'){$('app').classList.remove('preparing-match');if(opponentReplay)clearOpponentReplay(opponentReplay);for(const owner of playedCards.keys())clearPlayedCard(owner);if(change.reason==='restore')aiAutoMode=restoreAIAutoMode();else if(view().fixedDeckPractice)aiAutoMode=false;selected=null;clearGesture();closeSheet();}render();},onSessionChange:()=>{if(proDispatch)return;void saveSession().catch(error=>toast('保存失敗：'+error.message+'。再開用JSONを書き出してください'));}});
  window.addEventListener('online',()=>{if(learningIdle())void warmLearningProfile();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&learningIdle())void learningClient?.flush().catch(()=>{});});
  window.PokecaMobile={...(validationUI?{replayTestAction:action=>dispatchOpponentWithReplay('ai',action,{},port.getSessionId())}:{}),features:{manualOpening:true},prepareForUpdate:async()=>{if(aiPracticeRunning||trainingBusy||!persistenceReady)throw Error('対戦の保存またはAI育成の終了待ち');await saveSession(true);},port,metrics,dispatch,isOpponentBusy:()=>aiPracticeRunning||!!opponentReplay,setAnimationsEnabled:enabled=>{animationsEnabled=!!enabled;},cancelAnimations:()=>{document.getAnimations().forEach(a=>a.cancel());},render,
    onlineRealtime:{
      hostOffer:async pkg=>{onlineSession={pkg,seat:'host',mode:'realtime'};onlineSave();rtcEnsureSession('host');rtc.session.setPackage(pkg);return rtcHostOffer();},
      guestAnswer:text=>rtcGuestAnswer(text),
      hostApplyAnswer:text=>rtcHostApplyAnswer(text),
      guestAccept:async(pkg,guestDeckSpec,placement)=>{const ob=OB();const preview=ob.previewOpening(pkg,'guest',ob.canonicalDeck(guestDeckSpec));const bonus=preview.bonus.actor===ob.GUEST?preview.bonus.max:0;const accepted=ob.acceptInvitation(pkg,{guestDeck:guestDeckSpec,guestMulligans:preview.mulligans.ai,guestBonusDraw:bonus,guestPlacement:placement,now:onlineNow()});onlineSession={pkg:accepted,seat:'guest',mode:'realtime'};onlineSave();rtc.session.setPackage(accepted);rtc.session.announce();return accepted;},
      guestStart:async pkg=>{onlineSession={pkg,seat:'guest',mode:'realtime'};onlineSave();rtc.session.setPackage(pkg);await onlineLoad(pkg,'guest',{protect:false});return pkg;},
      status:()=>rtcStatusText(),
      debug:()=>rtc?.pc?{connectionState:rtc.pc.connectionState,iceConnectionState:rtc.pc.iceConnectionState,iceGatheringState:rtc.pc.iceGatheringState,signalingState:rtc.pc.signalingState,channelState:rtc.channel?.readyState||null,phase:rtc.phase,lastCandidates:rtc.lastCandidates,localKinds:rtc.localKinds||null,remoteKinds:rtc.remoteKinds||null}:null,
      connected:()=>rtc?.channel?.readyState==='open',
      package:()=>onlineSession?JSON.parse(JSON.stringify(onlineSession.pkg)):null,
      disconnect:()=>{if(rtc?.pc)rtc.pc.close();},
      reconnectHost:async()=>{rtcEnsureSession('host');rtc.session.setPackage(onlineSession.pkg);return rtcHostOffer();}
    }};
  // Import all evidence-backed print images in one operation, independent of deck size.
  // Never modifies cards, saved matches, or print identities.
  window.PokecaImageRegistryStatus={state:'loading'};
  const imageRegistryReady=window.PokecaImageResolver.loadRegistry('./data/official-image-registry.json').then(async result=>{
    const previewCount=await window.PokecaImageResolver.loadPreviews('./data/fixed-deck-preview-bindings.json');
    result.previewBindings=previewCount;
    window.PokecaImageRegistryStatus={state:'ready',...result};
    redrawImagesWhenIdle();
  }).catch(error=>{
    window.PokecaImageRegistryStatus={state:'error',message:String(error.message||error)};
    console.error('Official image registry load failed',error);
  });
  let restored=false,recoveryWarning='';
  const sessionReady=(async()=>{
  try{store=PokecaStorage.createIndexedMatchStore(window.localStorage);const saves=await store.list();if(saves.length){const valid=saves.filter(entry=>entry.valid);if(!valid.length)throw Error('保存データを確認できません（既存データは削除しません）');let failures=[];for(const entry of valid){try{const result=await restoreStoredGame(await store.read(entry.matchId));if(!result.ok)throw Error(result.errors.join(' / '));restored=true;break;}catch(error){failures.push(entry.matchId+': '+String(error?.message||error));}}if(!restored)throw Error('保存データの再開に失敗：'+failures.join(' / '));}}
  catch(error){recoveryWarning=error.message;storageUnavailable=true;}
  if(!restored){const loaded=loadLiveGame(game);if(!loaded.ok)toast(loaded.errors.join(' / '));idlePracticeSessionId=port.getSessionId();emptyBoard=true;render();}
  persistenceReady=true;
  if(restored&&view().fixedDeckPractice)aiAutoMode=false;
  if(view().referenceEffectValidation){try{window.PokecaReferenceValidationStop=JSON.parse(localStorage.getItem('pokeca-reference-stop:'+port.getSessionId())||'null');}catch{}if(referenceStopped()){aiAutoMode=false;render();}}
  if(restored&&location.hash==='#battle'&&aiAutoMode&&view().turnPlayer==='ai'&&view().status==='active')void runOpponentPracticeTurn();
  if(recoveryWarning){$('save-status').textContent=storageUnavailable?'端末保存不可・JSON書出し':'保存の確認が必要';$('save-status').classList.add('save-error');toast('自動再開できませんでした：'+recoveryWarning+'。必要なら再開用JSONを書き出してください');}
  else{saveSafely();if(restored)toast('前回の対戦を再開しました');}
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveSafely();});
  window.addEventListener('pagehide',saveSafely);
  })();
  // Online-only players must not need to start an AI match to enable the
  // authenticated learning client. Recheck on verified release or idle startup.
  window.addEventListener('pokeca-release-ready',()=>{void sessionReady.then(()=>warmLearningProfile());});
  void sessionReady.then(()=>warmLearningProfile());
  // Realtime invite link (#rtc=...): open the join sheet prefilled, or
  // apply an answer when this device is a host waiting for one.
  sessionReady.then(async()=>{
    const match=location.hash.match(/#rtc=([A-Za-z0-9_-]+)/);
    if(!match)return;
    try{
      const signal=RT().decodeSignal(match[1]);
      if(signal.role==='answer'&&rtc?.pc&&rtc.seat==='host'){await rtcHostApplyAnswer(match[1]);toast('相手の応答を取り込みました。接続を待っています');}
      else if(signal.role==='offer')rtcGuestJoin(match[1]);
      else toast('この接続リンクはこの端末では使えません');
    }catch(error){toast('接続リンクを確認できません：'+error.message);}
  }).catch(()=>{});
  window.PokecaMobile.refreshDeckAI = deck => {
    const select=$('ai-training-mode');if(!select?.options[3])return;
    let core=null;try{if(deck)core=deckTraining(deck);}catch{}
    const trained=core?.adopted(),g=core?.growthView();select.options[3].disabled=!trained;select.options[3].textContent=trained?'デッキ専用育成AI Lv.'+g.level:'デッキ専用育成AI（未育成）';if(!trained&&select.value==='deck-trained')select.value='standard';
    const shared=deck&&deckTransfer().lookup(deck);select.options[4].disabled=!shared;select.options[4].textContent=shared?'共有・復元AI（受取データ）':'共有・復元AI（未登録）';if(!shared&&select.value==='shared-trained')select.value='standard';
  };
  window.PokecaMobile.startSavedDeck = async (manifest) => {
    await sessionReady;
    if(aiPracticeRunning)throw Error('AI操作が完了するまで待ってください');
    if(trainingBusy)throw Error('AI育成を停止してから開始してください');
    if(!showAITraining){chooseReferenceOpening(manifest,0,{},validationUI?aiTraining.standard():'pro');return;}
    const mode=$('ai-training-mode');let selected=mode?.value==='trial'&&typeof Pokeca.choosePreparationCandidate==='function'?'trial':mode?.value==='trained'?aiTraining.adopted()?.profile:aiTraining.standard();
    if(mode?.value==='deck-trained'){const trained=deckTraining(manifest.decks[1]).adopted();selected=trained?.profile;if(!selected)throw Error('このデッキ構成の専用AIは未育成です');const plans=new Map(Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));manifest={...manifest,decks:[manifest.decks[0],applyTrainingHalves(manifest.decks[1],plans,trained.halves||[])]};}
    if(mode?.value==='shared-trained'){const shared=deckTransfer().lookup(manifest.decks[1]);selected=shared?.profile;if(!selected)throw Error('このデッキ構成の共有AIがありません');const plans=new Map(Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records.map(r=>[String(r.officialCardId),r]));manifest={...manifest,decks:[manifest.decks[0],applyTrainingHalves(manifest.decks[1],plans,shared.halves||[])]};}
    if(mode)mode.value='standard';
    chooseReferenceOpening(manifest,0,{},selected||aiTraining.standard());
  };
  window.PokecaMobile.returnToDecks = async () => {
    await sessionReady;
    if(aiPracticeRunning)throw Error('AI操作が完了するまで待ってください');
    if(!await protectBeforeNewMatch())throw Error('対戦を保存できませんでした');
    closeSheet();
  };
  window.PokecaMobile.resumeBattle = () => { if(persistenceReady&&!trainingBusy)resumeReferenceAI(); };
  installTrainingControls();
})();
