"""No traffic leaves this browser. Use the real mobile turn, Worker and finish flow."""
import asyncio, hashlib, json, os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
from browser_opening import finish_opening

ROOT = Path(__file__).resolve().parents[1]
def sha(value):
    return hashlib.sha256(value).hexdigest()

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
        device=dict(p.devices['Pixel 5'])
        device.pop('default_browser_type',None)
        ctx=await browser.new_context(**device,service_workers='block')
        posted,errors,queries=[],[],[]
        host='test.pokeca-play-table.pages.dev'
        async def handle(route):
            req=route.request
            u=urlsplit(req.url)
            if u.hostname!=host:
                return await route.abort()
            if u.path=='/api/learning/status':
                return await route.fulfill(json={'enabled':True,'schema':2})
            if u.path=='/api/learning/policy':
                queries.append(u.query)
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
        await page.evaluate("""manifest=>{
          document.querySelector('#ai-training-mode').value='pro';
          return PokecaMobile.startSavedDeck(manifest);
        }""",json.loads((ROOT/'research/prebattle-input.json').read_text()))
        await finish_opening(page,bench=False)
        await page.wait_for_function('document.querySelector("#turn-label").textContent.includes("AIプロ")')
        await page.locator('#end-turn').tap()
        await page.locator('#confirm-ok').tap()
        await page.wait_for_function("""()=>{const g=PokecaMobile.port.getSnapshot();
          return g.turnNumber>=3&&g.turnPlayer==='you'}""",timeout=120000)
        assert not posted
        await page.locator('#concede-match').tap()
        await page.locator('#confirm-ok').tap()
        for _ in range(100):
            if posted: break
            await page.wait_for_timeout(100)
        assert not errors,errors
        assert len(posted)==1,(len(posted),queries)
        row=posted[0]
        assert row['schema']==2 and row['ending']=='concession' and row['decisions']
        assert row['engineVersion']==key and row['aiVersion']==sha(('pro:'+key).encode())
        assert all(d['chosenType'] in d['legalTypes'] for d in row['decisions'])
        assert not any(k in json.dumps(row) for k in ['"privateRoot":','"referenceRngState":','"hand":','"prizeCards":','"officialCardId":','"strategyDeckProfile":'])
        print('PASS Pro Worker, finish, unique upload, version isolation',len(row['decisions']))
        await browser.close()

if __name__=='__main__':
    asyncio.run(main())
