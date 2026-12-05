"""New effect families via public DOM, persistent game state and offline restart."""
import asyncio,hashlib,json,os,subprocess,traceback
from pathlib import Path
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError
from test_fixed_deck_browser_images import session_ca_args
from browser_opening import finish_opening
ROOT=Path(__file__).resolve().parents[1]
PREFIX=ROOT/os.environ.get('POKECA_INTAKE_PREFIX','reports/official-effect-continuation')
async def select_effect_targets(page, option):
 action=option['action']
 selections=action.get('selections',{})
 for request in option.get('requests',[]):
  key=request['key']
  kind=request['kind']
  # The live engine resolves each dependency against earlier picks. A zero
  # target step is skipped by the UI and must also be skipped by the test.
  resolved=dict(request)
  for dependency in request.get('dependencies',[]):
   prior=selections.get(dependency['key'],[])
   if dependency['kind']=='countWhenSelected':
    resolved['min']=resolved['max']=dependency['count'] if dependency['value'] in prior else 0
   elif dependency['kind']=='requiresSelection' and dependency['value'] not in prior:
    resolved['min']=resolved['max']=0
    resolved.pop('inspection',None)
   elif dependency['kind']=='countFromSelection':
    resolved['min']=resolved['max']=dependency['count'] if len(prior)>=dependency['threshold'] else 0
  if resolved['min']==resolved['max']==0 and not (resolved.get('inspection') or {}).get('cards'):
   continue
  if kind=='COUNTERS':
   allocation=selections[key]
   for index,candidate in enumerate(request['candidates']):
    ident=candidate.get('id') or candidate.get('instanceId')
    row=page.locator('#reference-counter-choices .counter-target').nth(index)
    for _ in range(allocation.get(ident,0)):
     await row.get_by_role('button',name='＋',exact=True).tap()
   await page.get_by_role('button',name='この配分で決定',exact=True).tap()
   continue
  if kind=='COUNT':
   ids=[str(selections[key])]
  elif kind=='POKEMON':
   ids=action.get('targetIds',[])
  else:
   ids=selections.get(key,[])
  for ident in ids:
   await page.locator(f'#selection-cards [data-selection-id="{ident}"]').tap(timeout=12000)
  await page.locator('#selection-confirm').tap()

def candidate_fixture_fingerprint():
 # Only an explicitly prepared local candidate may reuse a fixture set.
 # Bind the receipt to the exact source, engine, deck data and generated
 # files so stale fixtures cannot silently reduce release coverage.
 assert os.environ.get('POKECA_INTAKE_LOCAL_CANDIDATE')=='1'
 assert os.environ.get('POKECA_TEST_URL')=='http://127.0.0.1:8765/'
 base=os.environ['POKECA_INTAKE_RELEASE_BASE']
 files=[
  ROOT/'ui/engine.bundle.js',ROOT/'data/effect-extensions/compiled.json',
  ROOT/'data/effect-extensions/intake.json',ROOT/'data/fixed-test-decks.json',
  ROOT/'scripts/build-intake-verification-fixtures.cjs',
  ROOT/'scripts/lib/shared-effect-engine-worker.cjs',
  ROOT/'tests/fixtures/control-005-scenarios.js',
  ROOT/'tests/fixtures/control-009-extension-manifest.cjs',
  PREFIX/'browser-fixtures.json',PREFIX/'example-decks.json',
 ]
 return {'base':base,'head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
         'patterns':os.environ.get('POKECA_INTAKE_PATTERNS',''),
         'perPattern':os.environ.get('POKECA_INTAKE_PER_PATTERN',''),
         'files':{str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in files}}

def prepare_candidate_fixtures():
 receipt=PREFIX/'browser-fixture-reuse-receipt.json'
 mode=os.environ.get('POKECA_INTAKE_FIXTURE_MODE','')
 if mode=='reuse':
  assert json.loads(receipt.read_text())==candidate_fixture_fingerprint(),'CANDIDATE_FIXTURE_FINGERPRINT_MISMATCH'
 else:
  assert mode in ('','prepare'),'INVALID_CANDIDATE_FIXTURE_MODE'
  subprocess.check_call(['node','scripts/build-intake-verification-fixtures.cjs'],cwd=ROOT)
  if mode=='prepare':
   data=candidate_fixture_fingerprint()
   temporary=receipt.with_suffix('.tmp')
   temporary.write_text(json.dumps(data,sort_keys=True))
   temporary.replace(receipt)
 return mode

