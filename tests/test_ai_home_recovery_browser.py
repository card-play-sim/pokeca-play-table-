"""Same-build v258 upgrade, verified home visibility, persisted user data.
Old sources are used only on an isolated loopback origin; public mode uses
the actual deployed replacement bytes and separately tests the actual URL.
"""
import asyncio,json,os,re,tempfile,threading
from pathlib import Path
from http.server import ThreadingHTTPServer
from playwright.async_api import async_playwright
import test_control_003_update_browser as upgrade
from test_saved_opponent_selection_browser import SETUP
from test_fixed_deck_browser_images import session_ca_args

ROOT=Path(__file__).resolve().parents[1]
OLD='ec2e086baab4a6889c8fe474a5b89a6a4228c3db'
upgrade.OLD=OLD
PUBLIC=os.environ.get('POKECA_UPGRADE_PUBLIC_SOURCE')
TARGET=re.search(r"const CACHE='([^']+)'",(ROOT/'sw.js').read_text()).group(1)

async def ready(page):
 await page.wait_for_function('window.PokecaSavedDecks&&window.PokecaMobile&&window.PokecaUpdateStatus?.state==="ready"&&window.PokecaImageRegistryStatus?.state==="ready"&&document.getElementById("save-status")?.textContent==="自動保存済"',timeout=120000)

async def check_home(page,count):
 await page.locator('#deck-home').wait_for(state='visible')
 await page.wait_for_function('n=>document.querySelectorAll("#deck-home-grid .deck-home-card").length===n',arg=count,timeout=90000)
 # Ordinary home intentionally does not create the AI training launchers
 # at all (they exist only under ?aiTraining=1); the grouping container
 # therefore stays absent too. Assert non-exposure, matching
 # test_saved_opponent_selection_browser.py, instead of the older
 # exists-but-hidden contract.
 for id in ('ai-training-open','ai-deck-training-open','ai-deck-transfer-open','ai-duel-open'):
  assert await page.locator('#'+id).count()==0,id
 assert await page.locator('#deck-home-ai-tools').is_hidden()
 assert await page.locator('#deck-home-list-title').is_visible()
 assert await page.locator('#deck-home-list-title').evaluate('e=>e.getBoundingClientRect().top-document.getElementById("deck-home-search").getBoundingClientRect().bottom<65')
 assert await page.locator('#deck-home-grid').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===4')


