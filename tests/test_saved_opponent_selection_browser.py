"""Android-sized DOM regression: explicit opponent selection, no silent fixed AI deck."""
import asyncio, json, os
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
  assert await start.evaluate('el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight && r.top>=0 && r.height>=44;}')
  # All five choices must stay reachable without moving the match action off screen.
  choices=page.locator('#ai-mode-choices')
  assert await choices.locator('.ai-mode-choice').count()==5
  await choices.locator('.ai-mode-choice').last.scroll_into_view_if_needed()
  assert await choices.locator('.ai-mode-choice').last.evaluate('el=>{const r=el.getBoundingClientRect(),p=el.closest("fieldset").getBoundingClientRect();return r.bottom<=p.bottom+1&&r.top>=p.top-1;}')
  assert await start.evaluate('el=>{const r=el.getBoundingClientRect();return r.bottom<=innerHeight && r.top>=0 && r.height>=44;}')
  await choices.evaluate('el=>el.scrollTop=0')
  await page.set_viewport_size(original_viewport)
  (ROOT/'artifacts').mkdir(exist_ok=True)
  await page.screenshot(path=str(ROOT/'artifacts/saved-opponent-selection-ui.png'))
  order=page.locator('#opening-order-choices')
  assert await order.locator('input').count()==3
  assert await order.locator('input[value="random"]').is_checked()
  # Random and explicit second are real preparation flows; cancel before committing.
  for value in ('random','ai'):
   await order.locator(f'label:has(input[value="{value}"])').tap()
   assert await order.locator(f'input[value="{value}"]').is_checked()
   await start.tap()
   if value=='random':
    await page.locator('#opening-coin-panel').wait_for()
    await page.locator('#opening-coin[data-face]').wait_for()
    face=await page.locator('#opening-coin').get_attribute('data-face')
    assert face in ('heads','tails')
    expected='you' if face=='heads' else 'ai'
   else:
    expected='ai'
   await page.locator('#opening-choices').wait_for(timeout=30000)
   assert await page.locator('#opening-coin-summary').get_attribute('data-first-player')==expected
   if value=='ai':assert '指定' in await page.locator('#opening-coin-summary').inner_text()
   await page.locator('#sheet-close').tap()
   await page.evaluate("location.hash=''")
   await page.locator('#deck-home').wait_for(state='visible')
   await page.get_by_role('button',name='対戦する',exact=True).first.tap()
   await modal.wait_for(state='visible')
   await choose(fixture['ai']['id'])
  await order.locator('label:has(input[value="you"])').tap()
  assert await order.locator('input[value="you"]').is_checked()
  await start.tap()
  await page.locator('#opening-choices').wait_for(timeout=30000)
  assert await page.locator('#opening-coin-summary').get_attribute('data-first-player')=='you'
  assert '指定' in await page.locator('#opening-coin-summary').inner_text()
  compact=page.locator('#opening-compact')
  assert await compact.is_visible()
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
  assert game['turnPlayer']=='you', 'Explicit first must be reflected in the actual match'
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
  report={'savedDeckOptions':3,'explicitChoiceRequired':True,
          'unplayableOpponentRejected':True,'mirrorMatchSelectable':True,
          'humanDeck':fixture['you']['id'],'opponentDeck':fixture['ai']['id'],
          'bothDecks60VerifiedOfficialPrints':True,'opponentNotFixedDeck':True,
          'openedRealMatch':True,'openingOrderChoices':3,'randomFaceMatchesPreview':True,'explicitSecondPreview':True,'explicitFirstRealMatch':True,'savedSessionExactAfterReload':True,
          'savedDecksUnchanged':True,'javascriptErrors':errors,
          'physicalAndroidVerified':False}
  (ROOT/'artifacts').mkdir(exist_ok=True)
  (ROOT/'artifacts/saved-opponent-selection-browser.json').write_text(
   json.dumps(report,ensure_ascii=False,indent=2)+'\n')
  print(json.dumps(report,ensure_ascii=False),flush=True)
  await context.close()
  await browser.close()

if __name__=='__main__':asyncio.run(main())
