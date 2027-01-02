"""Actual finish/flush, IndexedDB and authenticated SQLite gate, deterministic
post-match comparison fixture. No real D1 or claim about AI strength."""
import json, os, subprocess, urllib.request
from playwright.sync_api import sync_playwright
server=subprocess.Popen(['node','tests/learning-browser-server.cjs'],env={**os.environ,'POKECA_EXACT_SUPPLEMENT_FIXTURE':'1'},stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
port=server.stdout.readline().strip();assert port.isdigit(),port
origin='http://127.0.0.1:'+port
def db():
 return json.load(urllib.request.urlopen(origin+'/__fixture_state'))
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
  page=browser.new_context(**p.devices['Pixel 5']).new_page()
  page.goto(origin+'/learning-test.html')
  page.locator('#gate-password').fill('learning-test-only');page.get_by_role('button',name='入る').click()
  page.wait_for_url('**/learning-test.html')
  init="""async()=>{
   const m=await import('/ui/learning-client.mjs');window.m=m;window.isIdle=true;window.dropReply=false;
   window.store=m.openLearningStore(indexedDB);
   window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>isIdle,
    tacticalCompatibility:()=>({build:'267',engineVersion:'c'.repeat(64)}),
    tacticalWorkerFactory:()=>({terminate(){},postMessage(data){(async()=>{
     const raw=await new Response(data.blob.stream().pipeThrough(new DecompressionStream('gzip'))).json();
     const archive=raw.header.humanResearch;
     const decks=await Promise.all(archive.initial.players.map(async p=>{
      const map=new Map();for(const c of [...p.deck,...p.hand,...p.prizeCards])map.set(c.officialCardId,(map.get(c.officialCardId)||0)+1);
      return hash(JSON.stringify([...map.entries()].sort((a,b)=>a[0]-b[0])));
     }));
     const first=[[2,3,2,1,2,1,3,0,0,0,0,0],[2,3,2,1,1,1,3,0,0,0,0,0],[[2,[[2,1,1]]],[2,[[2,1,1]]]]];
     // A second pass finds a different board context, and preserves the
     // original pair byte-for-byte even though final evidence order changes.
     const second=structuredClone(first);second[0][10]=1;second[1][10]=1;
     const complete=!!data.checkpoint;
     this.onmessage({data:{id:data.id,status:'shadow_only',approved:false,complete,checkpoint:{cursor:complete?2:1},evidence:[],
      exactPairs:complete?[second,first]:[first],
      exactBad:complete?[0,1]:[0],exactDecks:decks,exactEng:'c'.repeat(64),exactBase:await hash('pro:'+'c'.repeat(64))}});
    })().catch(e=>this.onerror(e));}}),
    fetcher:async(u,o)=>{const r=await fetch(u,o);if(dropReply&&u.pathname.endsWith('/records')&&JSON.parse(o.body).kind==='exact_supplement'){window.dropReply=false;throw Error('lost supplement ACK');}return r;}});
   window.hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
   return client.authorize();
  }"""
  assert page.evaluate(init)
  assert page.evaluate("async()=> (await import('/tests/exact-supplement-source-fixture.mjs')).finishSource(client,store,value=>window.isIdle=value)")
  source=page.evaluate("store.pending()")[0]['payload']
  assert source['trace'][0][0]==2,source['trace']
  flushed=page.evaluate('client.flush()')
  assert flushed['sent']==1,{'flush':flushed,'details':page.evaluate('client.stats()'),'db':db()}
  first=db();assert first['matches']==first['writes']==1 and not first['supplements'],first
  page.evaluate('window.dropReply=true')
  assert page.evaluate('client.tacticalTick()')['status']=='pending'
  page.wait_for_function("""async()=> (await (await fetch('/__fixture_state')).json()).supplements.length===1""")
  second=db();assert second['matches']==1 and second['writes']==2 and second['payloads']==first['payloads'],second
  assert page.evaluate('store.supplementPending()') is not None
  assert page.evaluate('async()=> (await store.tacticalPending()).tactical.status')=='pending'
  page.reload();assert page.evaluate(init)
  supply=page.evaluate('client.flush()');assert supply.get('supplementSent')==1 and supply['sent']==0,supply
  assert db()==second
  assert page.evaluate('store.supplementPending()') is None
  assert page.evaluate('client.flush()')['status']=='empty'
  assert page.evaluate('client.tacticalTick()')['status']=='done'
  page.wait_for_function("""async()=> (await (await fetch('/__fixture_state')).json()).supplements.length===2""")
  page.wait_for_function('async()=> (await store.supplementPending())===null')
  final=db();assert final['matches']==1 and final['writes']==3 and final['payloads']==first['payloads'],final
  assert second['supplements'][0] in final['supplements'],(second,final)
  assert page.evaluate('client.flush()')['status']=='empty'
  assert page.evaluate("async()=> (await store.stats()).pending")==0
  browser.close()
 print(json.dumps({'browser':'Chromium Pixel 5','actualFinish':True,'comparisonFixture':True,'matches':1,'supplements':2,'writes':3,'firstStoredWhilePending':True,'lostReceiptRetried':True,'sourceDigestUnchanged':True,'nextMatchRequired':False}))
finally:
 server.terminate();server.wait(timeout=10)