async def check_installed_battle_upgrade(p,device,base,errors):
 # Reproduce the actual previous same-build release, not a fabricated stale UI.
 upgrade.OLD='828b8cbfbe57083efec390c076f56fe89ebfae18'
 upgrade.phase['value']='old'
 fixture=(ROOT/'tests/fixtures/g-base-008-browser.js').read_text()
 with tempfile.TemporaryDirectory(prefix='pokeca-battle-ui-upgrade-') as profile:
  context=await p.chromium.launch_persistent_context(profile,executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args(),**device)
  try:
   page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto(base+'?validation=1#battle',wait_until='domcontentloaded')
   await ready(page)
   old_cache=await page.evaluate('PokecaUpdateStatus.cacheName')
   assert old_cache.startswith('pokeca-first-playable-v258-') and old_cache!=TARGET
   await page.evaluate(fixture,{'active':['メガガルーラex','ドラメシヤ'],'hand':{'0':['基本悪エネルギー','エネルギーつけかえ','ポケモンいれかえ','アカマツ','ファイアローex','ヒーローマント','シェイミ','基本超エネルギー','基本悪エネルギー','基本超エネルギー'],'1':['ドラメシヤ','基本炎エネルギー','マシマシラ']}})
   await page.evaluate('PokecaMobile.prepareForUpdate()')
   await ready(page)
   before=await page.evaluate('PokecaMobile.port.getSnapshot()')
   session=await page.evaluate('PokecaMobile.port.getSessionId()')
   assert await page.locator('#self-hand .card').count()==10
   assert await page.locator('#self-hand').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length')==7
   await page.screenshot(path=str(ROOT/'artifacts/ai-home-battle-old-ui.png'))
   upgrade.phase['value']='new'
   # Exercise the normal in-app update, without clearing storage, changing the
   # URL, calling reload from the test, or replacing the service worker.
   await page.locator('#menu-open').tap()
   await page.get_by_text('最新版を確認・更新',exact=True).tap()
   await page.wait_for_function('target=>window.PokecaUpdateStatus?.cacheName===target&&PokecaUpdateStatus.state==="ready"&&getComputedStyle(document.getElementById("self-hand")).display==="flex"',arg=TARGET,timeout=120000)
   await ready(page)
   assert await page.evaluate('PokecaMobile.port.getSessionId()')==session
   assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
   hand=page.locator('#self-hand')
   geometry=await hand.evaluate('''e=>{const s=getComputedStyle(e),cards=[...e.children].map(c=>c.getBoundingClientRect());return {display:s.display,overflowX:s.overflowX,singleRow:cards.every(c=>c.top===cards[0].top),scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight}}''')
   assert geometry['display']=='flex' and geometry['overflowX']=='auto' and geometry['singleRow'] and geometry['scrollWidth']>geometry['clientWidth'] and geometry['scrollHeight']<=geometry['clientHeight']+1,geometry
   assert await hand.locator('.card').count()==10
   await hand.evaluate('e=>e.scrollLeft=e.scrollWidth')
   strip_scroll=await hand.evaluate('e=>e.scrollLeft')
   assert strip_scroll>0
   await page.locator('#hand-expand').tap()
   assert await hand.evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===5 && getComputedStyle(e).overflowY==="auto"')
   assert await hand.locator('.card').count()==10
   assert await hand.evaluate('e=>{const c=[...e.children].map(x=>x.getBoundingClientRect());return c[5].top>c[0].top&&e.scrollWidth<=e.clientWidth+1}')
   await page.locator('#hand-expand').tap()
   assert await hand.evaluate('e=>e.scrollLeft')==strip_scroll
   assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
   await page.screenshot(path=str(ROOT/'artifacts/ai-home-battle-new-ui.png'))
   await page.evaluate('''()=>{window.replayEvidence=[];new MutationObserver(()=>{const n=document.getElementById("opponent-action-replay");if(!n||n.hidden)return;const a=n.querySelector(".opponent-replay-art img"),copy=n.querySelector(".opponent-replay-copy");if(!copy||!a)return;const s=getComputedStyle(n);window.replayEvidence.push({phase:n.dataset.phase,name:copy.querySelector("strong")?.textContent,action:!!copy.querySelector(".opponent-replay-action"),result:!!copy.querySelector(".opponent-replay-result"),background:s.backgroundColor,cardFit:getComputedStyle(a).objectFit,pointer:s.pointerEvents});}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["data-phase","hidden"]});}''')
   await page.evaluate('PokecaMobile.setAnimationsEnabled(true)')
   await page.locator('#menu-open').tap()
   auto_off=page.get_by_role('button',name='AI自動応答：オフ（タップでオン）',exact=True)
   if await auto_off.is_visible():
    await auto_off.tap()
   else:
    await page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True).wait_for()
    await page.locator('#sheet-close').tap()
   await page.locator('#end-turn').tap()
   await page.locator('#confirm-dialog[open]').wait_for()
   await page.locator('#confirm-ok').tap()
   await page.wait_for_function('window.replayEvidence.some(x=>x.phase==="name")',timeout=60000)
   await page.locator('#opponent-action-replay').wait_for(state='visible')
   await page.screenshot(path=str(ROOT/'artifacts/ai-home-battle-new-replay.png'))
   await page.wait_for_function('window.replayEvidence.some(x=>x.phase==="result")',timeout=60000)
   evidence=await page.evaluate('window.replayEvidence')
   assert any(e['phase']=='name' and not e['action'] for e in evidence),evidence
   assert any(e['phase']=='action' and e['action'] for e in evidence),evidence
   assert any(e['phase']=='result' and e['result'] for e in evidence),evidence
   assert all(e['background']=='rgba(255, 255, 255, 0.9)' and e['cardFit']=='contain' and e['pointer']=='none' for e in evidence),evidence
   print(json.dumps({'oldCache':old_cache,'newCache':TARGET,'normalInAppUpdate':True,'savedBattleExact':True,'handGeometry':geometry,'replay':evidence,'publicSource':PUBLIC,'physicalAndroidVerified':False},ensure_ascii=False),flush=True)
  except Exception:
   await page.screenshot(path=str(ROOT/'artifacts/ai-home-battle-upgrade-failure.png'))
   print(await page.evaluate('''async()=>({status:window.PokecaUpdateStatus,notice:document.getElementById("app-update-status")?.textContent,save:document.getElementById("save-status")?.textContent,busy:window.PokecaMobile?.isOpponentBusy(),caches:await caches.keys(),hand:document.getElementById("self-hand")?getComputedStyle(document.getElementById("self-hand")).display:null})'''),flush=True)
   raise
  finally:
   await context.close()

