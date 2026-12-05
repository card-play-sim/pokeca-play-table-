"""Exact-print entry prompt DOM regression; replay engine-qualified real actions."""
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
ROOT=Path(__file__).resolve().parents[1]
async def main():
 rows=json.loads((ROOT/'artifacts/issue357-entry-browser-traces.json').read_text())
 assert rows and len({str(r['id']) for r in rows})==len(rows)
 results=[];errors=[]
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='allow')
  page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  async def ready():
   await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&window.PokecaImageRegistryStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"',timeout=60000)
  async def snap():return await page.evaluate('PokecaMobile.port.getSnapshot()')
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'#battle',wait_until='domcontentloaded')
  await ready()
  for row in rows:
   first,*choices=row['trace']
   for choice in choices:
    await page.evaluate('g=>{const r=PokecaMobile.port.loadGame(g);if(!r.ok)throw Error(JSON.stringify(r));}',first['before'])
    if await page.locator('#sheet[open] #sheet-close').is_visible():await page.locator('#sheet-close').tap()
    await page.locator('#menu-open').tap()
    toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
    if await toggle.count():await toggle.tap()
    else:await page.locator('#sheet-close').tap()
    assert await snap()==first['before']
    ident=first['action']['cardId']
    await page.locator('#self-hand [data-card-id="'+ident+'"]').tap()
    btn=page.locator('#hand-actions [data-action-type="bench_basic"]:enabled')
    if await btn.is_visible():await btn.tap()
    else:await page.locator('#self-bench .bench-slot.empty.legal-target').first.tap()
    prompt=page.locator('#reference-choice')
    await prompt.get_by_role('button',name='使う',exact=True).wait_for(state='visible')
    assert await prompt.get_by_role('button',name='使わない',exact=True).is_visible()
    pending=await snap()
    assert pending==first['after']==choice['before'],('ENTRY_STATE',row['id'])
    assert await page.evaluate("()=>{const q=PokecaMobile.port.getView('ai').pendingReferenceChoice;return !q.options&&!q.inspection}")
    # Restore the still-pending optional choice offline before making it.
    await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
    await context.set_offline(True);await page.reload();await ready()
    assert await snap()==pending
    await prompt.get_by_role('button',name='使う',exact=True).wait_for(state='visible')
    value=choice['action']['entrySelection']
    if value=='decline':
     await prompt.get_by_role('button',name='使わない',exact=True).tap()
    else:
     await prompt.get_by_role('button',name='使う',exact=True).tap()
     if value is not None:await page.locator('#selection-cards [data-selection-id="'+value+'"]').tap()
     await page.locator('#selection-confirm').tap()
    await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
    after=await snap()
    expected=choice['after']
    # Live shuffles can differ from deterministic worker RNG; exact cards and all other player state must match.
    for game in (after,expected):
     game['players'][0]['deck'].sort(key=lambda c:c['id'])
    assert after['players']==expected['players'],('ENTRY_RESOLUTION',row['id'],value)
    assert after['turnNumber']==expected['turnNumber'] and after['turnPlayer']==expected['turnPlayer']
    assert await page.evaluate("id=>!PokecaMobile.port.getPokemonActions('you',id).some(a=>a.kind==='ability'&&a.enabled)",ident)
    exact=await snap()
    await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
    await page.reload();await ready();assert await snap()==exact
    await context.set_offline(False)
    results.append({'id':row['id'],'mode':'decline' if value=='decline' else 'empty-search' if value is None else 'search','dom':True,'offline':True})
    print(json.dumps(results[-1],ensure_ascii=False),flush=True)
  await browser.close()
 assert not errors,errors
 assert len(results)==len(rows)*3
 (ROOT/'artifacts/issue357-entry-browser-receipt.json').write_text(json.dumps(results,ensure_ascii=False))
 print('ENTRY_BROWSER_PASS',len(results),flush=True)
if __name__=='__main__':asyncio.run(main())
