"""Android-sized DOM regression: explicit opponent selection, no silent fixed AI deck."""
import asyncio, json, os
from pathlib import Path
from collections import Counter
from playwright.async_api import async_playwright
from browser_opening import finish_opening, capture_coin_spin, assert_coin_spin
from test_fixed_deck_browser_images import session_ca_args

ROOT=Path(__file__).resolve().parents[1]

SETUP=r"""async()=>{
  const {cards,plans}=await PokecaSavedDecks.loadCatalog();
  const picks=[],names=new Set();
  for(const r of plans.values()){
    if(r.category!=='pokemon'||r.facts?.basic!==true||names.has(r.name))continue;
    const card=cards.get(String(r.officialCardId));
    if(!card||PokecaSavedDecks.connectionError(String(r.officialCardId),card,r))continue;
    picks.push({id:String(r.officialCardId),name:r.name});names.add(r.name);
    if(picks.length===30)break;
  }
  if(picks.length!==30)throw Error('INSUFFICIENT_REAL_VERIFIED_BASIC_PRINTS:'+picks.length);
  const make=(id,name,parts)=>({
    id,name,cards:Object.fromEntries(parts.map(x=>[x.id,4])),blocked:[]
  });
  const you=make('opponent-selection-A','自分の60枚デッキ',picks.slice(0,15));
  const ai=make('opponent-selection-B','相手の60枚デッキ',picks.slice(15));
  const bad={id:'opponent-selection-invalid',name:'たねポケモンなし',cards:{'42945':60},blocked:[]};
  localStorage.setItem(PokecaSavedDecks.key,JSON.stringify({decks:[you,ai,bad]}));
  return {you:{id:you.id,counts:you.cards},ai:{id:ai.id,counts:ai.cards},badId:bad.id};
}"""

