"""Assert mobile card/zone hit targets are not covered by the actionbar."""
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
from browser_opening import finish_opening
ROOT=Path(__file__).resolve().parents[1]
async def check_saved_deletion(browser,device):
 context=await browser.new_context(**device,service_workers='block')
 page=await context.new_page()
 try:
  await page.add_init_script("""(() => {
   if(sessionStorage.getItem('delete-fixture'))return;
   sessionStorage.setItem('delete-fixture','1');
   localStorage.setItem('pokeca.deck-builder.v1',JSON.stringify({decks:[{id:'official-test-delete',name:'削除対象',cards:{}},{id:'keep',name:'保持対象',cards:{}}],fixture:'preserve'}));
   localStorage.setItem('pokeca.import-to-deck-list.migration.v1','done');
   localStorage.setItem('pokeca.official-deck-imports.v1','[]');
  })()""")
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/'),wait_until='domcontentloaded')
  target=page.get_by_role('button',name='削除対象を削除する',exact=True)
  await page.get_by_role('button',name='対戦する',exact=True).first.wait_for()
  assert await target.count()==0
  assert await page.locator('.deck-home-nav #deck-home-manage').count()==1
  await page.get_by_role('button',name='削除',exact=True).tap()
  await target.wait_for()
  assert await page.get_by_role('button',name='対戦する',exact=True).count()==0
  before=await page.evaluate("PokecaDeckStorage.read.getItem(PokecaSavedDecks.key)")
  page.once('dialog',lambda dialog:dialog.dismiss())
  await target.tap()
  assert await page.evaluate("PokecaDeckStorage.read.getItem(PokecaSavedDecks.key)")==before
  page.once('dialog',lambda dialog:dialog.accept())
  await target.tap()
  await target.wait_for(state='detached')
  await page.get_by_role('button',name='保持対象を削除する',exact=True).wait_for()
  state=await page.evaluate("PokecaSavedDecks.read()")
  assert state['decks']==[{'id':'keep','name':'保持対象','cards':{}}] and state['fixture']=='preserve',state
  assert await page.evaluate("PokecaDeckStorage.read.getItem('pokeca.official-deck-imports.v1')")=='[]'
  await page.get_by_role('button',name='削除終了',exact=True).tap()
  assert await page.get_by_role('button',name='保持対象を削除する',exact=True).count()==0
  await page.reload(wait_until='domcontentloaded')
  await page.get_by_role('button',name='対戦する',exact=True).first.wait_for()
  assert await page.get_by_role('button',name='保持対象を削除する',exact=True).count()==0
  await page.get_by_role('button',name='削除',exact=True).tap()
  await page.get_by_role('button',name='保持対象を削除する',exact=True).wait_for()
  assert await target.count()==0
 finally:
  await context.close()

async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  await check_saved_deletion(browser,device)
  context=await browser.new_context(**device,service_workers='block')
  page=await context.new_page()
  try:
   await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'?validation=1#battle',wait_until='domcontentloaded')
   await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
   await page.get_by_role('button',name='固定デッキで検証用AI対戦を開始',exact=True).tap()
   await page.locator('#reference-match-choices button').first.tap()
   await page.locator('#confirm-ok').tap();await finish_opening(page)
   await page.wait_for_function('PokecaMobile.port.getSnapshot().referenceEffectValidation')
   # Opening mulligan choices legitimately cover the board. Resolve through the UI
   # before measuring board targets rather than treating the modal as an overlap bug.
   for _ in range(10):
    state=await page.evaluate('PokecaMobile.port.getSnapshot()')
    choice=state.get('pendingReferenceChoice')
    if not choice:break
    assert choice['kind']=='MULLIGAN',choice
    if choice['playerId']=='you':
     await page.locator('#reference-choice button').first.tap()
    else:
     await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.playerId!=="ai"')
   assert not (await page.evaluate('PokecaMobile.port.getSnapshot()')).get('pendingReferenceChoice')
   await page.wait_for_function('!document.querySelector("#sheet").open')
   selectors=['[data-zone-owner="you"][data-zone="discard"]',
              '[data-zone-owner="you"][data-zone="deck"]',
              '[data-zone-owner="you"][data-zone="prize"]']
   selectors+=['#self-bench .bench-slot.empty']
   result=await page.evaluate("""selectors=>selectors.map(selector=>{
     const el=document.querySelector(selector);if(!el)return {selector,missing:true};
     const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
     const top=document.elementFromPoint(x,y);
     return {selector,x,y,width:r.width,height:r.height,top:top?.outerHTML?.slice(0,140),
       hittable:!!top&&(el===top||el.contains(top))};
   })""",selectors)
   geometry=await page.evaluate("""()=>Object.fromEntries(['.app','.table','.table .opponent','.table .self','.table .self .active-row','#self-right','#self-bench','.actionbar'].map(selector=>{const el=document.querySelector(selector),r=el.getBoundingClientRect(),s=getComputedStyle(el);return [selector,{x:r.x,y:r.y,width:r.width,height:r.height,gridTemplateRows:s.gridTemplateRows,overflow:s.overflow}]}))""")
   (ROOT/'artifacts').mkdir(exist_ok=True)
   (ROOT/'artifacts/mobile-layout-geometry.json').write_text(json.dumps(geometry,ensure_ascii=False,indent=2)+'\\n')
   children=await page.evaluate("""()=>[...document.querySelector('.app').children].map(e=>({tag:e.tagName,id:e.id,className:e.className,rect:{y:e.getBoundingClientRect().y,height:e.getBoundingClientRect().height},position:getComputedStyle(e).position,display:getComputedStyle(e).display}))""")
   print(json.dumps({'layoutGeometry':geometry,'appChildren':children},ensure_ascii=False))
   (ROOT/'artifacts/mobile-hit-targets.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
   await page.screenshot(path=str(ROOT/'artifacts/mobile-hit-targets.png'),full_page=True)
   # Overlay children (battle result panel / reopen button) are absolutely
   # positioned and never take part in the gameplay grid; only children
   # that participate in layout count toward the grid structure.
   layout_children=[c for c in children if c['display']!='none' and c['position'] not in ('absolute','fixed')]
   assert len(layout_children)==6,'gameplay grid gained a seventh layout child: '+repr(children)
   assert geometry['.table']['height']>=150,'gameplay board collapsed: '+repr(geometry)
   assert all(x.get('hittable') for x in result),result
   opponent=page.locator('#opponent-active [data-card-id]').first
   await opponent.tap()
   assert not await page.locator('#sheet').evaluate('el=>el.open')
   await opponent.click(button='right')
   await page.locator('#card-zoom[open]').wait_for()
   artwork=page.locator('#card-zoom-art img:not([hidden])')
   assert await artwork.get_attribute('alt')==await opponent.get_attribute('data-card-name')
   assert await page.locator('#card-zoom [title*="正式採用版未確定"]').count()==0
   print(json.dumps({'mobileHitTargetsPass':True,'physicalAndroidVerified':False,'targets':result},ensure_ascii=False))
  finally:
   await browser.close()
if __name__=='__main__':asyncio.run(main())
