"""Regression: an official bench-targeting attack must execute from physical DOM taps."""
import asyncio,json,os,subprocess
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args

ROOT=Path(__file__).resolve().parents[1]
GENERATOR=r'''
"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const W=require("./scripts/lib/shared-effect-engine-worker.cjs");
const context={window:{},console,performance,Math,setTimeout};
vm.runInNewContext(fs.readFileSync("ui/engine.bundle.js","utf8"),context);
const records=context.window.Pokeca.getReferenceEffectCatalog({includeExtensions:true}).records.filter(r=>r.name==="オリーヴァex");
assert(records.length===4);
const fixtures=records.map(print=>{
 const index=print.attacks.findIndex(a=>a.plan?.mechanic==="ATTACK_REPEAT_TARGET_DAMAGE");
 assert(index>=0);
 const effect={...print.attacks[index],effectIndex:index};
 const f=W.prepare(print,effect,"attack");
 assert(f.port&&!f.blocked,f.blocked);
 const option=f.port.getPokemonActions("you",f.sourceId).find(o=>o.kind==="attack"&&o.action?.attackIndex===index);
 assert(option?.enabled);
 const game=f.port.getSnapshot(),active=game.players[1].active,bench=game.players[1].bench[0];
 assert(active&&bench);
 return {game,sourceId:f.sourceId,officialCardId:String(print.officialCardId),effectId:effect.effectId,attackIndex:index,active:active.id,bench:bench.id};
});
process.stdout.write(JSON.stringify(fixtures));
'''

async def main():
 fixtures=json.loads(subprocess.check_output(['node','-e',GENERATOR],cwd=ROOT,text=True))
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  for f in fixtures:
   for active_count,bench_count in [(4,2),(6,0),(0,6)]:
    device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
    context=await browser.new_context(**device,service_workers='allow')
    page=await context.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')+'#battle',wait_until='domcontentloaded')
    await page.wait_for_function('window.PokecaMobile&&window.PokecaImageRegistryStatus?.state==="ready"',timeout=60000)
    result=await page.evaluate('game=>PokecaMobile.port.loadGame(game)',f['game']);assert result['ok'],result
    await page.locator('#menu-open').tap()
    toggle=page.get_by_role('button',name='AI自動応答：オン（タップでオフ）',exact=True)
    if await toggle.count():await toggle.tap()
    else:await page.locator('#sheet-close').tap()
    before=await page.evaluate('PokecaMobile.port.getSnapshot()')
    assert before['turnPlayer']=='you'
    await page.locator(f'#self-active [data-card-id="{f["sourceId"]}"]').tap()
    await page.locator('#pokemon-actions').get_by_role('button',name='ワザを使う',exact=True).tap()
    await page.locator(f'#attack-actions [data-action-kind="attack"][data-attack-index="{f["attackIndex"]}"]').tap()
    active=page.locator(f'.counter-target[data-target-id="{f["active"]}"]')
    bench=page.locator(f'.counter-target[data-target-id="{f["bench"]}"]')
    await bench.wait_for(state='visible',timeout=15000)
    assert 'バトル場' in await active.inner_text()
    assert 'ベンチ 1' in await bench.inner_text()
    assert await page.locator('#reference-counter-choices').evaluate('(e)=>getComputedStyle(e).gridTemplateColumns.split(" ").length')==4
    for tile,count in [(active,active_count),(bench,bench_count)]:
     assert await tile.locator('img:not([hidden])').count()>=1
     for _ in range(count):await tile.locator('button').last.tap()
    assert f'追加 {active_count*20}ダメージ' in await active.inner_text()
    assert f'追加 {bench_count*20}ダメージ' in await bench.inner_text()
    await page.get_by_role('button',name='この配分で決定',exact=True).tap()
    await page.locator('#confirm-ok').tap()
    await page.wait_for_function('n=>PokecaMobile.port.getSnapshot().history.length>n',arg=len(before['history']))
    after=await page.evaluate('PokecaMobile.port.getSnapshot()')
    events=after['history'][len(before['history']):]
    assert any(e.get('type')=='attack' and e.get('details',{}).get('effectId')==f['effectId'] for e in events),events
    for key,amount in [('active',active_count*20),('bench',bench_count*20)]:
     hits=[e['details']['amount'] for e in events if e.get('details',{}).get('command')=='DAMAGE' and not e['details'].get('reference') and e['details'].get('targetInstanceId')==f[key]]
     assert hits==([amount] if amount else []),(f['officialCardId'],key,hits)
    assert not errors,errors
    print('REAL_DOM_OIL_MACHINE_GUN_PASS',f['officialCardId'],f'{active_count*20}+{bench_count*20}',flush=True)
    await context.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