async def main():
 async with async_playwright() as playwright:
  browser=await playwright.chromium.launch(
   executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(playwright.devices['Pixel 5'])
  device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='allow')
  await context.add_init_script("""(()=>{
   window.proPrivateBoundary=[];
   const send=Worker.prototype.postMessage;
   Worker.prototype.postMessage=function(m,...args){
    if(m?.legalActions&&m.observation){
     const h=m.privateRoot?.players?.find(p=>p.id==='you'),v=m.observation.players.find(p=>p.id==='you');
     window.proPrivateBoundary.push({hasRoot:!!h,hand:Array.isArray(h?.hand),deck:Array.isArray(h?.deck),prizes:Array.isArray(h?.prizeCards),
      publicOnly:!v.hand?.length&&!v.deck?.length&&!v.prizeCards?.length&&!v.strategyDeckProfile,
      noRng:!Object.hasOwn(m.privateRoot||{},'referenceRngState')});
    }
    return send.call(this,m,...args);
   }
  })()""")
  page=await context.new_page()
  errors=[]
  page.on('pageerror',lambda err:errors.append(str(err)))
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/'),
                  wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaSavedDecks&&window.PokecaMobile&&window.PokecaImageRegistryStatus?.state==="ready"',timeout=90000)
  assert await page.evaluate('Array.isArray(window.proPrivateBoundary)'), 'Pro boundary instrumentation did not initialize'
  fixture=await page.evaluate(SETUP)
  await page.reload(wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaSavedDecks&&document.querySelectorAll("#deck-home-grid .deck-home-card").length===3',timeout=90000)
  # Home keeps the saved deck grid as its main content; all AI launchers remain accessible.
  original_home_viewport=page.viewport_size
  assert await page.locator('#deck-home-list-count').inner_text()=='3件'
  # Public home intentionally pauses the training launchers. Dedicated AI
  # suites still exercise their full behavior using ?aiTraining=1.
  assert await page.locator('#deck-home-ai-tools').is_hidden()
  for ident in ('ai-training-open','ai-deck-training-open','ai-deck-transfer-open','ai-duel-open'):
   assert await page.locator('#'+ident).count()==0
  assert await page.locator('#deck-home-search').is_visible()
  assert await page.locator('#deck-home-list-title').is_visible()
  assert await page.locator('#deck-home-list-title').evaluate('e=>{const search=document.getElementById("deck-home-search").getBoundingClientRect();return e.getBoundingClientRect().top-search.bottom<65;}')
  search=page.locator('#deck-home-search')
  await search.fill('自分の60枚')
  assert await page.locator('.deck-home-card').count()==1
  assert await page.locator('#deck-home-list-count').inner_text()=='1 / 3件'
  await search.fill('')
  assert await page.locator('.deck-home-card').count()==3
  for width in (320,360,412):
   await page.set_viewport_size({'width':width,'height':800})
   assert await page.locator('#deck-home').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
   assert await page.locator('.deck-home-grid').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===4')
   assert await page.locator('.deck-home-actions button,.deck-home-actions a,.deck-home-nav a').evaluate_all('es=>es.every(e=>e.getBoundingClientRect().height>=44&&e.scrollWidth<=e.clientWidth+1)')
   assert await page.locator('.deck-home-card img').evaluate_all('es=>es.every(e=>getComputedStyle(e).objectFit==="contain")')
   assert await page.locator('.deck-home-card').evaluate_all('es=>es.every(e=>e.getBoundingClientRect().width>=44&&e.scrollWidth<=e.clientWidth+1)')
   assert await page.locator('.deck-cover,.deck-home-actions button,.deck-home-actions a').evaluate_all('es=>es.every(e=>e.getBoundingClientRect().width>=44&&e.getBoundingClientRect().height>=44)')
  await page.set_viewport_size(original_home_viewport)
  (ROOT/'artifacts').mkdir(exist_ok=True)
  await page.screenshot(path=str(ROOT/'artifacts/deck-home-readability.png'))
  await page.get_by_role('button',name='対戦する',exact=True).first.tap()
  modal=page.locator('#deck-home-confirm')
  await modal.wait_for(state='visible')
  picker=page.locator('#deck-home-opponent')
  start=page.locator('#deck-home-start')
  assert await picker.input_value()==''
  assert await start.is_disabled(), 'Must not silently default to fixed deck'
  assert await picker.locator('option[value^="fixed:"]').count()==0
  assert await picker.locator('optgroup[label="固定参照デッキ（検証用）"]').count()==0
  names=await picker.locator('option').all_text_contents()
  assert '相手の60枚デッキ（60/60枚）' in names,names
  assert '自分の60枚デッキ（60/60枚）' in names,names
  rows=page.locator('#deck-home-opponent-list .opponent-choice')
  assert await rows.count()==3
  assert await rows.filter(has=page.locator('input:checked')).count()==0
  assert await page.locator('#deck-home-opponent-current').inner_text()=='相手：未選択'
  random_picker=page.locator('#deck-home-opponent-random')
  assert await random_picker.is_enabled()
  assert await page.locator('#deck-home-opponent-list').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===5')
  # Blind mode must not draw until confirmation or reveal any candidate.
  await page.evaluate('()=>{window.__randomCalls=0;window.__originalRandom=Math.random;Math.random=()=>{window.__randomCalls++;return 0.999999}}')
  try:
   await random_picker.tap()
   assert await page.evaluate('window.__randomCalls')==0
   assert await picker.input_value()==''
   assert await start.is_enabled()
   assert await page.locator('#deck-home-opponent-list').is_hidden()
   assert await rows.filter(has=page.locator('input:checked')).count()==0
   assert await random_picker.get_attribute('aria-pressed')=='true'
   assert await page.locator('#deck-home-opponent-current').inner_text()=='相手：ランダム（対戦まで非公開）'
   assert '相手の60枚デッキ' not in await modal.inner_text()
   assert 'たねポケモンなし' not in await modal.inner_text()
   assert await page.locator('#ai-training-mode').input_value()=='standard'
   assert await page.locator('#ai-training-mode option').evaluate_all('es=>es.map(e=>e.value)')==['standard','pro']
   assert await page.locator('#ai-pro-disclosure').is_hidden()
   await page.locator('#ai-training-mode').select_option('pro')
   assert await page.locator('#ai-pro-disclosure').is_visible()
   assert '裏向きのサイド' in await page.locator('#ai-pro-disclosure').inner_text()
   await page.locator('#ai-training-mode').select_option('standard')
   await random_picker.tap()
   assert await page.evaluate('window.__randomCalls')==0
   assert await random_picker.get_attribute('aria-pressed')=='false'
   assert await page.locator('#deck-home-opponent-list').is_visible()
   assert await picker.input_value()==''
   assert await start.is_disabled()
  finally: await page.evaluate('()=>{Math.random=window.__originalRandom;delete window.__originalRandom;delete window.__randomCalls}')
  assert await modal.locator('.match-ai-choice').is_visible()
  # Preserve the old random-opponent restrictions in the opt-in diagnostics,
  # without restoring hidden AI selectors to ordinary play.
  diagnostic=await context.new_page()
  try:
   await diagnostic.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/').rstrip('/')+'/?aiTraining=1',wait_until='domcontentloaded')
   await diagnostic.wait_for_function('window.PokecaMobile&&document.querySelectorAll("#deck-home-grid .deck-home-card").length===3',timeout=90000)
   await diagnostic.get_by_role('button',name='対戦する',exact=True).first.tap()
   await diagnostic.locator('#deck-home-confirm').wait_for(state='visible')
   await diagnostic.locator('#deck-home-opponent-random').tap()
   option=diagnostic.locator('#ai-training-mode option[value="deck-trained"]')
   assert await option.evaluate('e=>e.disabled===true && e.matches(":disabled")'),await option.evaluate('e=>({disabled:e.disabled,html:e.outerHTML})')
   assert await option.text_content()=='デッキ専用育成AI（手動選択時のみ）'
   option=diagnostic.locator('#ai-training-mode option[value="shared-trained"]')
   assert await option.evaluate('e=>e.disabled===true && e.matches(":disabled")'),await option.evaluate('e=>({disabled:e.disabled,html:e.outerHTML})')
   assert await option.text_content()=='共有・復元AI（手動選択時のみ）'
   assert await diagnostic.locator('#ai-training-mode').evaluate('e=>e.getBoundingClientRect().height>=44')
  finally:
   await diagnostic.close()
   await page.bring_to_front()
  async def choose(deck_id):
   row=rows.filter(has=page.locator('input[value="saved:'+deck_id+'"]'))
   await row.locator('.opponent-choice-name').tap()
   assert await row.locator('input').is_checked()
   assert await row.locator('.opponent-choice-state').inner_text()=='✓ 選択中'
   assert await page.locator('#deck-home-opponent-list .is-selected').count()==1
   assert await picker.input_value()=='saved:'+deck_id
  await choose(fixture['badId'])
  assert await start.is_disabled(),'Unplayable opposing saved deck must block match'
  assert 'たねポケモン' in await page.locator('#deck-home-match-status').inner_text()
  assert 'たねポケモンなし' in await page.locator('#deck-home-opponent-current').inner_text()
  await choose(fixture['you']['id'])
  assert await start.is_enabled(),'Mirror match must be allowed'
  await choose(fixture['ai']['id'])
  assert await start.is_enabled()
  assert '相手の60枚デッキ' in await page.locator('#deck-home-match-status').inner_text()
  assert '相手の60枚デッキ' in await page.locator('#deck-home-opponent-current').inner_text()
  plan=page.locator('#opponent-plan')
  await plan.locator(':scope > summary').tap()
  await plan.locator('[data-effect-category="parsed"]').wait_for(state='visible')
  assert '解析済み' in await plan.locator('[data-effect-category="parsed"] > summary').inner_text()
  assert '対戦中に判定' in await plan.locator('[data-effect-category="conditional"] > summary').inner_text()
  assert '理由別' in await plan.locator('[data-effect-category="unknown"] > summary').inner_text()
  await plan.locator(':scope > summary').tap()
  original_viewport=page.viewport_size
  await page.set_viewport_size({'width':320,'height':568})
  assert await modal.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
  assert await page.locator('#deck-home-opponent-list').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===5&&e.scrollWidth<=e.clientWidth+1')
  assert await random_picker.evaluate('e=>e.getBoundingClientRect().height>=44')
  assert await start.evaluate('el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight && r.top>=0 && r.height>=44;}')
  await page.set_viewport_size(original_viewport)
  (ROOT/'artifacts').mkdir(exist_ok=True)
  await page.screenshot(path=str(ROOT/'artifacts/saved-opponent-selection-ui.png'))
  await random_picker.tap()
  assert await picker.input_value()=='' and await start.is_enabled()
  assert await page.locator('#opponent-plan').count()==0
  assert await page.locator('#deck-home-opponent-list').is_hidden()
  # At the actual confirmation only, force the last eligible index, then
  # restore randomness before engine setup. The invalid last deck is excluded.
  await modal.evaluate('e=>e.addEventListener("close",()=>{const original=Math.random;Math.random=()=>{Math.random=original;return 0.999999}},{capture:true,once:true})')
  await start.tap()
  await page.locator('#battle-setup-screen').wait_for(timeout=30000)
  before=await page.evaluate('PokecaMobile.port.getSnapshot()')
  first_buttons=page.locator('#setup-first-coin,#setup-first-you,#setup-first-opponent')
  assert await first_buttons.count()==3
  assert await page.locator('#setup-confirm').count()==0
  for choice in await first_buttons.all():
   assert await choice.is_visible()
   assert await choice.evaluate('el=>el.getBoundingClientRect().height>=44')
  # Force one heads toss in the real UI, then restore the browser CSPRNG.
  await page.evaluate("""()=>{const original=crypto.getRandomValues.bind(crypto);window.openingTossCount=0;crypto.getRandomValues=a=>{if(a instanceof Uint32Array&&a.length===1){window.openingTossCount++;a[0]=0;return a;}return original(a);};window.restoreOpeningCrypto=()=>{crypto.getRandomValues=original;};}""")
  try:
   await capture_coin_spin(page)
   await page.locator('#setup-first-coin').tap()
   heads_spin=await assert_coin_spin(page,'heads',opening=True)
   await page.wait_for_function("document.getElementById('setup-guide-text').textContent.startsWith('コイントスの結果：自分が先攻')")
   assert await page.evaluate('window.openingTossCount')==1
   assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
  finally:
   await page.evaluate('window.restoreOpeningCrypto()')
  # Mulligan declarations come before placement; this fixture hand always
  # holds Basics, so keep it and move to placement.
  for _ in range(12):
   if await page.locator('#mulligan-declare').count():await page.locator('#mulligan-declare').tap();continue
   break
  await page.locator('#mulligan-keep').tap()
  if await page.locator('#setup-reveal-ok').count():await page.locator('#setup-reveal-ok').tap()
  bonus=page.locator('[data-bonus-draw]')
  if await bonus.count():await bonus.last.tap()
  setup=page.locator('#battle-setup-screen')
  assert await setup.is_visible()
  assert 'コイントスの結果：自分が先攻' in await page.locator('#setup-guide-text').inner_text() or await page.locator('#setup-confirm').count()==1
  assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
  tiles=setup.locator('.setup-card[data-setup-card]')
  assert await tiles.count()==7
  assert await page.locator('#setup-confirm').is_disabled()
  assert await tiles.locator('.setup-card-art img:not([hidden])').count()==7
  await tiles.nth(0).tap()
  assert await tiles.nth(0).get_attribute('data-position')=='バトル場'
  for i in range(1,6):await tiles.nth(i).tap()
  assert await setup.locator('[data-position="ベンチ"]').count()==5
  assert await tiles.nth(6).is_disabled()
  await tiles.nth(1).tap()
  assert await setup.locator('[data-position="ベンチ"]').count()==4
  await page.locator('#setup-mode-active').tap()
  await tiles.nth(2).tap()
  assert await tiles.nth(0).get_attribute('data-position')==''
  assert await tiles.nth(2).get_attribute('data-position')=='バトル場'
  assert await setup.locator('[data-position="ベンチ"]').count()==3
  await page.locator('#setup-clear').tap()
  assert await page.locator('#setup-confirm').is_disabled()
  assert await setup.locator('[data-position="ベンチ"],[data-position="バトル場"]').count()==0
  original_viewport=page.viewport_size
  await page.set_viewport_size({'width':320,'height':568})
  assert await setup.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
  assert await tiles.evaluate_all('els=>els.every(el=>el.getBoundingClientRect().width>=44)')
  assert await page.locator('#setup-confirm').evaluate('el=>{el.scrollIntoView();const r=el.getBoundingClientRect();return r.bottom<=innerHeight&&r.top>=0&&r.height>=44}')
  await page.set_viewport_size(original_viewport)
  await page.screenshot(path=str(ROOT/'artifacts/compact-opening-ui.png'))
  await finish_opening(page,bench=False)
  await page.wait_for_function('PokecaMobile.port.getSnapshot().referenceEffectValidation&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  assert await page.locator('#demo-open').is_hidden()
  await page.locator('#menu-open').tap()
  for label in ('固定デッキでAI対戦（検証用）','公式効果の検証対戦（参照版・未接続効果で停止）','固定2デッキで操作練習（公式効果未接続）','固定120枚の画像確認盤面','固定2デッキ（各60枚）を確認'):
   assert await page.get_by_role('button',name=label,exact=True).count()==0,label
  await page.locator('#sheet-close').tap()
  game=await page.evaluate('PokecaMobile.port.getSnapshot()')
  assert game['turnPlayer']=='you' and game['turnNumber']==1
  assert game['referenceEffectValidation']['sourceDeckIds']==[fixture['you']['id'],fixture['ai']['id']]
  for player,deck in zip(game['players'],(fixture['you'],fixture['ai'])):
   actual=[c for c in [player['active'],*player['bench'],*player['hand'],*player['deck'],*player['prizeCards'],*player['discard']] if c]
   assert len(actual)==60,len(actual)
   ids=Counter(str(c['validationReference']['officialCardId']) for c in actual)
   assert dict(ids)==deck['counts'],(ids,deck)
  original=await page.evaluate("localStorage.getItem(PokecaSavedDecks.key)")
  await page.reload(wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  restored=await page.evaluate('PokecaMobile.port.getSnapshot()')
  assert restored==game,'Opponent decks or the game state changed across reload'
  assert await page.evaluate('localStorage.getItem(PokecaSavedDecks.key)')==original
  assert not errors,errors
  # Random tails: no live match or AI actions until the player confirms placement.
  await page.locator('#battle-home').tap()
  await page.locator('#deck-home-grid .deck-home-card').first.wait_for()
  await page.get_by_role('button',name='対戦する',exact=True).first.tap()
  await page.locator('#deck-home-confirm').wait_for(state='visible')
  await choose(fixture['ai']['id'])
  await start.tap()
  await page.locator('#battle-setup-screen').wait_for()
  before=await page.evaluate('PokecaMobile.port.getSnapshot()')
  before_id=await page.evaluate('PokecaMobile.port.getSessionId()')
  await page.evaluate("""()=>{const original=crypto.getRandomValues.bind(crypto);window.openingTossCount=0;crypto.getRandomValues=a=>{if(a instanceof Uint32Array&&a.length===1){window.openingTossCount++;a[0]=1;return a;}return original(a);};window.restoreOpeningCrypto=()=>{crypto.getRandomValues=original;};}""")
  try:
   await capture_coin_spin(page)
   await page.locator('#setup-first-coin').tap()
   tails_spin=await assert_coin_spin(page,'tails',opening=True)
   await page.wait_for_function("document.getElementById('setup-guide-text').textContent.startsWith('コイントスの結果：相手が先攻')")
   assert heads_spin['sharedFrames']==tails_spin['sharedFrames'] and heads_spin['faces']==tails_spin['faces']
   assert await page.evaluate('window.openingTossCount')==1
  finally:
   await page.evaluate('window.restoreOpeningCrypto()')
  for _ in range(12):
   if await page.locator('#mulligan-declare').count():await page.locator('#mulligan-declare').tap();continue
   break
  await page.locator('#mulligan-keep').tap()
  if await page.locator('#setup-reveal-ok').count():await page.locator('#setup-reveal-ok').tap()
  bonus=page.locator('[data-bonus-draw]')
  if await bonus.count():await bonus.last.tap()
  await page.locator('.setup-card[data-setup-card]:enabled').first.tap()
  assert await page.locator('#setup-confirm').is_enabled()
  await page.wait_for_timeout(500)
  assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
  assert await page.evaluate('PokecaMobile.port.getSessionId()')==before_id
  assert not await page.evaluate('PokecaMobile.isOpponentBusy()')
  await page.locator('#setup-confirm').tap()
  await page.locator('#setup-start').tap()
  await page.wait_for_function('id=>PokecaMobile.port.getSessionId()!==id&&(PokecaMobile.isOpponentBusy()||PokecaMobile.port.getSnapshot().turnNumber>1)',arg=before_id,timeout=90000)
  await page.wait_for_function('!PokecaMobile.isOpponentBusy()',timeout=90000)
  # Verify actual public selector -> isolated teacher decision -> persistence.
  await page.locator('#battle-home').tap()
  await page.locator('#deck-home-grid .deck-home-card').first.wait_for()
  await page.get_by_role('button',name='対戦する',exact=True).first.tap()
  await page.locator('#deck-home-confirm').wait_for(state='visible')
  assert await page.locator('#ai-training-mode').input_value()=='standard'
  await choose(fixture['ai']['id'])
  await page.locator('#ai-training-mode').select_option('pro')
  await start.tap()
  await page.locator('#battle-setup-screen').wait_for()
  assert await page.locator('#setup-coin .coin-result-overlay').count()==0
  await finish_opening(page,bench=False)
  await page.wait_for_function('document.getElementById("turn-label").textContent.includes("AIプロ")&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  read_pro="""async()=>{const id=PokecaMobile.port.getSessionId();const e=await PokecaStorage.createIndexedMatchStore(localStorage).read(id);return e.uiAIPro||null;}"""
  initial=await page.evaluate(read_pro)
  assert initial and initial['version']=='teacher-pro-private-v3'
  assert 'profiles' not in initial
  await page.reload(wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&document.getElementById("turn-label").textContent.includes("AIプロ")&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  assert (await page.evaluate(read_pro))['version']==initial['version']
  assert await page.evaluate('Array.isArray(window.proPrivateBoundary)'), 'Pro boundary instrumentation did not initialize after reload'
  await page.locator('#end-turn').tap()
  await page.locator('#confirm-ok').tap()
  await page.wait_for_function("""async()=>{const id=PokecaMobile.port.getSessionId();const e=await PokecaStorage.createIndexedMatchStore(localStorage).read(id);return e.uiAIPro?.receipts?.some(r=>r.policy==='teacher-pro-private-v3'&&['public_strategy','teacher_tree','private_tree','private_tree_confirmed','private_prize_choice'].includes(r.reason));}""",timeout=120000)
  await page.wait_for_function('Array.isArray(window.proPrivateBoundary)&&window.proPrivateBoundary.length>0',timeout=10000)
  proof=await page.evaluate('window.proPrivateBoundary')
  assert proof and all(all(row.values()) for row in proof),proof
  # The exact real Pro state that used to clip the turnbar: after the first
  # teacher turn, every control and the recent-action strip must be visible.
  await page.locator('#ai-performance').wait_for(state='visible',timeout=180000)
  assert 'AIプロ' in await page.locator('#turn-label').inner_text()
  for width,height in [(320,568),(360,640),(393,851),(412,915),(851,393)]:
   await page.set_viewport_size({'width':width,'height':height})
   geometry=await page.evaluate("""()=>{
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight}};
    const bar=rect(document.querySelector('.turnbar')),top=rect(document.querySelector('.topbar')),table=rect(document.querySelector('.table'));
    const controls=['#turn-label','#ai-performance','#match-log-download','#concede-match','#recent-actions'].map(s=>{const e=document.querySelector(s);return {s,...rect(e)}});
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.x,b.x)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y)>1;
    return {bar,top,table,controls,overlaps:controls.flatMap((a,i)=>controls.slice(i+1).filter(b=>overlap(a,b)).map(b=>[a.s,b.s])),viewport:[innerWidth,innerHeight]};
   }""")
   assert geometry['bar']['y']>=geometry['top']['bottom']-1,geometry
   assert geometry['bar']['bottom']<=geometry['table']['y']+1,geometry
   assert not geometry['overlaps'],geometry
   assert all(r['w']>0 and r['h']>0 and r['y']>=geometry['bar']['y']-1 and r['bottom']<=geometry['bar']['bottom']+1 and r['x']>=geometry['bar']['x']-1 and r['right']<=geometry['bar']['right']+1 for r in geometry['controls']),geometry
   assert geometry['controls'][0]['scrollHeight']<=geometry['controls'][0]['clientHeight']+1,geometry
   assert geometry['table']['h']>100,geometry
   await page.screenshot(path=str(ROOT/f'artifacts/ai-pro-turnbar-{width}.png'))
  assert not errors,errors
  report={'savedDeckOptions':3,'explicitChoiceRequired':True,
          'unplayableOpponentRejected':True,'mirrorMatchSelectable':True,'fiveColumnOpponentGrid':True,'randomEligibleOnly':True,'blindRandomDrawAtConfirmation':True,
          'humanDeck':fixture['you']['id'],'opponentDeck':fixture['ai']['id'],
          'bothDecks60VerifiedOfficialPrints':True,'opponentNotFixedDeck':True,
          'openedRealMatch':True,'openingHeadsBeforePlacement':True,'openingTailsBeforePlacement':True,'openingCoinMotionHeadsAndTails':True,'manualOrderNoCoinMotion':True,'aiStartsOnlyAfterCommit':True,'savedSessionExactAfterReload':True,
          'savedDecksUnchanged':True,'aiProActualWorkerAndRestore':True,'aiProPrivateBoundary':proof,'aiProTurnbarNoClipping':True,'javascriptErrors':errors,
          'physicalAndroidVerified':False}
  (ROOT/'artifacts').mkdir(exist_ok=True)
  (ROOT/'artifacts/saved-opponent-selection-browser.json').write_text(
   json.dumps(report,ensure_ascii=False,indent=2)+'\n')
  print(json.dumps(report,ensure_ascii=False),flush=True)
  await context.close()
  await browser.close()

if __name__=='__main__':asyncio.run(main())
