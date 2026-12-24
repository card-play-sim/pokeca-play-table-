"""Attached Energy/Tools stay identifiable on the board and in the zoom.

Regression for the 2026-12-20 report: a benched Pikachu ex had three Energy
attached, but the small overlapping board icons could not be identified and
a long press did not reveal what was attached (the zoom showed only the
Pokémon art). The board thumbnails now carry a readable label and never
overlap, and the long-press zoom lists every attached card by name.
"""
import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = (ROOT / 'tests/fixtures/g-base-008-browser.js').read_text()


async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'), args=session_ca_args())
        device = dict(p.devices['Pixel 5']); device.pop('default_browser_type', None)
        c = await b.new_context(**device, service_workers='allow')
        page = await c.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765/') + '?validation=1#battle', wait_until='domcontentloaded')
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"')
        await page.wait_for_function('window.PokecaUpdateStatus?.state==="ready"&&document.getElementById("save-status").textContent==="自動保存済"', timeout=60000)

        async def snap():
            return await page.evaluate('PokecaMobile.port.getSnapshot()')

        async def long_press(point):
            cdp = await c.new_cdp_session(page)
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': point['x'], 'y': point['y']}]})
            await page.wait_for_timeout(600)
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            await cdp.detach()
            await page.wait_for_function('document.getElementById("card-zoom").open')
            await page.wait_for_timeout(100)

        async def center_of(selector):
            return await page.evaluate('''selector=>{const e=document.querySelector(selector);if(!e)throw Error("MISSING:"+selector);const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}''', selector)

        async def zoom_rows():
            return await page.evaluate('''()=>[...document.querySelectorAll('.zoom-attachment')].map(r=>({name:r.querySelector('.zoom-attachment-name').textContent,kind:r.querySelector('.zoom-attachment-kind').textContent,count:r.querySelector('.zoom-attachment-count').textContent}))''')

        async def close_zoom():
            await page.locator('#card-zoom-close').tap()
            await page.locator('#card-zoom').wait_for(state='hidden')
            await page.wait_for_timeout(750)

        for width, height in [(412, 915), (320, 568)]:
            await page.set_viewport_size({'width': width, 'height': height})
            await page.evaluate(FIXTURE, {
                'active': ['メガガルーラex', 'ドラメシヤ'],
                'bench': {'0': ['マシマシラ'], '1': ['ドロンチ']},
                'energy': {'0': {'0': ['基本悪エネルギー', '基本悪エネルギー', 'イグニッションエネルギー']}, '1': {'0': ['基本炎エネルギー']}},
                'tools': {'0': {'0': ['ヒーローマント']}},
            })
            before = await snap()
            assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')

            # Portrait layout uses the dynamic viewport without pushing the hand offscreen.
            assert await page.evaluate("""() => {
              const rect = s => document.querySelector(s).getBoundingClientRect();
              const active = rect('#self-active .card'), bench = rect('#self-bench .card');
              return rect('#app').height >= innerHeight - 1 &&
                rect('#self-hand').bottom <= innerHeight + 1 &&
                active.bottom <= bench.top + 1 &&
                (innerHeight < 900 || (active.height > 124 && bench.height > 91));
            }""")
            # Board thumbnails carry readable labels and never overlap.
            labels = await page.evaluate('''()=>[...document.querySelectorAll('#self-bench .attached-energy-label')].map(e=>e.textContent)''')
            assert labels == ['悪', 'イグニッションエネルギー', 'ヒーローマント'], labels
            geometry = await page.evaluate('''()=>{
              const card=document.querySelector('#self-bench .card'),cr=card.getBoundingClientRect();
              const thumbs=[...card.querySelectorAll('.attached-energy-card')].map(e=>e.getBoundingClientRect());
              let overlap=0;
              for(let i=0;i<thumbs.length;i++)for(let j=i+1;j<thumbs.length;j++){
                const a=thumbs[i],b=thumbs[j];
                const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
                if(w>1&&h>1)overlap++;
              }
              return {overlap,inside:thumbs.every(r=>r.left>=cr.left-1&&r.right<=cr.right+1&&r.bottom<=cr.bottom+1&&r.top>=cr.top-1)};
            }''')
            assert geometry == {'overlap': 0, 'inside': True}, geometry

            # An intact label alone is insufficient if CSS hides the art.
            assert await page.evaluate("""() => {
              const card = document.querySelector('#self-bench .card');
              const hp = card.querySelector('.field-hp').getBoundingClientRect();
              const icons = [...card.querySelectorAll('.attached-energy-thumb')];
              return icons.length === 3 && icons.every(icon =>
                [...icon.querySelectorAll('img')].some(img => {
                  const r = img.getBoundingClientRect();
                  return r.width > 0 && r.height > 0 && r.top >= hp.bottom - 1;
                })) && card.querySelector('[data-attached-count="2"] b').getBoundingClientRect().width > 0;
            }""")
            # Long press on the benched Pokémon lists every attached card.
            await long_press(await center_of('#self-bench .card'))
            rows = await zoom_rows()
            assert rows == [
                {'name': '基本悪エネルギー', 'kind': 'エネルギー', 'count': '2枚'},
                {'name': 'イグニッションエネルギー', 'kind': '特殊エネルギー', 'count': '1枚'},
                {'name': 'ヒーローマント', 'kind': 'どうぐ', 'count': '1枚'},
            ], rows
            panel = await page.evaluate('''()=>{const r=document.querySelector('.zoom-attachments').getBoundingClientRect();const img=document.querySelector('#card-zoom-art > img').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,artH:img.height,artBottom:img.bottom};}''')
            assert panel['left'] >= 0 and panel['right'] <= width + 1 and panel['bottom'] <= height + 1, panel
            assert panel['artH'] > 80 and panel['artBottom'] <= panel['top'] + 1, panel
            assert await snap() == before
            await close_zoom()

            # Long press directly on an attached-card icon opens the same list.
            await long_press(await center_of('#self-bench .attached-energy-card'))
            assert await zoom_rows() == rows
            assert await snap() == before
            await close_zoom()

            # The opponent's benched Pokémon is checkable the same way.
            await long_press(await center_of('#opponent-bench .card'))
            assert await zoom_rows() == [{'name': '基本炎エネルギー', 'kind': 'エネルギー', 'count': '1枚'}]
            assert await snap() == before
            await close_zoom()

            # A card without attachments shows no attachment panel.
            await long_press(await center_of('#self-active .card'))
            assert await page.locator('.zoom-attachments').count() == 0
            await close_zoom()

        assert not errors, errors
        print('attached cards zoom ok')
        await b.close()


if __name__ == '__main__':
    asyncio.run(main())
