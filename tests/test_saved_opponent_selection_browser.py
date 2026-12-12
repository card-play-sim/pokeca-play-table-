"""Android-sized DOM regression: explicit opponent selection, no silent fixed AI deck."""
import asyncio, json, os, math, statistics
from pathlib import Path
from collections import Counter
from playwright.async_api import async_playwright
from browser_opening import finish_opening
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
  page=await context.new_page()
  errors=[]
  page.on('pageerror',lambda err:errors.append(str(err)))
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/'),
                  wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaSavedDecks&&window.PokecaMobile&&window.PokecaImageRegistryStatus?.state==="ready"',timeout=90000)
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
   assert '見えている盤面' in await page.locator('#ai-pro-disclosure').inner_text()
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
  assert await page.locator('#deck-home-opponent-list').is_hidden()
  # At the actual confirmation only, force the last eligible index, then
  # restore randomness before engine setup. The invalid last deck is excluded.
  await modal.evaluate('e=>e.addEventListener("close",()=>{const original=Math.random;Math.random=()=>{Math.random=original;return 0.999999}},{capture:true,once:true})')
  await start.tap()
  await page.locator('#opening-choices').wait_for(timeout=30000)
  compact=page.locator('#opening-compact')
  assert await compact.is_visible()
  first_order=compact.locator('#opening-first-player')
  order_buttons=compact.locator('[data-opening-order]')
  assert await order_buttons.evaluate_all('els=>els.map(e=>e.dataset.openingOrder)')==['you','ai','random']
  assert await first_order.input_value()=='random'
  for value,label in [('ai','後攻'),('random','ランダム（コイントス）'),('you','先攻')]:
   choice=compact.locator('[data-opening-order="'+value+'"]')
   assert await choice.is_visible()
   assert await choice.evaluate('el=>el.getBoundingClientRect().height>=44')
   await choice.tap()
   assert await first_order.input_value()==value
   assert await choice.get_attribute('aria-pressed')=='true'
   assert await compact.locator('[data-opening-order][aria-pressed=true]').count()==1
   assert await compact.locator('#opening-order-summary').inner_text()=='開始順：'+label
  tiles=compact.locator('[data-opening-card]')
  assert await tiles.count()==7
  assert await page.locator('#opening-start').is_disabled()
  assert await compact.locator('[data-opening-active],[data-opening-bench]').count()==0
  assert await tiles.locator('.opening-compact-art img:not([hidden])').count()==7
  basics=compact.locator('[data-opening-basic=true]')
  assert await basics.count()==7
  await basics.nth(0).tap()
  assert await page.locator('#opening-mode-bench').get_attribute('aria-pressed')=='true'
  assert await basics.nth(0).get_attribute('data-position')=='バトル場'
  for i in range(1,6):await basics.nth(i).tap()
  assert await page.locator('#opening-bench-count').inner_text()=='5 / 5匹'
  assert await basics.nth(6).is_disabled()
  await basics.nth(1).tap()
  assert await page.locator('#opening-bench-count').inner_text()=='4 / 5匹'
  await page.locator('#opening-mode-active').tap()
  await basics.nth(2).tap()
  assert await basics.nth(0).get_attribute('data-position')==''
  assert await basics.nth(2).get_attribute('data-position')=='バトル場'
  assert await page.locator('#opening-bench-count').inner_text()=='3 / 5匹'
  await page.locator('#opening-clear').tap()
  assert await page.locator('#opening-start').is_disabled()
  assert await page.locator('#opening-bench-count').inner_text()=='0 / 5匹'
  assert await compact.locator('[aria-pressed=true][data-opening-card]').count()==0
  original_viewport=page.viewport_size
  await page.set_viewport_size({'width':320,'height':568})
  assert await compact.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
  assert await tiles.evaluate_all('els=>els.every(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.width>=44})')
  assert await page.locator('#opening-start').evaluate('el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight&&r.top>=0&&r.height>=44}')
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
  # Verify actual public selector -> isolated teacher decision -> persistence.
  await page.locator('#battle-home').tap()
  await page.locator('#deck-home-grid .deck-home-card').first.wait_for()
  cpu_plan=os.environ.get('POKECA_AI_CPU_PLAN')
  pro_deck_ids=[]
  if cpu_plan:
   deck_plan=json.loads(Path(cpu_plan).read_text())
   assert deck_plan['engineSha256']=='669cb3c337dfa13f57ace72b70f322cfcaa36b2afe114a5554cfc7690c86cd8e'
   planned=deck_plan['decks'][:2]
   pro_deck_ids=[d['id'] for d in planned]
   perf_decks=[{'id':d['id'],'name':d['name'],'cards':{c['referenceOfficialCardId']:c['count'] for c in d['cards']},'blocked':[]} for d in planned]
   await page.evaluate("decks=>localStorage.setItem(PokecaSavedDecks.key,JSON.stringify({decks}))",perf_decks)
   await page.reload(wait_until='domcontentloaded')
   await page.locator('.deck-home-card').filter(has_text=perf_decks[0]['name']).get_by_role('button',name='対戦する',exact=True).tap()
  else:
   await page.get_by_role('button',name='対戦する',exact=True).first.tap()
  await page.locator('#deck-home-confirm').wait_for(state='visible')
  assert await page.locator('#ai-training-mode').input_value()=='standard'
  await choose(pro_deck_ids[1] if pro_deck_ids else fixture['ai']['id'])
  await page.locator('#ai-training-mode').select_option('pro')
  await start.tap()
  await page.locator('#opening-compact').wait_for()
  await page.locator('[data-opening-order="you"]').tap()
  await finish_opening(page,bench=False)
  await page.wait_for_function('document.getElementById("turn-label").textContent.includes("AIプロ")&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  read_pro="""async()=>{const id=PokecaMobile.port.getSessionId();const e=await PokecaStorage.createIndexedMatchStore(localStorage).read(id);return e.uiAIPro||null;}"""
  initial=await page.evaluate(read_pro)
  assert initial and initial['version']=='teacher-pro-public-v2'
  assert 'profiles' not in initial
  await page.reload(wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&document.getElementById("turn-label").textContent.includes("AIプロ")&&document.getElementById("save-status").textContent==="自動保存済"',timeout=90000)
  assert (await page.evaluate(read_pro))['version']==initial['version']
  throttle_rate=int(os.environ.get('POKECA_AI_CPU_THROTTLE','1'))
  assert throttle_rate>=1
  cdp=None
  if throttle_rate>1:
   cdp=await context.new_cdp_session(page)
   await cdp.send('Emulation.setCPUThrottlingRate',{'rate':throttle_rate})
   await page.locator('#opponent-speed-quick').select_option('fastest')
  async def prepare_human_turn():
   # A real deck can produce a mulligan bonus, promotion, or another
   # mandatory human choice. Resolve it through the canonical legal gateway.
   for _ in range(12):
    await page.wait_for_function("""()=>{
     const s=PokecaMobile.port.getView('you');
     return s.status==='finished'||s.pendingReferenceChoice?.playerId==='you'||
      s.pendingPrizeSelection?.playerId==='you'||
      s.turnPlayer==='you'&&(!document.getElementById('draw-button').disabled||
       !document.getElementById('end-turn').disabled);
    }""",timeout=30000)
    state=await page.evaluate("PokecaMobile.port.getView('you')")
    if state['status']=='finished':
     return False
    if any(state.get(k,{}).get('playerId')=='you' for k in ('pendingPrizeSelection','pendingReferenceChoice') if state.get(k)):
     pending=await page.evaluate("""()=>{
      const p=PokecaMobile.port,s=p.getSnapshot();
      const legal=Pokeca.getLegalActions(s,'you');
      const a=legal.actions.find(x=>x.drawCount===0)||legal.actions[0];
      return a&&!legal.truncated?p.dispatch('you',a,{origin:'HUMAN'}):null;
     }""")
     assert pending and pending['ok'],pending
    elif await page.locator('#end-turn').is_enabled():
     return True
    else:
     await page.locator('#draw-button').tap()
   raise AssertionError('Mandatory human opening/turn actions did not resolve')
  if pro_deck_ids:
   assert await prepare_human_turn()
  await page.locator('#end-turn').tap()
  await page.locator('#confirm-ok').tap()
  await page.wait_for_function("""async()=>{const id=PokecaMobile.port.getSessionId();const e=await PokecaStorage.createIndexedMatchStore(localStorage).read(id);return e.uiAIPro?.receipts?.some(r=>r.policy==='teacher-pro-public-v2'&&['public_strategy','teacher_tree'].includes(r.reason));}""",timeout=120000)
  # The exact real Pro state that used to clip the turnbar: after the first
  # teacher turn, every control and the recent-action strip must be visible.
  await page.locator('#ai-performance').wait_for(state='visible',timeout=180000)
  assert 'AIプロ' in await page.locator('#turn-label').inner_text()
  throttle_report=None
  if cdp:
   for _ in range(2):
    if not await prepare_human_turn():
     break
    before=await page.evaluate("PokecaMobile.port.getView('you')")
    await page.locator('#end-turn').tap()
    await page.locator('#confirm-ok').tap()
    await page.wait_for_function("""async turn=>{
      const p=PokecaMobile.port,s=p.getView('you');
      if(s.status==='active'&&(s.turnPlayer!=='you'||s.turnNumber<=turn+1))return false;
      const e=await PokecaStorage.createIndexedMatchStore(localStorage).read(p.getSessionId());
      return e.uiAIPro?.receipts?.some(r=>r.turnNumber>turn)&&
       document.getElementById('save-status').textContent==='自動保存済';
     }""",arg=before['turnNumber'],timeout=90000)
   label=await page.locator('#ai-performance').get_attribute('data-report')
   await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
   config=await page.evaluate(read_pro)
   turns={}
   for receipt in config['receipts']:
    assert math.isfinite(receipt['turnThinkMs']) and receipt['turnThinkMs']>=0,receipt
    turn=receipt['turnNumber']
    turns[turn]=max(turns.get(turn,0),receipt['turnThinkMs'])
   times=sorted(turns.values())
   assert times and label and '停止' not in label,(label,times)
   if pro_deck_ids:
    assert len(config['receipts'])>len(times),(pro_deck_ids,times)
   throttle_report={'requestedRate':throttle_rate,'device':'Pixel 5 Chromium emulation','turns':len(times),
    'actions':len(config['receipts']),'decks':pro_deck_ids,'meanMs':statistics.mean(times),'medianMs':statistics.median(times),
    'p95Ms':times[math.ceil(len(times)*.95)-1],'maxMs':max(times),'over10Seconds':sum(ms>10000 for ms in times),
    'display':label}
   await cdp.send('Emulation.setCPUThrottlingRate',{'rate':1})
   await cdp.detach()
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
          'openedRealMatch':True,'savedSessionExactAfterReload':True,
          'savedDecksUnchanged':True,'aiProActualWorkerAndRestore':True,'aiProTurnbarNoClipping':True,'javascriptErrors':errors,
          'physicalAndroidVerified':False}
  (ROOT/'artifacts').mkdir(exist_ok=True)
  (ROOT/'artifacts/saved-opponent-selection-browser.json').write_text(
   json.dumps(report,ensure_ascii=False,indent=2)+'\n')
  if throttle_report:
   (ROOT/'artifacts/ai-pro-android-cpu.json').write_text(
    json.dumps(throttle_report,ensure_ascii=False,indent=2)+'\n')
   assert throttle_report['over10Seconds']==0,throttle_report
  print(json.dumps({**report,'cpuThrottle':throttle_report},ensure_ascii=False),flush=True)
  await context.close()
  await browser.close()

if __name__=='__main__':asyncio.run(main())
