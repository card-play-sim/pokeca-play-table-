"""No traffic leaves this browser. Use the real mobile turn, Worker and finish flow."""
import asyncio, hashlib, json, os, sys
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.async_api import async_playwright
from browser_opening import finish_opening

ROOT = Path(__file__).resolve().parents[1]
def sha(value):
    return hashlib.sha256(value).hexdigest()

async def run(mode):
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
        device=dict(p.devices['Pixel 5'])
        device.pop('default_browser_type',None)
        ctx=await browser.new_context(**device,service_workers='block')
        posted,errors,queries=[],[],[]
        host='test.pokeca-play-table.pages.dev'
        approved=[]
        async def handle(route):
            req=route.request
            u=urlsplit(req.url)
            if u.hostname!=host:
                return await route.abort()
            if u.path=='/api/learning/status':
                return await route.fulfill(json={'enabled':True,'schema':2})
            if u.path=='/api/learning/policy':
                queries.append(u.query)
                q=parse_qs(u.query)
                if mode and q['engineVersion']==[key] and not posted:
                    model=json.dumps(dict(schema=4,regulation='H/I/J',engineVersion=key,
                        basePolicy=sha(('pro:'+key).encode()),approved=False,
                        rules=[dict(race='behind',space='open',**{'from':'evolve','to':'attach_energy'})]))
                    approved.append(sha(model.encode()))
                    return await route.fulfill(json=dict(approved=True,regulation='H/I/J',engineVersion=key,
                        policyVersion=approved[0],modelJSON=model,evidenceSha='a'*64))
                return await route.fulfill(status=204)
            if u.path=='/api/learning/records':
                posted.append(req.post_data_json)
                return await route.fulfill(status=201,json={'status':'stored'})
            path=(ROOT/(u.path[1:] or 'index.html')).resolve()
            if not path.is_relative_to(ROOT) or not path.is_file():
                return await route.fulfill(status=404)
            return await route.fulfill(path=path)
        await ctx.route('**/*',handle)
        page=await ctx.new_page()
        page.on('pageerror',lambda e:errors.append(str(e)))
        await page.goto('https://'+host+'/#battle',wait_until='domcontentloaded')
        await page.wait_for_function('window.PokecaMobile&&window.PokecaUpdateStatus&&PokecaImageRegistryStatus?.state==="ready"')
        files={'./ui/'+f+'?build=267':sha((ROOT/'ui'/f).read_bytes()) for f in ('engine.bundle.js','teacher-pro-worker.js')}
        key=sha(('pro-cycle-v1:'+':'.join(files.values())).encode())
        await page.evaluate("""files=>{
          Object.assign(PokecaUpdateStatus,{coherent:true,releaseFiles:files});
          dispatchEvent(new Event('pokeca-release-ready'));
        }""",files)
        await page.wait_for_function("localStorage.getItem('pokeca-learning-group-enabled')==='yes'")
        if mode:
            for _ in range(100):
                if approved: break
                await page.wait_for_timeout(50)
            assert approved
            await page.wait_for_timeout(300)
        await page.evaluate("""manifest=>{
          return PokecaMobile.startSavedDeck(manifest);
        }""",json.loads((ROOT/'research/prebattle-input.json').read_text()))
        await finish_opening(page,bench=False)
        await page.wait_for_function('document.querySelector("#turn-label").textContent.includes("AIプロ")')
        if mode:
            # Shorten only the initial piles. Real AI, turn dispatch, saves and
            # deck exhaustion run through the unmodified browser application.
            await page.evaluate("""([manifest,review])=>{
              PokecaMobile.setAnimationsEnabled(false);
              const {port}=PokecaMobile,s=port.getResumeSnapshot();
              let seed=2;
              const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
              s.game=Pokeca.createReferenceValidationMatch({decks:manifest.decks},{rng,firstPlayer:'you',firstDeck:1}).game;
              for(const p of s.game.players){
                const pile=[...p.deck,...p.hand];
                p.hand=[];
                p.deck=p.id==='you'?pile.slice(0,1):pile.filter(c=>c.evolvesFrom&&
                  ![p.active,...p.bench].some(m=>(m.species||m.name)===c.evolvesFrom)).slice(0,2);
                if(review&&p.id==='ai')p.hand=[pile.find(c=>c.kind==='energy'&&!c.isSpecial)];
                p.discard.push(...pile.filter(c=>!p.deck.includes(c)&&!p.hand.includes(c)));
              }
              const fixture=Pokeca.createUIPort({getGame:()=>s.game,setGame:g=>{s.game=g;}});
              const loaded=fixture.loadGame(s.game);if(!loaded.ok)throw Error(JSON.stringify(loaded.errors));
              s.research.initialState=s.game;s.research.steps=[];
              const r=port.restoreSession(s);if(!r.ok)throw Error(JSON.stringify(r.errors));
            }""",[json.loads((ROOT/'research/prebattle-input.json').read_text()),mode=="review"])
        await page.locator('#end-turn').tap()
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function("""()=>{const g=PokecaMobile.port.getSnapshot();
          return g.turnNumber>=3&&g.turnPlayer==='you'}""",timeout=120000)
        assert not posted
        if mode:
            async def checkpoint():
                await page.wait_for_function("!PokecaMobile.isOpponentBusy()")
                return await page.evaluate("""async()=>{
                  await PokecaMobile.prepareForUpdate();
                  const s=await PokecaStorage.createIndexedMatchStore(localStorage).read(PokecaMobile.port.getSessionId());
                  return [s.localLearning.pin.version,s.localLearning.record.steps.length,s.game.turnNumber,s.uiAIPro.receipts.map(r=>r.learning)]
                }""")
            before=await checkpoint()
            assert before[0]==approved[0] and before[1]>0,before
            assert before[3] and all(t and t['policy']==approved[0] and t['rules']==1
                                     and isinstance(t['candidates'],int) and t['reason'] for t in before[3]),before
            if mode=='reload':
                await page.reload(wait_until='domcontentloaded')
            if mode=='reopen':
                url=page.url
                await page.close()
                page=await ctx.new_page()
                page.on('pageerror',lambda e:errors.append(str(e)))
                await page.goto(url,wait_until='domcontentloaded')
            await page.wait_for_function("window.PokecaMobile&&PokecaMobile.port.getSnapshot().turnNumber===3")
            await page.evaluate("PokecaMobile.setAnimationsEnabled(false)")
            # SW is intentionally blocked in the test: restore the verified
            # installed release manifest, as a real controlled PWA does.
            await page.evaluate("files=>Object.assign(PokecaUpdateStatus,{coherent:true,releaseFiles:files})",files)
            assert await checkpoint()==before
            assert not posted
            await page.locator('#end-turn').tap()
            await page.locator('#confirm-ok').tap()
        else:
            await page.locator('#concede-match').tap()
            await page.locator('#confirm-ok').tap()
        for _ in range(600 if mode=="review" else 100):
            if posted: break
            await page.wait_for_timeout(100)
        await page.wait_for_timeout(300)
        assert not errors,errors
        assert len(posted)==1,(len(posted),queries)
        row=posted[0]
        assert row['schema']==2 and row['ending']==('win' if mode else 'concession') and row['decisions']
        assert '"learning"' not in json.dumps(row)
        assert row['engineVersion']==key and row['aiVersion']==sha(('pro:'+key+(':'+approved[0] if mode else '')).encode())
        assert all(d['chosenType'] in d['legalTypes'] for d in row['decisions'])
        assert not any(k in json.dumps(row) for k in ['"privateRoot":','"referenceRngState":','"hand":','"prizeCards":','"officialCardId":','"strategyDeckProfile":'])
        if mode in ['reload','reopen']:
            # Inspect the actual saved archive after the ordinary mobile
            # finish flow. A missing callback formerly left this pending
            # indefinitely until another unrelated warmup recreated it.
            get_tactical = """async id=>{
              const db=await new Promise((yes,no)=>{const r=indexedDB.open('pokeca-private-learning-v1',1);r.onsuccess=()=>yes(r.result);r.onerror=no;});
              return await new Promise((yes,no)=>{const r=db.transaction('records').objectStore('records').get(id);r.onsuccess=()=>{const t=r.result?.tactical;db.close();yes(t);};r.onerror=no;});
            }"""
            for _ in range(240):
                tactical=await page.evaluate(get_tactical,row['matchId'])
                if tactical and tactical.get('status')=='done': break
                if tactical and tactical.get('status')=='held': break
                await page.wait_for_timeout(500)
            assert tactical and tactical.get('status')=='done',tactical
            assert tactical.get('processed')==tactical.get('selected'),tactical
            assert len(posted)==1
            print('PASS resumed real mobile flow: tactical analysis completed',tactical.get('processed'))
        if mode:
            assert {d['turn'] for d in row['decisions']}=={2,4},row
            assert len(row['decisions'])>before[1]
            print(mode,before[1],row['ending'],[d['reasonCode'] for d in row['decisions']])
        print('PASS Pro Worker, finish, unique upload, version isolation',len(row['decisions']))
        await browser.close()
        return row

async def main():
    await run(None)
    reviewed=await run('review')
    assert any(d.get('comparison',{}).get('paths') for d in reviewed['decisions']),reviewed
    for mode in ['continuous','reload','reopen']:
        row=await run(mode)
        if mode=='continuous':
            baseline=row
        else:
            assert {k:v for k,v in row.items() if k!='matchId'}=={k:v for k,v in baseline.items() if k!='matchId'}

async def resume_tactical_only():
    for mode in ['reload','reopen']:
        await run(mode)

if __name__=='__main__':
    asyncio.run(resume_tactical_only() if '--resume-tactical-only' in sys.argv else main())
