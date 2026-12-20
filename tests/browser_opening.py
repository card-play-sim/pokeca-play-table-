"""Real DOM setup helper for tests that continue into a complete match.

Drives the battle-screen setup in official order: first/second decision,
mulligan declarations (declared hands are revealed), the bonus draw, then
placement and the placement reveal.
"""
async def finish_opening(page, bench=True):
 await page.locator('#battle-setup-screen').wait_for()
 if await page.locator('#setup-first-you').count():
  await page.locator('#setup-first-you').tap()
 for _ in range(12):
  if await page.locator('#mulligan-declare').count():
   await page.locator('#mulligan-declare').tap()
   continue
  break
 if await page.locator('#mulligan-keep').count():
  await page.locator('#mulligan-keep').tap()
 if await page.locator('#setup-reveal-ok').count():
  await page.locator('#setup-reveal-ok').tap()
 bonus=page.locator('[data-bonus-draw]')
 if await bonus.count():
  await bonus.last.tap()
 active=page.locator('.setup-card[data-setup-card]:enabled').first
 ident=await active.get_attribute('data-setup-card');await active.tap()
 if bench:
  for tile in await page.locator('.setup-card[data-setup-card]:enabled').all():
   if await tile.get_attribute('data-setup-card')!=ident:await tile.tap()
 await page.locator('#setup-confirm').tap()
 if await page.locator('#setup-start').count():
  await page.locator('#setup-start').tap()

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
    opening:overlay.closest('#battle-setup-screen')?{summary:document.getElementById('setup-guide-text').textContent,locked:!document.querySelector('#mulligan-keep,#mulligan-declare')}:null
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
