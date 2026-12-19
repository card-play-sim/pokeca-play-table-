"""Exercise actual registered hand cards and accepted AI actions in Pixel 5 Chromium."""
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args
ROOT=Path(__file__).resolve().parents[1]
FIXTURE=(ROOT/'tests/fixtures/g-base-008-browser.js').read_text()
async def main():
 (ROOT/'artifacts').mkdir(exist_ok=True)
 errors=[]
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
  context=await browser.new_context(**device,service_workers='block')
  page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'?validation=1#battle',wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
  # Actual two-step Hyper Ball: reviewing the hand does not resolve an
  # effect, cancel the selection, reveal opponent cards or reset selection.
  await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'hand':{'0':['ハイパーボール','基本悪エネルギー','基本超エネルギー','アカマツ'],'1':['ドラメシヤ']}})
  await page.locator('#self-hand [data-card-name="ハイパーボール"]').tap()
  await page.get_by_role('button',name='カードを使う',exact=True).tap()
  select=page.locator('#selection-cards')
  await select.wait_for()
  await select.locator('button:not(:disabled)').first.tap()
  async def review_selection():
   snap=await page.evaluate('PokecaMobile.port.getSnapshot()')
   picked=await select.locator('button[aria-pressed=true]').evaluate_all('es=>es.map(e=>e.dataset.selectionId)')
   count=await page.locator('#selection-count').inner_text()
   scroll=await select.evaluate('e=>e.scrollTop')
   await page.locator('#selection-hand-review-open').tap()
   review=page.locator('#selection-hand-review[open]')
   await review.wait_for()
   assert await review.locator('.review-hand-card').count()==len(snap['players'][0]['hand'])
   assert await review.locator('.review-hand-card').evaluate_all('es=>es.map(e=>e.getAttribute("aria-label"))')==[c['name']+'・拡大' for c in snap['players'][0]['hand']]
   await review.locator('.review-hand-card').first.tap()
   assert await review.locator('#selection-hand-review-detail').is_visible()
   await review.locator('#selection-hand-review-back').tap()
   await review.locator('#selection-hand-review-back').tap()
   await review.wait_for(state='detached')
   assert await page.locator('#sheet').evaluate('e=>e.open')
   assert await select.locator('button[aria-pressed=true]').evaluate_all('es=>es.map(e=>e.dataset.selectionId)')==picked
   assert await page.locator('#selection-count').inner_text()==count
   assert await select.evaluate('e=>e.scrollTop')==scroll
   assert await page.evaluate('PokecaMobile.port.getSnapshot()')==snap
  await review_selection()
  await select.locator('button:not(:disabled):not([aria-pressed=true])').first.tap()
  await page.locator('#selection-confirm').tap()
  await select.wait_for()
  await select.locator('button:not(:disabled)').first.tap()
  await review_selection()
  await page.locator('#selection-confirm').tap()
  await page.wait_for_function('document.querySelector("#self-hand [data-card-name=ハイパーボール]")===null')
  await page.evaluate(FIXTURE,{'active':['メガガルーラex','ドラメシヤ'],'hand':{'0':['基本悪エネルギー','エネルギーつけかえ','ポケモンいれかえ','アカマツ','ファイアローex','ヒーローマント','シェイミ','基本超エネルギー','基本悪エネルギー','基本超エネルギー'],'1':['ドラメシヤ','基本炎エネルギー','マシマシラ']}})
  hand=page.locator('#self-hand');cards=hand.locator('.card')
  assert await cards.count()==10
  before=await page.evaluate('PokecaMobile.port.getSnapshot()')
  for width,height in [(320,568),(360,640),(393,851),(412,915)]:
   await page.set_viewport_size({'width':width,'height':height})
   quick=page.locator('#opponent-speed-quick')
   assert await quick.is_visible() and await quick.input_value()=='fast'
   header=await page.locator('.topbar').bounding_box()
   control=await quick.bounding_box()
   menu=await page.locator('#menu-open').bounding_box()
   assert header['x']<=control['x'] and control['x']+control['width']<=menu['x']+1 and control['y']>=header['y'] and control['y']+control['height']<=header['y']+header['height']+1,(header,control,menu)
   await hand.evaluate('e=>e.scrollLeft=0')
   await page.wait_for_function('document.getElementById("hand-scroll-status").textContent.includes("右に")')
   geometry=await hand.evaluate('''e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e),cs=[...e.children].map(c=>c.getBoundingClientRect());return {display:s.display,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,singleRow:cs.every(c=>c.top===cs[0].top&&c.bottom<=r.bottom+1),board:document.querySelector(".table").getBoundingClientRect().toJSON()}}''')
   assert geometry['display']=='flex' and geometry['scrollWidth']>geometry['clientWidth'] and geometry['scrollHeight']<=geometry['clientHeight']+1 and geometry['singleRow'],geometry
   await hand.evaluate('e=>e.scrollLeft=e.scrollWidth')
   assert await hand.evaluate('e=>e.scrollLeft')>0
   await page.wait_for_function('document.getElementById("hand-scroll-status").textContent.includes("左に")')
   assert await page.locator('.table').evaluate('e=>e.getBoundingClientRect().toJSON()')==geometry['board']
  await hand.evaluate('e=>e.scrollLeft=0')
  box=await cards.first.bounding_box();cdp=await context.new_cdp_session(page)
  x=box['x']+box['width']*.9;y=box['y']+box['height']*.6
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
  for d in (8,16,24,32,40):
   await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x-d,'y':y}]})
   await page.wait_for_timeout(30)
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
  await page.wait_for_function('document.getElementById("self-hand").scrollLeft>0')
  assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
  assert not await page.locator('#sheet').evaluate('e=>e.open')
  await hand.evaluate('e=>e.scrollLeft=e.scrollWidth')
  await page.screenshot(path=str(ROOT/'artifacts/vertical-hand-second-row.png'))
  last=cards.last;box=await last.bounding_box()
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}]})
  await page.wait_for_timeout(600)
  await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
  await page.locator('#card-zoom[open]').wait_for()
  assert await page.locator('#card-zoom-title').text_content()==await last.get_attribute('data-card-name')
  # Energy art uses its type as alt text, rather than the full printed card name.
  # Compare the actual visible source image as well as the full zoom title.
  source_art=await last.locator('img:not([hidden])').evaluate_all("images=>images.map(i=>({src:i.getAttribute('src'),alt:i.getAttribute('alt')}))")
  zoom_art=await page.locator('#card-zoom-art img:not([hidden])').evaluate_all("images=>images.map(i=>({src:i.getAttribute('src'),alt:i.getAttribute('alt')}))")
  assert source_art and zoom_art==source_art,(source_art,zoom_art)
  await page.locator('#card-zoom-close').tap();await page.wait_for_timeout(750)
  assert await page.evaluate('PokecaMobile.port.getSnapshot()')==before
  await last.tap()
  assert await last.evaluate('e=>e.classList.contains("selected")')
  await page.locator('#self-active .card').tap()
  assert await page.evaluate('PokecaMobile.port.getSnapshot().players[0].active.energyCards.length')==1
  saved_strip=await hand.evaluate('e=>e.scrollLeft')
  await page.locator('#hand-expand').tap()
  assert await hand.evaluate('e=>getComputedStyle(e).overflowY')=='auto'
  assert await hand.evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length')==5
  assert await hand.evaluate('e=>e.scrollHeight<=e.clientHeight+2 && e.scrollWidth<=e.clientWidth+1')
  assert await cards.count()==9
  await page.locator('#hand-expand').tap()
  assert await hand.evaluate('e=>e.scrollLeft')==saved_strip
  await page.evaluate('''()=>{window.replayEvidence=[];new MutationObserver(()=>{const n=document.getElementById("opponent-action-replay");if(!n||n.hidden){if(window.replayEvidence.length&&!window.replayEndAt)window.replayEndAt=performance.now();return;}const a=n.querySelector(".opponent-replay-art img"),copy=n.querySelector(".opponent-replay-copy"),phase=n.dataset.phase;if(!copy||!a)return;const s=getComputedStyle(n),record={phase,name:copy.querySelector("strong")?.textContent,action:!!copy.querySelector(".opponent-replay-action"),result:!!copy.querySelector(".opponent-replay-result"),background:s.backgroundColor,card:a.alt,cardFit:getComputedStyle(a).objectFit,pointer:s.pointerEvents};if(JSON.stringify(record)!==JSON.stringify(window.replayEvidence.at(-1)&&Object.fromEntries(Object.entries(window.replayEvidence.at(-1)).filter(([k])=>k!=='at'))))window.replayEvidence.push({...record,at:performance.now()});}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["data-phase","hidden"]});}''')
  await page.evaluate('PokecaMobile.setAnimationsEnabled(true)')
  # The reference fixture may disable automatic AI. Enable it through the ordinary UI.
  await page.locator('#menu-open').tap()
  auto_off=page.get_by_role('button',name='AI自動応答：オフ（タップでオン）',exact=True)
  if await auto_off.is_visible():
   await auto_off.tap()
  else:
   await page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True).wait_for()
   await page.locator('#sheet-close').tap()
  await page.locator('#end-turn').tap()
  await page.locator('#confirm-dialog[open]').wait_for()
  await page.locator('#confirm-ok').tap()
  await page.wait_for_function('window.replayEvidence.some(x=>x.phase==="name")',timeout=60000)
  await page.locator('#opponent-action-replay').wait_for(state='visible')
  reveal=await page.locator('#opponent-action-replay .opponent-replay-copy strong').evaluate('''e=>{const s=getComputedStyle(e),rule=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).find(r=>r.type===CSSRule.KEYFRAMES_RULE&&r.name==="replay-line-in");return {name:s.animationName,duration:s.animationDuration,start:rule?.cssRules[0]?.style.clipPath,end:rule?.cssRules[1]?.style.clipPath}}''')
  assert reveal['name']=='replay-line-in' and reveal['duration']=='0.36s' and '100%' in reveal['start'] and reveal['end'] in ('inset(0px)','inset(0px 0px 0px 0px)'),reveal
  await page.screenshot(path=str(ROOT/'artifacts/vertical-hand-replay.png'))
  await page.wait_for_function('window.replayEvidence.some(x=>x.phase==="result")',timeout=60000)
  await page.wait_for_function('window.replayEndAt>0',timeout=60000)
  evidence=await page.evaluate('window.replayEvidence')
  name_at=next(e['at'] for e in evidence if e['phase']=='name')
  action_at=next(e['at'] for e in evidence if e['phase']=='action')
  result_at=next(e['at'] for e in evidence if e['phase']=='result')
  end_at=await page.evaluate('window.replayEndAt')
  assert action_at-name_at>=750 and result_at-action_at>=650 and end_at-result_at>=1450,(name_at,action_at,result_at,end_at)
  assert end_at-name_at>=2850,(name_at,end_at)
  assert any(e['phase']=='name' and not e['action'] for e in evidence),evidence
  assert any(e['phase']=='action' and e['action'] for e in evidence),evidence
  assert any(e['phase']=='result' and e['result'] for e in evidence),evidence
  assert all(e['background']=='rgba(255, 255, 255, 0.9)' and e['cardFit']=='contain' and e['pointer']=='none' for e in evidence),evidence
  # Wait for the original fast turn, then exercise speed choices through the real menu.
  await page.wait_for_function('!PokecaMobile.isOpponentBusy() && PokecaMobile.port.getSnapshot().turnPlayer==="you"',timeout=90000)
  async def choose_speed(current,desired):
   await page.locator('#menu-open').tap()
   await page.get_by_role('button',name='相手の行動速度：'+current,exact=True).tap()
   selected=page.locator('#opponent-speed-choices button[aria-pressed="true"]')
   assert await selected.count()==1 and (await selected.text_content()).startswith(current+'（')
   assert await page.locator('#opponent-speed-choices button').count()==3
   await page.locator('#opponent-speed-choices button[data-replay-speed="'+desired+'"]').tap()
   assert not await page.locator('#sheet').evaluate('e=>e.open')
   assert await page.locator('#opponent-speed-quick').input_value()==desired
  async def observe_end_only(switch_during=None):
   await page.evaluate(FIXTURE,{'opponentEndOnly':True})
   await page.evaluate('''()=>{window.speedStages=[];window.speedEndAt=0;window.speedObserver?.disconnect();let last=null;window.speedObserver=new MutationObserver(()=>{const n=document.getElementById("opponent-action-replay");if(!n||n.hidden){if(last&&window.speedStages.length&&!window.speedEndAt)window.speedEndAt=performance.now();last=null;return;}const phase=n.dataset.phase;if(phase===last)return;last=phase;window.speedStages.push({phase,at:performance.now(),speed:n.dataset.speed,title:n.querySelector("strong")?.textContent,action:n.querySelector(".opponent-replay-action")?.textContent||null,result:n.querySelector(".opponent-replay-result")?.textContent||null,fade:getComputedStyle(n).animationDelay});});window.speedObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["data-phase","hidden"]});}''')
   await page.locator('#menu-open').tap()
   await page.get_by_role('button',name='相手AIの番を実行（練習版）',exact=True).tap()
   if switch_during:
    await page.wait_for_function('document.getElementById("opponent-action-replay")?.dataset.phase==="name"')
    quick=page.locator('#opponent-speed-quick')
    # A real touch event must reach the control during replay; board lock stays active elsewhere.
    await quick.evaluate("e=>{window.speedPointerReached=false;e.addEventListener('pointerdown',()=>window.speedPointerReached=true,{once:true});}")
    await quick.tap()
    assert await page.evaluate('window.speedPointerReached')
    await quick.select_option(switch_during)
    assert await quick.input_value()==switch_during
   await page.wait_for_function('!PokecaMobile.isOpponentBusy() && PokecaMobile.port.getSnapshot().turnPlayer==="you"',timeout=60000)
   # Normal AI completion must not cover the hand with performance diagnostics.
   report=await page.locator('#ai-performance').get_attribute('data-report')
   assert report and 'AI直近：' in report and '最長' in report,report
   toast=page.locator('#toast')
   assert not await toast.evaluate('e=>e.classList.contains("visible")&&/最長|候補最大|探索\\d+ms/.test(e.textContent)'),await toast.text_content()
   return await page.evaluate('({stages:window.speedStages,end:window.speedEndAt,snapshot:PokecaMobile.port.getSnapshot()})')
  await choose_speed('速い','slow')
  await page.reload(wait_until='domcontentloaded')
  await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"')
  await page.locator('#menu-open').tap()
  await page.get_by_role('button',name='相手の行動速度：遅い',exact=True).wait_for()
  await page.locator('#sheet-close').tap()
  await page.evaluate('PokecaMobile.setAnimationsEnabled(true)')
  assert await page.locator('#opponent-speed-quick').input_value()=='slow'
  slow=await observe_end_only('fastest')
  stages=slow['stages']
  assert [s['phase'] for s in stages]==['name','action','result'],stages
  assert all(s['speed']=='slow' and s['title']=='相手の番が終了' and s['action'] is None for s in stages),stages
  assert '自分の番へ' in stages[2]['result'] and stages[2]['fade']=='2.3s',stages
  assert stages[1]['at']-stages[0]['at']>=1150 and stages[2]['at']-stages[1]['at']>=1150 and slow['end']-stages[2]['at']>=2550,slow
  assert slow['end']-stages[0]['at']>=4850,slow
  assert await page.locator('#opponent-speed-quick').input_value()=='fastest'
  fastest=await observe_end_only()
  assert fastest['stages']==[] and fastest['end']==0,fastest
  assert fastest['snapshot']['players']==slow['snapshot']['players'], 'Replay speed changed board state'
  assert fastest['snapshot']['turnPlayer']==slow['snapshot']['turnPlayer']=='you'
  assert [(e['player'],e['type']) for e in fastest['snapshot']['history']]==[(e['player'],e['type']) for e in slow['snapshot']['history']]
  await choose_speed('最速','fast')
  # Exercise real public and private effect receipts in ordinary history (not mock card data).
  initial=await page.evaluate(FIXTURE,{'firstDeck':1,'active':['ドラメシヤ','ロケット団のニューラ'],'hand':{'1':['ハイパーボール','シアノ','トウコ']},'opponentTurn':True})
  public_result=await page.evaluate('''()=>{const p=PokecaMobile.port,s=p.getSnapshot(),ai=s.players[1],item=ai.hand.find(c=>c.name==='ハイパーボール'),option=p.getHandOptions('ai',item.id).find(o=>o.ok);const action={...option.action,selections:{}};for(const r0 of option.requests){const r=Pokeca.resolveReferenceRequest(r0,option.requests,action.selections);action.selections[r.key]=r.candidates.slice(0,r.key==='discard'?2:1).map(c=>c.instanceId||c.id);}const selected=action.selections.cards[0],card=ai.deck.find(c=>c.id===selected);return {result:PokecaMobile.replayTestAction(action),name:card.name,discardNames:action.selections.discard.map(id=>ai.hand.find(c=>c.id===id).name)};}''')
  assert public_result['result']['ok'],public_result
  await page.locator('#opponent-action-replay[data-phase="result"]').wait_for()
  discard_group=page.locator('[data-result-label="トラッシュしたカード"]')
  add_group=page.locator('[data-result-label="手札に加えたカード"]')
  assert await discard_group.locator('.opponent-replay-card-item').count()==2
  assert await add_group.locator('.opponent-replay-card-item').count()==1
  assert sorted(await discard_group.locator('.opponent-replay-card-name').all_text_contents())==sorted(public_result['discardNames'])
  assert await add_group.locator('.opponent-replay-card-name').text_content()==public_result['name']
  await page.wait_for_function('!PokecaMobile.isOpponentBusy()')
  await page.locator('#history-open').tap()
  log=await page.locator('#sheet-content').inner_text()
  assert '公開：'+public_result['name'] in log,log
  assert '手札に加えた：'+public_result['name'] in log,log
  await page.locator('#sheet-close').tap()
  # Falcon's unrestricted search may reveal the count but never the selected identities.
  initial=await page.evaluate(FIXTURE,{'firstDeck':1,'active':['ドラメシヤ','ファイアローex'],'energy':{'1':{'active':['基本悪エネルギー','基本超エネルギー']}},'opponentTurn':True})
  private_result=await page.evaluate('''()=>{const p=PokecaMobile.port,before=p.getSnapshot(),ai=before.players[1],option=p.getPokemonActions('ai',ai.active.id).find(o=>o.kind==='attack'&&o.enabled&&o.label.includes('かぎづめハント'));if(!option)return {error:'attack unavailable',options:p.getPokemonActions('ai',ai.active.id)};const result=p.dispatch('ai',option.action);if(!result.ok)return {result:{ok:false}};const after=p.getSnapshot(),receipts=after.history.slice(before.history.length).filter(e=>e.player==='ai'&&e.details?.command==='ADD_TO_HAND'&&e.details.fromZone==='deck'&&!e.details.reference&&e.details.privateTo==='ai'),ids=receipts.flatMap(e=>e.details.cardIds||[]),names=ids.map(id=>ai.deck.find(c=>c.id===id)?.name);return {result:{ok:result.ok},names,ids,allInHand:ids.every(id=>after.players[1].hand.some(c=>c.id===id))};}''')
  assert private_result.get('result',{}).get('ok') and len(set(private_result.get('ids',[])))==2 and len(private_result.get('names',[]))==2 and all(private_result['names']) and private_result.get('allInHand'),private_result
  await page.locator('#history-open').tap()
  log=await page.locator('#sheet-content').inner_text()
  assert '相手が山札から2枚手札に加えた' in log,log
  assert all(name not in log for name in private_result['names']),(private_result['names'],log)
  await page.locator('#sheet-close').tap()
  # Concession must cancel an active slow replay without moving a single card.
  await page.locator('#opponent-speed-quick').select_option('slow')
  await page.evaluate(FIXTURE,{'opponentEndOnly':True})
  assert (await page.evaluate("PokecaMobile.replayTestAction({type:'end_turn'})"))['ok']
  await page.locator('#opponent-action-replay[data-phase="name"]').wait_for()
  await page.locator('#concede-match').tap()
  await page.locator('#confirm-dialog[open]').wait_for()
  await page.locator('#confirm-cancel').tap()
  assert await page.evaluate('PokecaMobile.port.getSnapshot().status')=='active'
  await page.evaluate(FIXTURE,{'opponentEndOnly':True})
  assert (await page.evaluate("PokecaMobile.replayTestAction({type:'end_turn'})"))['ok']
  await page.locator('#opponent-action-replay[data-phase="name"]').wait_for()
  before_concede=await page.evaluate('PokecaMobile.port.getSnapshot()')
  await page.locator('#concede-match').tap()
  await page.locator('#confirm-ok').tap()
  await page.locator('#battle-result').wait_for(state='visible')
  assert await page.locator('#battle-result-title').inner_text()=='相手の勝ち'
  after_concede=await page.evaluate('PokecaMobile.port.getSnapshot()')
  assert after_concede['status']=='finished' and after_concede['winner']=='ai'
  assert before_concede['players']==after_concede['players']
  assert after_concede['history'][-1]['type']=='concede'
  assert await page.locator('#opponent-action-replay').is_hidden()
  assert (await page.evaluate('PokecaMobile.port.restoreSession(PokecaMobile.port.getResumeSnapshot())'))['ok']
  assert not errors,errors
  (ROOT/'artifacts/vertical-hand-replay.json').write_text(json.dumps({'fiveColumns':True,'horizontalStrip':True,'touchScrollNoMutation':True,'longPressNoMutation':True,'tapAttach':True,'replay':evidence,'speedChoices':True,'slowReplay':stages,'fastestNoReplay':True,'sameBoardAcrossSpeeds':True,'speedPersisted':True,'quickSpeedHeader':True,'liveSpeedSelection':True,'noRepeatedEndTurn':True,'handScrollHint':True,'expandedOverviewFiveColumns':True,'publicMovementGroups':True,'concedeCancelsReplay':True,'concedePreservesCards':True,'publicSearchIdentity':True,'privateSearchNoIdentity':True,'physicalAndroidVerified':False},ensure_ascii=False))
  await context.close();await browser.close()
if __name__=='__main__':asyncio.run(main())
