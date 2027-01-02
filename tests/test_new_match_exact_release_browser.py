"""Real Android-sized Chromium + real SW, no external network.
The predecessor fixture changes only engine bytes in the same visible build,
then rebuilds exact release proofs. The successor is the actual candidate.
Use a local TLS origin mapped in Chromium, so the unmodified authenticated
learning client can load a mock approved profile through its real endpoint.
"""
import asyncio, hashlib, json, os, re, ssl, subprocess, tempfile, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
from playwright.async_api import async_playwright
from browser_opening import finish_opening
from test_saved_opponent_selection_browser import SETUP

ROOT=Path(__file__).resolve().parents[1]
HOST='fixture.pokeca-play-table.pages.dev'
def sha(b):return hashlib.sha256(b).hexdigest()
sw=(ROOT/'sw.js').read_text()
build=re.search(r'const BUILD="(\d+)";',sw)[1]
target=re.search(r"const CACHE='([^']+)';",sw)[1]
files=json.loads(sw.split('const FILES=',1)[1].split(';\nconst absolute=',1)[0])
engine='./ui/engine.bundle.js?build='+build
teacher='./ui/teacher-pro-worker.js?build='+build
identity='./ui/release-identity.js?build='+build
old_engine=(ROOT/'ui/engine.bundle.js').read_bytes()+b'\n// same-build predecessor fixture\n'
old_files=dict(files);old_files.pop(identity);old_files[engine]=sha(old_engine)
old_cache='pokeca-first-playable-v'+build+'-'+sha(json.dumps(old_files,ensure_ascii=False,separators=(',',':')).encode()+(ROOT/'scripts/pwa-worker-template.js').read_bytes())[:16]
old_identity=('// fixture\nwindow.PokecaLoadedRelease=Object.freeze('+json.dumps(dict(build=build,cacheName=old_cache,engineVersion=old_files[engine],teacherDigest=old_files[teacher]),separators=(',',':'))+');\n').encode()
old_files[identity]=sha(old_identity)
old_sw=sw.replace(target,old_cache).replace(json.dumps(files,ensure_ascii=False,indent=2),json.dumps(old_files,ensure_ascii=False,indent=2)).encode()
assert old_cache!=target and old_files[engine]!=files[engine] and sha(old_identity)==old_files[identity]
phase={'old':True};posts=[];policy_requests=[]
def profile(file_map):
 key=sha(('pro-cycle-v1:'+file_map[engine]+':'+file_map[teacher]).encode())
 model=json.dumps(dict(schema=4,regulation='H/I/J',engineVersion=key,basePolicy=sha(('pro:'+key).encode()),approved=False,
  rules=[dict(race='behind',space='open',**{'from':'evolve','to':'attach_energy'})]),separators=(',',':'))
 return key,dict(approved=True,regulation='H/I/J',engineVersion=key,policyVersion=sha(model.encode()),modelJSON=model,evidenceSha='a'*64)
