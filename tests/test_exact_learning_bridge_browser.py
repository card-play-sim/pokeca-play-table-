import json,subprocess,os
from playwright.sync_api import sync_playwright
fixture=json.loads(subprocess.check_output(['node','tests/exact-archive-browser-fixture.mjs'],text=True))
server=subprocess.Popen(['node','tests/learning-browser-server.cjs'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env={**os.environ,'POKECA_TEST_EXACT':'1'})
port=server.stdout.readline().strip()
assert port.isdigit(),port
origin='http://127.0.0.1:'+port
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
  page=browser.new_context(**p.devices['Pixel 5']).new_page()
  page.goto(origin+'/learning-test.html')
  page.locator('#gate-password').fill('learning-test-only')
  page.get_by_role('button',name='入る').click()
  page.wait_for_url('**/learning-test.html')
  init="""async f=>{
   const m=await import('/ui/learning-client.mjs');window.idle=true;
   window.store=m.openLearningStore(indexedDB);window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>window.idle,tacticalCompatibility:()=>({build:'267',engineVersion:f.engineVersion})});
   return client.authorize();
  }"""
  assert page.evaluate(init,fixture)
  assert page.evaluate("""async f=>{
   const blob=new Blob([Uint8Array.from(atob(f.blob),c=>c.charCodeAt(0))]);
   return store.save({id:f.id,blob,payload:f.summary,bytes:new TextEncoder().encode(JSON.stringify(f.summary)).length,tactical:{status:'pending'}});
  }""",fixture)=='queued'
  assert page.evaluate('client.flush()')['sent']==1
  page.evaluate('window.idle=false')
  assert page.evaluate('client.tacticalTick()')['status']=='paused'
  page.evaluate('window.idle=true')
  r=page.evaluate('client.tacticalTick()')
  attempts=1
  while r['status']=='pending' and attempts<30:
   page.reload();assert page.evaluate(init,fixture)
   r=page.evaluate('client.tacticalTick()');attempts+=1
  assert r['status']=='done',r
  # Close/reload the page between analysis and supplemental send.
  page.reload();assert page.evaluate(init,fixture)
  r=page.evaluate('client.tacticalTick()')
  assert r['status']=='exact_sent',r
  state=page.evaluate("async()=>await (await fetch('/__fixture_state')).json()")
  assert state['matches']==state['exactRows']==1,state
  exact=json.loads(state['exactPayloads'][0]['payload'])
  assert exact['pairs'] and len(exact['pairs'][0][2])==2,exact
  assert exact['bad'] and all(isinstance(i,int) and 0<=i<len(exact['pairs']) for i in exact['bad']),exact
  assert page.evaluate('client.tacticalTick()')['status']=='empty'
  assert page.evaluate("async()=>await (await fetch('/__fixture_state')).json()")==state
  browser.close()
 print(json.dumps({'browser':'Chromium Pixel 5','worker':True,'realIndexedDB':True,'baseRows':1,'supplementRows':1,'reloadedAndSent':True,'duplicate':0,'pairs':len(exact['pairs']),'approved':0,'fixture':True}))
finally:
 server.terminate();server.wait(timeout=10)
