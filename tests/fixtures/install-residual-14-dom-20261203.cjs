'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const b='scripts/build-intake-verification-fixtures.cjs',p='tests/test_control_013_browser.py';
const replace=(s,a,v)=>{assert.equal(s.split(a).length,2,'RESIDUAL_DOM_ANCHOR:'+a.slice(0,70));return s.replace(a,v);};
let builder=fs.readFileSync(b,'utf8');
const anchor="      const exactAbility=require('../tests/fixtures/ability-final-browser-capture-20261203.cjs').capture(r,kind,e);";
builder=replace(builder,anchor,`      if(kind==='ability'&&require('../tests/fixtures/ability-residual-browser-trace-20261203.cjs').targetIds.includes(String(r.officialCardId))){
        const vm=require('node:vm'),ctx={window:{},console,Math,performance,setTimeout};
        vm.runInNewContext(fs.readFileSync('ui/engine.bundle.js','utf8'),ctx);
        const residual=require('../tests/fixtures/ability-residual-browser-trace-20261203.cjs').capture(ctx.window.Pokeca,r,kind,e);
        if(!residual||!residual.trace.length)throw Error('MISSING_RESIDUAL_LEGAL_TRACE');
        const first=residual.trace[0];
        fixtures.push({r,kind,e,sourceId:String(r.officialCardId),game:first.before,option:first.option,residual});
        patterns.set(e.plan.mechanic,(patterns.get(e.plan.mechanic)||0)+1);
        continue;
      }
`+anchor);
let py=fs.readFileSync(p,'utf8');
const gate="    if f.get('pairedProof'):";
py=replace(py,gate,`    if f.get('residual'):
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
      if (step['before'].get('pendingReferenceChoice') or {}).get('kind')=='ROTOM_EXCESS_TOOL':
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
       elif typ in ('attach_tool','evolve'):
        await page.locator('#self-hand [data-card-id="'+a['cardId']+'"]').tap()
        t=target(before,a['targetInstanceId'])
        assert await t.evaluate("el=>el.classList.contains('legal-target')")
        await t.tap();await confirm_action(n)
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
        choice=before['pendingReferenceChoice'];assert choice['kind']=='ROTOM_EXCESS_TOOL'
        await page.locator('#reference-choice button').nth(choice['options'].index(a['toolId'])).tap()
        await page.wait_for_function('!PokecaMobile.port.getSnapshot().pendingReferenceChoice')
       else:raise AssertionError(('UNSUPPORTED_RESIDUAL_DOM_ACTION',typ))
       end=await snap();expected=step['after']
       if actor=='ai':
        assert end['players'][0]['active']['id']==expected['players'][0]['active']['id']
        assert end['players'][0]['active']['damage']==expected['players'][0]['active']['damage']
        assert any(h['type']=='attack' and h['player']=='ai' for h in end['history'][n:])
       else:
        # The Mighty Change shuffles the deck; compare every physical card
        # and all remaining player state, without requiring identical random order.
        actual_players=json.loads(json.dumps(end['players']))
        expected_players=json.loads(json.dumps(expected['players']))
        if typ=='use_ability' and m in ('ABILITY_MIGHTY_CHANGE','PASSIVE_MIGHTY_SOUL_ENTRY_RESTRICTION'):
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
`+gate);
new vm.Script(builder,{filename:b});
fs.writeFileSync(b,builder);fs.writeFileSync(p,py);
console.log('RESIDUAL_14_DOM_ADAPTER_INSTALLED');
