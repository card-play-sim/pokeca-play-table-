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
