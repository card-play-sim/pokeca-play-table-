"""Exact remaining-print browser replay. Run actual UI, not a saved PASS receipt."""
import json,hashlib,tempfile
from pathlib import Path
from browser_opening import finish_opening

async def replay_final_six(b,device,url,f,errors,select_effect_targets,expected_bundle_sha=None):
 proof=f['finalSix']['proof'];ident=f['finalSix']['id'];assert ident==str(f['r']['officialCardId'])
 c=await b.new_context(**device,service_workers='allow');page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
 ready='window.PokecaUpdateStatus?.state==="ready"&&window.PokecaImageRegistryStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"'
 async def snap():return await page.evaluate('PokecaMobile.port.getSnapshot()')
 async def load(g):
  await page.evaluate('g=>{const r=PokecaMobile.port.loadGame(g);if(!r.ok)throw Error(JSON.stringify(r));localStorage.setItem("pokeca-ai-paused:"+PokecaMobile.port.getSessionId(),"off");}',g)
 async def pause():
  await page.locator('#menu-open').tap()
  toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
  if await toggle.count():await toggle.tap()
  else:await page.locator('#sheet-close').tap()
 async def compare(expected):
  end=await snap()
  for k in ['players','turnPlayer','turnNumber','pendingReferenceChoice','status']:assert end.get(k)==expected.get(k),('FINAL_SIX_STATE_MISMATCH',ident,k)
  return end
 async def restore(end):
  await page.wait_for_function(ready)
  await c.set_offline(True);await page.reload();await page.wait_for_function(ready,timeout=60000)
  assert await snap()==end,('FINAL_SIX_OFFLINE_RESTORE',ident)
  await c.set_offline(False)
 async def confirm(n):
  await page.wait_for_function("n=>document.querySelector('#confirm-dialog').open||PokecaMobile.port.getSnapshot().history.length>n",arg=n,timeout=12000)
  if await page.locator('#confirm-ok').is_visible():await page.locator('#confirm-ok').tap()
  await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=n)
 async def navigate():
  # The reference-deck JSON menu entry is developer-only (?validation=1).
  nav_url=url.replace('#battle','?validation=1#battle') if ident=='47750' else url
  if expected_bundle_sha:
   async with page.expect_response(lambda response:response.request.resource_type=='script' and '/ui/engine.bundle.js?' in response.url) as bundle:
    await page.goto(nav_url,wait_until='domcontentloaded')
   response=await bundle.value
   assert response.ok and hashlib.sha256(await response.body()).hexdigest()==expected_bundle_sha
  else:await page.goto(nav_url,wait_until='domcontentloaded')
  await page.wait_for_function(ready,timeout=60000)
 try:
  await navigate()
  if ident=='47750':
   selected=proof['selected']
   await page.locator('#menu-open').tap()
   await page.get_by_role('button',name='公式証跡つき参照デッキJSONを開く',exact=True).tap()
   with tempfile.TemporaryDirectory() as temp:
    file=Path(temp)/'exact-opening.json';file.write_text(json.dumps(proof['manifest']))
    async with page.expect_file_chooser(timeout=15000) as chooser:await page.locator('#reference-deck-import').tap()
    await (await chooser.value).set_files(str(file))
    await page.locator('#reference-import-choices button').first.wait_for(timeout=15000)
   await page.evaluate('seed=>{let state=seed>>>0,first=true;Math.random=()=>{if(first){first=false;return state/4294967296;}state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}}',selected['seed'])
   await page.locator('#reference-import-choices button').first.tap()
   await page.locator('#confirm-ok').tap()
   await page.locator('#battle-setup-screen').wait_for()
   for _ in range(12):
    if await page.locator('#mulligan-declare').count():await page.locator('#mulligan-declare').tap();continue
    break
   await page.locator('#mulligan-keep').tap()
   if await page.locator('#setup-reveal-ok').count():await page.locator('#setup-reveal-ok').tap()
   if await page.locator('[data-bonus-draw="0"]').count():await page.locator('[data-bonus-draw="0"]').tap()
   def tile(key):return page.locator('[data-setup-card="'+selected[key]+'"]')
   assert await tile('target').is_enabled() and not await tile('stage1').is_enabled()
   await tile('target').tap()
   assert await tile('target').get_attribute('data-position')=='バトル場'
   assert not await tile('stage1').is_enabled()
   await tile('basic').tap()
   assert await tile('basic').get_attribute('data-position')=='ベンチ'
   await page.locator('#setup-confirm').tap();await page.locator('#setup-start').tap()
   await page.wait_for_function("Pokeca.getReferenceEffectRecord(PokecaMobile.port.getSnapshot().players[0].active)?.officialCardId==='47750'")
   await page.wait_for_function(ready)
   end=await snap()
   assert end['players'][0]['active']['id']==selected['target']
   assert any(x['id']==selected['basic'] for x in end['players'][0]['bench'])
   assert not any(x['id']==selected['stage1'] for x in end['players'][0]['bench'])
   assert end['players'][1]['active']
   await restore(end)
  elif ident=='47462':
   await pause();await load(proof['pending'])
   for card in proof['chosen']:
    await page.locator('#reference-choice [data-selection-id="'+card+'"]').tap(timeout=15000)
    await page.wait_for_function('id=>PokecaMobile.port.getSnapshot().players[0].bench.some(c=>c.id===id)',arg=card)
   await restore(await compare(proof['after']))
  elif ident=='47417':
   await pause()
   for case in proof['cases']:
    await load(proof['pending'])
    label='使う' if case['decision']=='use' else '使わない'
    await page.locator('#reference-choice').get_by_role('button',name=label,exact=True).tap(timeout=15000)
    await page.wait_for_function('PokecaMobile.port.getSnapshot().pendingReferenceChoice?.kind!=="PASSIVE_TEAM_KO_ENERGY_RETURN"')
    await restore(await compare(case['after']))
  elif ident=='47846':
   await pause();await load(proof['before'])
   n=len((await snap())['history'])
   await page.locator('#self-hand [data-card-id="'+proof['item']+'"]').tap()
   await page.locator('#hand-actions [data-action-type="play_item"]').tap()
   await select_effect_targets(page,proof['switchOption']);await confirm(n);await compare(proof['switched'])
   n=len((await snap())['history'])
   await page.locator('#self-bench [data-card-id="'+proof['source']+'"]').tap()
   await page.locator('#pokemon-actions [data-action-kind="ability"]').filter(has_text=proof['abilityOption']['label']).tap()
   await select_effect_targets(page,proof['abilityOption']);await confirm(n)
   await restore(await compare(proof['after']))
  elif ident=='50145':
   await pause();await load(proof['before'])
   await page.locator('#self-active [data-card-id="'+proof['source']+'"]').tap()
   await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
   await page.locator('#attack-actions [data-attack-index="'+str(proof['option']['action']['attackIndex'])+'"]').tap()
   await select_effect_targets(page,proof['option']);await confirm(len(proof['before']['history']))
   await page.wait_for_function("id=>PokecaMobile.port.getSnapshot().history.some(h=>h.details?.effectId===id&&h.details?.mechanic==='PASSIVE_DECK_DISCARD_REACTION')",arg=proof['effectId'])
   await restore(await compare(proof['after']))
  elif ident in ('49650','50246'):
   await pause()
   for case in proof['cases']:
    assert case['id']==ident
    await load(case['pending'])
    for v in case['choices']:
     before=len((await snap())['history'])
     if v['energyId'] is None:await page.locator('#reference-choice').get_by_role('button',name='選択を終了',exact=True).tap(timeout=15000)
     else:
      tile=page.locator('#reference-choice [data-selection-id="'+v['energyId']+'"]').first
      await tile.wait_for(timeout=15000);assert await tile.locator('img').count()>0
      await tile.tap()
     await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n||!PokecaMobile.port.getSnapshot().pendingReferenceChoice',arg=before,timeout=15000)
    await restore(await compare(case['after']))
  else:raise AssertionError(('UNSUPPORTED_FINAL_SIX',ident))
 finally:await c.close()
