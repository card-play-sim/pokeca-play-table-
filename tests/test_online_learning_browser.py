"""Real Chromium module worker and IndexedDB; password gate + SQLite D1 adapter.
No production DB access. Finished package comes from actual tournament decks.
"""
import json,subprocess,urllib.request,os
from playwright.sync_api import sync_playwright
from pathlib import Path
subprocess.run(['node','tests/online-learning.test.mjs'],check=True)
pkg=json.loads(Path('/tmp/online-learning-fixture.json').read_text())
server=subprocess.Popen(['node','tests/learning-browser-server.cjs'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
port=server.stdout.readline().strip()
assert port.isdigit(),port
origin='http://127.0.0.1:'+port
def state():
 return json.load(urllib.request.urlopen(origin+'/__fixture_state'))
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox'])
  init="""async()=>{const m=await import('/ui/learning-client.mjs');window.isIdle=true;window.store=m.openLearningStore(indexedDB);window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>window.isIdle});return client.authorize();}"""
  for i in range(2):
   context=browser.new_context(**p.devices['Pixel 5'])
   page=context.new_page()
   page.goto(origin+'/learning-test.html')
   page.locator('#gate-password').fill('learning-test-only')
   page.get_by_role('button',name='入る').click()
   page.wait_for_url('**/learning-test.html')
   assert page.evaluate(init)
   assert not page.evaluate("async pkg=>{window.isIdle=false;return client.finishOnline(pkg,'267')}",pkg)
   assert state()['matches']==i, state()
   # Real module worker, no mock.
   assert page.evaluate("async pkg=>{window.isIdle=true;return client.finishOnline(pkg,'267')}",pkg),page.evaluate('()=>client.stats()')
   stats=page.evaluate('()=>client.stats()')
   assert stats['count']==1 and stats['pending']==1,stats
   # Browser reload retains unsent sanitized record.
   page.reload();assert page.evaluate(init)
   sync=page.evaluate('async()=>({result:await client.flush(),stats:await client.stats()})')
   assert sync['result']['sent']==1 and sync['stats']['pending']==0,sync
   assert state()['matches']==1,state()
   assert page.evaluate("async pkg=>client.finishOnline(pkg,'267')",pkg)
   assert page.evaluate('async()=> (await client.flush()).sent')==0
   context.close()
  st=state()
  payload=json.loads(st['payloads'][0]['payload'])
  assert payload['source']=='human_online' and payload['totalActions']==len(pkg['actions'])
  assert 'reference-' not in json.dumps(payload)
  browser.close()
 print(json.dumps({'status':'PASS','realBrowser':'Chromium Pixel5','twoDevices':True,'dbRows':st['matches'],'bytes':st['usage']['bytes'],'totalActions':payload['totalActions'],'duringBattleUpload':0,'reopenRetained':True,'privateDataUpload':0},ensure_ascii=False))
finally:
 server.terminate();server.wait(timeout=10)
