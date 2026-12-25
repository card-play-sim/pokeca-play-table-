"""Presentation regression through Android-emulated DOM taps; rules unchanged."""
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
from browser_opening import capture_coin_spin, assert_coin_spin
ROOT=Path(__file__).resolve().parents[1]
FIXTURE=(ROOT/'tests/fixtures/g-base-008-browser.js').read_text()
# Live delivery is checked separately by test_fixed_deck_browser_images.py.
# Keep the app's URL selection and browser image decoding in this UI suite.
ART_PREFIX='https://www.pokemon-card.com/assets/images/card_images/'
ART={card['imageSourceUrl']:card['name'] for card in
     json.loads((ROOT/'data/official-image-registry.json').read_text())['cards']
     if card.get('verified') and card.get('imageSourceUrl','').startswith(ART_PREFIX)}
CARD_SVG="""<svg xmlns="http://www.w3.org/2000/svg" width="315" height="440">
<rect width="315" height="440" fill="#194675"/>
<rect x="12" y="12" width="291" height="416" fill="#ffdc61"/></svg>"""

async def serve_art(route):
 if route.request.resource_type!='image' or route.request.url not in ART:
  await route.abort()
  return
 await route.fulfill(content_type='image/svg+xml',body=CARD_SVG)

async def assert_art(image,name):
 await image.wait_for(state='visible')
 assert await image.get_attribute('alt')==name
 src=await image.evaluate("""async img=>{
   await img.decode();
   if(img.naturalWidth!==315||img.naturalHeight!==440)throw Error('Unexpected card art: '+img.currentSrc);
   return img.currentSrc;
 }""")
 assert ART.get(src)==name,(name,src,ART.get(src))

