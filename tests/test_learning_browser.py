import json,subprocess,urllib.request,os
from playwright.sync_api import sync_playwright
from pathlib import Path
server=subprocess.Popen(['node','tests/learning-browser-server.cjs'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
port=server.stdout.readline().strip()
assert port.isdigit(),port
origin='http://127.0.0.1:'+port
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
  context=browser.new_context(**p.devices['Pixel 5'])
  page=context.new_page()
  page.goto(origin+'/learning-test.html')
  page.locator('#gate-password').fill('learning-test-only')
  page.get_by_role('button',name='入る').click()
  page.wait_for_url('**/learning-test.html')
  init="""async () => {
   const m=await import('/ui/learning-client.mjs');window.isIdle=true;
   window.store=m.openLearningStore(indexedDB);
   window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>window.isIdle});
   return client.authorize();
  }"""
  assert page.evaluate(init)
  record="""async () => {
   const before={referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:2,players:[{id:'ai',prizes:6,deckCount:40,active:{species:'Main',energyCards:[]},bench:[{species:'Other',energyCards:[]}],hand:[{kind:'energy',name:'PRIVATE_SHOULD_NOT_UPLOAD'}],deck:[],prizeCards:[]},{id:'you',prizes:6,bench:[],hand:[],deck:[],prizeCards:[]}]};
   const base={type:'attach_energy',cardIndex:0,target:0},alt={type:'attach_energy',cardIndex:0,target:'active'};
   const receipt={phase:'setup',attachment:{reason:'develop_attack'},plan:{primary:{species:'Main'}}};
   if(!client.begin('fixture-match-one','a'.repeat(64),'standard:'+'a'.repeat(64)))throw Error('begin failed');
   window.isIdle=false;client.capture('fixture-match-one',{observation:before,legalActions:[base,alt]},base,receipt);
   const paused=await client.flush();if(paused.status!=='paused')throw Error('sent during battle');
   client.confirmed('fixture-match-one',base,{ok:true},before);
   await client.finish('fixture-match-one',{status:'finished',winner:'ai',history:[]});window.isIdle=true;
   return client.stats();
  }"""
  stats=page.evaluate(record); assert stats['count']==1 and stats['pending']==1,stats
  context.set_offline(True)
  retained=page.evaluate('async()=>({result:await client.flush(),stats:await client.stats()})')
  assert retained['stats']['pending']==1 and retained['result']['sent']==0,retained
  context.set_offline(False)
  page.reload();assert page.evaluate(init)
  synced=page.evaluate('async()=>({result:await client.flush(),stats:await client.stats()})')
  assert synced['result']['sent']==1 and synced['stats']['pending']==0 and synced['stats']['count']==1,synced
  actual=json.load(urllib.request.urlopen(origin+'/__fixture_state'))
  assert actual['matches']==1 and 'PRIVATE_SHOULD_NOT_UPLOAD' not in actual['payloads'][0]['payload'],actual
  payload=json.loads(actual['payloads'][0]['payload'])
  assert payload['schema']==2 and payload['decisions'][0]['reasonCode']=='develop_attack',payload
  assert len(payload['decisions'][0]['attachment']['alternatives'])==1,payload
  assert page.evaluate(record)['count']==1
  assert page.evaluate('async()=> (await client.flush()).sent')==0
  assert json.load(urllib.request.urlopen(origin+'/__fixture_state'))['matches']==1
  # A finished Pro match reserves 32 KiB for optional comparison review.
  # Simulate an analyzer failure and a mobile response slower than the old
  # 2.5-second POST timeout. The real gate and real IDB still own receipts.
  repair=page.evaluate("""async()=>{
    const m=await import('/ui/learning-client.mjs');
    let clock=0, idle=true, mode='interrupt', calls=0, reviews=0, slow=false, lost=false;
    const posted=[];
    let entered;
    const workerFactory=()=>{
      reviews++;
      return {terminate(){},postMessage(){
        if(mode==='interrupt'){entered?.();return;}
        if(mode==='failure'){queueMicrotask(()=>this.onerror());return;}
        queueMicrotask(()=>this.onmessage({data:mode}));
      }};
    };
    const make=()=>m.createLearningClient({store,storage:localStorage,origin:location.origin,
      idle:()=>idle,now:()=>clock,continuationWorkerFactory:workerFactory,
      fetcher:async(u,o)=>{
        if(o.method==='POST'){
          calls++;posted.push(o.body);
          if(slow)await new Promise(r=>setTimeout(r,3100));
          if(o.signal.aborted)throw Error('mobile timeout');
          const res=await fetch(u,o);
          if(lost){lost=false;throw Error('response lost');}
          return res;
        }
        return fetch(u,o);
      }});
    const before={referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:2,
      players:[{id:'ai',prizes:6,deckCount:40,active:{species:'Main',energyCards:[]},
      bench:[{species:'Other',energyCards:[]}],hand:[{kind:'energy',name:'PRIVATE_SHOULD_NOT_UPLOAD'}],
      deck:[],prizeCards:[]},{id:'you',prizes:6,bench:[],hand:[],deck:[],prizeCards:[]}]};
    const a={type:'attach_energy',cardIndex:0,target:0},b={type:'attach_energy',cardIndex:0,target:'active'};
    let c=make();await c.authorize();
    const add=async id=>{
      if(!c.begin(id,'a'.repeat(64),'pro:'+'a'.repeat(64)))throw Error('begin failed');
      c.capture(id,{observation:before,legalActions:[a,b]},a,{phase:'setup',attachment:{reason:'develop_attack'}});
      c.confirmed(id,a,{ok:true},before);await c.finish(id,{status:'finished',winner:'you',history:[]});
      const [row]=await store.pending();return row;
    };
    const original=await add('slow-pro-review');
    if(!original.review)throw Error('review missing');
    const reached=new Promise(r=>entered=r),first=c.flush();
    await reached;idle=false;await first;
    const interrupted=await store.pending();
    if(calls!==0||!interrupted[0]?.review)throw Error('interruption changed queue');
    // New client simulates restart without altering IndexedDB.
    idle=true;mode='failure';lost=true;slow=true;c=make();
    const fail=await c.flush(),frozen=(await store.pending())[0];
    if(fail.sent!==0||frozen.review||JSON.stringify(frozen.payload)!==JSON.stringify(original.payload))throw Error('fallback not frozen');
    const archiveBefore=await store.archive(original.id);
    const early=await c.flush();
    clock+=46000;slow=false;
    const delivered=await c.flush();
    if(delivered.sent!==1||posted[0]!==posted[1]||!await store.archive(original.id))throw Error('receipt retry/archive loss');
    // A valid reviewed payload is still used, rather than always falling back.
    const next=await add('successful-pro-review');
    mode={...next.payload,ending:'win'};
    const success=await c.flush();
    return {interrupted:calls>=2,early:early.status,delivered:delivered.sent,success:success.sent,
      reviews,calls,archiveBytes:archiveBefore.size,verified:JSON.parse(posted[2]).ending==='win',
      pending:(await c.stats()).pending};
  }""")
  assert repair['early']=='paused' and repair['delivered']==1 and repair['success']==1 and repair['reviews']==3 and repair['calls']==3 and repair['archiveBytes']>0 and repair['verified'] and repair['pending']==0,repair
  actual=json.load(urllib.request.urlopen(origin+'/__fixture_state'))
  assert actual['matches']==3 and all('PRIVATE_SHOULD_NOT_UPLOAD' not in r['payload'] for r in actual['payloads']),actual
  cap=page.evaluate("async()=>{const s=await store.stats();const row={id:'reserve-fixture',blob:new Blob(['a']),payload:{fixture:true},bytes:1};const result=await store.save(row,{archive:0,pending:8,reserve:8});const full=await store.save({...row,id:'over-capacity',blob:new Blob(['123456789'])},{archive:0,pending:8,reserve:8});return {result,full,stats:await store.stats(),before:s};}")
  assert cap['result']=='queued' and cap['full']=='full' and cap['stats']['reserveBytes']==1,cap
  browser.close()
 print(json.dumps({'result':'pass','browser':'Chromium Pixel 5','localArchive':1,'D1MockRecords':1,'duringBattleUpload':0,'offlineRetained':True,'restartSynced':True,'duplicatePrevented':True,'privateDataUpload':0,'reasonAndAlternative':True,'slowProFallback':repair},ensure_ascii=False))
finally:
 server.terminate();server.wait(timeout=10)
