"""Battle guidance/errors must stay readable in the hand-heading status line.

Regression: transient toasts used to flash over the hand for 2.6s and vanish
before they could be read. Guidance and errors now persist in
#hand-scroll-status until the next successful action, and the floating toast
no longer covers the hand or the action buttons.
"""
import asyncio,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
ROOT=Path(__file__).resolve().parents[1]
FIXTURE=(ROOT/'tests/fixtures/g-base-008-browser.js').read_text()

async def status_text(page):
 return await page.locator('#hand-scroll-status').inner_text()

async def main():
 errors=[]
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='block')
  page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'?validation=1#battle',wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
  await page.evaluate(FIXTURE,{'firstDeck':1,'active':['ドラメシヤ','ロケット団のニューラ'],'hand':{'0':['ドラメシヤ','ドラパルトex','基本超エネルギー'],'1':['ロケット団のニューラ']}})
  status=page.locator('#hand-scroll-status')
  toast=page.locator('#toast')
  # An unplaceable evolution reports in the status line and stays readable.
  await page.locator('#self-hand [data-card-name="ドラパルトex"]').tap()
  await page.wait_for_function('document.getElementById("hand-scroll-status").textContent.includes("配置できません")')
  assert await status.evaluate('e=>e.classList.contains("status-error")')
  assert not await toast.evaluate('e=>e.classList.contains("visible")'),await toast.text_content()
  await page.wait_for_timeout(3200)
  assert '配置できません' in await status_text(page),'error status vanished like the old toast'
  # Placement guidance also persists while the card stays selected.
  await page.locator('#self-hand [data-card-name="ドラメシヤ"]').tap()
  await page.wait_for_function('document.getElementById("hand-scroll-status").textContent.includes("緑の対象")')
  assert await status.evaluate('e=>e.classList.contains("status-guide")')
  assert not await toast.evaluate('e=>e.classList.contains("visible")'),await toast.text_content()
  await page.wait_for_timeout(3200)
  assert '緑の対象' in await status_text(page),'guidance status vanished like the old toast'
  # A successful placement clears the status back to the scroll hint.
  await page.locator('#self-bench .bench-slot.empty').first.tap()
  await page.wait_for_function('document.querySelectorAll("#self-bench [data-card-name=ドラメシヤ]").length===1')
  await page.wait_for_function('(()=>{const c=document.getElementById("hand-scroll-status").classList;return !c.contains("status-guide")&&!c.contains("status-error")&&!c.contains("status-info")})()')
  cleared=await status_text(page)
  assert '緑の対象' not in cleared and '配置できません' not in cleared,cleared
  # Even when the floating toast is shown, it must not cover the hand panel.
  boxes=await page.evaluate('''()=>{const t=document.getElementById('toast');t.textContent='配置の案内';t.classList.add('visible');
   const tr=t.getBoundingClientRect(),hr=document.querySelector('.hand-panel').getBoundingClientRect(),ar=document.querySelector('.actionbar').getBoundingClientRect();
   const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
   return {toastBottom:tr.bottom,handTop:hr.top,overlapsHand:overlap(tr,hr),overlapsActions:overlap(tr,ar)};}''')
  assert not boxes['overlapsHand'] and not boxes['overlapsActions'],boxes
  assert not errors,errors
  await browser.close()
 print('PASS hand status messages persist without covering the hand')

asyncio.run(main())
