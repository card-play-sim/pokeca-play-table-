"""Saved-deck match with a real paired stadium: direct opening, exact counts."""
import asyncio,os
from collections import Counter
from playwright.async_api import async_playwright
from browser_opening import finish_opening
from test_fixed_deck_browser_images import session_ca_args

async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='block')
  page=await context.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  try:
   await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/'),wait_until='domcontentloaded')
   await page.wait_for_function('window.PokecaSavedDecks&&window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"',timeout=90000)
   fixture=await page.evaluate("""async()=>{
     const saved=PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();
     const stadium='50411',plan=plans.get(stadium);
     if(!plan?.facts?.combinedStadium||saved.connectionError(stadium,cards.get(stadium),plan))throw Error('PAIRED_STADIUM_PRINT_MISSING');
     const picks=[],names=new Set();
     for(const [id,r] of plans){
       if(r.category!=='pokemon'||!r.facts?.basic||names.has(r.name)||saved.connectionError(id,cards.get(id),r))continue;
       picks.push(id);names.add(r.name);if(picks.length===29)break;
     }
     if(picks.length!==29)throw Error('FIXTURE_BASIC_PRINTS_MISSING');
     const make=(id,ids,n,extra)=>({id,name:id,cards:{...Object.fromEntries(ids.map(x=>[x,4])),[stadium]:n,...extra},blocked:[]});
     const you=make('auto-stadium-you',picks.slice(0,14),4,{}),ai=make('auto-stadium-ai',picks.slice(14,28),3,{[picks[28]]:1});
     await PokecaDeckStorage.mutate(s=>s.setItem(saved.key,JSON.stringify({decks:[you,ai]})));
     return {you,ai,stadium};
   }""")
   await page.reload(wait_until='domcontentloaded')
   await page.wait_for_function('document.querySelectorAll("#deck-home-grid .deck-home-card").length===2',timeout=90000)
   original=await page.evaluate("localStorage.getItem(PokecaSavedDecks.key)")
   await page.get_by_role('button',name='対戦する',exact=True).first.tap()
   await page.locator('#deck-home-confirm').wait_for()
   row=page.locator('#deck-home-opponent-list .opponent-choice').filter(has=page.locator('input[value="saved:auto-stadium-ai"]'))
   await row.locator('.opponent-choice-name').tap()
   await page.locator('#deck-home-start').tap()
   await page.locator('#opening-order-next').wait_for(timeout=30000)
   await page.locator('[data-opening-order="you"]').tap()
   await page.locator('#opening-order-next').tap()
   await page.locator('#opening-choices').wait_for(timeout=30000)
   assert await page.locator('#stadium-halves').count()==0
   assert not await page.get_by_text('複合スタジアムの左右を確認',exact=True).count()
   await finish_opening(page,bench=False)
   await page.wait_for_function('PokecaMobile.port.getSnapshot().referenceEffectValidation',timeout=90000)
   game=await page.evaluate('PokecaMobile.port.getSnapshot()')
   assert game['referenceEffectValidation']['sourceDeckIds']==[fixture['you']['id'],fixture['ai']['id']]
   for player,deck,expected in zip(game['players'],[fixture['you'],fixture['ai']],[{'left':2,'right':2},{'left':2,'right':1}]):
    actual=[c for c in [player['active'],*player['bench'],*player['hand'],*player['deck'],*player['prizeCards'],*player['discard']] if c]
    assert len(actual)==60
    assert dict(Counter(str(c['validationReference']['officialCardId']) for c in actual))==deck['cards']
    assert dict(Counter(c['validationReference']['combinedHalf'] for c in actual if str(c['validationReference']['officialCardId'])==fixture['stadium']))==expected
   assert await page.evaluate("localStorage.getItem(PokecaSavedDecks.key)")==original
   assert not errors,errors
   print('PASS direct opening without stadium prompt; both 60-card decks; 4=>2/2, 3=>2/1; stored decks unchanged')
  finally:
   await browser.close()
if __name__=='__main__':asyncio.run(main())