async def main():
 reports=[];errors=[]
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  c=await b.new_context(**device,service_workers='allow');page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  await c.route(ART_PREFIX+'**',serve_art)
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'?validation=1#battle',wait_until='domcontentloaded');await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
  await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"',timeout=60000)
  await page.reload();await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
  async def snap():return await page.evaluate('PokecaMobile.port.getSnapshot()')
  async def saved():await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
  async def zoom(selector,expected_name=None,background_close=False):
   before=await snap();el=page.locator(selector);await el.scroll_into_view_if_needed();box=await el.evaluate('e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!r.width||!r.height||!e.contains(hit))throw Error("ZOOM_TARGET_NOT_HITTABLE:"+hit?.outerHTML);return r.toJSON();}');cdp=await c.new_cdp_session(page)
   await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}]});await page.wait_for_timeout(600)
   await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await cdp.detach()
   await page.wait_for_function('document.getElementById("card-zoom").open');assert await snap()==before
   images=page.locator('#card-zoom-art img');assert await images.count()>0
   assert await images.first.evaluate('e=>getComputedStyle(e).objectFit')=='contain'
   if expected_name:
    await assert_art(images.first,expected_name)
   if background_close:
    # Tap the area around the card art (outside the image), not the art itself.
    pt=await page.evaluate('''()=>{const img=document.querySelector('#card-zoom-art img'),r=img.getBoundingClientRect();const y=r.y>=16?r.y-8:r.bottom+8;return {x:r.x+r.width/2,y};}''')
    await page.touchscreen.tap(pt['x'],pt['y'])
    await page.locator('#card-zoom').wait_for(state='hidden')
   else:await page.locator('#card-zoom-close').tap()
   assert await snap()==before;await page.wait_for_timeout(750)
  async def stadium_long_press(expected_text,expected_name=None):
   before=await snap()
   box=await page.locator('#stadium').bounding_box()
   cdp=await c.new_cdp_session(page)
   await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}]})
   await page.wait_for_timeout(620)
   await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await cdp.detach()
   await page.locator('#stadium-current-detail').wait_for(state='visible')
   assert expected_text in await page.locator('#stadium-current-detail').inner_text()
   assert await page.locator('#stadium-actions').count()==0,'long press must be read-only'
   if expected_name: await assert_art(page.locator('#stadium-current-detail img:not([hidden])').first,expected_name)
   assert await snap()==before
   await page.locator('#sheet-close').tap()
   assert await snap()==before
   await page.wait_for_timeout(650)
  for width,height in [(320,568),(360,640),(393,851),(412,915)]:
   print('START portrait',width,height,flush=True);await page.set_viewport_size({'width':width,'height':height})
   s=await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'bench':{'0':['マシマシラ'],'1':['ドロンチ']},'hand':{'0':['基本悪エネルギー','エネルギーつけかえ','ポケモンいれかえ','アカマツ','ファイアローex','ヒーローマント','シェイミ']},'energy':{'0':{'active':['基本悪エネルギー','基本悪エネルギー','イグニッションエネルギー']}}})
   assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   geometry=await page.evaluate('''()=>Object.fromEntries(['.table','.hand-panel','.actionbar','#end-turn','#recent-actions'].map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return [s,{x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom}]}))''')
   assert geometry['.table']['h']>=150,geometry
   assert geometry['#recent-actions']['bottom']<=geometry['.table']['y'],geometry
   assert all(v['x']>=0 and v['x']+v['w']<=width+1 and v['bottom']<=height+1 for v in geometry.values()),geometry
   for owner in ('you','ai'):
    pl=next(x for x in s['players'] if x['id']==owner)
    for zone,count in [('deck',len(pl['deck'])),('prize',pl['prizes'])]:
     el=page.locator(f'[data-zone-owner="{owner}"][data-zone="{zone}"]');assert await el.locator('strong').inner_text()==str(count)
     assert await el.locator('img').count()==(count if zone=='prize' else 1)
     assert await el.locator('img').first.evaluate('e=>e.complete&&e.naturalWidth>0')
   # Independent expected labels are mapped from canonical legal actions, never card names.
   mismatch=await page.evaluate('''()=>{const g=PokecaMobile.port.getSnapshot(),labels={use_ability:'特性',play_item:'使う',play_supporter:'使う',play_stadium:'使う',bench_basic:'出す',play_active_basic:'出す',evolve:'進化',attach_energy:'つける',attach_tool:'つける'};return [...document.querySelectorAll('[data-card-id]')].flatMap(el=>{const own=el.dataset.owner==='you',hand=!!el.dataset.hand,opts=own?(hand?PokecaMobile.port.getHandOptions('you',el.dataset.cardId):PokecaMobile.port.getPokemonActions('you',el.dataset.cardId)):[],expected=[...new Set(opts.filter(o=>o.ok===true||o.enabled===true).map(o=>labels[o.action?.type]||(o.kind==='attack'?'ワザ':o.kind==='ability'?'特性':null)).filter(Boolean))].sort(),actual=[...el.querySelectorAll('[data-legal-mark]')].map(x=>x.dataset.legalMark).sort();return JSON.stringify(actual)===JSON.stringify(expected)?[]:[{id:el.dataset.cardId,actual,expected}];});}''')
   assert not mismatch,mismatch
   assert await page.locator('#self-active .attached-energy-card[aria-label^="悪 "]').locator('b').inner_text()=='2'
   assert await page.locator('#self-active .attached-energy-card[aria-label^="イグニッションエネルギー "]').locator('b').inner_text()=='1'
   assert await page.locator('#self-active .attached-energy-images').evaluate('''strip=>{
    const energy=strip.getBoundingClientRect(),card=strip.parentElement.getBoundingClientRect();
    return energy.bottom<=card.bottom;
   }''')
   await zoom('#self-active .card');await zoom('#self-hand .card:first-child')
   await page.screenshot(path=str(ROOT/f'artifacts/ui-control-008-{width}.png'),full_page=True)
   reports.append({'viewport':[width,height],'withinViewport':True,'legalMarksMatchPort':True,'zoneBacksAndCounts':True,'longPressNoMutation':True,'specialEnergyName':True})
  # User-reported damaged Fire Arrow plus attached energy and long stadium.
  # Both sides and Active/Bench must retain a distinct red total.
  damaged=await page.evaluate(FIXTURE,{'active':['ファイアローex','ドラメシヤ'],'bench':{'0':['メガガルーラex'],'1':['ドロンチ']},'energy':{'0':{'active':['基本悪エネルギー','基本超エネルギー'],'0':['基本悪エネルギー','基本超エネルギー']},'1':{'active':['基本炎エネルギー'],'0':['基本超エネルギー']}},'damage':{'0':20,'1':10},'benchDamage':{'0':{'0':30},'1':{'0':20}},'stadiumPrint':{'name':'ロケット団のファクトリー','id':'47490'}})
  for width,height in [(320,568),(360,640),(393,851),(412,915),(851,393)]:
   await page.set_viewport_size({'width':width,'height':height})
   assert await page.locator('#stadium-name').text_content()=='ロケット団のファクトリー'
   assert await page.locator('#stadium-effect-summary').text_content()=='タップで効果・操作'
   assert '山札を2枚' in await page.locator('#stadium').get_attribute('title')
   layout=await page.locator('#stadium').evaluate("""e=>{const r=e.getBoundingClientRect(),a=e.querySelector('.stadium-art').getBoundingClientRect(),left=document.querySelector('#self-left').getBoundingClientRect(),active=document.querySelector('#self-active').getBoundingClientRect(),table=e.parentElement.getBoundingClientRect(),print=e.querySelector('.stadium-print').getBoundingClientRect();return {inGap:r.left>=left.right-1&&r.right<=active.left+1,center:Math.abs((r.top+r.bottom)/2-(table.top+table.bottom)/2)<3,artInside:a.top>=r.top-1&&a.bottom<=r.bottom+1,portrait:print.height>print.width,hit:e.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2))};}""")
   assert all(layout.values()),layout
   assert await page.evaluate("document.querySelector('#opponent-active').getBoundingClientRect().bottom<=document.querySelector('#self-active').getBoundingClientRect().top+1")
   assert await page.locator('.table .card > .field-damage').count()==4,await page.locator('.table .card').evaluate_all("cs=>cs.map(c=>[c.dataset.cardName,c.querySelector('.field-damage')?.textContent])")
   problems=await page.evaluate("""()=>[...document.querySelectorAll('.table .card > .field-damage')].flatMap(d=>{const c=d.parentElement,a=c.querySelector('.attached-energy-images'),r=d.getBoundingClientRect(),ar=a?.getBoundingClientRect(),cr=c.getBoundingClientRect(),overlap=ar&&Math.min(r.right,ar.right)-Math.max(r.left,ar.left)>1&&Math.min(r.bottom,ar.bottom)-Math.max(r.top,ar.top)>1;return !r.width||!r.height||overlap||r.top<cr.top-1||r.bottom>cr.bottom+1?[{name:c.dataset.cardName,damage:r.toJSON(),energy:ar?.toJSON(),card:cr.toJSON()}]:[];})""")
   assert not problems,problems
   assert await page.locator('#self-active .field-damage').inner_text()=='20'
   assert await page.locator('#self-active .field-hp strong').inner_text()=='260'
   await page.screenshot(path=str(ROOT/f'artifacts/damage-stadium-{width}.png'),full_page=True)
   assert await snap()==damaged
  await stadium_long_press('山札を2枚','ロケット団のファクトリー')
  await page.locator('#stadium').tap()
  assert '山札を2枚' in await page.locator('#stadium-current-detail').inner_text()
  await page.locator('#sheet-close').tap()
  assert await snap()==damaged
  # A real paired stadium uses its physical IDs and full official print without clipping.
  pair=await page.evaluate(FIXTURE,{'stadiumHalves':1,'stadiumOnField':True})
  for width,height in [(360,640),(390,844),(430,932),(851,393)]:
   await page.set_viewport_size({'width':width,'height':height})
   assert await page.locator('#stadium-name').text_content()=='伝説の溶岩洞（左右）'
   assert await page.locator('#stadium-effect-summary').text_content()=='タップで効果・操作'
   assert '進化ポケモン' in await page.locator('#stadium').get_attribute('title')
   assert await page.locator('#stadium-art [data-halves="left right"]').count()==1
   assert await page.locator('#stadium').evaluate('el=>{const r=el.getBoundingClientRect(),a=el.querySelector(".stadium-full-print").getBoundingClientRect(),rail=document.querySelector("#self-left").getBoundingClientRect(),active=document.querySelector("#self-active").getBoundingClientRect();return a.top>=r.top-1&&a.bottom<=r.bottom+1&&a.width>a.height&&r.left>=rail.right-1&&r.right<=active.left+1}')
   await page.screenshot(path=str(ROOT/f'artifacts/landscape-stadium-{width}.png'),full_page=True)
   assert await snap()==pair
  await stadium_long_press('進化ポケモン')
  await page.locator('#stadium').tap();assert '進化ポケモン' in await page.locator('#stadium-current-detail').inner_text();await page.locator('#sheet-close').tap()
  assert await snap()==pair
  await page.set_viewport_size({'width':412,'height':915})
  s=await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'bench':{'0':['マシマシラ'],'1':['ドロンチ']},'hand':{'0':['基本悪エネルギー','エネルギーつけかえ','ポケモンいれかえ','アカマツ','ファイアローex','ヒーローマント','シェイミ']},'energy':{'0':{'active':['基本悪エネルギー','基本悪エネルギー','イグニッションエネルギー']}}})
  cards={x['name']:x['id'] for x in s['players'][0]['hand']};active=s['players'][0]['active']['id'];bench=s['players'][0]['bench'][0]['id']
  # Short tap must select rather than zoom; physical basic attachment then shared move.
  await page.locator(f'#self-hand [data-card-id="{cards["基本悪エネルギー"]}"]').tap();assert not await page.locator('#card-zoom').evaluate('e=>e.open')
  await page.locator('#self-active .card').tap();assert await page.locator('#self-active .attached-energy-card[aria-label^="悪 "]').locator('b').inner_text()=='3'
  await page.locator(f'#self-hand [data-card-id="{cards["エネルギーつけかえ"]}"]').tap();await page.locator('#hand-actions button:enabled').first.tap()
  assert '移動元' in await page.locator('#sheet-title').inner_text()
  assert 'バトル場' in await page.locator('#selection-cards .selection-target-context').first.inner_text()
  await page.locator('#selection-cards button').first.tap();await page.locator('#selection-confirm').tap()
  move_target=page.locator(f'[data-selection-id="{bench}"]')
  await assert_art(move_target.locator('img:not([hidden])'),'マシマシラ')
  assert 'ベンチ' in await move_target.locator('.board-target-position').inner_text()
  assert 'ダメカン' in await move_target.locator('.board-target-damage').inner_text()
  assert 'HP' in await move_target.locator('.board-target-hp').inner_text()
  await move_target.tap();await page.locator('#selection-confirm').tap()
  await page.wait_for_function('PokecaMobile.port.getSnapshot().players[0].bench[0].energyCards.length===1');assert await page.locator('#self-active .attached-energy-card[aria-label^="悪 "]').locator('b').inner_text()=='2';assert await page.locator('#self-bench .attached-energy-card[aria-label^="悪 "]').locator('b').inner_text()=='1'
  # Hand-use abilities use the same action menu as every hand action family.
  await page.locator(f'#self-hand [data-card-id="{cards["ファイアローex"]}"]').tap();await page.locator('#hand-actions button:enabled').first.tap()
  await page.locator('#confirm-ok').wait_for(state='visible');await page.locator('#confirm-ok').tap()
  await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].bench.some(c=>c.id===id)',arg=cards['ファイアローex'])
  after=await snap();await saved();await page.reload();await page.wait_for_function('window.PokecaMobile&&document.getElementById("save-status").textContent==="自動保存済"');assert await snap()==after
  assert await page.locator('#self-bench .attached-energy-card[aria-label^="悪 "]').locator('b').inner_text()=='1'
  # Use actual Stadium/Tool cards and the engine's instance IDs for the switch.
  s=await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'bench':{'0':['マシマシラ']},'hand':{'0':['ロケット団の監視塔','ヒーローマント','ポケモンいれかえ','アカマツ','基本悪エネルギー']}})
  await page.set_viewport_size({'width':851,'height':393})
  hand=lambda name:page.get_by_role('button',name=name+'・手札',exact=True)
  for name in ('ロケット団の監視塔','ヒーローマント','ポケモンいれかえ','アカマツ','基本悪エネルギー'):
   await zoom('#self-hand [data-card-name="'+name+'"]',name if name!='基本悪エネルギー' else None)
  await hand('アカマツ').tap()
  actions=page.locator('#hand-actions button')
  assert await actions.all_text_contents()==['カードを使う']
  await page.locator('#sheet-close').tap()
  await hand('ロケット団の監視塔').tap()
  await page.locator('#stadium.legal-target').tap()
  await page.wait_for_function('PokecaMobile.port.getSnapshot().stadium?.name==="ロケット団の監視塔"')
  await stadium_long_press('ロケット団の監視塔','ロケット団の監視塔')
  before=await snap();await page.locator('#stadium').tap()
  assert await page.locator('#stadium-current-detail').is_visible()
  assert 'ロケット団の監視塔' in await page.locator('#stadium-current-detail').inner_text()
  assert await page.locator('#stadium-current-detail img:not([hidden])').count()==1
  await page.locator('#sheet-close').tap();assert await snap()==before
  await hand('ヒーローマント').tap()
  await page.locator('#self-bench .card').first.tap()
  tool=page.locator('#self-bench .attached-tool-card img:not([hidden])')
  await assert_art(tool,'ヒーローマント')
  await hand('ポケモンいれかえ').tap()
  assert await page.locator('#hand-actions button').all_text_contents()==['カードを使う']
  await page.locator('#hand-actions button:enabled').first.tap()
  used=page.locator('#self-played-card img:not([hidden])')
  assert await used.get_attribute('alt')=='ポケモンいれかえ'
  target=page.locator('#selection-cards button').first
  art=target.locator('.deck-selection-art img:not([hidden])')
  assert 'ヒーローマント' in await target.locator('.selection-attachments').inner_text()
  await assert_art(art,'マシマシラ')
  assert await art.evaluate('img=>getComputedStyle(img).objectFit')=='contain'
  await target.tap();await page.locator('#selection-confirm').tap()
  await page.locator('#self-active .attached-tool-card').wait_for()
  assert await page.locator('#self-bench .attached-tool-card').count()==0
  await used.wait_for(state='detached',timeout=5000)
  await hand('基本悪エネルギー').tap();await page.locator('#self-active .card').tap()
  await page.locator('#history-open').tap()
  log=await page.locator('.log-turns').inner_text()
  assert '最大HPが増加' in log and '基本悪エネルギー → マシマシラ' in log,log
  assert 'MODIFY_MAX_HP' not in log and 'ATTACH_ENERGY' not in log,log
  await page.locator('#sheet-close').tap()
  tool_state=await snap();await saved();await page.reload();await page.locator('#self-active .attached-tool-card').wait_for()
  assert await snap()==tool_state
  await page.set_viewport_size({'width':412,'height':915})
  # A deterministic tails result must leave the opponent energy attached, and display tails.
  s=await page.evaluate(FIXTURE,{'firstDeck':1,'active':['ドラメシヤ','ロケット団のニューラ'],'hand':{'0':['クラッシュハンマー']},'energy':{'1':{'active':['基本悪エネルギー']}}})
  await page.evaluate('()=>{const g=PokecaMobile.port.getSnapshot();g.referenceRngState=1000;PokecaMobile.port.loadGame(g);}')
  await page.locator('#self-hand .card').tap();await page.locator('#hand-actions button:enabled').first.tap()
  assert 'トラッシュする相手のエネルギー' in await page.locator('#sheet-title').inner_text()
  holder=page.locator('.attachment-owner-header')
  assert await holder.count()==1
  assert '相手 バトル場' in await holder.inner_text() and 'ロケット団のニューラ' in await holder.inner_text()
  assert await holder.locator('img:not([hidden])').get_attribute('alt')=='ロケット団のニューラ'
  assert await page.locator('#selection-cards [data-selection-id]').count()==1
  await page.locator('#selection-cards button').first.tap()
  await capture_coin_spin(page)
  await page.locator('#selection-confirm').tap()
  tails_spin=await assert_coin_spin(page,'tails')
  assert await page.locator('#opponent-active .attached-energy-card').count()==1
  assert await page.evaluate('PokecaMobile.port.getSnapshot().players[1].active.energyCards.length===1')
  assert await page.evaluate('PokecaMobile.port.getSnapshot().history.some(e=>(e.details?.command||e.type)==="COIN_FLIP"&&e.details?.heads===false)')
  await page.locator('#history-open').tap()
  assert await page.locator('.log-events').get_by_text('コイン：ウラ',exact=True).count()==1
  assert await page.locator('.log-events').get_by_text('トラッシュ効果を判定（結果は盤面を確認）',exact=True).count()==1
  assert await page.locator('.log-events').get_by_text('トラッシュ',exact=True).count()==0
  await page.locator('#sheet-close').tap()
  # Identical energy names on two opposing holders must be distinguished by physical ID.
  s=await page.evaluate(FIXTURE,{'firstDeck':1,'active':['ドラメシヤ','ロケット団のニューラ'],'bench':{'1':['マシマシラ']},'hand':{'0':['クラッシュハンマー']},'energy':{'1':{'active':['基本悪エネルギー'],'0':['基本悪エネルギー']}}})
  await page.evaluate('()=>{const g=PokecaMobile.port.getSnapshot();g.referenceRngState=0;PokecaMobile.port.loadGame(g);}')
  assert await page.locator('#opponent-active .attached-energy-card[aria-label^="悪 "]').count()==1
  await page.locator('#self-hand .card').tap();await page.locator('#hand-actions button:enabled').first.tap()
  assert await page.locator('.attachment-owner-header').count()==2
  assert '相手 バトル場' in await page.locator('.attachment-owner-header').first.inner_text()
  assert '相手 ベンチ 1' in await page.locator('.attachment-owner-header').last.inner_text()
  bench_mon=s['players'][1]['bench'][0];energy_id=bench_mon['energyCards'][0]['id']
  tile=page.locator('#selection-cards [data-selection-id="'+energy_id+'"]')
  assert await tile.locator('..').get_attribute('data-holder-id')==bench_mon['id']
  assert 'マシマシラ' in await tile.inner_text()
  await tile.tap()
  await capture_coin_spin(page)
  await page.locator('#selection-confirm').tap()
  heads_spin=await assert_coin_spin(page,'heads')
  assert heads_spin['sharedFrames']==tails_spin['sharedFrames'] and heads_spin['faces']==tails_spin['faces']
  await page.wait_for_function('PokecaMobile.port.getSnapshot().players[1].bench[0].energyCards.length===0')
  assert await page.evaluate('PokecaMobile.port.getSnapshot().players[1].active.energyCards.length===1')
  await page.locator('.coin-result-overlay[data-coin-results="heads"]').wait_for()
  assert await page.evaluate('PokecaMobile.port.getSnapshot().history.some(e=>(e.details?.command||e.type)==="COIN_FLIP"&&e.details?.heads===true)')
  await page.locator('[data-zone="discard"][data-zone-owner="you"]').tap();await zoom('[data-gallery-card-id]');await page.locator('#sheet-close').tap()
  # Empty deck and taken prize slots are presentation of canonical state, not rules.
  await page.evaluate('()=>{const g=PokecaMobile.port.getSnapshot(),p=g.players[0];p.discard.push(...p.deck.splice(0));p.prizeSlots=p.prizeCards.map(c=>c.id);p.prizeSlots[1]=null;p.prizeSlots[4]=null;p.hand.push(...p.prizeCards.splice(4,1),...p.prizeCards.splice(1,1));p.prizes=4;const r=PokecaMobile.port.loadGame(g);if(!r.ok)throw Error(JSON.stringify(r));}')
  assert await page.locator('[data-zone-owner="you"].deck.zone-empty strong').inner_text()=='0'
  assert await page.locator('[data-zone-owner="you"].prize .prize-position.taken').count()==2
  before=await snap();await page.locator('#demo-open').tap();await page.locator('#reference-match-choices button').first.tap();await page.locator('#confirm-ok').tap();await page.locator('#battle-setup-screen').wait_for()
  for _ in range(12):
   if await page.locator('#mulligan-declare').count():await page.locator('#mulligan-declare').tap();continue
   break
  await page.locator('#mulligan-keep').tap()
  if await page.locator('#setup-reveal-ok').count():await page.locator('#setup-reveal-ok').tap()
  if await page.locator('[data-bonus-draw="0"]').count():await page.locator('[data-bonus-draw="0"]').tap()
  assert await page.locator('.setup-card[data-setup-card]').count()==7
  await zoom('#setup-hand-cards > :first-child .setup-card-art');assert await page.locator('#setup-confirm').is_disabled();assert await snap()==before
  # Long-press zoom opens while the finger is still down; the click produced by
  # lifting the finger must not close it. A later deliberate tap still closes.
  el=page.locator('#setup-hand-cards > :first-child .setup-card-art');await el.scroll_into_view_if_needed();box=await el.evaluate('e=>{const r=e.getBoundingClientRect();return r.toJSON();}');cdp=await c.new_cdp_session(page)
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}]});await page.wait_for_timeout(600)
  assert await page.evaluate('document.getElementById("card-zoom").open')
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await cdp.detach()
  # The release click must not close the zoom, but a deliberate tap right
  # after releasing (well under the old 400ms guard) must close it.
  # Tapping the card art itself closes it, and so does tapping around it.
  await page.wait_for_timeout(50);assert await page.evaluate('document.getElementById("card-zoom").open')
  img=await page.locator('#card-zoom-art img').first.bounding_box();await page.touchscreen.tap(img['x']+img['width']/2,img['y']+img['height']/2);await page.locator('#card-zoom').wait_for(state='hidden')
  cdp=await c.new_cdp_session(page)
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}]});await page.wait_for_timeout(600)
  assert await page.evaluate('document.getElementById("card-zoom").open')
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await cdp.detach()
  await page.wait_for_timeout(50);assert await page.evaluate('document.getElementById("card-zoom").open')
  pt=await page.evaluate('''()=>{const img=document.querySelector('#card-zoom-art img'),r=img.getBoundingClientRect();const y=r.y>=16?r.y-8:r.bottom+8;return {x:r.x+r.width/2,y};}''')
  await page.touchscreen.tap(pt['x'],pt['y']);await page.locator('#card-zoom').wait_for(state='hidden')
  assert await page.locator('#setup-confirm').is_disabled();assert await snap()==before
  await page.locator('#setup-cancel').tap()
  assert not errors,errors
  report={'url':page.url,'cases':reports,'stadiumLongPressReadOnlyDetail':True,'stadiumNormalPortraitLegendaryLandscape':True,'damageSeparateFromAttachments':True,'toolAttachSwitchRestore':True,'switchTargetsUseVerifiedImages':True,'friendlyHistory':True,'physicalEnergyAttachMoveDiscard':True,'handAbilityDOM':True,'saveReloadExact':True,'galleryZoom':True,'openingZoomNoPlacement':True,'setupZoomSurvivesRelease':True,'emptyDeckAndTakenPrizes':True,'javascriptErrors':errors,'physicalAndroidVerified':False}
  (ROOT/'artifacts/ui-control-008-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');print(json.dumps(report,ensure_ascii=False),flush=True);await b.close()
if __name__=='__main__':
 try:asyncio.run(main())
 except Exception:
  import traceback
  (ROOT/'artifacts').mkdir(exist_ok=True)
  (ROOT/'artifacts/ui-control-008-failure.json').write_text(json.dumps({'status':'FAILED','traceback':traceback.format_exc(),'physicalAndroidVerified':False},ensure_ascii=False,indent=2)+'\n')
  raise