async def main():
 release_base=os.environ.get("POKECA_INTAKE_RELEASE_BASE")
 if os.environ.get('POKECA_INTAKE_LOCAL_CANDIDATE')=='1':
  assert os.environ.get('POKECA_TEST_URL')=='http://127.0.0.1:8765/' and release_base
  release_base=None
 if prepare_candidate_fixtures()=='prepare':return
 fixtures=json.loads((PREFIX/'browser-fixtures.json').read_text());cases=[];errors=[]
 shard_count=int(os.environ.get('POKECA_BROWSER_SHARD_COUNT','1'))
 shard_index=int(os.environ.get('POKECA_BROWSER_SHARD_INDEX','0'))
 assert 1<=shard_count<=16 and 0<=shard_index<shard_count,'INVALID_BROWSER_SHARD'
 total_fixtures=len(fixtures)
 all_official_ids={f['r']['officialCardId'] for f in fixtures}
 fixtures=[case for index,case in enumerate(fixtures) if index%shard_count==shard_index]
 print(json.dumps({'browserShard':shard_index,'shardCount':shard_count,
                   'totalFixtures':total_fixtures,'selectedFixtures':len(fixtures)}),flush=True)
 if release_base:
  delivery=json.loads((ROOT/'test-results/published-pwa-verification.json').read_text())
  assert delivery['success'] and delivery['base']==os.environ['POKECA_TEST_URL']
  commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
  receipt={'commit':commit,'baseCommit':release_base,'release':delivery['release'],
           'publicUrl':delivery['base'],'results':cases,'success':False,'physicalAndroidVerified':False,
           'expectedSlots':[{'print':f['r']['officialCardId'],'effectKind':f['kind'],
                             'effectIndex':f['e'].get('effectIndex',0)} for f in fixtures]}
  replay_ids=os.environ.get('POKECA_INTAKE_REPLAY_IDS')
  if replay_ids:
   receipt['replayIds']=sorted(replay_ids.split(','))
  receipt_path=ROOT/'artifacts/published-intake-battles.json'
  receipt_path.parent.mkdir(exist_ok=True)
  def save_receipt():
   temporary=receipt_path.with_suffix('.tmp')
   temporary.write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
   temporary.replace(receipt_path)
  save_receipt()
  if not fixtures:
   receipt['success']=True
   save_receipt()
   return
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args());device=dict(pw.devices['Pixel 5']);device.pop('default_browser_type',None);c=await b.new_context(**device,service_workers='allow');page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  url=os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'#battle'
  if release_base:
   async with page.expect_response(lambda response: response.request.resource_type=='script'
                                   and '/ui/engine.bundle.js?' in response.url) as bundle:
    await page.goto(url,wait_until='domcontentloaded')
   response=await bundle.value
   asset=hashlib.sha256(await response.body()).hexdigest()
   assert response.ok and any(row['path'].split('?')[0].removeprefix('./')=='ui/engine.bundle.js'
                              and row['match'] and row['remoteSha256']==asset for row in delivery['results'])
  else:
   await page.goto(url,wait_until='domcontentloaded')
  async def ready():
   try:
    await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&window.PokecaImageRegistryStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"',timeout=60000)
   except PlaywrightTimeoutError:
    print("BROWSER_READY_DIAGNOSTIC",json.dumps(await page.evaluate("""()=>({url:location.href,update:window.PokecaUpdateStatus,images:window.PokecaImageRegistryStatus,save:document.getElementById('save-status')?.textContent,saveError:document.getElementById('save-status')?.title,online:navigator.onLine,secure:isSecureContext,worker:navigator.serviceWorker?.controller?.scriptURL})"""),ensure_ascii=False,default=str),flush=True)
    print("BROWSER_PAGE_ERRORS",json.dumps(errors[-15:]),flush=True)
    raise
  async def snap():return await page.evaluate('PokecaMobile.port.getSnapshot()')
  await ready()
  # Retain local per-slot diagnostic evidence; never authorize publication.
  local_partial=os.environ.get('POKECA_INTAKE_LOCAL_CANDIDATE')=='1'
  failed_slots=[]
  if local_partial:
   partial_path=ROOT/'artifacts'/(os.environ.get('POKECA_INTAKE_ARTIFACT','control-013')+'-partial-slots.json')
   partial_path.parent.mkdir(exist_ok=True)
   partial_fingerprint=candidate_fixture_fingerprint()
   partial_fingerprint['browserTestSha256']=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
   expected_slots=[{'print':f['r']['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0)} for f in fixtures]
   def save_partial():
    temporary=partial_path.with_suffix('.tmp')
    temporary.write_text(json.dumps({'fingerprint':partial_fingerprint,'browserShard':shard_index,'expectedSlots':expected_slots,'cases':cases,'failedSlots':failed_slots,'success':False,'diagnosticOnly':True},ensure_ascii=False))
    temporary.replace(partial_path)
   save_partial()
  for f in fixtures:
   r=f['r'];ident=f['sourceId'];m=f['e']['plan']['mechanic'];print('START',r['officialCardId'],m,flush=True)
   error_start=len(errors)
   case_start=len(cases)
   try:
    if f.get('finalSix'):
     from final_six_dom import replay_final_six
     expected_bundle_sha=None
     if release_base:
      matches=[row['remoteSha256'] for row in delivery['results'] if row['path'].split('?')[0].removeprefix('./')=='ui/engine.bundle.js' and row['match']]
      assert len(set(matches))==1
      expected_bundle_sha=matches[0]
     await replay_final_six(b,device,url,f,errors,select_effect_targets,expected_bundle_sha)
     assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    trigger=f.get('trigger')
    kind='attack' if trigger else f['kind']
    option=f.get('option') if m=='PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION' else f['option']
    attack_selector=(f'#attack-actions [data-action-kind="attack"][data-attack-index="{option["action"]["attackIndex"]}"]'
                     if kind=='attack' else None)
    async def load_game(game):
     await page.evaluate('g=>{const r=PokecaMobile.port.loadGame(g);if(!r.ok)throw Error(JSON.stringify(r));}',game)
    await load_game(f['game'])
    await page.locator('#menu-open').tap();toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
    if await toggle.count():await toggle.tap()
    else:await page.locator('#sheet-close').tap()
    if f.get('followupProof'):
     proof=f['followupProof']
     assert proof['id']==str(r['officialCardId'])
     assert len(proof['trace'])==(3 if proof['id']!='50691' else 2)
     for step in proof['trace']:
      await load_game(step['before'])
      if await page.locator('#sheet[open] #sheet-close').is_visible():await page.locator('#sheet-close').tap()
      await page.locator('#menu-open').tap()
      toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
      if await toggle.count():await toggle.tap()
      else:await page.locator('#sheet-close').tap()
      await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
      before=await snap()
      assert before==step['before']
      a=step['action'];opt=step['option'];typ=a['type']
      assert a in await page.evaluate("Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions")
      if typ=='play_supporter':
       await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
       await page.locator('#hand-actions [data-action-type="play_supporter"]').tap()
      else:
       source=a.get('sourceInstanceId',before['players'][0]['active']['id'])
       zone='#self-active' if source==before['players'][0]['active']['id'] else '#self-bench'
       await page.locator(zone+' [data-card-id="'+source+'"]').tap()
       if typ=='use_ability':
        await page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=opt['label']).tap()
       else:
        assert typ=='attack_turn'
        await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
        await page.locator('#attack-actions [data-attack-index="'+str(a['attackIndex'])+'"]').tap()
      await select_effect_targets(page,opt)
      n=len(before['history'])
      await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=n,timeout=12000)
      if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
      await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=n)
      end=await snap();expected=step['after']
      assert end['players']==expected['players'],('FOLLOWUP_PLAYER_STATE_MISMATCH',proof['id'],typ)
      for key in ('stadium','pendingReferenceChoice','turnNumber','turnPlayer','status'):
       assert end.get(key)==expected.get(key),('FOLLOWUP_STATE_MISMATCH',key)
      wanted=[h for h in expected['history'][n:] if h.get('details',{}).get('command') in ('HEAL','PLACE_DAMAGE_COUNTERS')]
      assert wanted and all(h in end['history'][n:] for h in wanted),('FOLLOWUP_EFFECT_EVENT_MISMATCH',proof['id'],typ)
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True);await page.reload();await ready()
      assert await snap()==end,('FOLLOWUP_OFFLINE_RESTORE',proof['id'],typ)
      await c.set_offline(False)
     assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    if f.get('residual'):
     proof=f['residual']
     assert proof['id']==str(r['officialCardId']) and proof['effectId']==f['e']['effectId'] and proof['mechanic']==m
     assert proof['trace'] and proof['proof']['scenarios']
     def zone(state,ident):
      return '#self-active' if state['players'][0]['active']['id']==ident else '#self-bench'
     def target(state,ident):
      return page.locator(zone(state,ident)+' [data-card-id="'+ident+'"]')
     async def pause():
      await page.locator('#menu-open').tap()
      toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
      if await toggle.count():await toggle.tap()
      else:await page.locator('#sheet-close').tap()
      await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
     async def confirm_action(n):
      await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=n,timeout=12000)
      if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
      await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=n)
     for step in proof['trace']:
      await load_game(step['before'])
      if (step['before'].get('pendingReferenceChoice') or {}).get('kind') in ('ROTOM_EXCESS_TOOL','BENCH_ENTRY_SUPPORTER_SEARCH'):
       # This mandatory choice already owns the modal. Do not open the menu
       # or dismiss the choice. No AI turn can run during this own-side choice.
       assert step['actor']=='you' and step['action']['type']=='resolve_reference_choice'
       await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
       await page.locator('#reference-choice').wait_for(state='visible')
      else:
       if await page.locator('#sheet[open] #sheet-close').is_visible():await page.locator('#sheet-close').tap()
       await pause()
      before=await snap();assert before==step['before']
      a=step['action'];actor=step['actor'];typ=a['type'];opt=step['option']
      legal=await page.evaluate("actor=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),actor).actions",actor)
      if not step['ok']:
       assert a not in legal
       if actor=='you' and typ=='attack_turn':
        await target(before,before['players'][0]['active']['id']).tap()
        await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
        assert await page.locator('#attack-actions [data-attack-index="'+str(a['attackIndex'])+'"]').is_disabled()
        await page.locator('#sheet-close').tap()
       elif actor=='you' and typ=='bench_basic':
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        assert not await page.locator('#self-bench .bench-slot.empty.legal-target').count()
        assert not await page.locator('#hand-actions [data-action-type="bench_basic"]:enabled').count()
        if await page.locator('#sheet-close').is_visible():await page.locator('#sheet-close').tap()
       elif actor=='you' and typ=='use_ability':
        await target(before,a['sourceInstanceId']).tap()
        ability=page.locator('#pokemon-actions [data-action-kind="ability"]:enabled').filter(has_text=step['abilityLabel'])
        assert not await ability.count()
        if await page.locator('#sheet-close').is_visible():await page.locator('#sheet-close').tap()
       elif actor=='you' and typ=='play_item':
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        assert not await page.locator('#hand-actions [data-action-type="play_item"]:enabled').count()
        if await page.locator('#sheet-close').is_visible():await page.locator('#sheet-close').tap()
       elif actor=='you' and typ in ('attach_tool','evolve'):
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        assert not await target(before,a['targetInstanceId']).evaluate("el=>el.classList.contains('legal-target')")
        if await page.locator('#sheet-close').is_visible():await page.locator('#sheet-close').tap()
       assert await page.evaluate("v=>{const p=PokecaMobile.port;return !p.canDispatch(v.actor,v.action)&&!p.dispatch(v.actor,v.action).ok;}",{'actor':actor,'action':a})
       assert await snap()==before
       end=before
      else:
       assert a in legal
       n=len(before['history'])
       if actor=='ai':
        assert typ=='attack_turn' and m=='PASSIVE_WEAKNESS_MULTIPLIER'
        await page.locator('#menu-open').tap()
        await page.get_by_role('button',name='相手AIの番を実行（練習版）',exact=True).tap()
        await page.wait_for_function("n=>PokecaMobile.port.getSnapshot().turnPlayer==='you'&&PokecaMobile.port.getSnapshot().history.length>n",arg=n)
       elif typ=='bench_basic':
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        button=page.locator('#hand-actions [data-action-type="bench_basic"]:enabled')
        if await button.is_visible():await button.tap()
        else:await page.locator('#self-bench .bench-slot.empty.legal-target').first.tap()
        await confirm_action(n)
       elif typ in ('attach_tool','evolve'):
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        t=target(before,a['targetInstanceId'])
        assert await t.evaluate("el=>el.classList.contains('legal-target')")
        await t.tap();await confirm_action(n)
       elif typ in ('play_item','play_supporter'):
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        await page.locator('#hand-actions [data-action-type="'+typ+'"]').tap()
        await select_effect_targets(page,opt);await confirm_action(n)
       elif typ=='use_ability':
        await target(before,a['sourceInstanceId']).tap()
        await page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=opt['label']).tap()
        await select_effect_targets(page,opt);await confirm_action(n)
       elif typ=='attack_turn':
        await target(before,before['players'][0]['active']['id']).tap()
        await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
        await page.locator('#attack-actions [data-attack-index="'+str(a['attackIndex'])+'"]').tap()
        await select_effect_targets(page,opt);await confirm_action(n)
       elif typ=='retreat':
        await target(before,before['players'][0]['active']['id']).tap()
        await page.locator('#pokemon-actions').get_by_role('button',name='にげる',exact=True).tap()
        await page.locator('#selection-cards [data-selection-id="'+a['benchInstanceId']+'"]').tap()
        await page.locator('#selection-confirm').tap()
        if opt.get('energyRequest'):
         for energy in a['energyIds']:await page.locator('#selection-cards [data-selection-id="'+energy+'"]').tap()
         await page.locator('#selection-confirm').tap()
        await confirm_action(n)
       elif typ=='play_stadium':
        name=next(card['name'] for card in before['players'][0]['hand'] if card['id']==a['cardId'])
        await page.locator('#stadium').tap()
        await page.get_by_role('button',name=name+'を置く',exact=True).tap()
        await confirm_action(n)
       elif typ=='resolve_reference_choice':
        choice=before['pendingReferenceChoice']
        if choice['kind']=='BENCH_ENTRY_SUPPORTER_SEARCH':
         value=a['entrySelection']
         if value=='decline':
          await page.locator('#reference-choice').get_by_role('button',name='使わない',exact=True).tap()
         else:
          await page.locator('#reference-choice').get_by_role('button',name='使う',exact=True).tap()
          if value is not None:
           await page.locator('#selection-cards [data-selection-id="'+value+'"]').tap()
          await page.locator('#selection-confirm').tap()
        else:
         assert choice['kind']=='ROTOM_EXCESS_TOOL'
         await page.locator('#reference-choice button').nth(choice['options'].index(a['toolId'])).tap()
        await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
       else:raise AssertionError(('UNSUPPORTED_RESIDUAL_DOM_ACTION',typ))
       end=await snap();expected=step['after']
       if m=='MEOWTH_ENTRY' and typ=='bench_basic':
        assert end['pendingReferenceChoice']['kind']=='BENCH_ENTRY_SUPPORTER_SEARCH'
        await page.locator('#reference-choice').get_by_role('button',name='使う',exact=True).wait_for(state='visible')
        assert await page.locator('#reference-choice').get_by_role('button',name='使わない',exact=True).is_visible()
       if actor=='ai':
        assert end['players'][0]['active']['id']==expected['players'][0]['active']['id']
        assert end['players'][0]['active']['damage']==expected['players'][0]['active']['damage']
        assert any(h['type']=='attack' and h['player']=='ai' for h in end['history'][n:])
       else:
        # The Mighty Change shuffles the deck; compare every physical card
        # and all remaining player state, without requiring identical random order.
        actual_players=json.loads(json.dumps(end['players']))
        expected_players=json.loads(json.dumps(expected['players']))
        if (typ=='use_ability' and m in ('ABILITY_MIGHTY_CHANGE','PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION')) or (m=='MEOWTH_ENTRY' and typ=='resolve_reference_choice'):
         for pair in (actual_players,expected_players):
          pair[0]['deck'].sort(key=lambda c:c['id'])
        assert actual_players==expected_players,('RESIDUAL_PLAYER_STATE_MISMATCH',r['officialCardId'],typ)
        for key in ('stadium','pendingReferenceChoice','turnNumber','turnPlayer','status'):
         assert end.get(key)==expected.get(key),('RESIDUAL_STATE_MISMATCH',key)
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True);await page.reload();await ready()
      assert await snap()==end,('RESIDUAL_OFFLINE_RESTORE',r['officialCardId'],typ)
      await c.set_offline(False)
     assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    if f.get('pairedProof'):
     proof=f['pairedProof'];before=await snap()
     await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
     assert option['action'] in await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     async def paired_abilities():
      return await page.evaluate('abilityId=>PokecaMobile.port.getSnapshot().players.map(side=>PokecaMobile.port.getCardInfo(side.id,side.active.id).entries.find(e=>e.id===abilityId).active)',proof['abilityId'])
     if proof['type']=='suppression':assert await paired_abilities()==[True,True]
     await page.locator('#stadium').tap()
     put=page.locator(f'#stadium-actions [data-stadium-card-id="{ident}"]')
     assert await put.text_content()==r['name']+'（左）を置く'
     await put.tap()
     await select_effect_targets(page,option)
     await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().referenceStadiumPair?.id===id',arg=proof['mateId'])
     placed=await snap()
     assert placed['stadium']['id']==ident and placed['referenceStadiumPair']['id']==proof['mateId']
     assert await page.locator('#stadium-name').text_content()==r['name']+'（左右）'
     assert len(placed['players'][0]['hand'])==len(before['players'][0]['hand'])-2
     if proof['type']=='heal':
      trigger=await page.evaluate('id=>PokecaMobile.port.getHandOptions("you",id).find(option=>option.ok&&option.action.type==="play_item")',proof['healerId'])
      assert trigger and trigger['action']['selections']['cards']==[proof['targetId']]
      await page.locator(f'#self-hand [data-card-id="{proof["healerId"]}"]').tap()
      await page.locator('#hand-actions [data-action-type="play_item"]').tap()
      await select_effect_targets(page,trigger)
      await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].discard.some(card=>card.id===id)',arg=proof['healerId'])
      assert (await snap())['players'][0]['active']['damage']==max(0,before['players'][0]['active']['damage']-2*proof['amount'])
     elif proof['type']=='prize':
      own=before['players'][0]['active']['id']
      await page.locator(f'#self-active [data-card-id="{own}"]').tap()
      await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
      await page.locator('#attack-actions [data-attack-index="0"]').tap()
      await page.locator('#confirm-ok').tap()
      await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().history.some(e=>e.type==="knockout"&&e.details.cardId===id)',arg=proof['targetId'])
      resolved=await snap()
      assert resolved['players'][0]['prizes']==placed['players'][0]['prizes']
      assert any(e['type']=='knockout' and e['details']['cardId']==proof['targetId'] and e['details']['prizeCount']==0 for e in resolved['history'])
     else:
      assert await paired_abilities()==[False,False]
     end=await snap()
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==end
     await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_HAND_ENERGY_REACTION' and f['e']['plan'].get('heal'):
     start=await snap()
     own=start['players'][0];holder=own['active']
     assert holder['id']==ident
     action=option['action'];energy=own['hand'][action['cardIndex']]
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert action in legal
     await page.locator(f'#self-hand [data-card-id="{energy["id"]}"]').tap()
     await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
     if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
     await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=len(start['history']))
     end=await snap()
     assert any(card['id']==energy['id'] for card in end['players'][0]['active']['energyCards'])
     assert end['players'][0]['active']['damage']==max(0,holder['damage']-f['e']['plan']['amount'])
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready();assert await snap()==end;await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_CHECKUP_POISON_BOOST':
     # Verify both active and benched positions using the actual end-turn UI.
     # Neither a synthetic use_ability nor a reference summary counts.
     for active in (True,False):
      start=json.loads(json.dumps(f['game']))
      owner,enemy=start['players']
      assert owner['active']['id']==ident and owner['bench']
      if not active:owner['active'],owner['bench'][0]=owner['bench'][0],owner['active']
      holder=owner['active'] if active else owner['bench'][0]
      assert holder['id']==ident
      assert enemy['active']['statusCondition']=='POISONED'
      await load_game(start)
      # Each test load starts a new session. Keep AI paused for that specific
      # session so its first action cannot race the offline-restore assertion.
      await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
      before=await snap()
      assert await page.evaluate("(a)=>Pokeca.getReferenceEffectRecord(a.card)?.officialCardId===a.print",{'card':holder,'print':r['officialCardId']})
      action=option['action']
      assert action['type']=='end_turn'
      assert action in await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
      await page.locator('#end-turn').tap()
      await page.locator('#confirm-ok').tap()
      await page.wait_for_function("n=>PokecaMobile.port.getSnapshot().turnNumber>n",arg=before['turnNumber'])
      after=await snap()
      target=before['players'][1]['active']
      resolved=after['players'][1]['active']
      count=1+(f['e']['plan']['amount'] if active else 0)
      assert resolved['id']==target['id'] and resolved['damage']-target['damage']==10*count
      poison=[ev['details'] for ev in after['history'][len(before['history']):] if ev.get('details',{}).get('mechanic')=='POKEMON_CHECKUP_POISON' and ev['details'].get('targetInstanceId')==target['id']]
      assert len(poison)==1 and poison[0]['counterCount']==count
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True);await page.reload();await ready()
      assert await snap()==after
      await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:
      assert not errors,errors
      save_receipt()
     if local_partial:save_partial()
     continue
    if f.get('enemyTrigger'):
     before=await snap()
     action=option['action'];proof=f['enemyTrigger']
     assert before['turnPlayer']=='ai' and any(card['id']==ident for card in [before['players'][0]['active'],*before['players'][0]['bench']])
     assert action in await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"ai").actions')
     await page.locator('#menu-open').tap()
     await page.get_by_role('button',name='相手AIの番を実行（練習版）',exact=True).tap()
     if action['type']=='attack_turn':
      await page.wait_for_function('target=>PokecaMobile.port.getSnapshot().history.some(row=>row.type==="knockout"&&row.details.cardId===target)',arg=proof['targetId'])
     else:
      await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().turnNumber>n||PokecaMobile.port.getSnapshot().status==="finished"',arg=before['turnNumber'])
     end=await snap()
     rows=end['history'][len(before['history']):]
     assert proof['event'] in rows
     if action['type']=='attach_energy':
      assert any(row['details'].get('command')=='ATTACH_ENERGY' and row['player']=='ai' and row['details'].get('cardId')==proof['cardId'] and row['details'].get('targetInstanceId')==proof['targetId'] for row in rows)
     elif action['type']=='attack_turn':
      assert any(row['type']=='knockout' and row['details'].get('cardId')==proof['targetId'] and row['details'].get('prizeCount')==proof['prizeCount'] for row in rows)
      assert end['players'][1]['prizes']==before['players'][1]['prizes']-proof['prizeCount']
     else:
      assert any(row['details'].get('command')=='SWITCH' and row['player']=='ai' for row in rows)
      assert any(card['id']==proof['cardId'] for card in end['players'][1]['discard'])
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready();assert await snap()==end;await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_RULE_ABILITY_SUPPRESSION':
     start=await snap()
     action=option['action']
     assert start['players'][0]['active']['id']==ident and action['type']=='retreat'
     async def target_effects():
      return await page.evaluate('(targets)=>targets.map(t=>PokecaMobile.port.getCardInfo(t.player,t.cardId).entries.find(e=>e.id===t.abilityId).active)',f['abilityTargets'])
     assert await target_effects()==[False,False]
     assert action in await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
     await page.locator('#pokemon-actions').get_by_role('button',name='にげる',exact=True).tap()
     await page.locator(f'#selection-cards [data-selection-id="{action["benchInstanceId"]}"]').tap()
     await page.locator('#selection-confirm').tap()
     if option.get('energyRequest'):
      for energy in action['energyIds']:
       await page.locator(f'#selection-cards [data-selection-id="{energy}"]').tap()
      await page.locator('#selection-confirm').tap()
     await page.locator('#confirm-ok').tap()
     await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].active.id===id',arg=action['benchInstanceId'])
     end=await snap()
     assert await target_effects()==[True,True]
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==end and await target_effects()==[True,True]
     await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_ALTERNATE_EVOLUTION':
     # Verify the genuine alternative evolution via the existing hand UI.
     start=await snap();action=option['action']
     assert start['players'][0]['active']['id']==ident
     assert action['targetInstanceId']==ident and action['type']=='evolve'
     assert await page.evaluate("(a)=>Pokeca.getReferenceEffectRecord(PokecaMobile.port.getSnapshot().players[0].active)?.officialCardId===a",r['officialCardId'])
     for mode in ('first','entry','wrong'):
      negative=json.loads(json.dumps(start));bad=dict(action)
      if mode=='first':negative['turnNumber']=1
      elif mode=='entry':negative['players'][0]['active']['enteredTurn']=negative['turnNumber']
      else:bad['cardId']=f['deniedEvolutionId']
      await load_game(negative)
      assert await page.evaluate("""a=>{
       const p=PokecaMobile.port,g=p.getSnapshot();
       const match=x=>x.type==='evolve'&&x.cardId===a.cardId&&x.targetInstanceId===a.targetInstanceId;
       return !Pokeca.getLegalActions(g,'you').actions.some(match)&&!p.dispatch('you',a).ok&&JSON.stringify(p.getSnapshot())===JSON.stringify(g);
      }""",bad),mode
     await load_game(start)
     assert await page.evaluate("""a=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions.some(x=>x.type==='evolve'&&x.cardId===a.cardId&&x.targetInstanceId===a.targetInstanceId)""",action)
     await page.locator(f'#self-hand [data-card-id="{action["cardId"]}"]').tap()
     target=page.locator(f'#self-active [data-card-id="{ident}"]')
     await target.evaluate("el=>{if(!el.classList.contains('legal-target'))throw Error('ALTERNATE_EVOLUTION_TARGET_NOT_HIGHLIGHTED')}")
     await target.tap()
     await page.wait_for_function("a=>PokecaMobile.port.getSnapshot().players[0].active.evolutionCards?.some(c=>c.id===a)",arg=action['cardId'])
     after=await snap()
     assert after['players'][0]['active']['id']==ident
     assert after['players'][0]['active']['evolvedTurn']==start['turnNumber']
     assert not any(c['id']==action['cardId'] for c in after['players'][0]['hand'])
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==after
     await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:
      assert not errors,errors
      save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_EARLY_EVOLUTION':
     # Exercise the actual hand-to-field evolution action, not a manual
     # activation of the continuous ability. Verify the printed condition.
     start=await snap();action=option['action']
     assert start['turnNumber']==1 and start['players'][0]['active']['id']==ident
     assert action['targetInstanceId']==ident and action['type']=='evolve'
     assert await page.evaluate("(a)=>Pokeca.getReferenceEffectRecord(PokecaMobile.port.getSnapshot().players[0].active)?.officialCardId===a",r['officialCardId'])
     negative=json.loads(json.dumps(start));owner=negative['players'][0]
     assert owner['bench']
     partner=f['e']['plan'].get('requiredPartner')
     if f['e']['plan'].get('opponentActiveEx'):
      opposing=negative['players'][1]
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.name.endsWith('ex')",opposing['active'])
      index=await page.evaluate("()=>PokecaMobile.port.getSnapshot().players[1].bench.findIndex(c=>!Pokeca.getReferenceEffectRecord(c)?.name.endsWith('ex'))")
      assert index>=0
      opposing['active'],opposing['bench'][index]=opposing['bench'][index],opposing['active']
     elif partner:
      own_index=await page.evaluate("""name=>PokecaMobile.port.getSnapshot().players[0].bench.findIndex(
       card=>Pokeca.getReferenceEffectRecord(card)?.name===name)""",partner)
      opposing_index=await page.evaluate("""name=>PokecaMobile.port.getSnapshot().players[1].bench.findIndex(
       card=>Pokeca.getReferenceEffectRecord(card)?.name!==name)""",partner)
      assert own_index>=0 and opposing_index>=0
      opposing=negative['players'][1]
      owner['bench'][own_index],opposing['bench'][opposing_index]=opposing['bench'][opposing_index],owner['bench'][own_index]
     else:
      owner['active'],owner['bench'][0]=owner['bench'][0],owner['active']
     await load_game(negative)
     assert await page.evaluate("""a=>{
       const p=PokecaMobile.port,g=p.getSnapshot();
       const match=x=>x.type==='evolve'&&x.cardId===a.cardId&&x.targetInstanceId===a.targetInstanceId;
       return !Pokeca.getLegalActions(g,'you').actions.some(match)&&!p.dispatch('you',a).ok&&JSON.stringify(p.getSnapshot())===JSON.stringify(g);
     }""",action)
     await load_game(start)
     assert await page.evaluate("""a=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions.some(x=>x.type==='evolve'&&x.cardId===a.cardId&&x.targetInstanceId===a.targetInstanceId)""",action)
     await page.locator(f'#self-hand [data-card-id="{action["cardId"]}"]').tap()
     target=page.locator(f'#self-active [data-card-id="{ident}"]')
     await target.evaluate("el=>{if(!el.classList.contains('legal-target'))throw Error('EARLY_EVOLUTION_TARGET_NOT_HIGHLIGHTED')}")
     await target.tap()
     await page.wait_for_function("a=>PokecaMobile.port.getSnapshot().players[0].active.evolutionCards?.some(c=>c.id===a)",arg=action['cardId'])
     after=await snap()
     assert after['players'][0]['active']['id']==ident
     assert after['players'][0]['active']['evolvedTurn']==start['turnNumber']
     assert not any(c['id']==action['cardId'] for c in after['players'][0]['hand'])
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==after
     await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:
      assert not errors,errors
      save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_SELF_KNOCKOUT_ABILITY_SUPPRESSION':
     # The exact passive print must disable the affected ability in the
     # real UI and legal-action API, including after offline restoration.
     blocked=await snap()
     info=await page.evaluate("""a=>{
       const [own,other]=a.game.players;
       const source=[own.active,...own.bench].find(c=>c?.id===a.sourceId);
       const holder=other.bench.find(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId===a.printId);
       const trigger=source&&Pokeca.getReferenceEffectRecord(source)?.abilities.find(e=>e.plan?.selfKnockout&&['MASS_ENERGY_ROUTE','MASS_PLACE_COUNTERS'].includes(e.plan.mechanic));
       if(!holder||!trigger)throw Error('MISSING_EXACT_SUPPRESSION_DOM_FIXTURE');
       if(holder.energyCards.length||holder.tools.length)throw Error('SUPPRESSION_HOLDER_NOT_CLEAN');
       const clean=structuredClone(a.game),side=clean.players[1];
       const removed=side.bench.splice(other.bench.indexOf(holder),1)[0],stack=removed.evolutionCards||[];
       const physical=stack.length?{...removed.validationBase}:{...removed};
       if(physical.id!==removed.id)throw Error('SUPPRESSION_PHYSICAL_ID');
       for(const key of ['energyCards','energies','tools','evolutionCards','damage','cardId','enteredTurn','evolvedTurn','statusCondition'])delete physical[key];
       side.hand.push(physical,...stack);
       let current=clean;
       const baseline=Pokeca.createUIPort({getGame:()=>current,setGame:x=>current=x});
       if(!baseline.loadGame(clean).ok)throw Error('SUPPRESSION_POSITIVE_CONTROL_LOAD');
       const option=baseline.getPokemonActions('you',source.id).find(o=>o.kind==='ability'&&o.enabled&&o.action.abilityId===trigger.effectId);
       if(!option)throw Error('SUPPRESSION_POSITIVE_CONTROL_ACTION');
       return {clean,label:trigger.name,action:option.action};
     }""",{'game':blocked,'sourceId':ident,'printId':r['officialCardId']})
     async def check_suppressed():
      before=await snap()
      container='#self-active' if before['players'][0]['active']['id']==ident else '#self-bench'
      await page.locator(container+f' [data-card-id="{ident}"]').tap()
      buttons=page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=info['label'])
      assert await buttons.count()>0,'SUPPRESSED_ABILITY_UI_MISSING'
      for index in range(await buttons.count()):
       assert await buttons.nth(index).is_disabled(),'SUPPRESSED_ABILITY_ENABLED'
      await page.locator('#sheet-close').tap()
      assert await page.evaluate("""a=>{
       const p=PokecaMobile.port,g=p.getSnapshot(),matches=x=>x.type==='use_ability'&&x.sourceInstanceId===a.sourceInstanceId&&x.abilityId===a.abilityId;
       const legal=Pokeca.getLegalActions(g,'you').actions;
       return !legal.some(matches)&&!p.dispatch('you',a).ok&&JSON.stringify(p.getSnapshot())===JSON.stringify(g);
      }""",info['action'])
      assert await snap()==before
     await check_suppressed()
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==blocked
     await check_suppressed()
     await c.set_offline(False)
     # Positive control: remove only the exact suppressor, preserving its
     # physical card stack, and verify the same ability can actually resolve.
     await load_game(info['clean'])
     before=await snap()
     container='#self-active' if before['players'][0]['active']['id']==ident else '#self-bench'
     await page.locator(container+f' [data-card-id="{ident}"]').tap()
     buttons=page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=info['label'])
     assert await buttons.count()>0
     assert any([await buttons.nth(index).is_enabled() for index in range(await buttons.count())])
     await page.locator('#sheet-close').tap()
     assert await page.evaluate("""a=>{
       const p=PokecaMobile.port,g=p.getSnapshot();
       const legal=Pokeca.getLegalActions(g,'you').actions;
       if(!legal.some(x=>x.type==='use_ability'&&x.sourceInstanceId===a.sourceInstanceId&&x.abilityId===a.abilityId))return false;
       if(!p.dispatch('you',a).ok)return false;
       return p.getSnapshot().history.slice(g.history.length).some(h=>h.details?.directKnockout&&h.details.targetInstanceId===a.sourceInstanceId);
     }""",info['action'])
     after=await snap()
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True);await page.reload();await ready()
     assert await snap()==after
     await c.set_offline(False)
     if local_partial:assert len(errors)==error_start,errors[error_start:]
     cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
     if release_base:
      assert not errors,errors
      save_receipt()
     if local_partial:save_partial()
     continue
    if m=='PASSIVE_CONTEXT_ATTACK_GATE':
     short=await snap()
     own,other=short['players']
     plan=f['e']['plan']
     if plan['mode']=='ownHand':
      assert len(own['hand'])==plan['required']
      own['deck'].insert(0,own['hand'].pop())
     else:
      def qualified(c):
       name=c['validationReference']['officialName']
       return name.endswith(('ex','V','VMAX','VSTAR'))
      assert not qualified(other['active']) and any(qualified(c) for c in other['bench'])
      for bench_card in list(other['bench']):
       if qualified(bench_card):
        assert not bench_card.get('energyCards') and not bench_card.get('tools') and not bench_card.get('evolutionCards')
        other['bench'].remove(bench_card)
        for key in ('cardId','damage','enteredTurn','evolvedTurn','energyCards','energies','tools','statusCondition','statusConditionInfo','entryWindow','referenceEvolutionWindow'):
         bench_card.pop(key,None)
        other['deck'].append(bench_card)
     await load_game(short)
     await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
     await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
     assert await page.locator(attack_selector).is_disabled()
     await page.locator('#sheet-close').tap()
     await load_game(f['game'])
    if m=='PASSIVE_ROCKET_TEAM_ATTACK_GATE':
     short=await snap()
     own=short['players'][0]
     teammate=own['bench'].pop()
     own['deck'].extend(teammate['energyCards'])
     teammate.update(energyCards=[],energies=[])
     own['deck'].append(teammate)
     await load_game(short)
     await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
     await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
     assert await page.locator(attack_selector).is_disabled()
     await page.locator('#sheet-close').tap()
     await load_game(f['game'])
    if m=='ACTIVE_OPPONENT_ABILITY_SUPPRESSION':
     result=await page.evaluate("""g=>{
       const own=g.players[0],other=g.players[1],ability=Pokeca.getReferenceEffectRecord(other.active).abilities.find(a=>a.plan?.mechanic==='DASH');
       if(!ability||!own.bench.length)throw Error('SUPPRESSION_FIXTURE_MISSING');
       g.turnPlayer='ai';let current=g;
       const port=Pokeca.createUIPort({getGame:()=>current,setGame:x=>current=x});
       if(!port.loadGame(g).ok)throw Error('SUPPRESSION_LOAD');
       const action={type:'use_ability',sourceInstanceId:other.active.id,abilityId:ability.effectId};
       const before=JSON.stringify(port.getSnapshot()),blocked=!port.dispatch('ai',action).ok&&JSON.stringify(port.getSnapshot())===before;
       [own.active,own.bench[0]]=[own.bench[0],own.active];
       if(!port.loadGame(g).ok)throw Error('SUPPRESSION_BENCH_LOAD');
       const legal=Pokeca.getLegalActions(port.getSnapshot(),'ai').actions.find(a=>a.type===action.type&&a.abilityId===action.abilityId&&a.sourceInstanceId===action.sourceInstanceId);
       return blocked&&Boolean(legal)&&port.dispatch('ai',legal).ok;
     }""",await snap())
     assert result,'ACTIVE_SUPPRESSION_MUST_END_ON_BENCH'
    before=await snap()
    ai=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions');assert option['action'] in ai
    hand_ability=(kind=='ability' and
                  any(card['id']==ident for card in before['players'][0]['hand']))
    if m in ('PASSIVE_CHECKUP_COUNTERS','PASSIVE_CHECKUP_SLEEP_HEAL','PASSIVE_CHECKUP_BURN_BOOST'):
     await page.locator('#end-turn').tap()
    elif hand_ability:
     await page.locator(f'#self-hand [data-card-id="{ident}"]').tap()
     await page.locator('#hand-actions [data-action-type="use_ability"]').filter(has_text=option['label']).tap()
    elif kind in ('attack','ability'):
     container='#self-active' if before['players'][0]['active']['id']==ident else '#self-bench'
     await page.locator(container+f' [data-card-id="{ident}"]').tap()
     if kind=='attack':await page.locator("#pokemon-actions").get_by_role("button",name="ワザを使う",exact=True).tap();await page.locator(attack_selector).tap()
     else:await page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=option['label']).tap()
    elif r['category']=='stadium':
     await page.locator('#stadium').tap();await page.get_by_role('button',name=r['name']+'を置く',exact=True).tap()
    else:await page.locator(f'#self-hand [data-card-id="{ident}"]').tap()
    if r['category']=='tool':await page.locator(f'#self-active [data-card-id="{option["action"]["targetInstanceId"]}"]').tap()
    elif r['category']=='energy':
     to_active=option['action']['target']=='active'
     container='#self-active' if to_active else '#self-bench'
     index=0 if to_active else option['action']['target']
     await page.locator(container+' [data-card-id]').nth(index).tap()
    elif r['category']!='stadium' and kind not in ('attack','ability'):
     await page.locator(f'#hand-actions [data-action-type="{option["action"]["type"]}"]').tap()
     await select_effect_targets(page,option)
    if kind in ('attack','ability'):
     await select_effect_targets(page,option)
    if kind in ('attack','ability'):
     # The selection sheet closes asynchronously. Wait for the next
     # confirmation or a committed action before deciding what to tap.
     history_before=len(before.get('history',[]))
     await page.wait_for_function(
      "n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",
      arg=history_before,timeout=12000)
     confirm=page.locator('#confirm-ok')
     if await confirm.is_visible():
      try:
       await confirm.tap(timeout=8000)
      except PlaywrightTimeoutError:
       current=await snap()
       assert len(current['history'])>history_before, (
        'ATTACK_CONFIRM_DISAPPEARED_WITHOUT_EXECUTION',r['officialCardId'],m)
    elif await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
    await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=len(before.get('history',[])))
    after=await snap();assert after!=before
    if m=='COIN_POST_SELECTION':
     plan=f['e']['plan']
     events=after['history'][len(before['history']):]
     rolls=[entry['details']['heads'] for entry in events
            if entry.get('details',{}).get('mechanic')==m and entry['details'].get('command')=='COIN_FLIP'
            and isinstance(entry['details'].get('heads'),bool)]
     assert rolls
     if plan.get('untilTails'):
      assert not rolls[-1] and all(rolls[:-1])
     elif plan.get('flips'):
      assert len(rolls)==plan['flips']
     hits=sum(result!=bool(plan.get('tails')) for result in rolls)
     if plan['mode']=='mill':
      expected=[card['id'] for card in before['players'][1]['deck'][:hits*2]]
      assert any(entry.get('details',{}).get('command')=='DISCARD' and entry['details'].get('cardIds')==expected for entry in events)
     selected_coins=[]
     for _ in range(25):
      choice=after.get('pendingReferenceChoice') or {}
      if choice.get('kind')!=m:break
      assert choice['heads']==hits and hits>0
      assert await page.evaluate("""()=>{const choice=PokecaMobile.port.getView('ai').pendingReferenceChoice;
       return choice?.kind==='COIN_POST_SELECTION'&&!choice.options&&!choice.inspection&&!choice.picked;}""")
      if not selected_coins:
       await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
       await c.set_offline(True)
       try:
        await page.reload()
        await ready()
        assert await snap()==after
       finally:
        await c.set_offline(False)
      picked=choice['options'][0]
      assert picked is not None
      assert await page.evaluate('value=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions.some(a=>a.type==="resolve_reference_choice"&&a.coinSelection===value)',picked)
      await page.locator('#reference-choice [data-post-coin-option="0"]').tap()
      await page.wait_for_function('value=>{const p=PokecaMobile.port.getSnapshot().pendingReferenceChoice;return p?.kind!=="COIN_POST_SELECTION"||p.picked.includes(value);}',arg=picked)
      selected_coins.append(picked)
      after=await snap()
     else:raise AssertionError('POST_COIN_CHOICE_DID_NOT_COMPLETE')
     if selected_coins:
      own,other=after['players']
      mode=plan['mode']
      if mode in ('deckRoute','discardRoute'):
       for value in selected_coins:
        energy_id,target_id=json.loads(value)
        target=next(card for card in [own['active'],*own['bench']] if card and card['id']==target_id)
        assert any(card['id']==energy_id for card in target['energyCards'])
      elif mode in ('blindDiscard','blindDeck'):
       assert all(value.startswith('hand-slot-') and value.removeprefix('hand-slot-').isdigit() for value in selected_coins)
       command='DISCARD' if mode=='blindDiscard' else 'RETURN_TO_DECK'
       moved=[card_id for event in after['history'][len(before['history']):]
              if event.get('details',{}).get('command')==command and event['details'].get('fromZone')=='hand'
              for card_id in event['details'].get('cardIds',[])]
       assert len(set(moved))==len(moved)==len(selected_coins)
       assert set(moved)<={card['id'] for card in before['players'][1]['hand']}
       final_zone=other['discard'] if mode=='blindDiscard' else other['deck']+other['hand']
       assert set(moved)<={card['id'] for card in final_zone}
      elif mode in ('selfEnergyDiscard','opponentEnergyDiscard','recover'):
       side=own if mode in ('selfEnergyDiscard','recover') else other
       destination='hand' if mode=='recover' else 'discard'
       assert set(selected_coins)<={card['id'] for card in side[destination]}
      else:
       assert set(selected_coins)<={card['id'] for card in other['deck']+other['hand']}
    if m=='ABILITY_DRAW_OPTIONAL_BOTTOM':
     drawn=before['players'][0]['deck'][0]['id']
     assert drawn in after['pendingReferenceChoice']['options']
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(a.get('handCardId')==drawn for a in legal)
     await page.locator(f'#reference-choice [data-selection-id="{drawn}"]').tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     after=await snap()
     assert [c['id'] for c in after['players'][0]['deck']]==[c['id'] for c in before['players'][0]['deck'][1:]]+[drawn]
    if m=='ABILITY_ENTRY_ACTIVE_HEAL_ONE_STATUS':
     active=before['players'][0]['active'];result=after['players'][0]['active']
     selected=set(option['action']['selections']['statusChoice'])
     statuses={active['statusCondition'],*active.get('referenceExtraStatuses',[])}
     assert len(selected)==1 and selected<=statuses
     assert {result['statusCondition'],*result.get('referenceExtraStatuses',[])}==statuses-selected
     assert result['damage']==max(0,active['damage']-f['e']['plan']['amount'])
    if m=='ABILITY_COIN_CHOOSE_STATUS':
     choice=after['pendingReferenceChoice']
     assert choice['kind']==m and choice['options']==['POISONED','BURNED','CONFUSED']
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(a.get('statusChoice')=='BURNED' for a in legal)
     await page.locator('#reference-choice').get_by_role('button',name='やけど',exact=True).tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     after=await snap()
     assert after['turnNumber']==before['turnNumber'] and after['turnPlayer']==before['turnPlayer']
     assert any(ev.get('details',{}).get('status')=='BURNED' for ev in after['history'][len(before['history']):])
    if m=='ATTACK_DEFERRED_COPY' and f['e']['plan']['scope']=='opponentTop10' and str(r['officialCardId']) in ('47472','47522','49276'):
     pending=after
     choice=pending['pendingReferenceChoice']
     assert choice['kind']=='ATTACK_DEFERRED_COPY_CHOICE' and choice['stage']=='pick'
     original_deck=[x['id'] for x in before['players'][1]['deck']]
     original_hand={x['id'] for x in before['players'][1]['hand']}
     window=pending['referenceLateCopyWindow']['cards']
     assert len(window)==10 and [x['id'] for x in window]==original_deck[:10]
     assert await page.locator('#copy-revealed > div').count()==10
     assert await page.evaluate("""()=>{const v=PokecaMobile.port.getView('ai'),q=v.pendingReferenceChoice;return !v.referenceLateCopyWindow&&!v.referenceLateCopyResolved&&q&&!q.options&&!q.entries&&!q.requests;}""")
     async def restore_copy_stage(state):
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True)
      try:
       await page.reload()
       await ready()
       assert await snap()==state,'COPY_PENDING_OFFLINE_RESTORE'
      finally:
       await c.set_offline(False)
     async def assert_copy_end(state,skip):
      assert not state.get('pendingReferenceChoice') and not state.get('referenceLateCopyWindow') and not state.get('referenceLateCopyResolved')
      assert state['turnNumber']>before['turnNumber']
      side=state['players'][1]
      new_draw=[x['id'] for x in side['hand'] if x['id'] not in original_hand]
      assert len(new_draw)==1
      assert sorted([x['id'] for x in side['deck']]+new_draw)==sorted(original_deck)
      events=state['history'][len(before['history']):]
      assert any(x.get('details',{}).get('mechanic')=='ATTACK_DEFERRED_COPY' and x['details'].get('command')=='RETURN_TO_DECK' for x in events)
      assert side['active']['damage']==before['players'][1]['active']['damage']+(0 if skip else 10)
      assert any(x.get('details',{}).get('sourceEffectId')=='reference-45770-attack-0' for x in events)==(not skip)
     await restore_copy_stage(pending)
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any('copyChoice' in x and x['copyChoice'] is None for x in legal)
     await page.locator('#reference-choice').get_by_role('button',name='コピーしない',exact=True).tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     await assert_copy_end(await snap(),True)
     await load_game(pending)
     await restore_copy_stage(pending)
     chosen=next(x for x in choice['entries'] if x.get('officialCardId')=='45770' and json.loads(x['key'])[1]=='reference-45770-attack-0')
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(x.get('copyChoice')==chosen['key'] for x in legal)
     await page.locator('#reference-choice').get_by_role('button',name=chosen['name']+'：'+chosen['effectName'],exact=True).first.tap()
     await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.stage==="resolve"')
     await restore_copy_stage(await snap())
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(x.get('copyChoice')=='apply' for x in legal)
     await page.locator('#reference-choice').get_by_role('button',name='効果を解決する',exact=True).tap()
     confirm=page.locator('#confirm-ok')
     if await confirm.is_visible():await confirm.tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     after=await snap()
     await assert_copy_end(after,False)
    if m=='ATTACK_NEXT_NAMED_DAMAGE_SET' and str(r['officialCardId'])=='50914':
     marked=after
     target=before['players'][1]['active']['id']
     assert marked['players'][1]['active']['id']==target
     assert marked['players'][1]['active']['damage']==180 and before['players'][1]['active']['damage']==0
     async def check_dual(state):
      assert sorted(state['players'][0]['active']['types'])==sorted(['雷','鋼'])
      assert await page.evaluate("""()=>{const g=PokecaMobile.port.getSnapshot(),p=g.players[0];return [...p.hand,...p.deck,...p.prizeCards].filter(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId==='50914').every(c=>JSON.stringify(c.types)==='["鋼"]');}""")
     async def restore_named(state):
      # Loading a saved branch can allocate a fresh session ID. Persist the
      # manual-opponent setting for that exact session before the offline reload.
      await page.locator('#menu-open').tap()
      toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
      if await toggle.count():await toggle.tap()
      else:await page.locator('#sheet-close').tap()
      await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
      assert await snap()==state,'NAMED_PRE_RELOAD_STATE_MISMATCH'
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True)
      try:
       await page.reload()
       await ready()
       restored=await snap()
       assert restored==state,('NAMED_OFFLINE_RESTORE_MISMATCH',[(key,state.get(key),restored.get(key)) for key in sorted(set(state)|set(restored)) if state.get(key)!=restored.get(key) and key not in ('players','history')],len(state['history']),len(restored['history']))
       await check_dual(state)
      finally:
       await c.set_offline(False)
     async def end_named(actor):
      state=await snap()
      assert state['turnPlayer']==actor
      assert await page.evaluate("actor=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),actor).actions.some(a=>a.type==='end_turn')",actor)
      await page.locator('#end-turn').tap()
      await page.locator('#confirm-ok').tap()
      await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().turnNumber===n+1',arg=state['turnNumber'])
     async def next_named():
      state=await snap()
      second=await page.evaluate("""a=>PokecaMobile.port.getPokemonActions('you',a.id).find(o=>o.kind==='attack'&&(o.ok??o.enabled)&&o.action.attackIndex===a.index)""",{'id':ident,'index':option['action']['attackIndex']})
      assert second
      assert second['action'] in await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
      await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
      await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
      await page.locator(attack_selector).tap()
      await select_effect_targets(page,second)
      await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=len(state['history']),timeout=12000)
      if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
      await page.wait_for_function("n=>PokecaMobile.port.getSnapshot().history.slice(n).some(h=>h.type==='attack')",arg=len(state['history']))
      return await snap()
     await restore_named(marked)
     await end_named('ai')
     consecutive=await next_named()
     assert consecutive['players'][1]['active']['id']==target and consecutive['players'][1]['active']['damage']==240
     await restore_named(consecutive)
     await load_game(marked)
     await restore_named(marked)
     await end_named('ai')
     await end_named('you')
     await end_named('ai')
     await restore_named(await snap())
     gap=await next_named()
     assert any(c['id']==target for c in gap['players'][1]['discard'])
     assert any(h['type']=='knockout' and h.get('details',{}).get('cardId')==target for h in gap['history'][len(marked['history']):])
     assert any(h.get('details',{}).get('command')=='DAMAGE' and h['details'].get('targetInstanceId')==target and h['details'].get('amount')==180 for h in gap['history'][len(marked['history']):])
     await restore_named(gap)
     # The completed consecutive branch is the stable state for the shared receipt.
     await load_game(consecutive)
     after=await snap()
     assert after==consecutive
    if m=='ATTACK_DEFERRED_COPY' and f['e']['plan']['scope']!='opponentTop10':
     choice=after['pendingReferenceChoice']
     assert choice['kind']=='ATTACK_DEFERRED_COPY_CHOICE' and choice['stage']=='pick'
     chosen=await page.evaluate("""choice=>{
      const cards=PokecaMobile.port.getSnapshot().players.flatMap(p=>[p.active,...p.bench,...p.hand,...p.discard]);
      return choice.entries.find(entry=>{
       const [id,effectId]=JSON.parse(entry.key),card=cards.find(c=>c?.id===id);
       const printed=card&&Pokeca.getReferenceEffectRecord(card);
       if(effectId.startsWith('supporter:'))return printed?.mainPlan?.mechanic==='DRAW_CARDS';
       const move=printed?.attacks.find(a=>a.effectId===effectId);
       return move?.plan?.mechanic==='VANILLA_DAMAGE'&&Number(move.damage)>0;
      });
     }""",choice)
     assert chosen
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(a.get('copyChoice')==chosen['key'] for a in legal)
     await page.locator('#reference-choice').get_by_role('button',name=chosen['name']+'：'+chosen['effectName'],exact=True).tap()
     await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.stage==="resolve"')
     legal=await page.evaluate('Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),"you").actions')
     assert any(a.get('copyChoice')=='apply' for a in legal)
     await page.locator('#reference-choice').get_by_role('button',name='効果を解決する',exact=True).tap()
     confirm=page.locator('#confirm-ok')
     if await confirm.is_visible():await confirm.tap()
     await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.kind!=="ATTACK_DEFERRED_COPY_CHOICE"')
     after=await snap()
     events=after['history'][len(before['history']):]
     copied_effect=json.loads(chosen['key'])[1]
     assert any(ev.get('details',{}).get('sourceEffectId')==copied_effect for ev in events)
     if copied_effect.startswith('supporter:'):
      assert any(ev.get('details',{}).get('command')=='DRAW' and ev['details'].get('cardIds') for ev in events)
      assert not any(ev['type']=='supporter_used' for ev in events)
     else:assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('amount',0)>0 for ev in events)
    if m=='ABILITY_COIN_ROUTE_ENERGY':
     choice=after['pendingReferenceChoice']
     old=before['players'][1]['active']
     assert choice['kind']==m and choice['targetInstanceId']==old['id'] and len(choice['options'])>=2
     assert choice['options']==[card['id'] for card in old['energyCards']]
     assert not option['action'].get('selections') and not option['action'].get('energyId')
     assert after['players'][1]['active']['energyCards']==old['energyCards']
     picked=choice['options'][-1]
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True)
     await page.reload()
     await ready()
     assert await snap()==after
     await c.set_offline(False)
     await page.locator(f'#reference-choice [data-selection-id="{picked}"]').tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     after=await snap()
     destination=f['e']['plan']['destination']
     assert picked in {card['id'] for card in after['players'][1][destination]}
     assert [card['id'] for card in after['players'][1]['active']['energyCards']]==[card['id'] for card in old['energyCards'] if card['id']!=picked]
     flips=[ev['details']['heads'] for ev in after['history'][len(before['history']):] if ev.get('details',{}).get('command')=='COIN_FLIP' and not ev['details'].get('reference')]
     assert flips==[True]
    if m=='COIN_SEARCH_POKEMON':
     choice=after['pendingReferenceChoice']
     assert choice['kind']=='DECK_POKEMON_SEARCH'
     if f['e']['plan'].get('rocketCoin'):
      flips=[ev['details']['heads'] for ev in after['history'][len(before['history']):] if ev.get('details',{}).get('command')=='COIN_FLIP' and isinstance(ev['details'].get('heads'),bool) and not ev['details'].get('reference')]
      assert len(flips)==1 and choice.get('heads')==flips[0] and choice.get('rocketCoin') is True
      pool=await page.evaluate("(args)=>args.cards.filter(c=>{const r=Pokeca.getReferenceEffectRecord(c);return c.kind==='pokemon'&&r?.name.startsWith('ロケット団の')&&(args.heads?r.facts.stage>0:r.facts.basic===true);}).map(c=>c.id)",{'cards':before['players'][0]['deck'],'heads':flips[0]})
      assert pool and choice['options']==[*pool,None]
     picked=choice['options'][0]
     await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
     await c.set_offline(True)
     await page.reload()
     await ready()
     assert await snap()==after
     await c.set_offline(False)
     await page.locator(f'#reference-choice [data-selection-id="{picked}"]').tap()
     await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
     after=await snap()
     assert any(card['id']==picked for card in after['players'][0]['hand'])
     assert any(ev.get('details',{}).get('command')=='REVEAL' and picked in ev['details']['cardIds']
                for ev in after['history'])
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in after['history'])
    events=after['history'][len(before.get('history',[])):]
    if m=='PASSIVE_CHECKUP_BURN_BOOST':
     holder=before['players'][0]['active'];old=before['players'][1]['active'];new=after['players'][1]['active']
     assert holder['id']==ident and old['id']==new['id'] and old['statusCondition']=='BURNED'
     counters=2+f['e']['plan']['amount']
     assert new['damage']==old['damage']+counters*10
     assert sum(ev.get('details',{}).get('mechanic')=='POKEMON_CHECKUP_BURN' and ev['details'].get('targetInstanceId')==old['id'] and ev['details'].get('counterCount')==counters for ev in events)==1
     assert sum(ev.get('details',{}).get('command')=='CHECKUP_COIN_FLIP' and ev['details'].get('targetInstanceId')==old['id'] and ev['details'].get('status')=='BURNED' for ev in events)==1
    if m=='PASSIVE_CHECKUP_SLEEP_HEAL':
     old=before['players'][0]['active'];new=after['players'][0]['active']
     assert old['id']==ident==new['id'] and old['statusCondition']==new['statusCondition']=='ASLEEP'
     assert old['damage']>0 and new['damage']==0
     assert any(ev.get('details',{}).get('command')=='CHECKUP_COIN_FLIP' and ev['details'].get('heads') is False and ev['details'].get('targetInstanceId')==ident for ev in events)
     assert any(ev.get('details',{}).get('effectId')==f['e']['effectId'] and ev['details'].get('amount')==old['damage'] and ev['details'].get('sourceOfficialCardId')==r['officialCardId'] for ev in events)
    if m=='PASSIVE_CHECKUP_COUNTERS':
     plan=f['e']['plan']
     own,other=before['players']
     assert own['active']['id']==ident
     candidates=[other['active'],*other['bench']] if plan['target']=='opponentBasic' else [own['active'],*own['bench'],other['active'],*other['bench']]
     wanted=set(await page.evaluate("(a)=>a.cards.filter(card=>{const r=Pokeca.getReferenceEffectRecord(card);return a.plan.target==='opponentBasic'?r.facts.basic:r.name!==a.plan.exceptName&&r.abilities.length>0;}).map(card=>card.id)",{'cards':candidates,'plan':plan}))
     applied=[ev['details'] for ev in events if ev.get('details',{}).get('mechanic')==m and ev['details'].get('effectId')==f['e']['effectId']]
     assert len(wanted)>=2 and len(applied)==len(wanted) and {row['targetInstanceId'] for row in applied}==wanted
     assert all(row['counterCount']==plan['amount'] and row['sourceInstanceId']==ident and row['sourceOfficialCardId']==r['officialCardId'] for row in applied)
     resolved={card['id']:card for side in after['players'] for card in [side['active'],*side['bench']]}
     assert all(resolved[card['id']]['damage']==card['damage']+(10*plan['amount'] if card['id'] in wanted else 0) for card in candidates)
    if f.get('sharedAttackEvents') is not None:
     assert f['sharedAttackEvents'] and all(event in events for event in f['sharedAttackEvents'])
    if f.get('trainerEffectEvents') is not None:
     assert f['trainerEffectEvents'] and all(event in events for event in f['trainerEffectEvents'])
     if m=='RECYCLE_BASIC_ENERGY':
      selected=set(option['action']['selections']['cards'])
      assert selected and selected<={card['id'] for card in after['players'][0]['deck']}
      assert not selected.intersection(card['id'] for card in after['players'][0]['discard'])
     elif m=='HEAL_AND_CLEAR_STATUS':
      target=after['players'][0]['active']
      assert not target['statusCondition'] and target['damage']==max(0,before['players'][0]['active']['damage']-f['e']['plan']['amount'])
    if m=='ATTACK_DISABLE_SELECTED_MOVE':
     previous=before['players'][1]['active']
     enemy=after['players'][1]
     target=next((card for card in [enemy['active'],*enemy['bench']] if card and card['id']==previous['id']),None)
     if target:
      assert target['referenceNamedAttackLock']['turn']==before['turnNumber']+1
    if kind=='attack':
     attack_print=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",before['players'][0]['active'])
     if m=='PASSIVE_TEAM_ATTACK_PROTECTION' and 'maxAttackerEnergy' in f['e']['plan']:
      own,opponent=before['players']
      maximum=f['e']['plan']['maxAttackerEnergy']
      assert r['officialCardId'] in await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId)",opponent['bench'])
      assert len(own['active']['energyCards'])==maximum
      target=opponent['active']
      assert after['players'][1]['active']['id']==target['id'] and after['players'][1]['active']['damage']==target['damage']
      assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==target['id'] and ev['details'].get('amount')==0 for ev in events)
     if m=='PASSIVE_EVOLUTION_ATTACKS':
      stack=before['players'][0]['active']
      assert len(stack['evolutionCards'])==2
      assert option['action'].get('evolutionAttackId')
      attack_print=stack['validationBase']['validationReference']['officialCardId']
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     if m=='PASSIVE_BENCH_ATTACKS':
      assert option['action']['evolutionAttackId'].startswith('bench:')
      donor=next(c for c in before['players'][0]['bench'] if option['action']['evolutionAttackId'].startswith('bench:'+c['id']+':'))
      attack_print=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",donor)
      assert any(c['id']==donor['id'] for c in after['players'][0]['bench'])
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     assert any(event['type']=='attack' and event.get('details',{}).get('effectId')==(trigger or f['e'])['effectId']
                and event['details'].get('referenceOfficialCardId')==attack_print for event in events)
     if m=='ATTACK_BENCH_STACK_RETURN' and f['e']['plan'].get('previousNamedAttack'):
      other=before['players'][1];resolved=after['players'][1]
      picked=option['action']['selections']['returnBench']
      targets=[card for card in other['bench'] if card['id'] in picked]
      assert len(picked)==len(targets)==2
      assert resolved['active']['id']==other['active']['id']
      assert [card['id'] for card in resolved['bench']]==[card['id'] for card in other['bench'] if card['id'] not in picked]
      deck_ids={card['id'] for card in resolved['deck']}|{card['id'] for card in resolved['hand']}
      for target in targets:
       stack={card['id'] for card in [target,*target.get('evolutionCards',[]),*target.get('energyCards',[]),*target.get('tools',[])]}
       assert stack<=deck_ids
       assert any(event.get('details',{}).get('command')=='RETURN_TO_DECK' and not event['details'].get('reference') and stack<=set(event['details'].get('cardIds',[])) for event in events)
      assert sum(event.get('details',{}).get('command')=='SHUFFLE_DECK' and not event['details'].get('reference') for event in events)==1
     if m=='PASSIVE_TEAM_ATTACK_BOOST':
      proof=trigger['proofTeamBoost'];plan=f['e']['plan']
      own=before['players'][0];other=before['players'][1]
      assert attack_print==proof['attackerChain'][-1]
      defender_print=await page.evaluate("card=>Pokeca.getReferenceEffectRecord(card)?.officialCardId",other['active'])
      assert defender_print==proof['defenderChain'][-1]
      holders=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId)",own['bench'])
      assert holders.count(r['officialCardId'])==(2 if plan.get('nonStack') else 1)
      assert proof['holderPrint']==r['officialCardId']
      if plan.get('evolvedSource'):assert own['active']['evolutionCards']
      if plan.get('evolvedTarget'):assert other['active']['evolutionCards']
      assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==other['active']['id'] and ev['details'].get('amount')==int(trigger['damage'])+plan['amount'] for ev in events)
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     elif m=='PASSIVE_ENERGY_TEAM_REDUCTION' and not f['e']['plan'].get('type'):
      plan=f['e']['plan'];enemy=before['players'][1]
      holders=await page.evaluate("""({cards,printId,effectId})=>cards.filter(c=>{const rec=Pokeca.getReferenceEffectRecord(c);return rec?.officialCardId===printId&&rec.abilities.some(a=>a.effectId===effectId)}).map(c=>c.id)""",{'cards':enemy['bench'],'printId':r['officialCardId'],'effectId':f['e']['effectId']})
      assert holders,'EXACT_BENCH_REDUCTION_HOLDER_REQUIRED'
      target=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)",enemy['active'])
      if plan.get('targetType'):assert plan['targetType'] in target['facts']['types']
      if plan.get('targetBasic'):assert target['facts']['basic'] is True
      if plan.get('team'):assert target['name'].startswith(plan['team']+'の')
      if plan.get('requiresAnotherName'):assert target['name']==plan['requiresAnotherName'] or any(c['name']==plan['requiresAnotherName'] and c['id'] not in holders for c in [enemy['active'],*enemy['bench']])
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
      assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==enemy['active']['id'] and isinstance(ev['details'].get('amount'),(int,float)) for ev in events)
     elif m=='PASSIVE_ATTACK_PRIZE_BONUS':
      # The passive belongs to the attacker; require a real KO and the exact extra physical prizes.
      source=before['players'][0]['active'];target=before['players'][1]['active']
      plan=f['e']['plan'];count=target['prizeCount']+plan['amount']
      assert attack_print==r['officialCardId'] and source['id']==ident
      assert any(a['effectId']==f['e']['effectId'] for a in r['abilities'])
      assert target['hp']-target['damage']==10
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.facts.basic===true",target)
      assert any(ev['type']=='knockout' and ev.get('details',{}).get('cardId')==target['id'] for ev in events)
      assert any(ev.get('details',{}).get('mechanic')=='ATTACK_EXTRA_PRIZE' and ev['details'].get('sourceOfficialCardId')==r['officialCardId'] and ev['details'].get('targetInstanceId')==target['id'] and ev['details'].get('extraPrizes')==plan['amount'] for ev in events)
      assert after['pendingPrizeSelection']['playerId']=='you' and after['pendingPrizeSelection']['count']==count
      assert await page.evaluate("""a=>{
       const g=structuredClone(a.game);g.players[1].active.referenceProtection={opponentTurn:g.turnNumber};
       let state=g;const port=Pokeca.createUIPort({getGame:()=>state,setGame:x=>state=x});
       if(!port.loadGame(g).ok||!port.dispatch('you',a.action).ok)return false;
       const end=port.getSnapshot();
       return !end.pendingPrizeSelection&&!end.history.slice(g.history.length).some(h=>h.details?.mechanic==='ATTACK_EXTRA_PRIZE');
      }""",{'game':before,'action':option['action']})
      slots=[i for i,x in enumerate(after['players'][0]['prizeSlots']) if x][:count]
      assert len(slots)==count
      picked={after['players'][0]['prizeSlots'][i] for i in slots}
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True);await page.reload();await ready()
      assert await snap()==after
      await c.set_offline(False)
      for i in slots:await page.locator('#prize-picks').get_by_role('button',name='サイド '+str(i+1),exact=True).tap()
      await page.locator('#prize-submit button').tap()
      await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingPrizeSelection')
      resolved=await snap()
      assert picked<={card['id'] for card in resolved['players'][0]['hand']}
      assert not picked&{card['id'] for card in resolved['players'][0]['prizeCards']}
      assert len(resolved['players'][0]['prizeCards'])==len(before['players'][0]['prizeCards'])-count
     elif m=='PASSIVE_EARLY_ATTACK':
      assert attack_print==r['officialCardId'] and before['turnNumber']==1
      assert any(ev['type']=='attack' and ev['turnNumber']==1 and ev.get('details',{}).get('effectId')==trigger['effectId'] for ev in events)
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     elif m=='BENCH_NON_RULE_PROTECTION' or m=='BENCH_DAMAGE_PROTECTION' and f['e']['plan'].get('opponentAttackEffects'):
      holders=await page.evaluate("""a=>a.cards.filter(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId===a.printId&&Pokeca.getReferenceEffectRecord(c).abilities.some(e=>e.effectId===a.effectId)).map(c=>c.id)""",{'cards':before['players'][1]['bench'],'printId':r['officialCardId'],'effectId':f['e']['effectId']})
      assert len(holders)==1
      holder=next(c for c in before['players'][1]['bench'] if c['id']==holders[0])
      resolved=next(c for c in after['players'][1]['bench'] if c['id']==holder['id'])
      assert resolved['damage']==holder['damage']
      assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==holder['id'] and ev['details'].get('amount')==0 for ev in events)
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     elif m=='PASSIVE_STADIUM_REPEAT_ATTACK':
      assert attack_print==r['officialCardId']
      if not f['e']['plan'].get('unconditional'):assert before['stadium']['name']==f['e']['plan']['stadiumName']
      assert after['turnNumber']==before['turnNumber'] and after['referenceRepeatAttack']['phase']=='ready'
      counter_attack=trigger['plan']['mechanic']=='MASS_PLACE_COUNTERS'
      def verify_repeat_counters(history,action):
       target=action['selections']['target'][0]
       assert any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==target and ev['details'].get('counterCount')==trigger['plan']['amount'] and not ev['details'].get('prevented') for ev in history)
      if counter_attack:verify_repeat_counters(events,option['action'])
      else:assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
      await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"')
      await c.set_offline(True);await page.reload();await ready()
      assert await snap()==after
      await c.set_offline(False)
      second=await page.evaluate("""a=>PokecaMobile.port.getPokemonActions('you',a.id).find(o=>o.kind==='attack'&&o.enabled&&o.action.attackIndex===a.index)""",{'id':ident,'index':option['action']['attackIndex']})
      assert second,'REPEAT_SECOND_ATTACK_NOT_LEGAL'
      assert await page.evaluate("a=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions.some(x=>x.type==='attack_turn'&&x.attackIndex===a)",second['action']['attackIndex'])
      await page.locator(f'#self-active [data-card-id="{ident}"]').tap()
      await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
      await page.locator(attack_selector).tap()
      await select_effect_targets(page,second)
      second_start=len(after['history'])
      await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=second_start,timeout=12000)
      if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
      await page.wait_for_function("n=>PokecaMobile.port.getSnapshot().history.filter(h=>h.type==='attack'&&h.turnNumber===n).length>=2",arg=before['turnNumber'])
      after=await snap()
      assert not after.get('referenceRepeatAttack')
      assert len([ev for ev in after['history'][len(before['history']):] if ev['type']=='attack' and ev['turnNumber']==before['turnNumber'] and ev.get('details',{}).get('attackerInstanceId')==ident])==2
      if counter_attack:verify_repeat_counters(after['history'][second_start:],second['action'])
      if f['e']['plan'].get('unconditional'):
       assert not await page.evaluate("a=>PokecaMobile.port.canDispatch('you',a)",second['action'])
     elif m=='SKYLINE' and not r['facts']['basic']:
      # The evolved continuous ability is on our bench, not the attack defender.
      own,enemy=before['players']
      holders=await page.evaluate("""({cards,printId,effectId})=>cards.filter(c=>{
       const record=Pokeca.getReferenceEffectRecord(c);
       return record?.officialCardId===printId&&record.abilities.some(a=>a.effectId===effectId)&&c.evolutionCards?.length>0;
      }).map(c=>c.id)""",{'cards':own['bench'],'printId':r['officialCardId'],'effectId':f['e']['effectId']})
      assert len(holders)==1,'EVOLVED_SKYLINE_EXACT_HOLDER_REQUIRED'
      holder=next(c for c in own['bench'] if c['id']==holders[0])
      facts=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c).facts)",[own['active'],holder,enemy['active']])
      assert facts[0]['basic'] and facts[0]['retreatCost']>0 and own['active']['retreatCost']==0
      assert not facts[1]['basic'] and holder['retreatCost']==facts[1]['retreatCost']
      assert enemy['active']['retreatCost']==facts[2]['retreatCost']
      assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     elif m=='PASSIVE_CONDITIONAL_RETREAT':
      assert attack_print==r['officialCardId'],('RETREAT_SOURCE_PRINT_MISMATCH',attack_print,r['officialCardId'])
      plan=f['e']['plan']
      own=before['players'][0]
      assert own['active']['retreatCost']==(0 if plan['mode']=='opponentEx' else r['facts']['retreatCost'])
      proof=await page.evaluate("""({game,mode,amount})=>{
        const g=structuredClone(game),side=g.players[0],enemy=g.players[1],rec=c=>Pokeca.getReferenceEffectRecord(c);
        const source=side.active,base=rec(source).facts.retreatCost;
        let current=g;
        const port=Pokeca.createUIPort({getGame:()=>current,setGame:x=>current=x});
        if(!port.loadGame(g).ok)return false;
        const old=port.getSnapshot();
        if(port.dispatch('you',{type:'use_ability',sourceInstanceId:source.id,abilityId:rec(source).abilities.find(a=>a.plan.mechanic==='PASSIVE_CONDITIONAL_RETREAT').effectId}).ok)return false;
        if(JSON.stringify(port.getSnapshot())!==JSON.stringify(old))return false;
        if(mode==='opponentEx'){
          if(![enemy.active,...enemy.bench].some(c=>rec(c).name.endsWith('ex')))return false;
          if(enemy.active&&rec(enemy.active).name.endsWith('ex'))return false;
          for(const c of enemy.bench.filter(c=>rec(c).name.endsWith('ex'))){
            if(c.energyCards?.length||c.tools?.length||c.evolutionCards?.length)return false;
            enemy.bench.splice(enemy.bench.indexOf(c),1);
            const bare={...c};for(const key of ['damage','energyCards','energies','tools','evolutionCards','enteredTurn','statusCondition'])delete bare[key];
            enemy.hand.push(bare);
          }
          return port.loadGame(g).ok&&port.getSnapshot().players[0].active.retreatCost===base;
        }
        const idx=side.bench.findIndex(c=>rec(c).facts.retreatCost>0&&!rec(c).abilities.length&&!c.tools?.length);
        if(idx<0)return false;
        const recipient=side.bench[idx],expected=Math.max(0,rec(recipient).facts.retreatCost-amount);
        [side.active,side.bench[idx]]=[recipient,source];
        if(!port.loadGame(g).ok)return false;
        const next=port.getSnapshot().players[0];
        return next.active.retreatCost===expected&&next.bench[idx].retreatCost===base;
      }""",{'game':before,'mode':plan['mode'],'amount':plan.get('amount',0)})
      assert proof,'CONDITIONAL_RETREAT_BROWSER_POSITIVE_NEGATIVE_PROOF'
     elif m in ('PASSIVE_CONDITIONAL_DAMAGE','PASSIVE_TEAM_MAX_HP','PASSIVE_ACTIVE_TRAINER_LOCK'):
      assert attack_print==r['officialCardId'],('PASSIVE_SOURCE_PRINT_MISMATCH',attack_print,r['officialCardId'])
      assert any(a['effectId']==f['e']['effectId'] for a in r['abilities'])
      if m=='PASSIVE_CONDITIONAL_DAMAGE' and f['e']['plan']['mode']=='attachedEnergy':
       assert before['players'][0]['active']['hp']==r['facts']['hp']+f['e']['plan']['hpBonus']
     elif m=='PASSIVE_ACTIVE_KNOCKOUT_COIN_PRIZE':
      holders=await page.evaluate('cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId)',before['players'][0]['bench'])
      assert holders.count(r['officialCardId'])==2
      target=before['players'][1]['active']
      tosses=[ev['details'] for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP'
              and ev['details'].get('mechanic')==m and ev['details'].get('targetInstanceId')==target['id']]
      assert len(tosses)==1 and isinstance(tosses[0]['heads'],bool)
      knockout=next(ev for ev in events if ev['type']=='knockout' and ev['details'].get('cardId')==target['id'])
      assert knockout['details']['prizeCount']==target['prizeCount']+int(tosses[0]['heads'])
     elif m=='PASSIVE_TEAM_ATTACK_PROTECTION' and 'maxAttackerEnergy' in f['e']['plan']:
      pass  # Exact benched holder and protected damage were checked above.
     elif m=='PASSIVE_COUNTER_MOVE_PREVENTION':
      old,new=before['players'][1],after['players'][1]
      holders=await page.evaluate('cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId)',old['bench'])
      assert r['officialCardId'] in holders
      assert option['action']['selections']['moveCounters']
      assert [(c['id'],c['damage']) for c in [old['active'],*old['bench']]]==[(c['id'],c['damage']) for c in [new['active'],*new['bench']]]
      assert not any(ev.get('details',{}).get('command')=='MOVE_DAMAGE_COUNTERS' and not ev['details'].get('reference') for ev in events)
     elif m=='PASSIVE_EVOLUTION_ATTACKS':
      holders=await page.evaluate('cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId)',before['players'][0]['bench'])
      assert r['officialCardId'] in holders
     elif m=='PASSIVE_BENCH_ATTACKS':
      holder=await page.evaluate("card=>Pokeca.getReferenceEffectRecord(card)?.officialCardId",before['players'][0]['active'])
      assert holder==r['officialCardId']
     elif m=='PASSIVE_BASIC_ENERGY_MULTIPLIER':
      holder=before['players'][0]['active'];plan=f['e']['plan']
      assert holder['id']==f['sourceId'] and attack_print==r['officialCardId'], 'EXACT_AURA_SOURCE_PRINT_REQUIRED'
      assert holder['evolutionCards'], 'LEGAL_AURA_EVOLUTION_REQUIRED'
      assert len(holder['energyCards'])==2 and all(c.get('energyType')==plan['energyType'] and not c.get('isSpecial') for c in holder['energyCards'])
      assert holder['energies']==[plan['energyType']]*4
      assert any(ev['type']=='attack' and ev.get('details',{}).get('effectId')==trigger['effectId'] for ev in events)
      assert await page.evaluate("""({game,action,type})=>{
        const g=structuredClone(game),side=g.players[0],mon=side.active;
        side.deck.push(mon.energyCards.pop());mon.energies=[type,type];
        let current=g;const port=Pokeca.createUIPort({getGame:()=>current,setGame:x=>current=x});
        return port.loadGame(g).ok&&!port.canDispatch('you',action);
      }""",{'game':before,'action':option['action'],'type':plan['energyType']}), 'AURA_INSUFFICIENT_ENERGY_MUST_BE_REJECTED'
     elif m=='PASSIVE_FIELD_DUAL_TYPE' and f.get('dualProof'):
      proof=f['dualProof'];holder=before['players'][0]['active']
      assert holder['id']==f['sourceId'] and attack_print==r['officialCardId']
      assert sorted(holder['types'])==sorted(proof['types'])
      assert sorted(after['players'][0]['active']['types'])==sorted(proof['types'])
      assert before['players'][1]['active']['id']==proof['target']
      assert before['players'][1]['active']['damage']==proof['damageBefore']
      assert after['players'][1]['active']['id']==proof['target'] and after['players'][1]['active']['damage']==proof['damageAfter']
      assert await page.evaluate("""a=>{const g=PokecaMobile.port.getSnapshot();return [...g.players[0].hand,...g.players[0].deck,...g.players[0].prizeCards].filter(c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId===a.id).every(c=>JSON.stringify(c.types)===JSON.stringify(a.types));}""",{'id':r['officialCardId'],'types':proof['printed']})
     elif not trigger or m in ('PASSIVE_DYNAMIC_MAX_HP','PASSIVE_OPPONENT_RETREAT_INCREASE','PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT','PASSIVE_CONTEXT_ATTACK_GATE','PASSIVE_ROCKET_TEAM_ATTACK_GATE','PASSIVE_NAMED_PRIZE_DISCOUNT','ACTIVE_OPPONENT_ABILITY_SUPPRESSION','PASSIVE_IGNORE_ACTIVE_DEFENSE','PASSIVE_CONTEXT_COST_DISCOUNT'):
      assert attack_print==r['officialCardId']
      if m=='PASSIVE_CONTEXT_COST_DISCOUNT':
       assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
     else:
      # An evolved in-play instance keeps its base identity; resolve the current print through the engine.
      defender_print=await page.evaluate("card=>Pokeca.getReferenceEffectRecord(card)?.officialCardId",before['players'][1]['active'])
      assert defender_print==r['officialCardId'],('DEFENDER_CURRENT_PRINT_MISMATCH',defender_print,r['officialCardId'])
      if m=='PASSIVE_FULL_HP_SURVIVAL' and not r['facts']['basic']:
       assert before['players'][1]['active']['evolutionCards'], 'LEGAL_EVOLUTION_STACK_REQUIRED'
    if m=='PASSIVE_OPPONENT_EFFECT_IMMUNITY' and f['e']['plan'].get('attackerTera'):
     target=before['players'][1]['active']
     assert await page.evaluate('c=>Pokeca.getReferenceEffectRecord(c)?.facts.teraBenchProtection',before['players'][0]['active'])
     assert after['players'][1]['active']['damage']==target['damage']
     assert 'referenceCannotRetreatTurn' not in after['players'][1]['active']
     assert any(event.get('details',{}).get('command')=='DAMAGE' and event['details'].get('targetInstanceId')==target['id']
                and event['details'].get('amount')==0 for event in events)
    if m=='ATTACK_TEMPORARY_WEAKNESS' and int(f['e']['damage'])>0:
     limit={'through':before['turnNumber']+2,'type':f['e']['plan']['type']}
     assert after['players'][1]['active']['referenceTemporaryWeakness']==limit
     assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
    if m=='ATTACK_DISABLE_DEFENDER' and f['e']['plan'].get('basicOnly'):
     assert before['players'][1]['active']['id']==after['players'][1]['active']['id']
     assert after['players'][1]['active']['referenceCannotAttackTurn']==before['turnNumber']+1
    if m=='ATTACK_CONDITIONAL_DAMAGE_PROTECTION' and f['e']['plan'].get('prism'):
     assert after['players'][0]['active']['referenceBasicDamageProtection']=={
      'turn':before['turnNumber']+1,'prism':f['e']['plan']['prism']}
    if m=='MASS_BOARD_BONUS' and f['e']['plan'].get('requiresPreviousOwnNamedAttack'):
     old=before['players'][0]['active']
     assert any(ev['type']=='attack' and ev['player']=='you' and ev['turnNumber']==before['turnNumber']-2
                and ev.get('details',{}).get('attackerInstanceId')==old['id']
                and ev['details'].get('attackName')==f['e']['plan']['name'] for ev in before['history'])
     assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
    if m=='REPELLENT' and f['e']['plan'].get('attackOptional'):
     other=before['players'][1]
     assert after['players'][1]['active']['id']==other['active']['id']
     assert after['pendingReferenceChoice']=={'kind':'SWITCH','playerId':other['id'],
      'options':[mon['id'] for mon in other['bench']],'attackEffectId':f['e']['effectId']}
    if m=='ATTACK_NAMED_NEXT_DAMAGE_BOOST':
     plan=f['e']['plan']
     assert after['players'][0]['active']['referenceNamedNextDamageBoost']=={'turn':before['turnNumber']+2,'attackName':plan['attackName'],'amount':plan['amount']}
     assert f['printedDamageEvents'] and all(event in events for event in f['printedDamageEvents'])
    if m in ('VANILLA_DAMAGE','ATTACK_UNDAMAGED_BONUS','ATTACK_ATTACHED_TOOL_COUNT','BENCH_COUNT_DAMAGE','FULL_BENCH_REQUIRED_DAMAGE','SELF_COUNTER_DAMAGE','COIN_BONUS_DAMAGE',
             'ACTIVE_AND_BENCH_DAMAGE','ATTACK_SPLASH_DAMAGE','ATTACK_DISCARD_OPPONENT_DECK_TOP','ATTACK_DISCARD_HAND_DRAW','ATTACK_IGNORE_DAMAGE_RULES',
             'PASSIVE_INCOMING_ATTACK_DAMAGE_REDUCTION','PASSIVE_CONTEXT_ATTACK_GATE','PASSIVE_ROCKET_TEAM_ATTACK_GATE','ATTACK_DISCARD_BENCH_ENERGY_BONUS',
             'CONDITIONAL_ATTACK_BONUS','SCALED_ATTACK_DAMAGE','ANY_DAMAGE','FIXED_COIN_HITS'):
     assert f['printedDamageEvents']
     assert all(event in events for event in f['printedDamageEvents'])
    if m=='MASS_BOARD_BONUS' and f['e']['plan'].get('predicate')=='discardAbilityThreshold':
     proof=await page.evaluate("""({game,action,plan,positiveEvents,effectId,printId})=>{
  const g=structuredClone(game),[own,enemy]=g.players,rec=c=>Pokeca.getReferenceEffectRecord(c);
  const eligible=c=>c.kind==='pokemon'&&rec(c)?.abilities.some(a=>a.name===plan.name);
  const count=own.discard.filter(eligible).length;
  if(count<plan.threshold||new Set(own.discard.map(c=>c.id)).size!==own.discard.length)return false;
  const source=rec(own.active),defender=rec(enemy.active);
  if(source.officialCardId!==printId)return false;
  const expected=amount=>{
   const has=rule=>rule?.types.some(type=>source.facts.types.includes(type));
   if(!plan.skipWeakness&&has(defender.facts.weakness))amount*=2;
   if(!plan.skipResistance&&has(defender.facts.resistance))amount=Math.max(0,amount+Number(defender.facts.resistance.value.replace('－','-')));
   return Math.max(0,amount);
  };
  const damageProof=(events,amount)=>events.some(ev=>ev.type==='attack'&&ev.details?.effectId===effectId&&ev.details?.referenceOfficialCardId===printId)&&events.some(ev=>ev.details?.command==='DAMAGE'&&ev.details?.targetInstanceId===enemy.active.id&&ev.details?.amount===expected(amount));
  if(!damageProof(positiveEvents,plan.base+plan.bonus))return false;
  const ids=()=>[...own.deck,...own.discard].map(c=>c.id).sort();
  const original=JSON.stringify(ids());
  while(own.discard.filter(eligible).length>=plan.threshold)own.deck.push(own.discard.splice(own.discard.findIndex(eligible),1)[0]);
  if(own.discard.filter(eligible).length!==plan.threshold-1||JSON.stringify(ids())!==original)return false;
  let current=g;
  const port=Pokeca.createUIPort({getGame:()=>current,setGame:x=>current=x});
  if(!port.loadGame(g).ok)return false;
  const start=port.getSnapshot();
  if(!port.dispatch('you',action).ok)return false;
  return damageProof(port.getSnapshot().history.slice(start.history.length),plan.base);
 }""",{'game':before,'action':option['action'],'plan':f['e']['plan'],'positiveEvents':events,'effectId':f['e']['effectId'],'printId':r['officialCardId']})
     assert proof,'DISCARD_ABILITY_THRESHOLD_BROWSER_POSITIVE_NEGATIVE_PROOF'
    uses_named_stadium=(m in ('ATTACK_NAMED_STADIUM_SPREAD','TRAINER_DRAW_RETURN_SELF') or
                        m=='MASS_BOARD_BONUS' and f['e']['plan'].get('predicate')=='stadiumContains')
    if uses_named_stadium and before.get('referenceStadiumPair'):
     pair=[before['stadium'],before['referenceStadiumPair']]
     assert {card['validationReference']['combinedHalf'] for card in pair}=={'left','right'}
     assert len({card['validationReference']['officialCardId'] for card in pair})==1
     if m=='TRAINER_DRAW_RETURN_SELF':
      old,new=before['players'][0],after['players'][0]
      assert {ident,*[card['id'] for card in old['deck'][:f['e']['plan']['amount']]]} <= {card['id'] for card in new['hand']}
      assert not any(card['id']==ident for card in new['discard'])
      assert new['turnLimits']['supporterUsed']
     else:
      assert f['printedDamageEvents'] and all(event in events for event in f['printedDamageEvents'])
      if m=='ATTACK_NAMED_STADIUM_SPREAD':
       bench={card['id'] for card in before['players'][1]['bench']}
       assert bench and bench=={event['details']['targetInstanceId'] for event in f['printedDamageEvents']
                               if event['details'].get('amount')==f['e']['plan']['amount']
                               and event['details'].get('targetInstanceId') in bench}
    if m=='MASS_BOARD_BONUS' and f['e']['plan'].get('discardStadium'):
     stadium_id=before['stadium']['id']
     owner=next(side for side in after['players'] if side['id']==before['stadiumOwner'])
     assert after['stadium'] is None and any(card['id']==stadium_id for card in owner['discard'])
     assert any(event.get('details',{}).get('fromZone')=='stadium' and stadium_id in event['details'].get('cardIds',[]) for event in events)
    if m=='ATTACK_OPTIONAL_RECOIL_BONUS':
     assert option['action']['selections']['recoilBonus']==['accept-recoil']
     plan=f['e']['plan'];holder=before['players'][0]['active'];resolved=after['players'][0]
     if plan.get('consequence')=='lock':
      assert resolved['active']['id']==holder['id']
      assert resolved['active']['referenceCannotAttackTurn']==before['turnNumber']+2
     elif plan.get('consequence')=='return':
      stack={c['id'] for c in [holder,*holder['energyCards'],*holder.get('tools',[]),*holder.get('evolutionCards',[])]}
      assert stack<={c['id'] for c in resolved['deck']}
      assert not resolved['active'] or resolved['active']['id']!=holder['id']
      assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' and not ev['details'].get('reference') for ev in events)
     else:
      assert any(event.get('details',{}).get('command')=='DAMAGE' and event['details'].get('targetInstanceId')==holder['id']
                 and event['details'].get('amount')==plan['recoil'] for event in events)
    if m=='ATTACK_SPREAD_DAMAGE' and (f['e']['plan'].get('requiresDamage') or f['e']['plan'].get('prizeUnit')):
     plan=f['e']['plan'];other=before['players'][1]
     expected={mon['id']:(6-other['prizes'])*plan['prizeUnit'] for mon in other['bench']} if plan.get('prizeUnit') else {
      mon['id']:plan['amount'] for mon in other['bench'] if mon['id'] in option['action']['targetIds'] and mon['damage']>0}
     actual={event['details']['targetInstanceId']:event['details']['amount'] for event in events
             if event.get('details',{}).get('command')=='DAMAGE'
             and event['details'].get('targetInstanceId') in {mon['id'] for mon in other['bench']}}
     assert expected and expected==actual
    if m=='ATTACK_GUARDED_DAMAGE':
     assert f['printedDamageEvents'] and all(event in events for event in f['printedDamageEvents'])
     assert not any(event.get('details',{}).get('command')=='ATTACK_FAILED' for event in events)
     if f['e']['plan'].get('discardStadium'):
      stadium_id=before['stadium']['id']
      discard=next(i for i,event in enumerate(events) if event.get('details',{}).get('fromZone')=='stadium'
                   and stadium_id in event['details'].get('cardIds',[]))
      assert any(event in events[discard+1:] for event in f['printedDamageEvents'])
    if m=='ATTACK_MOVE_BENCH_COUNTERS':
     plan=f['e']['plan'];moves=option['action'];own=before['players'][0];other=before['players'][1]
     source=next(card for card in own['bench'] if card['id']==moves['selections']['counterSource'][0])
     target=other['active']['id'] if plan['targetActive'] else moves['targetIds'][0]
     assert source['damage']>0
     assert next(card for card in after['players'][0]['bench'] if card['id']==source['id'])['damage']==0
     assert any(event.get('details',{}).get('command')=='MOVE_DAMAGE_COUNTERS'
                and event['details'].get('sourceInstanceId')==source['id']
                and event['details'].get('targetInstanceId')==target
                and event['details'].get('counterCount')==source['damage']//10 for event in events)
    if m=='ATTACK_SPREAD_DAMAGE' and f['e']['plan'].get('counterUnit'):
     target=option['action']['targetIds'][0]
     expected=[event for event in f['printedDamageEvents'] if event['details'].get('targetInstanceId')==target]
     assert len(expected)==1 and expected[0] in events
    if m=='ATTACK_RECYCLE_BASIC_ENERGY':
     plan=f['e']['plan'];own=before['players'][0]
     ids=[card['id'] for card in own['discard'] if card['kind']=='energy' and not card.get('isSpecial') and card['energyType']==plan['type']]
     actual=[event.get('details',{}) for event in events]
     reveal=next(i for i,event in enumerate(actual) if event.get('command')=='REVEAL' and event.get('cardIds')==ids)
     returned=next(i for i,event in enumerate(actual) if event.get('command')=='RETURN_TO_DECK' and event.get('cardIds')==ids)
     assert reveal<returned and any(event.get('command')=='SHUFFLE_DECK' and not event.get('reference') for event in actual[returned+1:])
     assert set(ids)<={card['id'] for card in after['players'][0]['deck']}
     if plan['counters']:
      assert any(event.get('command')=='PLACE_DAMAGE_COUNTERS' and event.get('targetInstanceId')==option['action']['targetIds'][0]
                 and event.get('counterCount')==len(ids)*plan['unit'] for event in actual[reveal+1:returned])
    if m=='ATTACK_DISCARD_OPPONENT_ATTACHMENTS':
     plan=f['e']['plan'];other=before['players'][1]
     expected={card['id'] for mon in [other['active'],*other['bench']] for card in
               [*(card for card in mon['energyCards'] if card.get('isSpecial')),*(mon['tools'] if plan['tools'] else [])]}
     actual={ident for event in events if event.get('details',{}).get('command')=='DISCARD' and event['details'].get('fromZone')=='attached'
             for ident in event['details']['cardIds']}
     assert expected and expected==actual and actual<={card['id'] for card in after['players'][1]['discard']}
    if m=='ATTACK_OPTIONAL_ENERGY_BONUS':
     plan=f['e']['plan'];own=before['players'][0];resolved=after['players'][0];sel=option['action']['selections']
     picked=([c['id'] for c in own['active']['energyCards']] if sel['mode']==['bonus'] else []) if plan['all'] else sel['energy']
     assert set(picked)<={c['id'] for c in resolved[plan['destination']]}
     assert [c['id'] for c in resolved['active']['energyCards']]==[c['id'] for c in own['active']['energyCards'] if c['id'] not in picked]
     assert sum(ev.get('details',{}).get('command')=='SHUFFLE_DECK' and not ev.get('details',{}).get('reference') for ev in events)==int(bool(picked) and plan['destination']=='deck')
    if m=='INSPECTED_OPPONENT_HAND_TRANSFER':
     plan=f['e']['plan'];other=before['players'][1];resolved=after['players'][1]
     picked=option['action']['selections']['opponentCards']
     assert picked and set(picked)<={c['id'] for c in other['hand']}
     draw_count=1 if after['turnNumber']>before['turnNumber'] and after['turnPlayer']=='ai' and other['deck'] else 0
     assert [c['id'] for c in resolved['hand']]==[c['id'] for c in other['hand'] if c['id'] not in picked]+[c['id'] for c in other['deck'][:draw_count]]
     assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('privateTo')=='you' and ev['details'].get('cardIds')==[c['id'] for c in other['hand']] for ev in events)
     if plan['destination']=='discard': assert set(picked)<={c['id'] for c in resolved['discard']}
     elif plan['destination']=='bench':
      assert [c['id'] for c in resolved['bench']]==[c['id'] for c in other['bench']]+picked
      assert all(c['entryWindow']==-1 for c in resolved['bench'] if c['id'] in picked)
      assert await page.evaluate("(p)=>p.cards.every(c=>{const r=Pokeca.getReferenceEffectRecord(c);return r?.facts.basic&&(p.hp===null||r.facts.hp<=p.hp)})",{'cards':[c for c in other['hand'] if c['id'] in picked],'hp':plan.get('maxHp')})
     else: assert [c['id'] for c in resolved['deck']]==[c['id'] for c in other['deck'][draw_count:]]+picked
    if f.get('ironMove'):
     move=f['ironMove'];own=before['players'][0];resolved=after['players'][0]
     energy=move['energyId'];target=move['targetId']
     assert any(c['id']==energy for c in own['active']['energyCards'])
     assert not any(c['id']==energy for c in resolved['active']['energyCards'])
     assert any(c['id']==energy for mon in resolved['bench'] if mon['id']==target for c in mon['energyCards'])
     if f.get('conditionalScope'):
      assert f['conditionalScope']['legalPositiveTriggerVerified'] is False
      assert await page.evaluate("name=>!Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records.some(r=>r.name.normalize('NFKC').replace(/\s+/g,'')===name)",f['conditionalScope']['dependency'])
    if m=='ATTACK_BASIC_ENERGY_MOVE':
     own=before['players'][0];resolved=after['players'][0]
     energy=option['action']['selections']['energy'][0];target=option['action']['selections']['attachTo'][0]
     assert any(c['id']==energy and not c.get('isSpecial') for c in own['active']['energyCards'])
     assert not any(c['id']==energy for c in resolved['active']['energyCards'])
     assert any(c['id']==energy for mon in resolved['bench'] if mon['id']==target for c in mon['energyCards'])
    if m=='SCALED_ATTACK_DAMAGE' and f['e']['plan'].get('metric') in ('opponentHandTrainerCount','opponentHandEnergyCount'):
     assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('privateTo')=='you' and ev['details'].get('cardIds')==[c['id'] for c in before['players'][1]['hand']] for ev in events)
    if m in ('ABILITY_TYPED_COST_DRAW_LIMIT','SUPPORTER_NON_RULE_DISCARD_DRAW'):
     plan=f['e']['plan'];own=before['players'][0];resolved=after['players'][0]
     picked=set(option['action']['selections']['discard'])
     assert picked and picked<={c['id'] for c in resolved['discard']}
     remaining=len(own['hand'])-(len(picked)+1 if m=='SUPPORTER_NON_RULE_DISCARD_DRAW' else (1 if plan['zone']=='hand' else 0))
     amount=len(picked)*plan['unit'] if m=='SUPPORTER_NON_RULE_DISCARD_DRAW' else (plan.get('amount') or max(0,plan['limit']-remaining))
     assert len(resolved['hand'])==remaining+min(amount,len(own['deck']))
     assert [c['id'] for c in resolved['deck']]==[c['id'] for c in own['deck'][amount:]]
    if m=='ATTACK_RESET_HAND':
     own=before['players'][0]
     assert len(after['players'][0]['hand'])==min(f['e']['plan']['amount'],len(own['hand'])+len(own['deck']))
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
    if m=='MASS_MILL_COUNT_DAMAGE':
     plan=f['e']['plan']
     for i in ([0,1] if plan['scope']=='both' else [0]):
      side=before['players'][i]
      discarded=[c['id'] for c in side['deck'][:plan['limit']]]
      assert set(discarded)<={c['id'] for c in after['players'][i]['discard']}
      assert any(ev.get('details',{}).get('command')=='DISCARD' and ev['details'].get('fromZone')=='deck' and ev['details'].get('playerId')==side['id'] and ev['details'].get('cardIds')==discarded for ev in events)
     assert f['printedDamageEvents']
     assert all(event in events for event in f['printedDamageEvents'])
    if m=='ATTACK_DISCARD_OWN_DECK_TOP':
     own=before['players'][0]
     discarded=[card['id'] for card in own['deck'][:f['e']['plan']['amount']]]
     assert set(discarded)<={card['id'] for card in after['players'][0]['discard']}
     assert any(ev.get('details',{}).get('command')=='DISCARD' and ev['details'].get('fromZone')=='deck'
                and ev['details'].get('cardIds')==discarded for ev in events)
    if m in ('ATTACK_DISABLE_DEFENDER','ATTACK_WEAKEN_DEFENDER'):
     previous=before['players'][1]['active']
     opponent=after['players'][1]
     targets=[card for card in [opponent['active'],*opponent['bench']] if card and card['id']==previous['id']]
     if targets and m=='ATTACK_DISABLE_DEFENDER':
      assert targets[0]['referenceCannotAttackTurn']==before['turnNumber']+1
     elif targets:
      assert targets[0]['referenceOutgoingDamagePenalty']=={'turn':before['turnNumber']+1,'amount':f['e']['plan']['amount']}
     else:
      assert previous['id'] in [card['id'] for card in opponent['discard']]
    if (trigger or f['e'])['plan']['mechanic']=='ATTACK_DISCARD_BENCH_ENERGY_BONUS':
     picked=set(option['action']['selections']['energy'])
     assert len(picked)==(trigger or f['e'])['plan']['maxDiscard']
     own_before,own_after=before['players'][0],after['players'][0]
     before_attached={energy['id'] for card in own_before['bench'] for energy in card['energyCards']}
     after_attached={energy['id'] for card in own_after['bench'] for energy in card['energyCards']}
     assert picked<=before_attached and after_attached==before_attached-picked
     assert picked<={card['id'] for card in own_after['discard']}
    if m=='ATTACK_DISCARD_STADIUM':
     assert before['stadium'] and after['stadium'] is None
     owner=next(side for side in after['players'] if side['id']==before['stadiumOwner'])
     assert before['stadium']['id'] in {card['id'] for card in owner['discard']}
    if m=='EXCITE_DIVE':
     assert hand_ability
     before_source=next(card for card in before['players'][0]['hand'] if card['id']==ident)
     entered=next(card for card in after['players'][0]['bench'] if card['id']==ident)
     assert entered['validationReference']['officialCardId']==r['officialCardId']
     assert entered['stage']==before_source['stage']
     assert all(card['id']!=ident for card in after['players'][0]['hand'])
    if m=='PASSIVE_OPPONENT_RETREAT_INCREASE':
     other=before['players'][1]['active']
     printed=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c).facts.retreatCost",other)
     assert other['retreatCost']==printed+f['e']['plan']['amount']
     assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
    if m=='PASSIVE_DYNAMIC_MAX_HP':
     source=before['players'][0]['active'];plan=f['e']['plan']
     if plan['mode']=='opponentPrizes':
      count=6-len(before['players'][1]['prizeCards'])
     elif plan['mode']=='specialAttached':
      special={energy['id'] for energy in source['energyCards'] if energy['kind']=='energy' and energy.get('isSpecial')}
      assert special
      count=1
      current=after['players'][0]['active']
      assert current['id']==source['id']
      retained={energy['id'] for energy in current['energyCards'] if energy['kind']=='energy' and energy.get('isSpecial')}
      assert retained<=special
      assert current['hp']==r['facts']['hp']+plan['amount']*bool(retained)
     else:
      count=sum(1 for energy in source['energyCards'] if not energy.get('isSpecial') and energy.get('energyType')==plan['type'])
     assert count>0
     if plan['mode']=='energyThreshold':assert count>=plan['threshold']
     bonus=plan['amount']*(int(count>=plan['threshold']) if plan['mode']=='energyThreshold' else count)
     assert source['hp']==r['facts']['hp']+bonus
    if m in ('PASSIVE_EMPTY_ENERGY_RETREAT','PASSIVE_TYPED_TEAM_RETREAT'):
     source=before['players'][0]['active']
     assert source['energyCards']
     assert source['retreatCost']==(r['facts']['retreatCost'] if m=='PASSIVE_EMPTY_ENERGY_RETREAT' else 0)
     if m=='PASSIVE_TYPED_TEAM_RETREAT':
      assert any(card.get('energyType')==f['e']['plan']['energyType'] and not card.get('isSpecial') for card in source['energyCards'])
     if m=='PASSIVE_EMPTY_ENERGY_RETREAT':
      own=after['players'][0]
      current=next((card for card in [own['active'],*own['bench']] if card and card['id']==source['id']),None)
      if current and not current['energyCards']:assert current['retreatCost']==0
    if m=='COIN_UNTIL_TAILS_MILL':
     flips=[ev['details']['heads'] for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP' and isinstance(ev['details'].get('heads'),bool)]
     assert flips and flips[-1] is False and all(flips[:-1])
     enemy=before['players'][1]
     expected=[card['id'] for card in enemy['deck'][:len(flips)-1]]
     discarded=[ident for ev in events if ev.get('details',{}).get('command')=='DISCARD' and ev['details'].get('fromZone')=='deck' and ev['details'].get('owner')==enemy['id'] for ident in ev['details']['cardIds']]
     assert discarded==expected
     assert all(any(card['id']==ident for card in after['players'][1]['discard']) for ident in expected)
    if m=='COIN_UNTIL_TAILS_DAMAGE':
     flips=[ev['details']['heads'] for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP' and 'heads' in ev['details']]
     assert flips and flips[-1] is False and all(flips[:-1])
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and 'targetInstanceId' in ev['details'] for ev in events)
    if m=='COIN_PARALYZE_ATTACK':
     # An actual RNG result and its immutable reference-command audit are separate
     # COIN_FLIP history entries; count only resolved results as real coin tosses.
     flip_entries=[ev.get('details',{}) for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP']
     flips=[entry for entry in flip_entries if isinstance(entry.get('heads'),bool)]
     audit=[entry for entry in flip_entries if entry.get('reference') is True and entry.get('sourceOfficialCardId')==r['officialCardId'] and entry.get('effectId')==f['e']['effectId']]
     assert len(flips)==1 and len(audit)==1, {'print':r['officialCardId'],'flipEntries':flip_entries,'events':events}
     assert (after['players'][1]['active'].get('statusCondition')=='PARALYZED')==flips[0]['heads']
    if m=='ATTACK_NAMED_DISCARD_BENCH':
     selected=option['action']['selections']['cards'];own=before['players'][0]
     plan=f['e']['plan']
     bench_limit=await page.evaluate("""g=>{
      const rec=c=>Pokeca.getReferenceEffectRecord(c),p=g.players[0];
      return rec(g.stadium)?.mainPlan?.mechanic==='STADIUM_ZERO_AREA'&&[p.active,...p.bench].some(c=>rec(c)?.facts?.teraBenchProtection===true)?8:5;
     }""",before)
     assert 0<len(selected)<=min(plan['limit'],bench_limit-len(own['bench']))
     assert len(selected)==len(set(selected))
     source=[c for c in own['discard'] if c['id'] in selected]
     assert len(source)==len(selected)
     printed=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c))",source)
     assert all(c['kind']=='pokemon' for c in source)
     assert all(c and c['category']=='pokemon' and c['facts']['basic'] is True for c in printed)
     if plan.get('required'):assert len(selected)==1
     if plan.get('maxHp') is not None:assert all(c['facts']['hp']<=plan['maxHp'] for c in printed)
     if not plan.get('basicAny') and plan.get('name'):assert all(c['name']==plan['name'] for c in printed)
     assert plan.get('basicAny') or plan.get('name') or plan.get('maxHp') is not None
     assert set(selected)<={c['id'] for c in after['players'][0]['bench']}
     assert not set(selected)&{c['id'] for c in after['players'][0]['discard']}
     assert all(any(ev.get('details',{}).get('command')=='BENCH_FROM_ZONE' and ident in ev['details'].get('cardIds',[]) for ev in events) for ident in selected)
    if m=='SEARCH_BASIC_TO_BENCH_ATTACK':
     selected=option['action']['selections']['cards']
     assert 0<len(selected)<=f['e']['plan']['limit']
     bench_ids={card['id'] for card in after['players'][0]['bench']}
     deck_ids={card['id'] for card in after['players'][0]['deck']}
     assert set(selected)<=bench_ids and set(selected).isdisjoint(deck_ids)
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
     if f['e']['plan'].get('trainer'):
      assert option['action']['type']=='play_item'
      assert any(c['id']==option['action']['cardId'] for c in after['players'][0]['discard'])
      assert after['players'][1]['active']['damage']==before['players'][1]['active']['damage']
      assert after['turnPlayer']==before['turnPlayer']
      assert not any(ev['type']=='attack' for ev in events)
      source=[c for c in before['players'][0]['deck'] if c['id'] in selected]
      printed=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c))",source)
      assert all(c['facts']['basic'] and (not f['e']['plan'].get('team') or c['name'].startswith(f['e']['plan']['team']+'の')) for c in printed)
    if m=='BASIC_ENERGY':
     own=after['players'][0]
     target=option['action']['target']
     pokemon=own['active'] if target=='active' else own['bench'][target]
     assert any(card['id']==ident and card['validationReference']['officialCardId']==r['officialCardId']
                for card in pokemon['energyCards'])
     assert all(card['id']!=ident for card in own['hand'])
    if m=='DISCARD_TO_SEARCH_DISTINCT_CATEGORIES':
     own=after['players'][0]
     selections=option['action']['selections']
     plan=f['e']['plan']
     if plan.get('discardAll'):
      assert 'discard' not in selections and not any(req['key']=='discard' for req in option['requests'])
      original={c['id'] for c in before['players'][0]['hand']}
      assert ident in original
      assert original<={c['id'] for c in own['discard']}
      assert {c['id'] for c in own['hand']}==set(selections['cards'])
      assert original.isdisjoint(c['id'] for c in own['hand'])
      assert any(ev.get('details',{}).get('command')=='DISCARD' and ev['details'].get('fromZone')=='hand' and set(ev['details'].get('cardIds',[]))==original-{ident} for ev in events)
      request=next(req for req in option['requests'] if req['key']=='cards')
      categories={c['id']:c['searchCategory'] for c in request['candidates']}
      chosen=selections['cards']
      assert len(chosen)==len(set(chosen)) and set(chosen)<={c['id'] for c in before['players'][0]['deck']}
      selected_categories=[categories[c] for c in chosen]
      assert len(selected_categories)==len(set(selected_categories)) and set(selected_categories)<=set(plan['categories'])
     else:
      assert len(selections['discard'])==plan['cost']
      assert {ident,*selections['discard']}<={card['id'] for card in own['discard']}
     assert set(selections['cards'])<={card['id'] for card in own['hand']}
     assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('cardIds')==selections['cards'] for ev in events)
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
    if m=='ACTIVE_TOP_SUPPORTER_SEARCH':
     chosen=option['action']['selections']['cards']
     assert len(chosen)==1 and len(option['requests'][0]['inspection']['cards'])==6
     assert any(card['id']==chosen[0] and card['cardType']=='SUPPORTER' for card in before['players'][0]['deck'][:6])
     assert any(card['id']==chosen[0] for card in after['players'][0]['hand'])
     assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('cardIds')==chosen for ev in events)
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
    if m=='SEARCH_REVEAL_TO_HAND_ATTACK':
     selected=option['action']['selections']['cards']
     assert 0<len(selected)<=f['e']['plan']['limit']
     assert set(selected)<={card['id'] for card in after['players'][0]['hand']}
     assert set(selected).isdisjoint(card['id'] for card in after['players'][0]['deck'])
     revealed=any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('cardIds')==selected for ev in events)
     assert revealed==f['e']['plan'].get('reveal',True)
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
    if m=='ATTACK_ACCELERATE_BASIC_ENERGY':
     plan=f['e']['plan']
     choices=option['action']['selections']
     selected=choices['energy']
     target_id=before['players'][0]['active']['id'] if plan['target']=='self' else choices['attachTo'][0]
     old=before['players'][0]
     new=after['players'][0]
     target=next(c for c in [new['active'],*new['bench']] if c and c['id']==target_id)
     assert 0<len(selected)<=plan['limit']
     assert set(selected)<={c['id'] for c in old[plan['zone']]}
     assert set(selected).isdisjoint(c['id'] for c in new[plan['zone']])
     assert set(selected)<={c['id'] for c in target['energyCards']}
     for ident in selected:
      assert any(ev.get('details',{}).get('command')=='ATTACH_ENERGY' and ev['details'].get('energyId')==ident and ev['details'].get('targetInstanceId')==target_id and ev['details'].get('fromZone')==plan['zone'] for ev in events)
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)==(plan['zone']=='deck')
    if m=='DISCARD_ALL_SELF_ENERGY_ATTACK':
     before_ids={card['id'] for card in before['players'][0]['active'].get('energyCards',[])}
     assert before_ids
     assert not after['players'][0]['active'].get('energyCards',[])
     assert before_ids.issubset({card['id'] for card in after['players'][0]['discard']})
    if m=='DISCARD_ONE_SELF_ENERGY_ATTACK':
     chosen=option['action']['selections']['energy']
     assert len(chosen)==1
     own=before['players'][0]['active']
     assert chosen[0] in {card['id'] for card in own['energyCards']}
     discards=[ev['details']['cardIds'] for ev in events if ev.get('details',{}).get('command')=='DISCARD'
               and ev['details'].get('sourceInstanceId')==own['id'] and 'cardIds' in ev['details']]
     assert discards==[chosen]
     assert chosen[0] in {card['id'] for card in after['players'][0]['discard']}
    if m=='RETREAT_LOCK_ATTACK':
     defender=after['players'][1]['active']
     assert defender['id']==before['players'][1]['active']['id']
     assert defender['referenceCannotRetreatTurn']==before['turnNumber']+1
     assert await page.evaluate("!Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'ai').actions.some(a=>a.type==='retreat')")
    if m=='ATTACK_DAMAGE_REDUCTION':
     state=after['players'][0]['active']['referenceDamageReduction']
     assert state=={'turn':before['turnNumber']+1,'amount':f['e']['plan']['amount']}
    if m=='RECOIL_DAMAGE':
     plan=f['e']['plan'];initial=before['players'][0]['active']['damage']
     recoil=initial//10*plan['perCounter'] if 'perCounter' in plan else plan['amount']
     assert after['players'][0]['active']['damage']==initial+recoil
    if m=='HEAL_SELF_ATTACK':assert after['players'][0]['active']['damage']==max(0,before['players'][0]['active']['damage']-f['e']['plan']['amount'])
    if m in ('ABILITY_DISCARD_DRAW','ABILITY_ATTACH_SELF_DRAW'):
     plan=f['e']['plan']
     own,resolved=before['players'][0],after['players'][0]
     key='discard' if m=='ABILITY_DISCARD_DRAW' else 'energy'
     selected=option['action']['selections'][key]
     assert len(selected)==(plan['cost'] if key=='discard' else 1)
     assert set(selected)<={card['id'] for card in own['hand']}
     if plan.get('bottom'):
      assert key=='discard'
      source_deck=[card['id'] for card in own['deck']]+selected
      draw_count=min(len(source_deck),max(0,plan['limit']-len(own['hand'])+len(selected)))
      drawn=source_deck[:draw_count]
      assert [card['id'] for card in resolved['deck']]==source_deck[draw_count:]
      assert [card['id'] for card in resolved['hand']]==[card['id'] for card in own['hand'] if card['id'] not in selected]+drawn
      assert any(ev.get('details',{}).get('command')=='RETURN_TO_DECK' and ev['details'].get('position')=='bottom' and ev['details'].get('cardIds')==selected for ev in events)
      assert not any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
     else:
      assert not set(selected)&{card['id'] for card in resolved['hand']}
      drawn=[card['id'] for card in own['deck'][:plan['amount']]]
      assert set(drawn)<={card['id'] for card in resolved['hand']}
     if key=='discard':
      if not plan.get('bottom'):assert set(selected)<={card['id'] for card in resolved['discard']}
     else:
      source=next(card for card in [resolved['active'],*resolved['bench']] if card and card['id']==ident)
      assert selected[0] in {card['id'] for card in source['energyCards']}
      assert own['normalEnergyAttached']==resolved['normalEnergyAttached']
    if m=='TRAINER_TOP_SELECT_DISCARD':
     plan=f['e']['plan'];own=before['players'][0];resolved=after['players'][0]
     top=own['deck'][:plan['limit']];picked=set(option['action']['selections']['cards'])
     assert len(picked)==min(plan['amount'],len(top))
     assert picked<={c['id'] for c in top}
     assert picked<={c['id'] for c in resolved['hand']}
     assert ({c['id'] for c in top}-picked)<={c['id'] for c in resolved['discard']}
     assert [c['id'] for c in resolved['deck']]==[c['id'] for c in own['deck'][len(top):]]
     assert not any(ev.get('details',{}).get('command') in ('REVEAL','SHUFFLE_DECK') and not ev.get('details',{}).get('reference') for ev in events)
    if m in ('TRAINER_TOP_TYPED_SEARCH','TRAINER_TOP_POKEMON_TRAINER'):
     plan=f['e']['plan']
     picked=set(option['action']['selections']['cards'])
     assert picked<={card['id'] for card in before['players'][0]['deck'][:plan['limit']]}
     assert picked<={card['id'] for card in after['players'][0]['hand']}
     assert {card['id'] for card in after['players'][0]['deck']}=={card['id'] for card in before['players'][0]['deck']}-picked
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)
    if m=='ATTACK_DISCARD_TOOL_BEFORE_DAMAGE':
     tools={card['id'] for card in before['players'][1]['active']['tools']}
     assert tools and tools<={card['id'] for card in after['players'][1]['discard']}
     discard_index=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='DISCARD' and tools<=set(ev['details'].get('cardIds',[])))
     damage_index=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==before['players'][1]['active']['id'])
     assert discard_index<damage_index
    if m=='RECOVER_NON_RULE_AND_ENERGY':
     picked=set(option['action']['selections']['cards'])
     assert picked<={card['id'] for card in after['players'][0]['hand']}
     assert not picked&{card['id'] for card in after['players'][0]['discard']}
    if m=='HEAL_LOW_HP_FULL':
     picked=option['action']['selections']['cards'][0]
     mon=next(c for c in [after['players'][0]['active'],*after['players'][0]['bench']] if c and c['id']==picked)
     assert mon['damage']==0
    if m in ('ATTACK_EVOLUTION_BONUS_DISCARD','ATTACK_PRIZE_BONUS_DISCARD'):
     chosen=option['action'].get('selections',{}).get('energy',[]) if m=='ATTACK_PRIZE_BONUS_DISCARD' else [card['id'] for card in before['players'][0]['active']['energyCards']] if before['players'][1]['active']['stage']>0 else []
     assert set(chosen)<={card['id'] for card in after['players'][0]['discard']}
     assert not set(chosen)&{card['id'] for card in after['players'][0]['active']['energyCards']}
    if m=='TRAINER_DISCARD_SPECIAL_ENERGY':
     picked=option['action']['selections']['energy']
     assert len(picked)==1
     assert any(card['id']==picked[0] and card['isSpecial'] for mon in [before['players'][1]['active'],*before['players'][1]['bench']] for card in mon['energyCards'])
     assert picked[0] in {card['id'] for card in after['players'][1]['discard']}
    if m=='ATTACK_BASIC_DAMAGE_PROTECTION':
     assert after['players'][0]['active']['referenceBasicDamageProtection']=={'turn':before['turnNumber']+1,'exceptType':f['e']['plan']['exceptType']}
    if m=='DECK_ORDER_SELECT':
     plan=f['e']['plan'];i=0 if plan['side']=='own' else 1
     chosen=option['action']['selections']['cards'];original=[card['id'] for card in before['players'][i]['deck']];result=[card['id'] for card in after['players'][i]['deck']]
     count=min(plan['count'],len(original))
     assert len(chosen)==count
     owner=before['players'][i];resolved=after['players'][i];drawn=[]
     shuffled=plan.get('peekShuffle') and option['action']['selections'].get('peekShuffle')==['shuffle']
     if not plan['search'] and i==1 and option['action']['type']=='attack_turn' and after['turnPlayer']==owner['id'] and len(result)==len(original)-1:
      if shuffled:
       drawn=[card['id'] for card in resolved['hand'] if card['id'] not in {c['id'] for c in owner['hand']}]
       assert len(drawn)==1
      else:
       drawn=[chosen[0]]
       assert drawn[0] not in [card['id'] for card in owner['hand']]
       assert drawn[0] in [card['id'] for card in resolved['hand']]
     assert sorted(result+drawn)==sorted(original)
     if plan['search']:assert result[:count]==chosen
     elif not shuffled:assert result==(chosen+original[count:])[len(drawn):]
     assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' for ev in events)==bool(plan['search'] or shuffled)
     if plan.get('peekShuffle'):
      assert chosen==original[:count]
      assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('privateTo')=='you'
                 and ev['details'].get('cardIds')==chosen for ev in events)
     assert any(ev.get('details',{}).get('command')=='RETURN_TO_DECK' and ev['details'].get('position')=='top' and ev['details'].get('playerId')==owner['id'] and ev['details'].get('cardIds')==chosen for ev in events)
    if m=='SUPPORTER_ORDERED_BOTTOM_DRAW':
     action=option['action'];chosen=action['selections']['cards'];plan=f['e']['plan']
     own=before['players'][0];resolved=after['players'][0]
     assert len(chosen)==plan['count']
     assert [c['id'] for c in resolved['deck']]==[c['id'] for c in own['deck'][plan['draw']:]]+chosen
     assert [c['id'] for c in resolved['hand']]==[c['id'] for c in own['hand'] if c['id']!=action['cardId'] and c['id'] not in chosen]+[c['id'] for c in own['deck'][:plan['draw']]]
    if m=='STADIUM_STAGE_HP':
     plan=f['e']['plan']
     assert after['stadium']['id']==option['action']['cardId']
     for side in (0,1):
      old=[c for c in [before['players'][side]['active'],*before['players'][side]['bench']] if c]
      stages=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c).facts.stage)",old)
      assert plan['stage'] in stages and any(s!=plan['stage'] for s in stages)
      new=[c for c in [after['players'][side]['active'],*after['players'][side]['bench']] if c]
      for old_mon,stage in zip(old,stages):
       mon=next(n for n in new if n['id']==old_mon['id'])
       assert mon['hp']==old_mon['hp']+(plan['amount'] if stage==plan['stage'] else 0)
       assert mon['damage']==old_mon['damage']
    if m=='TOOL_STATUS_ATTACK_BOOST':
     plan=f['e']['plan'];holder=after['players'][0]['active'];target=after['players'][1]['active']
     assert holder['statusCondition']==plan['holderStatus']
     assert any(card['id']==ident for card in holder['tools'])
     printed=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)",holder)
     idx=next(i for i,a in enumerate(printed['attacks']) if a.get('plan',{}).get('mechanic')=='VANILLA_DAMAGE' and int(a['damage'])>0)
     opts=await page.evaluate("id=>PokecaMobile.port.getPokemonActions('you',id)",holder['id'])
     attack=next(o for o in opts if o['kind']=='attack' and o['action']['attackIndex']==idx)
     await page.locator(f'#self-active [data-card-id="{holder["id"]}"]').tap()
     await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
     attack_button=page.locator(f'#attack-actions [data-action-kind="attack"][data-attack-index="{idx}"]')
     assert await attack_button.is_enabled(), 'STATUS_TOOL_ATTACK_NOT_ENABLED'
     await attack_button.tap()
     await select_effect_targets(page,attack)
     n=len(after['history'])
     await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=n,timeout=12000)
     if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
     await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=n)
     after=await snap()
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==target['id'] and ev['details'].get('amount')==int(printed['attacks'][idx]['damage'])+plan['amount'] for ev in after['history'][n:])
    if m=='TOOL_NAMED_TEAM_MAX_HP':
     target=option['action']['targetInstanceId']
     old=next(c for c in [before['players'][0]['active'],*before['players'][0]['bench']] if c['id']==target)
     mon=next(c for c in [after['players'][0]['active'],*after['players'][0]['bench']] if c['id']==target)
     plan=f['e']['plan']
     name=await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c).name",old)
     assert name.startswith(plan['team']+'の')
     assert mon['hp']==old['hp']+plan['amount'] and mon['damage']==old['damage']
    if m=='TOOL_LOW_HP_RETREAT_DISCOUNT':
     target=option['action']['targetInstanceId']
     old=next(c for c in [before['players'][0]['active'],*before['players'][0]['bench']] if c['id']==target)
     mon=next(c for c in [after['players'][0]['active'],*after['players'][0]['bench']] if c['id']==target)
     plan=f['e']['plan']
     assert mon['retreatCost']==(0 if old['hp']-old['damage']<=plan['threshold'] else max(0,old['retreatCost']-plan['amount']))
    if m=='PASSIVE_IGNORE_ACTIVE_DEFENSE':
     defender=before['players'][1]['active']
     assert defender['referenceProtection']['opponentTurn']==before['turnNumber']
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==defender['id'] and ev['details'].get('amount',0)>0 for ev in events)
    if m=='SUPPORTER_ROCKET_SWITCH_BOTH':
     assert before['players'][0]['active']['name'].startswith('ロケット団の')
     assert after['players'][0]['active']['name'].startswith('ロケット団の')
     assert before['players'][0]['active']['id']!=after['players'][0]['active']['id']
     if before['players'][1]['bench']:
      assert before['players'][1]['active']['id']!=after['players'][1]['active']['id']
    if m=='SUPPORTER_BASIC_SWITCH_CONFUSE':
     assert before['players'][1]['active']['id']!=after['players'][1]['active']['id']
     assert after['players'][1]['active']['basic'] and after['players'][1]['active']['statusCondition']=='CONFUSED'
    if m=='SUPPORTER_SWITCH_EX_HEAL':
     old=before['players'][0]['active'];new=next(c for c in after['players'][0]['bench'] if c['id']==old['id'])
     assert old['name'].endswith('ex') and new['damage']==max(0,old['damage']-f['e']['plan']['amount'])
    if m=='PASSIVE_ACTIVE_HIT_RETALIATION':
     defender=before['players'][1]['active'];attacker=before['players'][0]['active'];plan=f['e']['plan']
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==defender['id'] and ev['details'].get('amount',0)>0 for ev in events)
     reactions=[ev['details'] for ev in events if ev.get('details',{}).get('mechanic')=='PASSIVE_ACTIVE_HIT_RETALIATION' and ev['details'].get('effectId')==f['e']['effectId']]
     assert len(reactions)==1 and reactions[0]['targetInstanceId']==attacker['id']
     if plan.get('mode')=='coinKnockout':
      reaction=reactions[0]
      assert reaction['command']=='COIN_FLIP' and isinstance(reaction['heads'],bool)
      assert reaction['sourceInstanceId']==defender['id']
      assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==defender['id'] and ev['details'].get('amount',0)>=defender['hp']-defender['damage'] for ev in events)
      direct=[ev['details'] for ev in events if ev.get('details',{}).get('mechanic')==m and ev['details'].get('command')=='ADD_STATE' and ev['details'].get('directKnockout') and ev['details'].get('targetInstanceId')==attacker['id']]
      assert len(direct)==int(reaction['heads'])
     elif plan.get('status'):
      assert reactions[0]['status']==plan['status']
     else:
      expected=plan['counterCount']
      if plan.get('mode')=='energy':
       assert not any(c.get('isSpecial') for c in defender['energyCards']), 'RETALIATION_SPECIAL_ENERGY_CONFOUND'
       units=sum(c['kind']=='energy' and c.get('energyType')==plan['type'] for c in defender['energyCards'])
       assert units>0
       expected*=units
      assert reactions[0]['counterCount']==expected
      assert any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==attacker['id'] and ev['details'].get('counterCount')==expected for ev in events)
    if m in ('PASSIVE_COIN_DAMAGE_GUARD','PASSIVE_COIN_KO_SURVIVAL'):
     defender=before['players'][1]['active']
     survivor=after['players'][1]['active']
     assert survivor and survivor['id']==defender['id']
     assert any(ev.get('details',{}).get('mechanic')==m and ev['details'].get('effectId')==f['e']['effectId'] and ev['details'].get('heads') is True for ev in events)
     hits=[ev['details']['amount'] for ev in events if ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==defender['id']]
     assert hits
     if m=='PASSIVE_COIN_DAMAGE_GUARD':assert hits[0]==0 and survivor['damage']==defender['damage']
     else:assert survivor['hp']-survivor['damage']==10
     assert before['players'][0]['prizes']==after['players'][0]['prizes']
    if m=='PASSIVE_FULL_HP_SURVIVAL':
     defender=before['players'][1]['active'];survivor=after['players'][1]['active']
     assert defender['damage']==0 and survivor['id']==defender['id']
     assert survivor['hp']-survivor['damage']==10
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==defender['id'] and ev['details'].get('amount',0)>=defender['hp'] for ev in events)
     assert any(ev.get('details',{}).get('mechanic')=='PASSIVE_FULL_HP_SURVIVAL' and ev['details'].get('effectId')==f['e']['effectId'] for ev in events)
     assert before['players'][0]['prizes']==after['players'][0]['prizes']
    if m=='PASSIVE_TYPED_ATTACK_IMMUNITY':
     if f['e']['plan']['attacker']=='mega':
      assert await page.evaluate("c=>{const r=Pokeca.getReferenceEffectRecord(c);return r?.facts.rulePokemon&&r.facts.prizeCount===3&&r.name.startsWith('メガ')&&r.name.endsWith('ex')}",before['players'][0]['active'])
     assert any(ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==before['players'][1]['active']['id'] and ev['details'].get('amount')==0 for ev in events)
     assert before['players'][1]['active']['damage']==after['players'][1]['active']['damage']
    if m=='TRAINER_SWITCH_OR_EX_V_BOOST':
     assert after['players'][0]['referenceExVDamageBoost']=={'turn':before['turnNumber'],'amount':f['e']['plan']['amount']}
    if m=='MASS_COIN_OUTCOME':
     plan=f['e']['plan']
     flips=[ev['details']['heads'] for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP' and isinstance(ev['details'].get('heads'),bool)]
     assert len(flips)==plan['flips']
     heads=sum(flips)
     met=heads==plan['flips'] if plan['when']=='all' else heads==0 if plan['when']=='none' else heads>=plan['threshold']
     if plan.get('status'):
      assert any(ev.get('details',{}).get('command')=='STATUS_CONDITION' and ev['details'].get('status')==plan['status'] for ev in events)==met
     if plan.get('mill'):
      assert {c['id'] for c in before['players'][1]['deck'][:heads]}<={c['id'] for c in after['players'][1]['discard']}
    if m=='MASS_EFFECT_SEQUENCE':
     own,other=before['players'];resolved=after['players'][0]
     steps=f['e']['plan']['steps'];cursors=[0,0];hand_count=len(own['hand'])-(1 if any(s['op']=='drawIfHand' for s in steps) else 0)
     for step in steps:
      if step['op']=='discardOwnHand':
       chosen=option['action'].get('selections',{}).get('sequenceDiscard',[])
       assert len(chosen)==min(step['amount'],len(own['hand']))
       assert set(chosen)<={c['id'] for c in own['hand']} and set(chosen)<={c['id'] for c in resolved['discard']}
       assert not set(chosen)&{c['id'] for c in resolved['hand']}
       hand_count-=len(chosen)
      if step['op']=='blindDiscardOpponent':
       req=next(rq for rq in option['requests'] if rq['key']=='sequenceBlind')
       assert all(c['id'].startswith('hand-slot-') and not c.get('validationReference') for c in req['candidates'])
       moved={c['id'] for c in other['hand']}-{c['id'] for c in after['players'][1]['hand']}
       assert len(moved)==min(step['amount'],len(other['hand'])) and moved<={c['id'] for c in after['players'][1]['discard']}
      if step['op']=='draw' or (step['op']=='drawIfHand' and hand_count>=step['threshold']):
       picked=own['deck'][cursors[0]:cursors[0]+step['amount']]
       assert {c['id'] for c in picked}<={c['id'] for c in resolved['hand']}
       cursors[0]+=len(picked);hand_count+=len(picked)
      if step['op']=='revealHand' or step['op']=='peekTop':
       zone='hand' if step['op']=='revealHand' else 'deck'
       picked=other['hand'] if zone=='hand' else other['deck'][cursors[1]:cursors[1]+step['amount']]
       assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('fromZone')==zone and ev['details'].get('privateTo')=='you' and ev['details'].get('cardIds')==[c['id'] for c in picked] for ev in events)
      if step['op']=='mill':
       index=1 if step['side']=='opponent' else 0
       picked=before['players'][index]['deck'][cursors[index]:cursors[index]+step['amount']]
       assert {c['id'] for c in picked}<={c['id'] for c in after['players'][index]['discard']}
       cursors[index]+=len(picked)
      if step['op']=='status':
       assert any(ev.get('details',{}).get('command')=='STATUS_CONDITION' and ev['details'].get('status')==step['status'] for ev in events)
    if m=='MASS_ATTACHED_ENERGY_MOVE':
     plan=f['e']['plan'];selection=option['action']['selections'];chosen=selection['energy']
     side=1 if plan['source'].startswith('opponent') else 0
     old=before['players'][side];new=after['players'][side]
     assert chosen
     for i,ident in enumerate(chosen):
      source=next(c for c in [old['active'],*old['bench']] if ident in {e['id'] for e in c['energyCards']})
      target=ident
      if plan['target']=='self':target=option['action']['sourceInstanceId']
      elif plan['target']=='ownActive':target=old['active']['id']
      else:target=selection['moveTo'+str(i if plan['multi'] else 0)][0]
      assert source['id']!=target
      move=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='MOVE_ENERGY'
                and ev['details'].get('energyId')==ident and ev['details'].get('sourceInstanceId')==source['id']
                and ev['details'].get('targetInstanceId')==target)
      attached=any(c and c['id']==target and ident in {e['id'] for e in c['energyCards']} for c in [new['active'],*new['bench']])
      if not attached:
       energy=next(c for c in source['energyCards'] if c['id']==ident)
       assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.mainPlan.mechanic",energy)=='IGNITION'
       assert after['turnNumber']>before['turnNumber'] and any(c['id']==ident for c in new['discard'])
       assert any(ev.get('details',{}).get('command')=='DISCARD' and ident in ev['details'].get('cardIds',[]) for ev in events[move+1:])
     assert old['normalEnergyAttached']==new['normalEnergyAttached']
    if m=='ABILITY_HAND_PEEK_DISCARD':
     top=before['players'][0]['deck'][0]
     assert f['sourceId'] in {card['id'] for card in after['players'][0]['discard']}
     assert [card['id'] for card in after['players'][0]['deck']]==[card['id'] for card in before['players'][0]['deck']]
     assert await page.locator('#private-deck-peek').is_visible()
     assert top['name'] in await page.locator('#private-deck-peek').inner_text()
     assert await page.evaluate("""id=>!PokecaMobile.port.getView('ai').history.some(h=>h.details?.mechanic==='ABILITY_HAND_PEEK_DISCARD'&&h.details?.cardIds?.includes(id))""",top['id'])
     await page.locator('#sheet-close').tap()
    if m=='MASS_ENERGY_ROUTE' and f['e']['plan'].get('origin')=='benchReturn':
     source=next(card for card in before['players'][0]['bench'] if card['id']==f['sourceId'])
     assert source['referenceBenchReturnWindow']==before['referenceActionSequence']
     assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",source)==r['officialCardId']
     assert not await page.evaluate("a=>Pokeca.getLegalActions(PokecaMobile.port.getSnapshot(),'you').actions.some(x=>x.type==='use_ability'&&x.sourceInstanceId===a.sourceInstanceId&&x.abilityId===a.abilityId)",option['action'])
    if m=='MASS_ENERGY_ROUTE':
     plan=f['e']['plan'];selection=option['action']['selections'];picked=selection['energy']
     assert picked
     for i,ident in enumerate(picked):
      assert any(c['id']==ident and c['kind']=='energy' and (plan.get('anyEnergy') or not c.get('isSpecial')) for c in before['players'][0][plan['zone']])
      target=f['sourceId'] if plan['target']=='self' else selection['attachTo'+str(i if plan.get('multi') else 0)][0]
      mon=next((c for c in [after['players'][0]['active'],*after['players'][0]['bench']] if c and c['id']==target),None)
      if plan.get('selfKnockout') and target==f['sourceId']:
       assert mon is None and any(c['id']==ident for c in after['players'][0]['discard'])
       mark=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('directKnockout') and ev['details'].get('targetInstanceId')==target)
       attach=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='ATTACH_ENERGY' and ev['details'].get('energyId')==ident and ev['details'].get('targetInstanceId')==target)
       assert mark<attach
       assert any(ev['type']=='knockout' and ev.get('details',{}).get('cardId')==target and ev['details'].get('targetPlayerId')==before['players'][0]['id'] for ev in events)
      else:
       assert mon and ident in {c['id'] for c in mon['energyCards']}
     assert before['players'][0]['normalEnergyAttached']==after['players'][0]['normalEnergyAttached']
     if plan.get('origin')=='bench':
      source=next(c for c in before['players'][0]['bench'] if c['id']==option['action']['sourceInstanceId'])
      assert source['entryWindow']==before['referenceActionSequence']
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",source)==r['officialCardId']
     if plan.get('origin')=='evolve':
      source=next(c for c in [before['players'][0]['active'],*before['players'][0]['bench']] if c['id']==option['action']['sourceInstanceId'])
      assert source['evolutionCards'] and source['referenceEvolutionWindow']==before['referenceActionSequence']
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",source)==r['officialCardId']
     if plan.get('oneEach'):
      targets=[selection['attachTo'+str(i)][0] for i in range(len(picked))]
      assert len(set(targets))==len(picked)
     if plan.get('poisonActive'):
      assigned=plan['target']=='self' or any(selection['attachTo'+str(i)][0]==before['players'][0]['active']['id'] for i in range(len(picked)))
      assert any(ev.get('details',{}).get('command')=='STATUS_CONDITION' and ev['details'].get('status')=='POISONED' and ev['details'].get('targetInstanceId')==before['players'][0]['active']['id'] for ev in events)==assigned
    if m=='SUPPORTER_MEGA_HEAL_RETURN_ENERGY':
     ident=option['action']['selections']['cards'][0]
     old=next(c for c in [before['players'][0]['active'],*before['players'][0]['bench']] if c['id']==ident)
     new=next(c for c in [after['players'][0]['active'],*after['players'][0]['bench']] if c['id']==ident)
     assert old['damage']>0 and new['damage']==0 and not new['energyCards']
     assert {c['id'] for c in old['energyCards']}<={c['id'] for c in after['players'][0]['hand']}
    if m=='MASS_EFFECT_SEQUENCE':
     boost=next((step for step in f['e']['plan'].get('steps',[]) if step['op']=='selfCounterBoost'),None)
     if boost:
      old=before['players'][0]['active'];new=after['players'][0]['active']
      assert old['id']==f['sourceId']==new['id'] and new['damage']==old['damage']+10*boost['count']
      assert new['referenceNamedNextDamageBoost']=={'turn':before['turnNumber'],'attackName':None,'amount':boost['amount']}
      assert any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==old['id'] for ev in events)
    if m=='MASS_ZONE_TRANSFER':
     plan=f['e']['plan'];picked=set(option['action']['selections']['cards'])
     if plan.get('onlyHandCard') or plan.get('emptyHand'):
      assert len(before['players'][0]['hand'])==(1 if plan.get('onlyHandCard') else 0)
     if plan.get('privateSearch'):
      assert not any(ev.get('details',{}).get('command')=='REVEAL' and picked.intersection(ev['details'].get('cardIds',[])) for ev in events)
     if plan.get('firstTurnAllowed'):
      assert await page.evaluate("cs=>cs.every(c=>{const r=Pokeca.getReferenceEffectRecord(c);return r.facts.basic&&r.name.startsWith('ロケット団の')})",[c for c in before['players'][0]['deck'] if c['id'] in picked])
     if plan.get('requiresTera'):
      assert before['players'][0]['active']['referenceEvolutionWindow']==before['referenceActionSequence']
      own=before['players'][0]
      assert await page.evaluate("cards=>cards.some(c=>Pokeca.getReferenceEffectRecord(c)?.facts.teraBenchProtection===true)",[own['active'],*own['bench']]), 'ACTUAL_TERA_REQUIRED'
      assert own['active']['evolutionCards'], 'LEGAL_EVOLUTION_STACK_REQUIRED'
      assert await page.evaluate("c=>Pokeca.getReferenceEffectRecord(c)?.officialCardId",own['active'])==r['officialCardId']
      assert all(c['id'] not in picked or c['kind'] in ('trainer','tool','stadium') for c in before['players'][0]['deck'])
     assert picked and picked<={card['id'] for card in before['players'][0][plan['zone']]}
     if plan['destination']=='bench':
      own=before['players'][0];resolved=after['players'][0]
      assert len(picked)==len(option['action']['selections']['cards'])
      if plan['limit']==1:
       assert len(picked)==1
      assert len(picked)<=plan['limit']
      assert len(resolved['bench'])==len(own['bench'])+len(picked)
      assert {c['id'] for c in resolved['bench']}=={c['id'] for c in own['bench']}|picked
      assert await page.evaluate('''args=>args.cards.every(c=>{
       const record=Pokeca.getReferenceEffectRecord(c),p=args.plan;
       return record?.category==='pokemon'&&(!p.names||p.names.includes(record.name))&&
        (!p.nameContains||record.name.includes(p.nameContains))&&
        (!p.type||record.facts.types.includes(p.type))&&
        (p.stage==='evolved'?record.facts.stage>0:!Number.isInteger(p.stage)||record.facts.stage===p.stage);
      })''',{'cards':[c for c in own[plan['zone']] if c['id'] in picked],'plan':plan})
      assert any(ev.get('details',{}).get('command')=='SEARCH_DECK' and
       ev['details'].get('destination')=='bench' and ev['details'].get('selectedCount')==len(picked) for ev in events)
     if plan.get('nameContains'):
      assert await page.evaluate("(args)=>args.cards.every(c=>{const r=Pokeca.getReferenceEffectRecord(c);return r.category===args.category&&r.name.includes(args.name);})",{'cards':[c for c in before['players'][0][plan['zone']] if c['id'] in picked],'name':plan['nameContains'],'category':plan['category']})
     if plan['category']=='pokemonOrBasicEnergy':
      assert await page.evaluate("(args)=>args.cards.every(c=>{const r=Pokeca.getReferenceEffectRecord(c),p=args.plan;return c.kind==='energy'?!c.isSpecial&&(!p.energyType||c.energyType===p.energyType):r.category==='pokemon'&&(!p.type||r.facts.types.includes(p.type))&&(p.stage===null||r.facts.stage===p.stage)&&(!p.team||r.name.startsWith(p.team+'の'));})",{'cards':[c for c in before['players'][0][plan['zone']] if c['id'] in picked],'plan':plan})
     if plan.get('nameExact') or plan.get('retreatCost') is not None or plan.get('resistanceType') or plan.get('team'):
      assert await page.evaluate("(args)=>args.cards.every(c=>{const r=Pokeca.getReferenceEffectRecord(c),p=args.plan;return (!p.nameExact||r.name===p.nameExact)&&(p.retreatCost===undefined||r.facts.retreatCost===p.retreatCost)&&(!p.resistanceType||r.facts.resistance?.types?.includes(p.resistanceType))&&(!p.team||r.name.startsWith(p.team+'の'));})",{'cards':[c for c in before['players'][0][plan['zone']] if c['id'] in picked and (plan['category']!='pokemonOrBasicEnergy' or c['kind']=='pokemon')],'plan':plan})
     if plan.get('categories') or plan.get('distinctBy'):
      selected_cards=[c for c in before['players'][0][plan['zone']] if c['id'] in picked]
      assert await page.evaluate("(args)=>{const p=args.plan,cs=args.cards,rec=c=>Pokeca.getReferenceEffectRecord(c);const group=c=>p.distinctBy==='energyType'?c.energyType:rec(c).category;return cs.every(c=>(!p.categories||p.categories.includes(rec(c).category))&&(!p.energyTypes||!c.isSpecial&&p.energyTypes.includes(c.energyType)))&&(!p.distinctBy||new Set(cs.map(group)).size===cs.length);}",{'cards':selected_cards,'plan':plan})
     assert picked<={card['id'] for card in after['players'][0][plan['destination']]}
     assert not picked&{card['id'] for card in after['players'][0][plan['zone']]}
    if m=='MASS_ENERGY_COUNT_DISCARD':
     plan=f['e']['plan']
     chosen=option['action'].get('selections',{}).get('energy',[])
     if not plan['all']:
      assert chosen
      assert set(chosen)<={c['id'] for c in after['players'][0]['discard']}
      assert all(any(ev.get('details',{}).get('command')=='DISCARD' and ident in ev['details'].get('cardIds',[]) for ev in events) for ident in chosen)
     assert f['printedDamageEvents'] and all(ev in events for ev in f['printedDamageEvents'])
    if m=='MASS_HEAL_SCOPE':
     plan=f['e']['plan']
     chosen=option['action'].get('selections',{}).get('cards',[])
     healed=[ev['details'] for ev in events if ev.get('details',{}).get('command')=='HEAL' and ev['details'].get('amount',0)>0]
     assert healed
     if plan['choice']:assert {ev['targetInstanceId'] for ev in healed}==set(chosen)
     if plan.get('discardSourceEnergy'):
      own=before['players'][0];resolved=after['players'][0]
      source_energy={card['id'] for card in own['active']['energyCards']}
      assert source_energy and not resolved['active']['energyCards']
      assert source_energy<={card['id'] for card in resolved['discard']}
      recovery=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='HEAL')
      assert source_energy<={card for ev in events[:recovery] if ev.get('details',{}).get('command')=='DISCARD'
                             for card in ev['details'].get('cardIds',[])}
    if m=='MASS_HAND_FLOW':
     plan=f['e']['plan'];mode=plan['mode']
     if mode.startswith('reset'):
      assert any(ev.get('details',{}).get('command')=='RETURN_TO_DECK' and not ev['details'].get('reference') for ev in events)
     if mode=='resetBothCoin':
      assert len([ev for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP' and isinstance(ev['details'].get('heads'),bool)])==2
     if mode=='revealCount':
      assert any(ev.get('details',{}).get('command')=='REVEAL' and ev['details'].get('privateTo')=='you' for ev in events)
     if mode=='rocketLimit':
      own=before['players'][0]
      assert all(c['name'].startswith('ロケット団の') for c in [own['active'],*own['bench']])
      count=min(len(own['deck']),max(0,plan['bonus']-(len(own['hand'])-1)))
      assert len(after['players'][0]['hand'])==len(own['hand'])-1+count
      assert {c['id'] for c in own['deck'][:count]}<={c['id'] for c in after['players'][0]['hand']}
    if m=='MASS_HEAL_OWN':
     plan=f['e']['plan'];chosen=option['action'].get('selections',{}).get('cards',[])
     old=[before['players'][0]['active'],*before['players'][0]['bench']]
     new={c['id']:c for c in [after['players'][0]['active'],*after['players'][0]['bench']]}
     printed=await page.evaluate("cards=>cards.map(c=>Pokeca.getReferenceEffectRecord(c).facts)",old)
     healed={}
     for index,(card,facts) in enumerate(zip(old,printed,strict=True)):
      ident=card['id']
      in_scope=(plan['target']!='active' or index==0) and (plan['target']!='choice' or ident in chosen)
      in_scope=in_scope and (not plan.get('evolvedOnly') or facts['stage']>0) and (not plan.get('type') or plan['type'] in facts['types'])
      damage=card['damage']
      amount=(damage if plan['amount']=='all' else min(damage,plan['amount'])) if in_scope else 0
      assert new[ident]['damage']==damage-amount
      if amount:healed[ident]=amount
     assert healed
     actual={ev['details']['targetInstanceId']:ev['details']['amount'] for ev in events if ev.get('details',{}).get('command')=='HEAL' and ev['details'].get('amount',0)>0}
     assert actual==healed
     if plan.get('discardHealedEnergy'):
      discard={c['id'] for c in after['players'][0]['discard']}
      for card in old:
       energies=[c['id'] for c in card['energyCards']]
       left=[c['id'] for c in new[card['id']]['energyCards']]
       if card['id'] in healed:
        assert not left and set(energies)<=discard
       else:assert left==energies
     if plan.get('origin')=='evolve':
      source=next(c for c in old if c['id']==option['action']['sourceInstanceId'])
      assert source['evolutionCards'] and source['referenceEvolutionWindow']==before['referenceActionSequence']
    if m=='ABILITY_EVOLVE_MULTI_COUNTERS':
     source=before['players'][0]['active'];plan=f['e']['plan'];targets=option['action']['selections']['target']
     assert source['evolutionCards'] and source['referenceEvolutionWindow']==before['referenceActionSequence']
     assert len(targets)==min(plan['count'],1+len(before['players'][1]['bench']))
     assert all(any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==ident and ev['details'].get('counterCount')==plan['amount'] for ev in events) for ident in targets)
    if m=='ATTACK_OPTIONAL_RETURN_POKEMON':
     source=before['players'][0]['active'];side=after['players'][0]
     assert source['evolutionCards']
     if option['action']['selections']['mode']==['return']:
      assert {source['id'],*(c['id'] for c in source['evolutionCards'])}<={c['id'] for c in side['hand']}
      assert {c['id'] for c in source['energyCards']}<={c['id'] for c in side['discard']}
     else:assert side['active']['id']==source['id']
    if m=='MASS_HAND_ACQUISITION':
     plan=f['e']['plan'];own=before['players'][0];resolved=after['players'][0];selection=option['action'].get('selections',{})
     count=min(len(own['bench']) if plan.get('benchLimitSearch') else plan['amount'],len(own['deck']))
     picked=([x['id'] for x in own['deck'][-count:][::-1]] if plan['mode']=='bottom' else [x['id'] for x in own['deck'][:count]] if plan['mode']=='draw' else selection['cards'])
     assert picked and set(picked)<={x['id'] for x in resolved['hand']}
     assert len(resolved['hand'])==len(own['hand'])+len(picked)
     if plan['mode']=='bottom':assert [x['id'] for x in resolved['deck']]==[x['id'] for x in own['deck'][:-count]]
     if plan['mode']=='search':
      assert any(ev.get('details',{}).get('command')=='SHUFFLE_DECK' and not ev['details'].get('reference') for ev in events)
      assert not any(ev.get('details',{}).get('command')=='REVEAL' and not ev['details'].get('reference') for ev in events)
    if m=='MASS_COUNT_COIN_DAMAGE' and f['e']['plan'].get('selectedTarget'):
     plan=f['e']['plan'];own,opponent=before['players']
     selected=option['action']['targetIds']
     assert len(selected)==1 and selected[0] in {c['id'] for c in [opponent['active'],*opponent['bench']]}
     count=await page.evaluate("(args)=>args.cards.filter(c=>Pokeca.getReferenceEffectRecord(c).name.includes(args.name)).length",{'cards':[own['active'],*own['bench']],'name':plan['name']})
     tosses=[ev['details']['heads'] for ev in events if ev.get('details',{}).get('command')=='COIN_FLIP' and isinstance(ev['details'].get('heads'),bool)]
     assert len(tosses)==count
     hits=[ev['details'] for ev in events if ev.get('details',{}).get('command')=='DAMAGE' and not ev['details'].get('reference')]
     assert len(hits)==1 and hits[0]['targetInstanceId']==selected[0]
     if selected[0]!=opponent['active']['id']:
      assert hits[0]['amount']==sum(tosses)*plan['unit']
    if m=='MASS_COUNTER_GRAMMAR':
     plan=f['e']['plan'];other=before['players'][1];own=before['players'][0];sel=option['action'].get('selections',{})
     pool=[other['active'],*other['bench']]
     targets=[other['active']] if plan['scope']=='active' else other['bench'] if plan['scope']=='bench' else [c for c in pool if c['id'] in sel['target']] if plan['scope']=='choice' else pool
     total=0
     for target_card in targets:
      hit=sum(ev['details']['amount'] for ev in events if ev.get('details',{}).get('command')=='DAMAGE' and ev['details'].get('targetInstanceId')==target_card['id'] and not ev['details'].get('reference'))
      amount=max(0,(target_card['hp']-target_card['damage']-hit-plan['remaining'])//10) if plan['mode']=='remaining' else sel['allocation'].get(target_card['id'],0) if plan['mode']=='allocation' else len(own['hand'])*plan['unit'] if plan['mode']=='hand' else (target_card['damage']+hit)//10*plan['unit'] if plan['mode']=='multiply' else plan['amount']
      assert sum(ev['details']['counterCount'] for ev in events if ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==target_card['id'] and not ev['details'].get('reference'))==amount
      total+=amount
     assert total>0
    if m=='MASS_PLACE_COUNTERS':
     plan=f['e']['plan']
     if plan.get('discardSourceEnergy'):
      old=before['players'][0]['active'];new=after['players'][0]
      paid={c['id'] for c in old['energyCards']}
      assert paid and not new['active']['energyCards'] and paid<={c['id'] for c in new['discard']}
      counter=next(i for i,ev in enumerate(events) if ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS')
      discarded={ident for ev in events[:counter] if ev.get('details',{}).get('command')=='DISCARD' and ev['details'].get('sourceInstanceId')==old['id'] for ident in ev['details']['cardIds']}
      assert paid==discarded
     own=before['players'][0];other=before['players'][1];targets=[other['active'],*other['bench']]
     if plan['target']=='all': ids=[c['id'] for c in targets]
     elif plan['target']=='active': ids=[other['active']['id']]
     elif plan['target']=='damagedOpponent': ids=[c['id'] for c in targets if c['damage']>0]
     elif plan['target']=='bothAbility': ids=await page.evaluate("cs=>cs.filter(c=>Pokeca.getReferenceEffectRecord(c).abilities.length>0).map(c=>c.id)",[own['active'],*own['bench'],*targets])
     else: ids=option['action']['selections']['target']
     if plan['target']=='benchChoice': assert set(ids)<={c['id'] for c in other['bench']}
     assert all(any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==ident and ev['details'].get('counterCount')==plan['amount'] for ev in events) for ident in ids)
    if m=='ABILITY_TYPED_COST_COUNTER':
     plan=f['e']['plan'];energy=option['action']['selections']['discard'][0];target=option['action']['selections']['target'][0]
     assert any(c['id']==energy and not c.get('isSpecial') and c.get('energyType')==plan['type'] for c in before['players'][0]['hand'])
     assert energy in {c['id'] for c in after['players'][0]['discard']}
     assert any(ev.get('details',{}).get('command')=='PLACE_DAMAGE_COUNTERS' and ev['details'].get('targetInstanceId')==target and ev['details'].get('counterCount')==plan['amount'] for ev in events)
    if m=='MASS_PRIZE_DRAW':
     plan=f['e']['plan'];n=min(len(before['players'][0]['deck']),plan['amount']+(plan['extra'] if before['players'][1]['prizes']<=plan['threshold'] else 0))
     assert {c['id'] for c in before['players'][0]['deck'][:n]}<={c['id'] for c in after['players'][0]['hand']}
    if m=='ABILITY_SWITCH_OWN':
     assert after['players'][0]['active']['id']==option['action']['selections']['ownBench'][0]
     assert before['players'][0]['active']['id'] in {card['id'] for card in after['players'][0]['bench']}
    if m in ('ABILITY_SEARCH_TYPED_EVOLUTION','TRAINER_SEARCH_TERA'):
     picked=set(option['action']['selections']['cards'])
     assert picked and picked<={card['id'] for card in after['players'][0]['hand']}
     assert {card['id'] for card in after['players'][0]['deck']}=={card['id'] for card in before['players'][0]['deck']}-picked
    if m=='TRAINER_TEAM_DAMAGE_REDUCTION':
     plan=f['e']['plan']
     assert {'turn':before['turnNumber']+1,'type':plan['type'],'amount':plan['amount']} in after['players'][0]['referenceTeamDamageReductions']
    if m=='TRAINER_TYPED_DAMAGE_BOOST':
     plan=f['e']['plan']
     assert {'turn':before['turnNumber'],'type':plan['type'],'amount':plan['amount']} in after['players'][0]['referenceTypedDamageBoosts']
    if m=='RECOVER_TYPED_DISCARD':assert all(any(c0['id']==i for c0 in after['players'][0]['hand']) for i in option['action']['selections']['cards'])
    if m=='FIXED_COIN_HITS':assert len([e for e in after['history'][len(before.get('history',[])):] if e.get('details',{}).get('command')=='COIN_FLIP' and isinstance(e.get('details',{}).get('heads'),bool)])==f['e']['plan']['flips']
    for _ in range(20):
     after=await snap()
     pending=after.get('pendingPrizeSelection') or after.get('pendingReferenceChoice') or {}
     actor=pending.get('playerId',after['turnPlayer'])
     if after['status']=='finished' or actor=='you':break
     result=await page.evaluate('async()=>{const r=await Pokeca.runAITurn(PokecaMobile.port,"ai",{maxActions:80});return {ok:r.ok,stage:r.stage};}')
     assert result['ok'],result
    else:raise AssertionError('AI choices did not settle before checking restoration')
    after=await snap()
    await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"');await c.set_offline(True);await page.reload();await ready();assert await snap()==after;await c.set_offline(False)
    if local_partial:assert len(errors)==error_start,errors[error_start:]
    cases.append({'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'category':r['category'],'pattern':m,'commands':f['e']['plan']['commands'],'domExecuted':True,'aiParity':True,'offlineRestoreExact':True})
    if f.get('conditionalScope'):cases[-1]['conditionalScope']=f['conditionalScope']
    if release_base:
     assert not errors,errors
     save_receipt()
    if local_partial:save_partial()
   except Exception:
    if not local_partial:raise
    del cases[case_start:]
    failure={'print':r['officialCardId'],'effectKind':f['kind'],'effectIndex':f['e'].get('effectIndex',0),'traceback':traceback.format_exc(),'javascriptErrors':errors[error_start:]}
    failed_slots.append(failure)
    save_partial()
    print('EXACT_BROWSER_SLOT_FAILED',json.dumps(failure,ensure_ascii=False),flush=True)
    await c.close()
    c=await b.new_context(**device,service_workers='allow');page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(url,wait_until='domcontentloaded')
    await ready()
  if local_partial and failed_slots:
   raise AssertionError('EXACT_BROWSER_SLOTS_FAILED:'+json.dumps([{'print':x['print'],'effectKind':x['effectKind'],'effectIndex':x['effectIndex']} for x in failed_slots]))
  if release_base:
   receipt['success']=True
   save_receipt()
   return
  # Each partition checks its own physical exact-print actions and save-resume.
  # Only partition zero runs the unchanged whole-deck AI match, which may use
  # any official print from the complete source fixture, not only this shard.
  if os.environ.get('POKECA_BROWSER_SLOTS_ONLY')=='1' or (shard_count>1 and shard_index!=0):
   assert not errors,errors
   report={'url':page.url,'browserShard':shard_index,'totalFixtures':total_fixtures,
           'newPrints':len({f['r']['officialCardId'] for f in fixtures}),
           'cases':cases,'javascriptErrors':errors,'physicalAndroidVerified':False}
   (ROOT/'artifacts').mkdir(exist_ok=True)
   (ROOT/('artifacts/'+os.environ.get('POKECA_INTAKE_ARTIFACT','control-013')+'-browser.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2))
   print(json.dumps(report,ensure_ascii=False))
   await c.close();await b.close()
   return
  # Independent imported-deck games must finish AND execute a new print.
  # One legal random opening can finish without ever drawing a candidate.
  # Repeat deterministic openings; do not count a match without new effects.
  await c.close()
  match=None
  attempted_matches=[]
  fossil_line=any(f['e']['plan'].get('maxAttackerEnergy') is not None and
                  f['e']['plan']['mechanic']=='PASSIVE_TEAM_ATTACK_PROTECTION'
                  for f in json.loads((PREFIX/'browser-fixtures.json').read_text()))
  focused_path=os.environ.get('POKECA_INTAKE_FOCUSED_AI_DECK')
  focused=json.loads(Path(focused_path).read_text()) if focused_path else None
  match_decks=PREFIX/'example-decks.json'
  seeds=(2,17,101,257,1009,8191,65537,104729)
  if focused:
   assert local_partial and focused['target'] in all_official_ids
   match_decks=PREFIX/'focused-match-decks.json'
   match_decks.write_text(json.dumps(focused['manifest']))
   seeds=tuple(dict.fromkeys((focused['seed'],*seeds)))
  for seed in seeds:
   c=await b.new_context(**device,service_workers='allow');page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'#battle',wait_until='domcontentloaded')
   await ready()
   await page.locator('#menu-open').tap()
   await page.get_by_role('button',name='公式証跡つき参照デッキJSONを開く',exact=True).tap()
   # The menu opens a second sheet; it does not open the OS file chooser.
   file_input=page.locator('#reference-deck-import')
   await file_input.wait_for(state='visible',timeout=15000)
   async with page.expect_file_chooser(timeout=15000) as chooser:
    await file_input.tap()
   await (await chooser.value).set_files(str(match_decks))
   try:
    await page.locator('#reference-import-choices button').first.wait_for(timeout=15000)
   except Exception:
    raise AssertionError(f"Reference deck import failed: status={await page.locator('#reference-import-status').inner_text()} sheet={await page.locator('#sheet-content').inner_text()} errors={errors}")
   await page.evaluate('([seed,exact])=>{let state=seed>>>0;Math.random=()=>{if(exact){exact=false;return state/4294967296;}state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}}',[seed,bool(focused)])
   await page.locator('#reference-import-choices button').first.tap()
   await page.locator('#confirm-ok').tap()
   if focused:
    await page.locator('#opening-start').wait_for()
    lead=page.locator('[data-opening-card]').filter(has=page.get_by_text(focused['filler'],exact=True)).locator('[data-opening-active]:enabled')
    opening=lead.first if await lead.count() else page.locator('[data-opening-active]:enabled').first
    ident=await opening.get_attribute('data-opening-active');await opening.tap()
    for button in await page.locator('[data-opening-bench]:enabled').all():
     if await button.get_attribute('data-opening-bench')!=ident:await button.tap()
    await page.locator('#opening-start').tap()
   else:
    await finish_opening(page,bench=not fossil_line)
   await page.wait_for_function('!document.getElementById("sheet").open||document.getElementById("reference-choice")')
   for _ in range(10):
    pending=(await snap()).get('pendingReferenceChoice')
    if not pending:break
    if pending['playerId']=='you':await page.locator('#reference-choice button').first.tap()
    else:await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.playerId!=="ai"')
   # Wait for the pending selection UI before touching the menu after an imported match.
   await page.wait_for_function("!document.getElementById('sheet').open || document.getElementById('reference-choice')")
   if not (await snap()).get('pendingReferenceChoice') and not (await snap()).get('pendingPrizeSelection'):
    await page.locator('#menu-open').tap()
    toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
    if await toggle.is_visible():await toggle.tap()
    elif await page.locator('#sheet-close').is_visible():await page.locator('#sheet-close').tap()
   await page.evaluate("localStorage.setItem('pokeca-ai-paused:'+PokecaMobile.port.getSessionId(),'off')")
   for turn in range(120):
    state=await snap()
    if state['status']=='finished':break
    actor=(state.get('pendingPrizeSelection') or state.get('pendingReferenceChoice') or {}).get('playerId',state['turnPlayer'])
    result=await page.evaluate('async actor=>{const r=await Pokeca.runAITurn(PokecaMobile.port,actor,{maxActions:80});return r;}',actor)
    if not result['ok']:
     failure={'turn':turn,'actor':actor,'result':result,'before':state,'after':await snap()}
     (ROOT/'artifacts').mkdir(exist_ok=True)
     (ROOT/'artifacts/control-013-ai-policy-failure.json').write_text(json.dumps(failure,ensure_ascii=False,indent=2))
     print('AI_POLICY_FAILURE',json.dumps({'turn':turn,'actor':actor,'result':result,'pending':state.get('pendingReferenceChoice'),'prize':state.get('pendingPrizeSelection')},ensure_ascii=False),flush=True)
    assert result['ok'],result
    await page.wait_for_function('document.getElementById("save-status").textContent==="自動保存済"');print('EXPANDED MATCH',seed,turn,actor,{'ok':result['ok'],'actions':result.get('actions')},flush=True)
   final=await snap();assert final['status']=='finished';new_ids=all_official_ids;used=sorted({print_id for e in final.get('history',[]) for print_id in [e.get('details',{}).get('referenceOfficialCardId') if e.get('type')=='attack' else e.get('details',{}).get('sourceOfficialCardId')] if print_id in new_ids});match={'seed':seed,'winner':final['winner'],'turn':final['turnNumber'],'finished':True,'executedNewPrints':used}
   await c.set_offline(True);await page.reload();await ready();assert await snap()==final;await c.set_offline(False)
   attempted_matches.append(match)
   print('EXPANDED_MATCH_COVERAGE',json.dumps(match,ensure_ascii=False),flush=True)
   if used:break
   await c.close()
  assert match and match['executedNewPrints'],f'NO_NEW_PRINT_EXECUTED_IN_COMPLETED_MATCHES:{attempted_matches}'
  match={**match,'attemptedMatches':attempted_matches}
  assert not errors,errors
  report={'url':page.url,'expandedAIMatch':match,'newPrints':len({f['r']['officialCardId'] for f in fixtures}),'newPatterns':len(set(f['e']['plan']['mechanic'] for f in fixtures)),'cases':cases,'javascriptErrors':errors,'physicalAndroidVerified':False};(ROOT/'artifacts').mkdir(exist_ok=True);(ROOT/('artifacts/'+os.environ.get('POKECA_INTAKE_ARTIFACT','control-013')+'-browser.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False));await b.close()
if __name__=='__main__':
 try:asyncio.run(main())
 except Exception:
  (ROOT/'artifacts').mkdir(exist_ok=True);(ROOT/('artifacts/'+os.environ.get('POKECA_INTAKE_ARTIFACT','control-013')+'-browser-failure.json')).write_text(json.dumps({'traceback':traceback.format_exc()},ensure_ascii=False));raise
