"""Akamatsu: the hand choice explicitly identifies the selected card's destination."""
import asyncio,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
FIXTURE=(Path(__file__).resolve().parent/'fixtures/g-base-008-browser.js').read_text()
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  c=await b.new_context(**device,service_workers='allow');page=await c.new_page()
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'?validation=1#battle',wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
  await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"',timeout=60000)
  for count in (2,1):
   state=await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'bench':{'0':['マシマシラ']},'hand':{'0':['アカマツ']},'energy':{'0':{'0':['基本悪エネルギー','基本悪エネルギー']}}})
   own=state['players'][0];deck=own['deck'];one=next(x for x in deck if x['name']=='基本悪エネルギー');two=next(x for x in deck if x['name']=='基本超エネルギー')
   await page.get_by_role('button',name='アカマツ・手札',exact=True).tap()
   await page.locator('#hand-actions button').filter(has_text='カードを使う').tap()
   picker=lambda card:page.locator('#selection-cards button[data-selection-id="'+card['id']+'"]')
   await picker(one).tap()
   if count==2:await picker(two).tap()
   await page.locator('#selection-confirm').tap()
   await page.get_by_text('手札に加えるエネルギーを選ぶ',exact=True).wait_for()
   expected='選んだエネルギーは手札に加えます。'+('もう1枚はポケモンにつけます。' if count==2 else '')
   assert await page.locator('.deck-selection-summary small').inner_text()==expected
   await picker(one).tap()
   await page.locator('#selection-confirm').tap()
   if count==2:
    await page.get_by_text('エネルギーをつける先を選ぶ',exact=True).wait_for()
    assert await page.locator('.selection-attachment-preview strong').inner_text()=='つけるカード：基本超エネルギー'
    attachments=picker(own['bench'][0]).locator('.selection-attachments')
    assert await attachments.locator('.selection-existing-attachment').count()==1
    assert await attachments.locator('.selection-existing-attachment').get_attribute('data-attached-count')=='2'
    assert await attachments.locator('.selection-existing-label').inner_text()=='悪'
    assert await picker(own['active']).locator('.selection-attachments').inner_text()=='現在の装着\n装着なし'
    await picker(own['bench'][0]).tap();await page.locator('#selection-confirm').tap()
   await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].hand.some(c=>c.id===id)',arg=one['id'])
   after=await page.evaluate('PokecaMobile.port.getSnapshot()');assert any(x['id']==one['id'] for x in after['players'][0]['hand'])
   if count==2:assert any(x['id']==two['id'] for x in after['players'][0]['bench'][0]['energyCards'])
   print('AKAMATSU_HAND_DESTINATION_PASS',count,flush=True)
  await b.close()
if __name__=='__main__':asyncio.run(main())
