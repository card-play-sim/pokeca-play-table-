import json, subprocess, os, time
from playwright.sync_api import sync_playwright
# Browser worker and real IndexedDB, not a Node substitute. Authenticated local
# mock gate; no real DB, no external service, no new approval or upload.
fixture=json.loads(subprocess.check_output(['node','tests/tactical-browser-fixture.mjs'],text=True))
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
  init="""async f=>{
   const m=await import('/ui/learning-client.mjs');window.isIdle=true;
   window.store=m.openLearningStore(indexedDB);
   window.client=m.createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>window.isIdle,
    tacticalCompatibility:()=>({build:'267',engineVersion:f.engineVersion})});
   return client.authorize();
  }"""
  assert page.evaluate(init,fixture)
  # The already-acknowledged row remains in the original archive: local
  # analysis cannot block/resend D1. Test with a fixture-only saved prefix.
  assert page.evaluate("""async f=>{
    const blob=new Blob([Uint8Array.from(atob(f.blob),c=>c.charCodeAt(0))]);const id='tactical-fixture';
    const s=await store.save({id,blob,payload:{test:true},bytes:13});await store.ack(id);
    return s;
  }""",fixture)=='queued'
  # Active match must not start a worker.
  page.evaluate('window.isIdle=false')
  assert page.evaluate('client.tacticalTick()')['status']=='paused'
  page.evaluate('window.isIdle=true')
  first=page.evaluate('async()=>{const r=await client.tacticalTick();window.isIdle=false;return r;}')
  assert first['status']=='pending',first
  details=page.evaluate('async()=>{const r=await store.tacticalPending();return {status:r.tactical.status,processed:r.tactical.processed,selected:r.tactical.selected,evidence:r.tactical.checkpoint.evidence};}')
  assert details['processed']==1 and details['selected']==2 and details['evidence'][0]['kind']=='relative_order',details
  # Reload from persistent checkpoint. No active battle; same archive, same
  # engine. Only one candidate: duplicate restart cannot produce another.
  page.reload()
  assert page.evaluate(init,fixture)
  # Each exact comparison pass persists; prove monotonic advancement of
  # the completed-position cursor or the current position's legal offset.
  cursor=(details['processed'],0,0)
  passes=0;restarted=False
  while True:
   second=page.evaluate('async()=>{window.isIdle=true;const r=await client.tacticalTick();window.isIdle=false;return r;}')
   assert second['status'] in ('pending','done'),second
   passes+=1;assert passes<500
   if second['status']=='done':break
   current=page.evaluate("async()=> (await store.tacticalPending()).tactical")
   cp=current['checkpoint'];next_cursor=(cp['cursor'],cp.get('exactCursor',0),cp.get('moveProgress',{}).get('nextOffset',0))
   assert next_cursor>cursor,(cursor,next_cursor);cursor=next_cursor
   if not restarted and cp.get('moveProgress'):
    page.reload();assert page.evaluate(init,fixture);restarted=True
  assert restarted and passes>1
  page.evaluate('window.isIdle=true')
  stats=page.evaluate('client.stats()')
  assert stats['pending']==0 and stats['count']==1 and stats['tactical']=={'pending':0,'done':1,'held':0,'materials':1},stats
  assert page.evaluate('client.tacticalTick()')['status']=='empty'
  assert page.evaluate("async()=>{const v=await fetch('/__fixture_state');return (await v.json()).matches;}")==0
  # Same archived evidence stores no raw named fields / board, no approval.
  saved=page.evaluate("""async()=>{const db=await new Promise((yes,no)=>{const q=indexedDB.open('pokeca-private-learning-v1',1);q.onsuccess=()=>yes(q.result);q.onerror=no});return new Promise((yes,no)=>{const q=db.transaction('records').objectStore('records').get('tactical-fixture');q.onsuccess=()=>yes(q.result.tactical);q.onerror=no});}""")
  value=json.dumps(saved,ensure_ascii=False)
  assert 'reference-' not in value and '"hand"' not in value and '"deck"' not in value and '"beforeState"' not in value and saved['evidence'][0]['approved'] is False,saved
  browser.close()
 print(json.dumps({'browser':'Chromium Pixel 5','realWorker':True,'archiveRestart':True,'midExactRestart':restarted,'partialCheckpoints':passes,'evidence':1,'duplicate':0,'DBWrites':0,'approved':0},ensure_ascii=False))
finally:
 server.terminate();server.wait(timeout=10)
