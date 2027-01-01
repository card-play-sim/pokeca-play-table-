"""Local browser -> real Pro Worker -> actual gate -> SQLite D1 substitute."""
import json, os, subprocess, urllib.request
from playwright.sync_api import sync_playwright
server=subprocess.Popen(['node','tests/learning-browser-server.cjs'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
port=server.stdout.readline().strip()
assert port.isdigit(),port
origin='http://127.0.0.1:'+port
def db():
 return json.load(urllib.request.urlopen(origin+'/__fixture_state'))
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
  ctx=browser.new_context(**p.devices['Pixel 5']);page=ctx.new_page()
  page.goto(origin+'/learning-test.html')
  page.locator('#gate-password').fill('learning-test-only');page.get_by_role('button',name='入る').click()
  page.wait_for_url('**/learning-test.html')
  init="""async()=>{
   const m=await import('/ui/learning-client.mjs');window.m=m;
   window.PokecaMobileBuild='267';window.isIdle=true;window.dropReply=false;
   window.store=m.openLearningStore(indexedDB);
   window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>isIdle,
    fetcher:async(u,o)=>{const r=await fetch(u,o);if(dropReply&&u.pathname.endsWith('/records')){dropReply=false;throw Error('lost successful response');}return r;}});
   return client.authorize();
  }"""
  assert page.evaluate(init)
  groups=page.evaluate("""async()=>{
   const pair=i=>[[2,3,2,1,2,1,3,0,0,0,0,0],[2,3,2,1,1,1,3,0,0,0,0,0],[[2,[[2,1,i+1]]],[2,[[2,1,i+1]]]]];
   const group=(id,n)=>({src:id,eng:'c'.repeat(64),base:'d'.repeat(64),decks:['e'.repeat(64),'f'.repeat(64)],pairs:Array.from({length:n},(_,i)=>pair(i)),bad:Array.from({length:n},(_,i)=>i)});
   const a=group('a'.repeat(64),30),b=group('b'.repeat(64),4);
   for(const g of [a,b]){await store.save({id:g.src,blob:new Blob(['fixture']),payload:{test:true},bytes:13,tactical:{status:'done',exactEnabled:true,exact:g}});await store.ack(g.src);}
   return [a,b];
  }""")
  assert page.evaluate("async()=> (await store.exactPending()).block.groups.map(g=>g.pairs.length)")==[30]
  # Craft valid record archives, then let the actual production Pro Worker
  # rebuild the final payload from each archive. Synthetic scenes are
  # transport fixtures, not evidence about playing strength.
  enqueue="""async({label,n,group})=>{
   const P=id=>({id,prizes:6,bench:[],hand:[],deck:[],prizeCards:[],deckCount:40});
   const d={actor:'ai',observation:{referenceEffectValidation:true,turnPlayer:'ai',turnNumber:3,players:[P('ai'),P('you')]},legal:[{type:'end_turn'}],selected:{type:'end_turn'},after:{players:[P('ai'),P('you')]},reason:{phase:'exchange',reason:'unknown'}};
   const record={schema:1,finished:true,matchId:label,engineVersion:'c'.repeat(64),aiVersion:'pro:'+'c'.repeat(64),regulation:'H/I/J',winner:'ai',ending:'finished',decisions:Array.from({length:n},()=>d),exact:{v:1,groups:[group]}};
   const payload=await m.summarize({...record,decisions:[d]},null);
   const {decisions,...header}=record;const steps=decisions.map(({observation,...rest})=>({...rest,full:observation}));
   const blob=await new Response(new Blob([JSON.stringify({codec:1,header,steps})]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
   await store.save({id:payload.matchId,blob,payload,review:true,bytes:32768});
   return payload.matchId;
  }"""
  finish="""async label=>{
   const before={referenceEffectValidation:true,status:'active',turnPlayer:'ai',turnNumber:2,players:[{id:'ai',prizes:6,deckCount:40,active:{species:'Main',energyCards:[]},bench:[{species:'Other',energyCards:[]}],hand:[{kind:'energy',name:'PRIVATE_SHOULD_NOT_UPLOAD'}],deck:[],prizeCards:[]},{id:'you',prizes:6,bench:[],hand:[],deck:[],prizeCards:[]}]};
   const base={type:'attach_energy',cardIndex:0,target:0},alt={type:'attach_energy',cardIndex:0,target:'active'};
   const receipt={phase:'setup',attachment:{reason:'develop_attack'},plan:{primary:{species:'Main'}}};
   if(!client.begin(label,'c'.repeat(64),'pro:'+'c'.repeat(64)))throw Error('begin failed');
   window.isIdle=false;client.capture(label,{observation:before,legalActions:[base,alt]},base,receipt);
   if((await client.flush()).status!=='paused')throw Error('sent during battle');
   client.confirmed(label,base,{ok:true},before);
   await client.finish(label,{status:'finished',winner:'ai',history:[]});window.isIdle=true;
   return (await store.pending())[0].payload.exact.groups.map(g=>g.pairs.length);
  }"""
  assert page.evaluate(finish,'first')==[30]
  page.evaluate('window.dropReply=true')
  lost=page.evaluate('client.flush()')
  assert lost['status']=='retained' and db()['matches']==1,lost
  assert page.evaluate("async()=> (await store.pending())[0].review") is False
  assert page.evaluate("async()=> (await store.exactPending()).block.groups.map(g=>g.pairs.length)")==[4]
  page.reload();assert page.evaluate(init)
  assert page.evaluate('client.flush()')['sent']==1
  assert db()['matches']==1
  assert page.evaluate("async()=> (await store.exactPending()).block.groups.map(g=>g.pairs.length)")==[4]
  page.evaluate(enqueue,{'label':'trim','n':300,'group':groups[1]})
  assert page.evaluate('client.flush()')['sent']==1
  payloads=[json.loads(x['payload']) for x in db()['payloads']]
  assert len(payloads)==2 and sum('exact' in x for x in payloads)==1,payloads
  assert page.evaluate("async()=> (await store.exactPending()).block.groups.map(g=>g.pairs.length)")==[4]
  assert page.evaluate(finish,'second')==[4]
  assert page.evaluate('client.flush()')['sent']==1
  payloads=[json.loads(x['payload']) for x in db()['payloads']]
  actual=[g for x in payloads for g in x.get('exact',{}).get('groups',[])]
  assert sorted(actual,key=lambda g:g['src'])==groups
  assert page.evaluate('store.exactPending()') is None
  assert all(len(json.dumps(x,separators=(',',':')).encode())<=32768 for x in payloads)
  assert page.evaluate("async()=> (await store.stats()).pending")==0
  browser.close()
 print(json.dumps({'browser':'Chromium Pixel 5','realProWorker':True,'pairs':34,'badPairs':34,'lostResponseRetried':True,'trimmedEvidenceRetained':True,'storedRecords':3,'duplicateRecords':0,'pending':0}))
finally:
 server.terminate();server.wait(timeout=10)