old_key,old_policy=profile(old_files);new_key,new_policy=profile(files)
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def send(self,body,kind,status=200):
  self.send_response(status);self.send_header('Content-Type',kind);self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def do_GET(self):
  u=urlsplit(self.path);path=u.path.lstrip('/') or 'index.html'
  if path=='api/learning/status':
   if not phase['old']:time.sleep(.85)
   return self.send(b'{"enabled":true,"schema":2}','application/json')
  if path=='api/learning/policy':
   key=parse_qs(u.query).get('engineVersion',[''])[0];policy_requests.append(key)
   if key==new_key:time.sleep(.85)
   policy={old_key:old_policy,new_key:new_policy}.get(key)
   return self.send(json.dumps(policy).encode() if policy else b'','application/json',200 if policy else 204)
  if phase['old'] and path in ('sw.js','ui/engine.bundle.js','ui/release-identity.js'):
   return self.send({'sw.js':old_sw,'ui/engine.bundle.js':old_engine,'ui/release-identity.js':old_identity}[path],'text/javascript')
  try:
   file=(ROOT/path).resolve()
   if not file.is_relative_to(ROOT) or not file.is_file():raise FileNotFoundError()
   kind={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'}.get(file.suffix,'application/octet-stream')
   self.send(file.read_bytes(),kind)
  except FileNotFoundError:self.send_error(404)
 def do_POST(self):
  if self.path=='/api/learning/records':
   posts.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
   return self.send(b'{"status":"stored"}','application/json',201)
  self.send_error(404)
async def main():
 with tempfile.TemporaryDirectory() as tmp:
  subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-keyout',tmp+'/key','-out',tmp+'/cert','-days','1','-nodes','-subj','/CN='+HOST],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
  server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
  sslctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);sslctx.load_cert_chain(tmp+'/cert',tmp+'/key')
  server.socket=sslctx.wrap_socket(server.socket,server_side=True);threading.Thread(target=server.serve_forever,daemon=True).start()
  async with async_playwright() as p:
   browser=await p.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'),args=['--no-sandbox','--no-proxy-server','--ignore-certificate-errors',f'--host-resolver-rules=MAP {HOST}:443 127.0.0.1:{server.server_port}, MAP * ~NOTFOUND'])
   device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
   ctx=await browser.new_context(**device,service_workers='allow')
   page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto('https://'+HOST+'/#battle',wait_until='domcontentloaded')
   async def ready(cache):
    await page.wait_for_function('c=>window.PokecaUpdateStatus?.coherent&&window.PokecaUpdateStatus.cacheName===c&&document.getElementById("save-status")?.textContent==="自動保存済"',arg=cache,timeout=90000)
   await ready(old_cache)
   assert await page.evaluate('location.origin')=='https://'+HOST
   await page.evaluate(SETUP)
   saved_decks=await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')
   manifest=json.loads((ROOT/'research/prebattle-input.json').read_text())
   await page.evaluate('manifest=>PokecaMobile.startSavedDeck(manifest)',manifest)
   await finish_opening(page,bench=False)
   await page.wait_for_function('document.querySelector("#turn-label").textContent.includes("AIプロ")')
   old_session=await page.evaluate('PokecaMobile.port.getSessionId()')
   await page.evaluate('PokecaMobile.prepareForUpdate()')
   old_saved=await page.evaluate('async()=>{const s=await PokecaStorage.createIndexedMatchStore(localStorage).read(PokecaMobile.port.getSessionId());return [s.game,s.localLearning.pin]}')
   assert old_saved[1]['engineVersion']==old_key and old_saved[1]['version']==old_policy['policyVersion'],old_saved[1]
   # Start another opening on the current version, then deploy the new
   # release before the placement is committed. No stale session may start.
   await page.evaluate('manifest=>PokecaMobile.startSavedDeck(manifest)',manifest)
   await page.locator('#battle-setup-screen').wait_for()
   phase['old']=False
   await finish_opening(page,bench=False)
   await ready(target)
   assert await page.evaluate('PokecaMobile.port.getSessionId()')==old_session
   assert await page.evaluate('PokecaMobile.port.getSnapshot()')==old_saved[0]
   restored_pin=await page.evaluate('async()=>{const s=await PokecaStorage.createIndexedMatchStore(localStorage).read(PokecaMobile.port.getSessionId());return s.localLearning.pin}')
   assert restored_pin==old_saved[1],restored_pin
   assert await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')==saved_decks
   await page.evaluate('manifest=>PokecaMobile.startSavedDeck(manifest)',manifest)
   await finish_opening(page,bench=False)
   # The previous board is still beneath the confirmation screen during
   # the delayed profile fetch. It must not become interactive early.
   await page.locator('#battle-setup-screen[aria-busy="true"]').wait_for()
   assert await page.locator('#battle-setup-screen button:enabled').count()==0
   assert await page.evaluate('PokecaMobile.port.getSessionId()')==old_session
   await page.locator('#battle-setup-screen').wait_for(state='hidden',timeout=60000)
   assert await page.evaluate("""async ([old,engine,worker])=>{
    const m=await import('./ui/learning-policy-runtime.mjs');
    const compat=await m.proCompatibility(engine,worker);
    return (await m.verifyApprovedProfile(old,compat))===null;
   }""",[old_policy,files[engine],files[teacher]])
   await page.wait_for_function('old=>PokecaMobile.port.getSessionId()!==old&&document.querySelector("#turn-label").textContent.includes("AIプロ")',arg=old_session,timeout=60000)
   await page.evaluate('PokecaMobile.prepareForUpdate()')
   pinned=await page.evaluate('async()=>{const s=await PokecaStorage.createIndexedMatchStore(localStorage).read(PokecaMobile.port.getSessionId());return s.localLearning.pin}')
   assert pinned['engineVersion']==new_key and pinned['version']==new_policy['policyVersion'],pinned
   assert new_key in policy_requests
   assert await page.evaluate('PokecaNewMatchLearning.approved') is True
   new_session=await page.evaluate('PokecaMobile.port.getSessionId()')
   # Real AI decision and terminal submission, no production traffic.
   await page.locator('#end-turn').tap();await page.locator('#confirm-ok').tap()
   # A canonical turn number can advance while the mobile opponent is
   # still replaying its actions. Wait for the visible, idle battle UI;
   # an early legitimate knockout also finishes a real match.
   await page.wait_for_function('()=>{const m=window.PokecaMobile;if(!m||m.isOpponentBusy())return false;const s=m.port.getSnapshot();return s.status==="finished"||(s.turnNumber>=3&&s.turnPlayer==="you");}',timeout=120000)
   already_finished=await page.evaluate('window.PokecaMobile.port.getSnapshot().status==="finished"')
   if not already_finished:
    await page.locator('#concede-match').tap();await page.locator('#confirm-ok').tap()
   await page.wait_for_function('window.PokecaMobile?.port.getSnapshot().status==="finished"&&!window.PokecaMobile.isOpponentBusy()',timeout=60000)
   await page.locator('#battle-result').wait_for(state='visible',timeout=60000)
   # Await the actual request, never fabricate a saved record. A natural
   # finish may run the existing bounded learning review; a concession does not.
   for _ in range(2000 if already_finished else 600):
    if posts:break
    await page.wait_for_timeout(100)
   if not posts:
    status=await page.evaluate('()=>({game:window.PokecaMobile?.port.getSnapshot().status,busy:window.PokecaMobile?.isOpponentBusy(),saved:document.getElementById("save-status")?.textContent,approved:window.PokecaNewMatchLearning?.approved})')
    queue=await page.evaluate('''async()=>{const m=await import('./ui/learning-client.mjs');let store=m.openLearningStore(indexedDB);const stats=await store.stats();const pending=await store.pending();return {stats,review:pending.map(x=>!!x.review),enabled:localStorage.getItem('pokeca-learning-group-enabled'),paused:localStorage.getItem('pokeca-learning-paused')}}''')
    raise AssertionError(f'finished match did not upload: {status}; queue={queue}; page errors: {errors}')
   assert len(posts)==1 and posts[0]['engineVersion']==new_key and posts[0]['aiVersion']==sha(('pro:'+new_key+':'+new_policy['policyVersion']).encode()),posts
   await ctx.set_offline(True);await page.reload(wait_until='domcontentloaded');await ready(target)
   assert await page.evaluate('PokecaMobile.port.getSessionId()')==new_session
   assert await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')==saved_decks
   assert not errors,errors
   print(json.dumps(dict(sameBuild=build,oldCache=old_cache,newCache=target,staleOpeningBlocked=True,oldSavedPreserved=True,newEngineVersion=new_key,approvedPolicy=new_policy['policyVersion'],recordCount=len(posts),offlineRestore=True,physicalAndroidVerified=False)))
   await browser.close()
  server.shutdown()
if __name__=='__main__':asyncio.run(main())
