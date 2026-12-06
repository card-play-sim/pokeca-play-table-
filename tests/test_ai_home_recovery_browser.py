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
 for id in ('deck-home-ai-tools','ai-training-open','ai-deck-training-open','ai-deck-transfer-open','ai-duel-open'):
  element=page.locator('#'+id)
  assert await element.count()==1,id
  assert await element.is_hidden(),id
 assert await page.locator('#deck-home-list-title').is_visible()
 assert await page.locator('#deck-home-list-title').evaluate('e=>e.getBoundingClientRect().top-document.getElementById("deck-home-search").getBoundingClientRect().bottom<65')
 assert await page.locator('#deck-home-grid').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===4')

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
   assert not errors,errors
   print(json.dumps({'oldCache':old_cache,'newCache':TARGET,'sameBuildUpgrade':True,'homeLaunchersHidden':True,'savedDecksPreserved':True,'offlineHomeHidden':True,'actualPublicHomeChecked':bool(PUBLIC),'physicalAndroidVerified':False},ensure_ascii=False))
 finally:server.shutdown()
if __name__=='__main__':asyncio.run(main())
