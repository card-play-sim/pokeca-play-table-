"""Real DOM setup helper for tests that continue into a complete match."""
async def finish_opening(page, bench=True):
 await page.locator('#opening-order-next, #opening-start').wait_for()
 if await page.locator('#opening-order-next').count():
  next_step=page.locator('#opening-order-next')
  if await next_step.is_disabled():
   await page.locator('[data-opening-order="you"]').tap()
  await next_step.tap()
 await page.locator('#opening-start').wait_for()
 if await page.locator('#opening-compact').count():
  active=page.locator('[data-opening-basic=true]:enabled').first
  ident=await active.get_attribute('data-opening-card');await active.tap()
  if bench:
   for tile in await page.locator('[data-opening-basic=true]').all():
    if await tile.get_attribute('data-opening-card')!=ident and await tile.is_enabled():await tile.tap()
  await page.locator('#opening-start').tap()
  return
 active=page.locator('[data-opening-active]:enabled').first
 ident=await active.get_attribute('data-opening-active');await active.tap()
 if bench:
  for button in await page.locator('[data-opening-bench]:enabled').all():
   if await button.get_attribute('data-opening-bench')!=ident:await button.tap()
 await page.locator('#opening-start').tap()

async def capture_coin_spin(page):
 # Capture the actual visible animation at its start, before the result is revealed.
 await page.evaluate("""()=>{
  window.coinSpinEvidence=null;
  const record=e=>{
   const coin=e.target;
   if(e.animationName!=='coin-result-turn'||!coin.matches('.coin-result-coin'))return;
   document.removeEventListener('animationstart',record,true);
   const overlay=coin.closest('.coin-result-overlay'),faces=[...coin.querySelectorAll('.coin-result-face')];
   const bounds=overlay.getBoundingClientRect();
   const animation=coin.getAnimations().find(a=>a.animationName==='coin-result-turn');
   window.coinSpinEvidence={
    resultHidden:!overlay.hasAttribute('data-coin-results'),
    faces:faces.map(f=>({face:f.dataset.face,text:f.textContent,color:getComputedStyle(f).backgroundColor,backface:getComputedStyle(f).backfaceVisibility})),
    sharedFrames:animation.effect.getKeyframes().filter(f=>f.computedOffset<=.75).map(f=>({offset:f.computedOffset,transform:f.transform})),
    visible:bounds.width>0&&bounds.height>0&&bounds.top>=0&&bounds.bottom<=innerHeight,
    opening:overlay.closest('dialog[open]')?{summary:document.getElementById('opening-order-summary').textContent,locked:document.getElementById('opening-order-next').disabled}:null
   };
  };
  document.addEventListener('animationstart',record,true);
 }""")

async def assert_coin_spin(page, result, opening=False):
 await page.wait_for_function('window.coinSpinEvidence!==null')
 proof=await page.evaluate('window.coinSpinEvidence')
 assert proof['resultHidden'] and proof['visible'],proof
 assert [(f['face'],f['text'],f['backface']) for f in proof['faces']]==[('heads','オモテ','hidden'),('tails','ウラ','hidden')],proof
 assert proof['faces'][0]['color']!=proof['faces'][1]['color'],proof
 assert len(proof['sharedFrames'])>=2,proof
 if opening:assert proof['opening']=={'summary':'コイントス中…','locked':True},proof
 outcome=page.locator('.coin-result-overlay[data-coin-results="'+result+'"]')
 await outcome.wait_for()
 assert await outcome.locator('.coin-result-face').count()==1
 assert await outcome.locator('.coin-result-face').get_attribute('data-face')==result
 return proof