async def main():
 (ROOT/'artifacts').mkdir(exist_ok=True)
 server=ThreadingHTTPServer(('127.0.0.1',0),upgrade.Handler)
 threading.Thread(target=server.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{server.server_port}/'
 errors=[]
 try:
  async with async_playwright() as p:
   device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
   async def open_profile(profile,url,offline=False):
    context=await p.chromium.launch_persistent_context(profile,executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args(),**device)
    await context.set_offline(offline)
    page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(url,wait_until='domcontentloaded')
    await ready(page)
    return context,page
   with tempfile.TemporaryDirectory(prefix='pokeca-ai-home-') as profile:
    upgrade.phase['value']='old'
    context,page=await open_profile(profile,base)
    assert await page.locator('#ai-duel-open').is_visible()
    assert await page.locator('#deck-home-ai-tools').is_visible()
    old_cache=await page.evaluate('PokecaUpdateStatus.cacheName')
    assert old_cache.startswith('pokeca-first-playable-v258-') and old_cache!=TARGET
    await page.evaluate(SETUP)
    await page.reload(wait_until='domcontentloaded');await ready(page)
    await page.wait_for_function('document.querySelectorAll("#deck-home-grid .deck-home-card").length===3')
    deck_data=await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')
    await page.evaluate("localStorage.setItem('ai-home-upgrade-preserve','yes')")
    await context.close()
    upgrade.phase['value']='new'
    context,page=await open_profile(profile,base+'update.html?home=1&recovery=20261206')
    await check_home(page,3)
    assert await page.evaluate('PokecaUpdateStatus.cacheName')==TARGET
    assert await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')==deck_data
    assert await page.evaluate("localStorage.getItem('ai-home-upgrade-preserve')")=='yes'
    await page.screenshot(path=str(ROOT/'artifacts/ai-home-after-recovery.png'))
    await context.close()
    context,page=await open_profile(profile,base,offline=True)
    await check_home(page,3)
    assert await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')==deck_data
    await context.close()
   if PUBLIC:
    with tempfile.TemporaryDirectory(prefix='pokeca-ai-home-public-') as profile:
     context,page=await open_profile(profile,PUBLIC)
     await page.evaluate(SETUP)
     await page.reload(wait_until='domcontentloaded');await ready(page)
     await check_home(page,3)
     assert await page.evaluate('PokecaUpdateStatus.cacheName')==TARGET
     await page.screenshot(path=str(ROOT/'artifacts/ai-home-public.png'))
     await context.close()
   await check_installed_battle_upgrade(p,device,base,errors)
   assert not errors,errors
   print(json.dumps({'oldCache':old_cache,'newCache':TARGET,'sameBuildUpgrade':True,'homeLaunchersHidden':True,'savedDecksPreserved':True,'offlineHomeHidden':True,'actualPublicHomeChecked':bool(PUBLIC),'physicalAndroidVerified':False},ensure_ascii=False))
 finally:server.shutdown()
if __name__=='__main__':asyncio.run(main())
