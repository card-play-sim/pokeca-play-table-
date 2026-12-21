"""Play menu contents in real Chromium.

The normal play menu must not expose developer/test entries (fictional
demo battle, reference-deck JSON import, JSON test matches, practice
scenario preparation). Those stay available only in developer validation
mode (?validation=1), like the fixed-deck validation entries. The empty
board panel likewise must not offer the practice board in normal use,
while the normal routes (deck list, online battle) keep working.
"""
import asyncio, os
from playwright.async_api import async_playwright

URL = os.environ.get('POKECA_TEST_URL', 'http://127.0.0.1:8765')

DEV_ITEMS = [
    '開発用：架空カードのAI試験対戦',
    '公式証跡つき参照デッキJSONを開く',
    '60枚デッキJSONで試験対戦開始',
]
NORMAL_ITEMS = [
    '対戦ログをダウンロード（JSON）',
    '通信対戦',
    '盤面をクリア（空にする）',
    '公式コード取り込み',
]


async def menu_texts(page):
    await page.locator('#menu-open').tap()
    await page.locator('#practice-menu button').first.wait_for()
    texts = await page.evaluate(
        "[...document.querySelectorAll('#practice-menu button')].map(b => b.textContent.trim())"
    )
    await page.locator('#sheet-close').tap()
    return texts


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        device = dict(p.devices['Pixel 5']); device.pop('default_browser_type', None)
        context = await browser.new_context(**device, service_workers='block')
        page = await context.new_page()
        page.set_default_timeout(60000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))

        # --- Normal mode: no developer/test entries anywhere ---
        await page.goto(URL + '/#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"', timeout=60000)

        texts = await menu_texts(page)
        for item in DEV_ITEMS:
            assert item not in texts, ('DEV_ITEM_VISIBLE_IN_NORMAL_MENU', item, texts)
        assert not any(t.endswith('の実証を準備') for t in texts), ('PRACTICE_SCENARIO_VISIBLE', texts)
        for item in NORMAL_ITEMS:
            assert item in texts, ('NORMAL_ITEM_MISSING', item, texts)
        assert any(t.startswith('AI自動応答：') for t in texts), ('AI_AUTO_TOGGLE_MISSING', texts)
        assert any(t.startswith('相手AIの番を実行') for t in texts), ('AI_TURN_BUTTON_MISSING', texts)

        # Empty board panel: practice board entry hidden, normal routes work.
        await page.locator('#empty-board').wait_for(state='visible')
        assert await page.locator('#empty-board-practice').is_hidden(), 'PRACTICE_BUTTON_VISIBLE_ON_EMPTY_BOARD'
        assert await page.locator('#empty-board-home').is_visible(), 'EMPTY_BOARD_HOME_MISSING'
        assert await page.locator('#empty-board-online').is_visible(), 'EMPTY_BOARD_ONLINE_MISSING'
        await page.locator('#empty-board-online').tap()
        await page.locator('#online-realtime').wait_for(state='visible')
        await page.locator('#sheet-close').tap()
        await page.locator('#empty-board-home').tap()
        await page.wait_for_function("location.hash===''")
        await page.locator('#deck-home').wait_for(state='visible')

        # --- Developer validation mode: entries remain available ---
        await page.goto(URL + '/?validation=1#battle', wait_until='domcontentloaded', timeout=60000)
        await page.wait_for_function('window.PokecaMobile&&PokecaImageRegistryStatus.state==="ready"', timeout=60000)
        texts = await menu_texts(page)
        for item in DEV_ITEMS:
            assert item in texts, ('DEV_ITEM_MISSING_IN_VALIDATION_MENU', item, texts)
        assert any(t.endswith('の実証を準備') for t in texts), ('PRACTICE_SCENARIO_MISSING_IN_VALIDATION', texts)
        await page.locator('#empty-board').wait_for(state='visible')
        assert await page.locator('#empty-board-practice').is_visible(), 'PRACTICE_BUTTON_MISSING_IN_VALIDATION'

        assert not errors, errors
        print('PLAY_MENU_ITEMS_BROWSER_PASS')
        await browser.close()


asyncio.run(main())
