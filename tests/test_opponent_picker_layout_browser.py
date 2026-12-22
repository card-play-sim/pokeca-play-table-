"""Opponent deck picker layout regression (phone sizes).

Guards the 2026-12-22 report: in the "対戦相手を選ぶ" sheet the five-column
deck grid compressed its rows, so each deck's name / card count overflowed
under the next row's card image and the last rows were hard to reach.
The picker list must size its rows to their content, keep every name and
count inside its own cell, and scroll so the final row is fully visible.
"""
import asyncio, json, os
from pathlib import Path
from playwright.async_api import async_playwright
from test_fixed_deck_browser_images import session_ca_args

ROOT = Path(__file__).resolve().parents[1]

NAMES = ['ゲンガー', 'おまつりドラパ', 'ボムドラパ', 'ルカリオex', 'ミミロップ',
         'ピカチュウ', 'オリーヴァ', 'ブロロローム', 'レックウザ', 'メガキラフロル',
         'ファイアロー', 'ボムファイアロー', 'サーナイト', 'ドラパルトex', 'ピジョット',
         'カイリュー', 'ボーマンダ', 'メタグロス', 'ルギア', 'ホウオウ']

SETUP = r"""async (names) => {
  const {cards, plans} = await PokecaSavedDecks.loadCatalog();
  const picks = [];
  for (const r of plans.values()) {
    if (r.category !== 'pokemon' || r.facts?.basic !== true) continue;
    const card = cards.get(String(r.officialCardId));
    if (!card || PokecaSavedDecks.connectionError(String(r.officialCardId), card, r)) continue;
    picks.push(String(r.officialCardId));
    if (picks.length === 20) break;
  }
  if (picks.length < 1) throw Error('NO_VERIFIED_BASIC_PRINTS');
  const decks = names.map((name, i) => ({
    id: 'picker-layout-' + i, name, cards: {[picks[i % picks.length]]: 60}, blocked: []
  }));
  localStorage.setItem(PokecaSavedDecks.key, JSON.stringify({decks}));
  return decks.length;
}"""

# For every cell: its count text must end inside the cell, and must not reach
# into the cell one row below (5 columns in the picker, 4 on the home grid).
OVERLAP_CHECK = r"""(cols) => {
  const cells = [...document.querySelectorAll(%s)];
  const countSel = %s;
  const boxes = cells.map(c => ({
    cell: c.getBoundingClientRect(),
    count: c.querySelector(countSel).getBoundingClientRect(),
  }));
  let clipped = 0, overlaps = 0;
  boxes.forEach((b, i) => {
    if (b.count.bottom > b.cell.bottom + 1) clipped++;
    if (i + cols < boxes.length && b.count.bottom > boxes[i + cols].cell.top + 1) overlaps++;
  });
  return {cells: cells.length, clipped, overlaps};
}"""

PICKER_STATE = r"""() => {
  const list = document.getElementById('deck-home-opponent-list');
  const cells = [...list.querySelectorAll('.opponent-choice')];
  const last = cells[cells.length - 1].getBoundingClientRect();
  const lr = list.getBoundingClientRect();
  const form = document.querySelector('#deck-home-confirm form').getBoundingClientRect();
  return {
    canScroll: list.scrollHeight > list.clientHeight + 1,
    lastFullyVisible: last.bottom <= lr.bottom + 1 && last.top >= lr.top - 1,
    buttonsInViewport: form.bottom <= innerHeight + 1 && form.top >= 0,
  };
}"""


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_EXECUTABLE'), args=session_ca_args())
        device = dict(playwright.devices['Pixel 5'])
        device.pop('default_browser_type', None)
        context = await browser.new_context(**device, service_workers='allow')
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        await page.goto(os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765/'),
                        wait_until='domcontentloaded')
        await page.wait_for_function(
            'window.PokecaSavedDecks&&window.PokecaMobile&&window.PokecaImageRegistryStatus?.state==="ready"',
            timeout=90000)
        seeded = await page.evaluate(SETUP, NAMES)
        assert seeded == len(NAMES), seeded
        await page.reload(wait_until='domcontentloaded')
        await page.wait_for_function(
            'document.querySelectorAll("#deck-home-grid .deck-home-card").length===%d' % len(NAMES),
            timeout=90000)
        # Own-deck home grid: names/counts stay inside their own row too.
        home = await page.evaluate(OVERLAP_CHECK % (
            json.dumps('#deck-home-grid .deck-home-card'), json.dumps('.deck-home-card-count')), 4)
        assert home == {'cells': len(NAMES), 'clipped': 0, 'overlaps': 0}, home

        await page.get_by_role('button', name='対戦する', exact=True).first.tap()
        modal = page.locator('#deck-home-confirm')
        await modal.wait_for(state='visible')
        await page.wait_for_function(
            'document.querySelectorAll("#deck-home-opponent-list .opponent-choice").length===%d'
            % len(NAMES), timeout=30000)
        assert await page.locator('#deck-home-opponent-list').evaluate(
            'e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===5')

        for width, height in ((393, 851), (360, 740), (320, 640), (360, 560)):
            await page.set_viewport_size({'width': width, 'height': height})
            await page.wait_for_timeout(250)
            result = await page.evaluate(OVERLAP_CHECK % (
                json.dumps('#deck-home-opponent-list .opponent-choice'),
                json.dumps('.opponent-choice-count')), 5)
            assert result == {'cells': len(NAMES), 'clipped': 0, 'overlaps': 0}, (width, height, result)
            state = await page.evaluate(PICKER_STATE)
            assert state['canScroll'], (width, height, state)
            assert state['buttonsInViewport'], (width, height, state)
            # Scrolling to the end must reveal the whole final row.
            await page.evaluate(
                "const l=document.getElementById('deck-home-opponent-list');"
                "l.scrollTop=l.scrollHeight;")
            await page.wait_for_timeout(200)
            state = await page.evaluate(PICKER_STATE)
            assert state['lastFullyVisible'], (width, height, state)
            await page.evaluate(
                "document.getElementById('deck-home-opponent-list').scrollTop=0;")
        (ROOT / 'artifacts').mkdir(exist_ok=True)
        await page.set_viewport_size({'width': 393, 'height': 851})
        await page.wait_for_timeout(250)
        await page.screenshot(path=str(ROOT / 'artifacts/opponent-picker-layout.png'))
        assert not errors, errors
        await browser.close()
        print('opponent picker layout regression: OK (%d decks)' % len(NAMES))


asyncio.run(main())

# CI retrigger after timing-dependent failures (no behavior change).
