"""DOM interaction coverage with controlled, conserved fixed-deck reference fixtures.
These fixtures are not claims of adopted print validation or physical Android tests.
"""
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
ROOT=Path(__file__).resolve().parents[1]
FIXTURE=(ROOT/'tests/fixtures/g-base-008-browser.js').read_text()
async def main():
 reports=[]
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='block');page=await context.new_page();errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'#battle',wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
  async def snapshot():return await page.evaluate('PokecaMobile.port.getSnapshot()')
  def identities(s):
   result=[]
   for player in s['players']:
    for card in [player['active'],*player['bench'],*player['hand'],*player['deck'],*player['prizeCards'],*player['discard']]:
     if card:
      result.append(card['id']);result.extend(c['id'] for c in card.get('energyCards',[]));result.extend(c['id'] for c in card.get('tools',[]))
   return sorted(result)
  async def resume(expected):
   await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
   await page.reload(wait_until='domcontentloaded')
   await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
   assert await snapshot()==expected
  initial=await page.evaluate(FIXTURE,{'topSupporterSearch':True,'hand':{'0':['ポケギア3.0']}})
  gear=initial['players'][0]['hand'][0]['id']
  await page.locator(f'#self-hand [data-card-id="{gear}"]').tap()
  await page.locator('#hand-actions button:enabled').first.tap()
  picker=page.locator('#selection-cards')
  await picker.wait_for()
  top=[card['id'] for card in initial['players'][0]['deck'][:7]]
  assert await picker.locator('button').evaluate_all('nodes=>nodes.map(node=>node.dataset.selectionId)')==top
  assert await picker.locator('button:enabled').count()==1
  assert await picker.locator('button:disabled').count()==6
  await picker.locator('button:enabled').tap()
  await page.locator('#selection-confirm').tap()
  await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].discard.some(card=>card.id===id)',arg=gear)
  after=await snapshot()
  assert any(card['id']==top[0] for card in after['players'][0]['hand'])
  assert identities(after)==identities(initial)
  await resume(after)
  assert await page.locator('#selection-cards:visible').count()==0
  # Both public trash zones use the compact read-only gallery; no private deck leakage.
  for side,player in [('self',0),('opponent',1)]:
   await page.locator('#'+side+'-right .discard').tap()
   gallery=page.locator('#card-gallery-grid')
   assert await gallery.is_visible()
   assert await gallery.evaluate('el=>getComputedStyle(el).gridTemplateColumns.split(" ").length')==5
   assert await gallery.locator('[data-gallery-card-id]').evaluate_all('els=>els.map(e=>e.dataset.galleryCardId)')==[c['id'] for c in after['players'][player]['discard']]
   assert await page.locator('#selection-confirm:visible').count()==0
   await page.locator('#sheet-close').tap()
   assert await snapshot()==after
   await page.locator('#'+side+'-right .deck').tap()
   assert await page.locator('#card-gallery-grid:visible').count()==0
   await page.locator('#sheet-close').tap()
  # Both paired Stadium prints can share the exact same image. The half
  # identity must be visible inside each card (not below the clipped hand),
  # and persist in the action menu and the long-press title.
  state=await page.evaluate(FIXTURE,{'stadiumHalves':1,'stadiumHandBoth':True,'hand':{'0':['シアノ']}})
  original_viewport=page.viewport_size
  for size in (original_viewport,{'width':320,'height':568},{'width':851,'height':393}):
   await page.set_viewport_size(size)
   for half,suffix in [('left','左'),('right','右')]:
    tile=page.locator('#self-hand [data-card-half="'+half+'"]')
    assert await tile.count()==1
    badge=tile.locator('.stadium-half-badge')
    assert await badge.inner_text()==suffix
    assert '伝説の溶岩洞（'+suffix+'）' in await tile.get_attribute('aria-label')
    assert await badge.evaluate('''e=>{
      const b=e.getBoundingClientRect(),c=e.parentElement.getBoundingClientRect(),h=e.closest('#self-hand').getBoundingClientRect(),s=getComputedStyle(e);
      return s.position==='absolute'&&s.pointerEvents==='none'&&b.width>0&&b.height>0&&b.left>=c.left&&b.right<=c.right&&b.top>=c.top&&b.bottom<=c.bottom&&b.top>=h.top&&b.bottom<=h.bottom;
    }'''),(half,size)
  await page.set_viewport_size(original_viewport)
  left=page.locator('#self-hand [data-card-half="left"]')
  await left.tap();assert await page.locator('#sheet-title').inner_text()=='伝説の溶岩洞（左）'
  await page.locator('#sheet-close').tap()
  right=page.locator('#self-hand [data-card-half="right"]')
  await right.dispatch_event('contextmenu')
  assert await page.locator('#card-zoom-title').inner_text()=='伝説の溶岩洞（右）'
  await page.locator('#card-zoom-close').tap();await page.wait_for_timeout(850)
  assert await snapshot()==state
  await resume(state)
  assert await page.locator('#self-hand [data-card-half="left"] .stadium-half-badge').inner_text()=='左'
  assert await page.locator('#self-hand [data-card-half="right"] .stadium-half-badge').inner_text()=='右'
  reports.append({'family':'paired-stadium-hand-labels','sizes':3,'domSelect':True,'reloadExact':True,'conserved':True})
  # Exact physical halves must be distinguishable in a private deck search and hand review.
  for n in (1,2):
   state=await page.evaluate(FIXTURE,{'stadiumHalves':n,'hand':{'0':['シアノ']}})
   own=state['players'][0];halves=[c for c in own['hand'] if c.get('validationReference',{}).get('combinedHalf')]
   assert len(halves)==n and all(c['validationReference']['combinedHalf']=='right' for c in halves)
   for card in halves:
    opts=await page.evaluate('id=>PokecaMobile.port.getHandOptions("you",id)',card['id'])
    assert not any(o.get('ok') and o.get('action',{}).get('type')=='play_stadium' for o in opts)
   ident=own['hand'][0]['id']
   await page.locator(f'#self-hand [data-card-id="{ident}"]').tap();await page.locator('#hand-actions button:enabled').first.tap()
   await page.locator('#selection-cards').wait_for()
   deck_halves=[c for c in own['deck'] if c.get('validationReference',{}).get('combinedHalf')]
   assert len(deck_halves)==4-n
   for card in deck_halves:
    tile=page.locator(f'#selection-cards [data-selection-id="{card["id"]}"]')
    suffix={'left':'左','right':'右'}[card['validationReference']['combinedHalf']]
    assert await tile.locator('.deck-selection-name').inner_text()=='伝説の溶岩洞（'+suffix+'）'
    assert '伝説の溶岩洞（'+suffix+'）' in await tile.get_attribute('aria-label')
   await page.locator('#selection-hand-review-open').tap()
   assert await page.locator('#selection-hand-review-grid .review-hand-card').filter(has_text='伝説の溶岩洞（右）').count()==n
   await page.locator('#selection-hand-review-back').tap();await page.locator('#sheet-close').tap()
   assert await snapshot()==state
  # Cover all six fixed-deck search trainers (including the five requested families).
  for name,deck in [('ハイパーボール',0),('ポケパッド',1),('なかよしポフィン',1),('シアノ',0),('トウコ',0),('たけしのスカウト',0),('アカマツ',1)]:
   print('START search '+name,flush=True)
   opts={'firstDeck':deck,'active':['ドラメシヤ','ロケット団のニューラ'] if deck else ['ロケット団のニューラ','ドラメシヤ'],'hand':{'0':[name]+(['シアノ','トウコ'] if name=='ハイパーボール' else [])}}
   if name=='アカマツ':opts.update({'bench':{'0':['マシマシラ','スボミー']},'energy':{'0':{'0':['基本炎エネルギー','基本炎エネルギー'],'1':['基本悪エネルギー']}}})
   initial=await page.evaluate(FIXTURE,opts);card=initial['players'][0]['hand'][0];ident=card['id']
   option=await page.evaluate('id=>PokecaMobile.port.getHandOptions("you",id).find(o=>o.ok)',ident)
   assert option, name
   async def open_search():
    await page.locator(f'#self-hand [data-card-id="{ident}"]').tap()
    await page.locator('#hand-actions button:enabled').first.tap()
    await page.locator('#selection-cards').wait_for()
   await open_search()
   request=next(r for r in option['requests'] if r['key']=='cards')
   assert request['inspection']['privateTo']=='you'
   if name!='ハイパーボール':
    assert await page.locator('#selection-cards button').count()==len(initial['players'][0]['deck']),name
    assert await page.locator('#selection-cards button:enabled').count()==len(request['candidates']),name
    panel=page.locator('#deck-selection-panel')
    assert await panel.is_visible(),name
    assert await panel.locator('.selection-target-context').count()==0
    assert await panel.locator('#selection-cards').evaluate('el=>getComputedStyle(el).gridTemplateColumns.split(" ").length')==5
    assert await panel.locator('button[data-selection-id]:enabled .deck-selection-art').first.evaluate('el=>Number(getComputedStyle(el).opacity)')==1
    unavailable=panel.locator('button[data-selection-id]:disabled .deck-selection-art')
    if await unavailable.count():
     assert await unavailable.first.evaluate('el=>Number(getComputedStyle(el).opacity)')<=.5
    assert await panel.locator('#deck-selection-count').inner_text()=='選択中 0 / '+str(request['max'])
    actual_ids=await panel.locator('[data-selection-id]').evaluate_all('els=>els.map(e=>e.dataset.selectionId)')
    assert actual_ids==[c.get('instanceId') or c['id'] for c in request['inspection']['cards']],name
    if name=='なかよしポフィン':
     candidate=request['candidates'][0]['id']
     tile=panel.locator(f'[data-selection-id="{candidate}"]')
     await tile.tap()
     assert await tile.get_attribute('aria-pressed')=='true'
     assert await tile.locator('.deck-selection-check').inner_text()=='✓ 選択中'
     assert await panel.locator('#deck-selection-count').inner_text()=='選択中 1 / '+str(request['max'])
     assert await tile.locator('..').get_attribute('data-selected')=='true'
     await tile.tap()
     assert await panel.locator('#deck-selection-count').inner_text()=='選択中 0 / '+str(request['max'])
     original_viewport=page.viewport_size
     await page.set_viewport_size({'width':320,'height':568})
     assert await panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
     assert await panel.locator('#selection-cards').evaluate('el=>getComputedStyle(el).gridTemplateColumns.split(" ").length')==5
     assert await panel.locator('[data-selection-id]').evaluate_all('els=>els.every(el=>el.getBoundingClientRect().width>=44)')
     assert await panel.locator('.deck-selection-tile').evaluate_all('els=>els.every((el,i)=>i<5||el.getBoundingClientRect().top>=els[i-5].getBoundingClientRect().bottom-1)')
     assert await panel.locator('#selection-cards').evaluate('el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0}')
     for selector in ('#deck-selection-count','#selection-confirm'):
      assert await panel.locator(selector).evaluate('el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}')
     await page.set_viewport_size(original_viewport)
     await panel.locator('#selection-cards').evaluate('el=>el.scrollTop=0')
     (ROOT/'artifacts').mkdir(exist_ok=True)
     await page.screenshot(path=str(ROOT/'artifacts/deck-selection-compact.png'))
   await page.locator('#sheet-close').tap()
   assert await snapshot()==initial,(name,'cancel mutated state')
   await open_search()
   selected=[]
   for req in option['requests']:
    await page.locator('#selection-cards').wait_for()
    buttons=page.locator('#selection-cards button')
    if req['key']=='discard':
     for candidate in req['candidates'][:2]:
      await page.locator(f'#selection-cards [data-selection-id="{candidate["id"]}"]').tap()
    elif req['key']=='cards':
     # Select two energy types for Akamatsu to exercise hand and attachment destinations.
     chosen=request['candidates'][:1]
     if name=='アカマツ':
      energies=initial['players'][0]['deck'];first=next(c for c in energies if c['id']==chosen[0]['id'])
      chosen.append(next(c for c in request['candidates'] if next(e for e in energies if e['id']==c['id'])['name']!=first['name']))
     for candidate in chosen:
      cid=candidate['id'];selected.append(cid);await page.locator(f'#selection-cards [data-selection-id="{cid}"]').tap()
    elif req['key']=='toHand':await buttons.first.tap()
    elif req['key']=='attachTo':
     panel=page.locator('.attachment-grid-panel')
     assert await panel.is_visible()
     assert await panel.locator('#selection-cards').evaluate('el=>getComputedStyle(el).gridTemplateColumns.split(" ").length')==5
     assert await panel.locator('.selection-attachments').count()==await buttons.count()
     if name=='アカマツ':
      assert await panel.locator('.selection-attachment-preview').is_visible()
      original_viewport=page.viewport_size
      await page.set_viewport_size({'width':320,'height':568})
      for mon in [initial['players'][0]['active']]+initial['players'][0]['bench']:
       tile=panel.locator('button[data-selection-id="'+mon['id']+'"]')
       attachments=tile.locator('.selection-attachments')
       assert await attachments.is_visible()
       assert await attachments.locator('.selection-attachment-heading').inner_text()=='現在の装着'
       if not mon['energyCards']:assert '装着なし' in await attachments.inner_text()
       else:
        first=mon['energyCards'][0]
        icon=attachments.locator('.selection-existing-attachment')
        assert await icon.count()==1
        assert await icon.get_attribute('data-attached-id')==first['id']
        assert int(await icon.get_attribute('data-attached-count'))==len(mon['energyCards'])
        assert await icon.locator('.selection-existing-art b').inner_text()==str(len(mon['energyCards']))
        assert await icon.locator('.selection-existing-art img:not([hidden])').first.evaluate('e=>{const r=e.getBoundingClientRect(),p=e.closest("button").getBoundingClientRect();return r.width>=20&&r.height>=25&&r.left>=p.left&&r.right<=p.right&&r.bottom<=p.bottom}')
      await page.set_viewport_size(original_viewport)
      await page.locator('#selection-hand-review-open').tap()
      await page.locator('#selection-hand-review-back').tap()
      assert await panel.locator('.selection-existing-attachment').count()==2
     await buttons.first.tap()
    else:raise AssertionError(req)
    await page.locator('#selection-confirm').tap()
   await page.wait_for_function('!document.querySelector("#sheet").open')
   await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].discard.some(c=>c.id===id)',arg=ident)
   after=await snapshot();assert identities(after)==identities(initial),name
   you=after['players'][0]
   assert any(c['id']==ident for c in you['discard']),name
   assert all(not any(c['id']==cid for c in you['deck']) for cid in selected),name
   destination=you['bench'] if name=='なかよしポフィン' else you['hand']
   if name=='アカマツ':destination=you['hand']+you['active']['energyCards']
   assert all(any(c['id']==cid for c in destination) for cid in selected),name
   if card['cardType']=='SUPPORTER':assert you['turnLimits']['supporterUsed']
   await resume(after)
   reports.append({'name':name,'family':'search','domSelect':True,'cancelUnchanged':True,'conserved':True,'stateUpdated':True,'reloadExact':True})
  for name,owner in [('ポケモンいれかえ',0),('ボスの指令',1)]:
   initial=await page.evaluate(FIXTURE,{'hand':{'0':[name]},'bench':{'0':['マシマシラ'],'1':['ドロンチ']},'energy':{'0':{'0':['基本悪エネルギー','基本悪エネルギー']},'1':{'0':['基本超エネルギー']}},'tools':{'0':{'0':['ヒーローマント']}}})
   ident=initial['players'][0]['hand'][0]['id'];target=initial['players'][owner]['bench'][0]['id'];old=initial['players'][owner]['active']['id']
   await page.locator(f'#self-hand [data-card-id="{ident}"]').tap();await page.locator('#hand-actions button:enabled').first.tap()
   tile=page.locator(f'#selection-cards [data-selection-id="{target}"]')
   attachments=tile.locator('.selection-attachments');assert await attachments.is_visible()
   assert await attachments.locator('.selection-existing-attachment').count()==(2 if owner==0 else 1)
   assert await attachments.locator('.selection-existing-attachment').first.get_attribute('data-attached-count')==('2' if owner==0 else '1')
   if owner==0:assert 'ヒーローマント' in await attachments.inner_text()
   await tile.tap();await page.locator('#selection-confirm').tap()
   await page.wait_for_function('!document.querySelector("#sheet").open')
   await page.wait_for_function('([owner,id])=>PokecaMobile.port.getSnapshot().players[owner].active.id===id',arg=[owner,target])
   after=await snapshot();assert after['players'][owner]['active']['id']==target
   assert after['players'][owner]['bench'][0]['id']==old;assert identities(after)==identities(initial)
   await resume(after);reports.append({'name':name,'family':'switch','domSelect':True,'stateUpdated':True,'conserved':True,'reloadExact':True})
  initial=await page.evaluate(FIXTURE,{'active':['マシマシラ','ドラメシヤ'],'bench':{'1':['ドラパルトex']},'energy':{'0':{'active':['基本悪エネルギー']}},'damage':{'0':40}})
  source=initial['players'][0]['active']['id'];target=initial['players'][1]['bench'][0]['id']
  option=await page.evaluate('id=>PokecaMobile.port.getPokemonActions("you",id).find(o=>o.kind==="ability"&&o.enabled)',source)
  assert option
  await page.locator(f'#self-active [data-card-id="{source}"]').tap();await page.locator('#pokemon-actions [data-action-kind="ability"]').tap()
  for req in option['requests']:
   await page.locator('#selection-cards').wait_for()
   if req['key']=='source':ident=source
   elif req['key']=='target':ident=target
   elif req['kind']=='COUNT':ident='3'
   else:raise AssertionError(req)
   if req['key'] in ('source','target'):
    assert await page.locator('.board-target-panel').is_visible()
    tile=page.locator(f'#selection-cards [data-selection-id="{ident}"]')
    assert await tile.locator('.board-target-position').is_visible()
    assert await tile.locator('.board-target-hp').is_visible()
    assert 'ダメカン' in await tile.locator('.board-target-damage').inner_text()
   await page.locator(f'#selection-cards [data-selection-id="{ident}"]').tap()
   if req['kind']=='COUNT':
    preview=page.locator('#counter-move-preview')
    assert 'ダメカン 4 → 1個' in await preview.inner_text()
    assert 'ダメカン 0 → 3個' in await preview.inner_text()
    assert await snapshot()==initial
   await page.locator('#selection-confirm').tap()
  await page.locator('#confirm-ok').tap();await page.wait_for_function('!document.querySelector("#sheet").open')
  await page.wait_for_function('PokecaMobile.port.getSnapshot().players[0].active.damage===10')
  after=await snapshot();assert after['players'][0]['active']['damage']==10
  assert after['players'][1]['bench'][0]['damage']==30;assert identities(after)==identities(initial)
  await resume(after);reports.append({'name':'マシマシラ','family':'ability-target','domSelect':True,'sourceDamage':10,'targetDamage':30,'conserved':True,'reloadExact':True})
  # Exercise the real opponent UI runner, not the isolated training/engine path.
  initial=await page.evaluate(FIXTURE,{'hand':{'1':['ドラメシヤ','基本超エネルギー']}})
  await page.evaluate("""()=>{PokecaMobile.setAnimationsEnabled(true);window.opponentReplayStages=[];let last=null;new MutationObserver(()=>{const n=document.querySelector('#opponent-action-replay');const phase=n?.dataset.phase;if(phase&&phase!==last){last=phase;window.opponentReplayStages.push({phase,time:performance.now(),text:n.textContent,cardId:n.querySelector('.opponent-replay-art')?.dataset.replayCardId||null,cardName:n.querySelector('.opponent-replay-art')?.dataset.replayCardName||null,artWidth:n.querySelector('.opponent-replay-art')?.getBoundingClientRect().width||0,artFit:n.querySelector('.opponent-replay-art img')?getComputedStyle(n.querySelector('.opponent-replay-art img')).objectFit:null,bench:[...document.querySelectorAll('#opponent-bench [data-card-id]')].map(el=>[el.dataset.cardId,el.dataset.cardName,el.getAttribute('aria-label'),el.querySelector('.badge.damage')?.textContent,el.querySelector('.attached-energy')?.textContent])});}else if(!phase)last=null;}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-phase','hidden']});}""")
  assert (await page.evaluate('PokecaMobile.dispatch("you",{type:"end_turn"})'))['ok']
  await page.wait_for_function('window.opponentReplayStages.some(s=>s.phase==="result")',timeout=60000)
  await page.wait_for_function('PokecaMobile.port.getSnapshot().turnPlayer==="you" && !PokecaMobile.isOpponentBusy() && document.querySelector("#opponent-action-replay")?.hidden',timeout=90000)
  stages=await page.evaluate('window.opponentReplayStages')
  assert len(stages)>=3 and len(stages)%3==0,stages
  for i in range(0,len(stages),3):
   name,action,result=stages[i:i+3]
   assert [name['phase'],action['phase'],result['phase']]==['name','action','result'],stages
   assert action['time']-name['time']>=450 and result['time']-action['time']>=450,stages
   assert name['bench']==action['bench'],('board painted before result',name,action)
   if name['cardId']:
    assert name['cardId']==action['cardId']==result['cardId'],stages
    assert name['artWidth']>=76 and action['artWidth']>=76 and result['artWidth']>0,stages
    assert name['artFit']==action['artFit']==result['artFit']=='contain',stages
    assert action['time']-name['time']>=600 and result['time']-action['time']>=600,stages
   else:
    assert not action['cardId'] and not result['cardId'],stages
  assert any(s['phase']=='name' and ('ドラメシヤ' in s['text'] or '基本超エネルギー' in s['text']) for s in stages),stages
  expected_public={c['id']:c['name'] for c in initial['players'][1]['hand'] if c['name'] in ('ドラメシヤ','基本超エネルギー')}
  assert any(s['phase']=='name' and s['cardId'] in expected_public and s['cardName']==expected_public[s['cardId']] for s in stages),stages
  after=await snapshot();assert identities(after)==identities(initial)
  await resume(after)
  reports.append({'family':'opponent-action-replay','stages':len(stages),'ordered':True,'conserved':True,'reloadExact':True})
  assert not errors,errors
  report={'controlledFixtures':True,'physicalAndroidVerified':False,'url':page.url,'cases':reports,'javascriptErrors':errors}
  (ROOT/'artifacts').mkdir(exist_ok=True);(ROOT/'artifacts/g-base-008-browser-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
  print(json.dumps(report,ensure_ascii=False),flush=True)
  await browser.close()
if __name__=='__main__':asyncio.run(main())
