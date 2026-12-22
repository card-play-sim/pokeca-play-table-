"""Exercise the existing deck pages at a mobile Chromium viewport."""
import os
import json
import re
from pathlib import Path
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from test_fixed_deck_browser_images import session_ca_args
from playwright.sync_api import expect, sync_playwright


# Performance grouping mirrors printPerformanceKey in ui/deck-builder.js:
# prints share one search result only when name AND performance match.
# (The JS grouping itself is pinned against the real catalog by
# tests/deck-search-performance-groups.test.cjs.)
_REPO_ROOT = Path(__file__).resolve().parent.parent
_PLANS = {}
for _record in (json.loads((_REPO_ROOT / 'data/reference-effects/plans.json').read_text(encoding='utf-8'))['records']
                + json.loads((_REPO_ROOT / 'data/effect-extensions/compiled.json').read_text(encoding='utf-8'))['records']):
    _PLANS.setdefault(str(_record['officialCardId']), _record)
_BOILERPLATE = [re.sub(r'\s', '', s) for s in [
    'グッズは、自分の番に何枚でも使える', 'サポートは、自分の番に1枚しか使えない',
    'スタジアムは、自分の番に1枚だけ出せる', '同じ名前のスタジアムは場に出せない',
    'ポケモンのどうぐは、', 'ポケモン1匹につき1枚だけ',
    'ACE SPECのカードは、デッキに1枚しか入れられない',
    'ACESPECのカードは、デッキに1枚しか入れられない']]


def _print_text_key(value):
    if isinstance(value, list):
        text = ''.join(str(v) for v in value)
    elif value is None:
        text = ''
    else:
        text = str(value)
    text = re.sub(r'\s', '', text)
    return '。'.join(s for s in text.split('。')
                     if s and not any(s.startswith(b) for b in _BOILERPLATE))


def _effect_key(effect):
    plan = effect.get('plan') or {}
    return '\x01'.join([effect.get('name') or '', '/'.join(effect.get('cost') or []),
                        '' if effect.get('damage') is None else str(effect.get('damage')),
                        _print_text_key(effect.get('text')), plan.get('mechanic') or '',
                        '/'.join(plan.get('commands') or [])])


def performance_group_key(record):
    plan = _PLANS.get(str(record['officialCardId']))
    if plan is None:
        performance = 'no-plan'
    else:
        facts = plan.get('facts') or {}
        main = plan.get('mainPlan') or {}
        performance = json.dumps({
            'hp': facts.get('hp'), 'types': facts.get('types'),
            'weakness': facts.get('weakness'), 'resistance': facts.get('resistance'),
            'retreatCost': facts.get('retreatCost'), 'stage': facts.get('stage'),
            'evolvesFrom': facts.get('evolvesFrom'),
            'attacks': [_effect_key(a) for a in plan.get('attacks') or []],
            'abilities': [_effect_key(a) for a in plan.get('abilities') or []],
            'rules': _print_text_key(plan.get('rulesText')),
            'text': _print_text_key(plan.get('text')),
            'main': main.get('mechanic') or '',
            'mainCommands': '/'.join(main.get('commands') or [])},
            ensure_ascii=False, sort_keys=True)
    return (record['category'] + '\x00' + record['source']['identityName']
            + '\x00' + performance)


def run(base):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"), args=session_ca_args())
        page = browser.new_page(
            viewport={"width": 320, "height": 700}, is_mobile=True, has_touch=True
        )
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/")
        page.get_by_role("link", name="新規デッキ").click()
        name = page.locator("#deck-name")
        name.fill("モバイル検証・下書き")
        expect(page.locator('.deck-empty-guide')).to_be_visible()
        expect(page.locator('#deck-remaining')).to_have_text('あと60枚')
        assert page.evaluate("""() => {
            const overview=document.querySelector('#deck-overview');
            const guide=overview.querySelector('.deck-empty-guide');
            const add=document.querySelector('.builder-add').getBoundingClientRect();
            return guide.getBoundingClientRect().width>=overview.getBoundingClientRect().width-2 &&
                guide.getBoundingClientRect().height<150 && add.height>=44 &&
                add.bottom<overview.getBoundingClientRect().top && add.bottom<innerHeight &&
                document.documentElement.scrollWidth<=innerWidth;
        }""")
        expect(page.locator('#deck-list.is-empty .builder-group')).to_have_count(6)
        expect(page.locator('#deck-list.is-empty .builder-card')).to_have_count(0)
        def open_search():
            page.get_by_role("link", name="カードを追加").click()
            expect(page.get_by_role("heading", name="カード検索・追加")).to_be_visible()
            expect(page.locator("#deck-overview")).to_be_visible()
            expect(page.locator("#search-screen")).to_be_visible()
            assert page.locator('#cards').evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length") == 5
            expect(page.locator('#card-sort')).to_be_visible()
            expect(page.locator('#more')).to_have_count(0)
            assert page.locator('.picker-controls').bounding_box()['height']<145
        def back_to_editor():
            page.locator("#close-picker").click()
            expect(page.locator("#deck-overview")).to_be_visible()
            expect(page.locator("#cards")).to_be_hidden()
        open_search()
        classification = page.evaluate("async()=> (await (await fetch('data/deck-building/catalog.json')).json())")
        assert len(classification['records']) == 5073, '4,995 protected + 78 M7 official J print records'
        assert not classification['blocked']
        assert len([r for r in classification['records'] if r['pack']=='M7' and r['regulationMark']=='J'])==78
        extension = page.evaluate("async()=> (await (await fetch('data/deck-building/official-import-verified-extension.json')).json())")
        protected_ids = {str(r['officialCardId']) for r in classification['records']}
        newly_verified = [r for r in extension['records']
            if r['legality']=='printed-hij' and str(r['officialCardId']) not in protected_ids]
        # Actual mobile DOM interaction: find an exact M7 print, load the official
        # full-size image, add the card, remove it, and continue normal deck tests.
        page.locator('#regulation').select_option('J')
        page.locator('#category').select_option('pokemon')
        page.locator('#query').fill('50856')
        expect(page.locator('#cards .builder-card')).to_have_count(1)
        m7_image=page.locator('#cards .builder-card img')
        expect(m7_image).to_have_attribute('src','https://www.pokemon-card.com/assets/images/card_images/large/M7/050856_P_MADATSUBOMI.jpg')
        page.wait_for_function("document.querySelector('#cards img').naturalWidth>0",timeout=60000)
        add_m7=page.get_by_role('button',name='マダツボミを追加',exact=True)
        expect(add_m7).to_have_text('＋追加')
        assert add_m7.bounding_box()['height']>=40
        add_m7.click()
        expect(page.locator('#total')).to_have_text('1 / 60枚')
        back_to_editor()
        expect(page.locator('.deck-empty-guide')).to_have_count(0)
        expect(page.locator('#deck-remaining')).to_have_text('あと59枚')
        page.get_by_role('button',name='マダツボミを1枚減らす').click()
        expect(page.locator('#total')).to_have_text('0 / 60枚')
        expect(page.locator('.deck-empty-guide')).to_be_visible()
        expect(page.locator('#deck-remaining')).to_have_text('あと60枚')
        open_search()
        page.locator('#regulation').select_option('J')
        page.locator('#category').select_option('goods')
        page.locator('#query').fill('49573')
        expect(page.locator('#cards .builder-card')).to_have_count(1)
        expect(page.locator('#cards img')).to_have_attribute(
            'src', 'https://www.pokemon-card.com/assets/images/card_images/large/MC/049573_T_POKEPADDO.jpg')
        page.locator('#query').fill('')
        page.locator('#regulation').select_option('')
        page.locator('#category').select_option('')
        labels = {'pokemon':'ポケモン','goods':'グッズ','support':'サポート','tool':'ポケモンのどうぐ','stadium':'スタジアム','energy':'エネルギー'}
        image_checks=[]
        for mark in ('H','I','J'):
            page.locator('#regulation').select_option(mark)
            for category in labels:
                page.locator('#category').select_option(category)
                matching = [r for r in classification['records'] if r['regulationMark']==mark and r['category']==category]
                matching += [r for r in newly_verified if r['regulationMark']==mark and r['category']==category]
                expected = len(matching)
                # Results are grouped by name AND performance: same-name prints
                # whose performance differs are separate results (種類), so the
                # expected count is the number of performance groups, computed
                # from the catalog + effect plans (mirrors printPerformanceKey
                # in ui/deck-builder.js; the exact JS grouping is pinned by
                # tests/deck-search-performance-groups.test.cjs).
                group_count = len({performance_group_key(r) for r in matching})
                expect(page.locator('#catalog-info')).to_have_text(f'{group_count}種類（公式印刷版 {expected}件）')
                expect(page.locator('#cards .builder-card')).to_have_count(group_count)
                if expected:
                    page.wait_for_function("document.querySelector('#cards img').naturalWidth>0",timeout=60000)
                    image_checks.append({'regulation':mark,'category':category,'imageUrl':page.locator('#cards img').first.get_attribute('src'),'success':True})
        page.locator('#regulation').select_option('')
        page.locator('#category').select_option('')
        # Search results must not repeat same-performance prints on the main
        # grid, yet the chooser must keep each official printing selectable.
        # Prints whose performance differs are separate results: ラティアスex
        # has two performance variants, so two exact-name results appear.
        page.locator('#query').fill('ラティアスex')
        # Partial matching also finds メガラティアスex; assert only the exact-name groups.
        latias_tiles = page.locator('#cards .builder-card').filter(has=page.get_by_text('ラティアスex', exact=True))
        expect(latias_tiles).to_have_count(2)
        latias = None
        for index in range(latias_tiles.count()):
            tile = latias_tiles.nth(index)
            expect(tile.locator('.add-card')).to_have_text('＋追加')
            expect(tile.locator('.print-chooser-open')).to_contain_text('絵柄')
            tile.locator('.print-chooser-open').click()
            expect(page.locator('#print-chooser')).to_be_visible()
            if page.locator('#chooser-cards .builder-card').filter(has_text='#48597').count():
                latias = tile
                break
            page.get_by_role('button', name='収録版選択を閉じる').click()
            expect(page.locator('#print-chooser')).not_to_be_visible()
        assert latias is not None, 'one ラティアスex performance group must contain print #48597'
        before_choose=page.locator('#total').inner_text()
        variant = page.locator('#chooser-cards .builder-card').filter(has_text='#48597')
        expect(variant).to_have_count(1)
        variant.get_by_role('button', name='ラティアスex #48597を選ぶ').click()
        expect(page.locator('#print-chooser')).not_to_be_visible()
        expect(page.locator('#total')).to_have_text(before_choose)
        expect(latias.locator('.search-card-tap')).to_have_attribute('data-official-card-id','48597')
        expect(latias.locator('small')).to_have_count(0)
        expect(latias.locator('img')).to_have_attribute('src', 'https://www.pokemon-card.com/assets/images/card_images/large/M2a/048597_P_RATEIASUEX.jpg')
        page.locator('#query').fill('48597')
        expect(page.locator('#cards .builder-card')).to_have_count(1)
        expect(page.locator('#cards .print-chooser-open')).to_have_count(0)
        page.locator('#query').fill('キチキギスex')
        kichi = page.locator('#cards .builder-card').filter(has=page.get_by_text('キチキギスex', exact=True))
        # キチキギスex also has two performance variants; each is its own
        # result and each keeps its prints behind the 絵柄 chooser.
        expect(kichi).to_have_count(2)
        expect(kichi.locator('.print-chooser-open')).to_have_count(2)
        page.locator('#query').fill('けーしぃ')
        expect(page.locator('#cards .search-card-name').first).to_have_text('ケーシィ')
        page.locator('#query').fill('')
        page.locator('#card-sort').select_option('name')
        assert page.locator('#cards .search-card-name').evaluate_all("""els=>{
            const key=v=>v.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
            const names=els.map(e=>e.textContent);const cmp=new Intl.Collator('ja',{numeric:true,sensitivity:'base'});
            return names.every((n,i)=>!i||cmp.compare(key(names[i-1]),key(n))<=0);
        }""")
        page.locator('#card-sort').select_option('id-desc')
        assert page.locator('#cards .builder-card').evaluate_all("els=>els.every((e,i)=>!i||Number(els[i-1].dataset.sortId)>=Number(e.dataset.sortId))")
        page.locator('#category').select_option('pokemon')
        page.locator('#card-sort').select_option('type')
        assert page.locator('#cards .builder-card').count()>48
        assert page.locator('#cards .builder-card').evaluate_all("els=>els.every((e,i)=>!i||Number(els[i-1].dataset.typeRank)<=Number(e.dataset.typeRank))")
        page.locator('#query').fill('47832')
        expect(page.locator('#cards .builder-card')).to_have_attribute('data-card-types','超')
        page.locator('#query').fill('')
        page.locator('#category').select_option('')
        page.locator('#card-sort').select_option('category')
        aces = [r for r in classification['records'] if r['aceSpec']]
        for index, ace in enumerate(aces[:2]):
            page.locator('#query').fill(ace['officialCardId'])
            page.locator('#cards .add-card').click()
            expect(page.locator('#total')).to_have_text('1 / 60枚')
            if index: expect(page.locator('#message')).to_contain_text('ACE SPEC')
        back_to_editor()
        page.get_by_role('button',name='を1枚減らす',exact=False).click()
        open_search()
        page.locator("#query").fill("47832")
        add = page.get_by_role("button", name="ケーシィを追加")
        expect(add).to_be_visible()
        expect(page.locator("#cards img")).to_have_attribute("src", "https://www.pokemon-card.com/assets/images/card_images/large/M1S/047832_P_KESHII.jpg")
        image = page.locator('#cards img')
        expect(image).to_be_visible()
        def assert_no_native_tap_flash(locator):
            assert locator.evaluate("el=>getComputedStyle(el).webkitTapHighlightColor") == 'rgba(0, 0, 0, 0)'
        assert_no_native_tap_flash(page.locator('#cards .search-card-tap'))
        assert_no_native_tap_flash(image)
        page.wait_for_function("document.querySelector('#cards img').naturalWidth>0",timeout=60000)
        # The bottom-sheet picker scrolls independently of the page. Ensure
        # the thumbnail is inside the viewport before sending mouse events.
        image.scroll_into_view_if_needed()
        box = image.bounding_box()
        assert box and 0 <= box['y'] and box['y'] + box['height'] <= 700
        point_x,point_y=box['x']+box['width']/2,box['y']+box['height']/2
        hit=page.evaluate("([x,y])=>{let e=document.elementFromPoint(x,y);return {tag:e?.tagName,cls:e?.className,alt:e?.getAttribute('alt'),imageRect:document.querySelector('#cards img')?.getBoundingClientRect().toJSON()}}",[point_x,point_y])
        print('DECK_LONG_PRESS_HIT_TARGET',json.dumps(hit,ensure_ascii=False),flush=True)
        page.evaluate("""()=>{window.__pressLog=[];for(let t of ['pointerdown','pointermove','pointerleave','pointercancel','pointerup','click'])document.addEventListener(t,e=>window.__pressLog.push({type:t,tag:e.target.tagName,cls:e.target.className,pointerType:e.pointerType}),true)}""")
        page.mouse.move(point_x,point_y)
        page.mouse.down()
        page.wait_for_timeout(650)
        print('DECK_LONG_PRESS_EVENTS',json.dumps(page.evaluate("window.__pressLog"),ensure_ascii=False),flush=True)
        print('DECK_LONG_PRESS_STATE',json.dumps(page.evaluate("()=>({open:document.querySelector('#card-preview').open,element:document.elementFromPoint(innerWidth/2,innerHeight/2)?.tagName})"),ensure_ascii=False),flush=True)
        expect(page.locator('#card-preview')).to_be_visible()  # must open while held
        page.mouse.up()
        expect(page.locator('#card-preview')).to_be_visible()  # must survive release
        expect(page.locator('#preview-image')).to_have_attribute('src',image.get_attribute('src'))
        assert page.locator('#preview-image').evaluate("img=>getComputedStyle(img).objectFit") == 'contain'
        assert page.locator('#preview-image').evaluate("img=>img.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))") is False
        page.mouse.click(2,2)
        expect(page.locator('#card-preview')).not_to_be_visible()
        image.click()
        expect(page.locator('#card-preview')).to_be_visible()
        expect(page.locator('#preview-image')).to_have_attribute('src',image.get_attribute('src'))
        expect(page.locator('#total')).to_have_text('0 / 60枚')
        expect(page.locator('#card-preview form')).to_have_count(0)
        expect(page.locator('#preview-dismiss')).to_have_text('')
        assert_no_native_tap_flash(page.locator('#card-preview'))
        assert_no_native_tap_flash(page.locator('#preview-dismiss'))
        assert_no_native_tap_flash(page.locator('#preview-image'))
        page.locator('#preview-image').click()
        expect(page.locator('#card-preview')).not_to_be_visible()
        image.tap()
        expect(page.locator('#card-preview')).to_be_visible()
        expect(page.locator('#total')).to_have_text('0 / 60枚')
        page.locator('#preview-image').tap()
        expect(page.locator('#card-preview')).not_to_be_visible()
        add.click()
        expect(page.locator('#total')).to_have_text('1 / 60枚')
        expect(page.locator('#in-deck-47832')).to_have_text('×1')
        # Touch release can generate a click on the new backdrop when the
        # original thumbnail is near the bottom edge of the viewport.
        page.locator('#query').fill('')
        lower_card = page.locator('#cards img').nth(18)
        lower_card.scroll_into_view_if_needed()
        box = lower_card.bounding_box()
        assert box and 0 <= box['y'] and box['y']+box['height'] <= 700
        point = {'x':box['x']+box['width']/2,'y':box['y']+box['height']/2}
        print('DECK_TOUCH_HIT_TARGET',json.dumps(page.evaluate("([x,y])=>({tag:document.elementFromPoint(x,y)?.tagName,alt:document.elementFromPoint(x,y)?.getAttribute('alt')})",[point['x'],point['y']]),ensure_ascii=False),flush=True)
        cdp = page.context.new_cdp_session(page)
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[point]})
        page.wait_for_timeout(650)
        expect(page.locator('#card-preview')).to_be_visible()
        assert page.locator('#card-preview').evaluate("dialog=>dialog.open && dialog.getBoundingClientRect().width>0 && dialog.getBoundingClientRect().height>0")
        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        expect(page.locator('#card-preview')).to_be_visible()
        page.touchscreen.tap(2,2)
        expect(page.locator('#card-preview')).not_to_be_visible()
        expect(page.locator('#total')).to_have_text('1 / 60枚')
        page.locator('#query').fill('47832')
        for _ in range(5):
            add.click()
        expect(page.locator("#total")).to_have_text("4 / 60枚")
        expect(page.locator("#in-deck-47832")).to_have_text("×4")
        expect(page.locator("#message")).to_contain_text("同名4枚制限")
        page.reload()
        expect(page.locator("#total")).to_have_text("4 / 60枚")
        expect(page.locator("#header-name")).to_have_text("モバイル検証・下書き")
        back_to_editor()
        name.fill("モバイル検証")
        expect(page.locator(".overview-count")).to_have_text("×4")
        page.get_by_role("button", name="ケーシィ ×4の編集へ").click()
        expect(page.locator("#editing-card-47832")).to_be_focused()
        edit_art = page.locator('#editing-card-47832 .edit-card-preview img')
        assert_no_native_tap_flash(page.locator('#deck-overview button').first)
        assert_no_native_tap_flash(edit_art)
        edit_art.tap()
        expect(page.locator('#card-preview')).to_be_visible()
        expect(page.locator('#preview-image')).to_have_attribute('src',edit_art.get_attribute('src'))
        expect(page.locator('#total')).to_have_text('4 / 60枚')
        page.locator('#preview-image').tap()
        expect(page.locator('#card-preview')).not_to_be_visible()
        edit_art.click()
        expect(page.locator('#card-preview')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('#card-preview')).not_to_be_visible()
        expect(page.locator('#total')).to_have_text('4 / 60枚')
        page.get_by_role("button", name="ケーシィを1枚減らす").click()
        expect(page.locator(".overview-count")).to_have_text("×3")
        expect(page.get_by_role("heading", name="ポケモン 3枚")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.locator("#save").click()
        page.wait_for_url(base + "/")  # Save is asynchronous; reload only after durable commit/navigation.
        page.reload()
        tile = page.locator(".deck-home-card").filter(has_text="モバイル検証")
        tile.get_by_role("link", name="編集する").click()
        expect(name).to_have_value("モバイル検証")
        page.get_by_text("その他の操作").click()
        page.get_by_role("button", name="複製").click()
        page.locator("#save").click()
        expect(page.locator(".deck-home-card")).to_have_count(2)

        page.get_by_role("link", name="公式コード取り込み").click()
        code = "ABC123-DEF456-GHI789"
        page.locator("#code").fill(code)
        # File injection does not wait for the input to become enabled.
        expect(page.locator("#html-file")).to_be_enabled()
        values = dict(saveDeckID=code, deck_pke="47832_4_1-999999999_1_1",
                      deck_gds="", deck_tool="", deck_tech="", deck_sup="",
                      deck_sta="", deck_ene="44962_55_1")
        recipe = "".join(f'<input type="hidden" name="{key}" value="{value}">'
                         for key, value in values.items())
        page.locator("#html-file").set_input_files({
            "name": "official-deck.html", "mimeType": "text/html", "buffer": recipe.encode()
        })
        expect(page.locator("#status")).to_contain_text("60枚を解析")
        page.locator("#edit").click()
        expect(page.locator("#total")).to_have_text("60 / 60枚")
        expect(page.locator("#message")).to_contain_text("BLOCKED")
        expect(name).to_have_value("取り込んだデッキ")
        page.get_by_role("button", name="カードID 999999999を1枚減らす").click()
        open_search()
        page.locator("#query").fill("44962")
        page.get_by_role("button", name="基本超エネルギーを追加").click()
        back_to_editor()
        expect(page.locator("#total")).to_have_text("60 / 60枚")
        page.locator("#save").click()
        page.locator(".deck-home-card").filter(has_text="取り込んだデッキ").get_by_role("link", name="編集する").click()
        expect(page.locator("#total")).to_have_text("60 / 60枚")
        expect(page.locator("#message")).not_to_contain_text("BLOCKED")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.goto(base + '/deck-code-import.html')
        page.locator('#code').fill('kbvV5V-TEZjLI-dVfVVk')
        page.locator('#html-file').set_input_files(str(Path(__file__).parent/'fixtures/deck-work-002/official-code.html'))
        expect(page.locator('#status')).to_contain_text('カードIDと公式画像を照合')
        # An independently downloadable 60-card official-ID backup must still
        # work even if the mobile browser refuses localStorage writes.
        expect(page.locator('#export-import')).to_be_enabled()
        with page.expect_download() as pending_backup:
            page.locator('#export-import').click()
        recovery = json.loads(Path(pending_backup.value.path()).read_text(encoding='utf-8'))
        assert recovery['importedDeck']['total'] == 60
        assert sum(row['count'] for row in recovery['importedDeck']['cards']) == 60
        assert recovery['importedDeck']['deckCode'] == 'kbvV5V-TEZjLI-dVfVVk'
        assert any(row.get('officialCardId')=='47832' for row in recovery['importedDeck']['cards'])
        # Save alone (without opening the editor) must immediately update
        # the deck-home list; the old implementation saved only import history.
        page.locator('#save').click()
        expect(page.locator('#status')).to_contain_text('デッキ一覧にも反映しました')
        page.goto(base + "/")
        card = page.locator('.deck-home-card').filter(
            has=page.locator('a[href*="official-kbvV5V-TEZjLI-dVfVVk"]'))
        expect(card).to_have_count(1)
        expect(card).to_contain_text('60 / 60枚')
        # Reproduce old Android state: official recipe exists in import history,
        # but its deck-home entry is missing. A single home visit must restore it.
        page.evaluate("""() => {
            const storage=JSON.parse(localStorage.getItem('pokeca.deck-builder.v1'));
            storage.decks=storage.decks.filter(deck=>deck.id!=='official-kbvV5V-TEZjLI-dVfVVk');
            localStorage.setItem('pokeca.deck-builder.v1',JSON.stringify(storage));
            localStorage.removeItem('pokeca.import-to-deck-list.migration.v1');
        }""")
        page.reload()
        card = page.locator('.deck-home-card').filter(
            has=page.locator('a[href*="official-kbvV5V-TEZjLI-dVfVVk"]'))
        expect(card).to_have_count(1)
        expect(card).to_contain_text('60 / 60枚')
        assert page.evaluate("""() => {
            const list=JSON.parse(localStorage.getItem('pokeca.deck-builder.v1'));
            const imported=list.decks.find(d=>d.sourceDeckCode==='kbvV5V-TEZjLI-dVfVVk');
            return imported && Object.values(imported.cards).reduce((n,v)=>n+v,0)
                + (imported.blocked||[]).reduce((n,r)=>n+r.count,0)===60;
        }""")
        page.goto(base + '/deck-code-import.html')
        page.locator('#saved-decks button').filter(has_text='kbvV5V-TEZjLI-dVfVVk').click()
        expect(page.locator('#status')).to_contain_text('カードIDと公式画像を照合')
        page.locator('#edit').click()
        expect(page.locator('#total')).to_have_text('60 / 60枚')
        page.locator('#deck-name').fill('公式コード実測')
        page.locator('#save').click()
        page.wait_for_url(base + "/")
        page.goto(base + "/")
        expect(page.get_by_role("heading", name="デッキ", exact=True)).to_be_visible()
        expect(page.locator("#app")).to_be_hidden()
        assert page.locator("#deck-home").evaluate("node=>getComputedStyle(node).backgroundColor") == "rgb(255, 255, 255)"
        assert page.locator("#deck-home-grid").evaluate("node=>getComputedStyle(node).gridTemplateColumns.split(' ').length") == 4

        page.goto(base + "/?validation=1")
        invalid = page.locator(".deck-home-card").filter(has=page.get_by_role("heading", name="モバイル検証", exact=True))
        invalid.get_by_role("button",name="対戦する").click()
        expect(page.locator("#deck-home-confirm")).to_be_visible()
        expect(page.locator("#deck-home-start")).to_be_disabled()
        page.locator("#deck-home-opponent").select_option("fixed:1")
        expect(page.locator("#deck-home-match-status")).to_contain_text("60枚")
        expect(page.locator("#deck-home-start")).to_be_disabled()
        page.locator("#deck-home-confirm button[value=cancel]").click()
        expect(page.locator("#app")).to_be_hidden()
        page.get_by_role("link", name="新規デッキ").click()
        page.locator("#deck-name").fill("選択デッキ")
        open_search()
        for card_id, card_name, count in (
            ("49011", "マリル", 4), ("48251", "あなあけスコップ", 1), ("49463", "基本超エネルギー", 55)
        ):
            page.locator("#query").fill(card_id)
            button = page.get_by_role("button",name=card_name + "を追加",exact=True)
            for _ in range(count):
                button.click()
        button.click()
        expect(page.locator('#total')).to_have_text('60 / 60枚')
        expect(page.locator('#message')).to_contain_text('60枚')
        back_to_editor()
        expect(page.locator("#deck-cover-panel")).to_be_visible()
        expect(page.locator("#deck-cover")).to_be_visible()
        page.locator("#deck-cover").tap()
        expect(page.locator("#cover-chooser")).to_be_visible()
        assert page.locator("#cover-cards").evaluate("el=>getComputedStyle(el).gridTemplateColumns.split(' ').length")==5
        expect(page.locator("#cover-cards .cover-card")).to_have_count(3)
        expect(page.locator("#cover-cards img")).to_have_count(3)
        assert page.locator("#cover-cards img").first.evaluate("el=>getComputedStyle(el).objectFit")=='contain'
        shovel=page.locator('#cover-cards [data-official-card-id="48251"]')
        marill=page.locator('#cover-cards [data-official-card-id="49011"]')
        assert_no_native_tap_flash(shovel)
        shovel.locator('img').tap()
        expect(page.locator("#cover-chooser")).not_to_be_visible()
        expect(page.locator("#deck-cover-image")).to_have_attribute("alt", "あなあけスコップ")
        page.locator("#deck-cover-image").tap()
        expect(shovel).to_have_attribute("aria-pressed","true")
        expect(shovel.locator(".cover-card-mark")).to_be_visible()
        page.get_by_role("button",name="メインカード選択を閉じる").tap()
        expect(page.locator("#deck-cover")).to_have_attribute("data-selected-id","48251")
        page.locator("#deck-cover").tap()
        page.locator("#cover-auto").tap()
        expect(page.locator("#deck-cover")).to_have_attribute("data-selected-id","")
        page.locator("#deck-cover").tap()
        expect(page.locator("#cover-auto")).to_have_attribute("aria-pressed","true")
        marill.locator('img').tap()
        expect(page.locator("#deck-cover-image")).to_have_attribute("alt", "マリル")
        expect(page.locator("#cover-save-status")).to_contain_text("上の「保存」")
        expect(page.locator("#total")).to_have_text("60 / 60枚")
        page.reload()
        expect(page.locator("#deck-cover")).to_have_attribute("data-selected-id","49011")
        expect(page.locator("#deck-cover-image")).to_have_attribute("alt", "マリル")
        page.locator("#save").click()
        tile = page.locator(".deck-home-card").filter(has_text="選択デッキ")
        expect(tile.locator("img")).to_have_attribute("alt", "マリル")
        expect(tile.locator("img")).to_have_count(1)
        tile.get_by_role("button",name="選択デッキの内容を見る").click()
        expect(page.locator('#deck-name')).to_have_value('選択デッキ')
        expect(page.locator('#total')).to_have_text('60 / 60枚')
        expect(page.locator('.overview-count')).to_have_count(3)
        expect(page.locator("#deck-cover")).to_have_attribute("data-selected-id","49011")
        expect(page.locator("#deck-cover-image")).to_have_attribute("alt", "マリル")
        # Existing deck: choosing a new main card must update the home image
        # without saving the draft composition or name, or pressing Save.
        original = page.evaluate("""() => JSON.parse(localStorage.getItem('pokeca.deck-builder.v1')).decks.find(d=>d.name==='選択デッキ')""")
        page.locator("#deck-name").fill("未保存の名前")
        page.locator("#deck-cover").tap()
        shovel.locator('img').tap()
        expect(page.locator("#cover-save-status")).to_have_text("デッキ一覧に反映しました")
        saved_after = page.evaluate("""id => JSON.parse(localStorage.getItem('pokeca.deck-builder.v1')).decks.find(d=>d.id===id)""",original['id'])
        assert saved_after == {**original,'coverCardId':'48251'}
        page.locator("#deck-name").fill("選択デッキ")
        page.locator('#builder-back').click()
        expect(tile.locator("img")).to_have_attribute("alt","あなあけスコップ")
        page.reload()
        expect(tile.locator("img")).to_have_attribute("alt","あなあけスコップ")
        tile.get_by_role("button",name="選択デッキの内容を見る").click()
        expect(page.locator("#deck-cover")).to_have_attribute("data-selected-id","48251")
        page.locator("#deck-cover").tap()
        marill.locator('img').tap()
        expect(page.locator("#cover-save-status")).to_have_text("デッキ一覧に反映しました")
        page.locator('#builder-back').click()
        expect(tile.locator("img")).to_have_attribute("alt","マリル")
        page.goto(base + "/?validation=1")
        page.locator("#deck-home-search").fill("マリル")
        expect(page.locator(".deck-home-card")).to_have_count(1)
        tile.get_by_role("button",name="対戦する").click()
        expect(page.locator("#deck-home-selection")).to_contain_text("自分：選択デッキ（60/60枚）")
        expect(page.locator("#deck-home-start")).to_be_disabled()
        page.locator("#deck-home-opponent").select_option("fixed:1")
        expect(page.locator("#deck-home-start")).to_be_enabled()
        page.get_by_role("button",name="対戦準備へ").click()
        # Setup happens on the battle screen: declarations, the bonus
        # draw (when the opponent mulliganed more), then placement. All
        # setup choices finish before the battle starts.
        page.locator("#battle-setup-screen").wait_for()
        mulligan_choices = 0
        for _ in range(12):
            if page.locator("#mulligan-declare").count():
                page.locator("#mulligan-declare").click()
                mulligan_choices += 1
                continue
            break
        page.locator("#mulligan-keep").click()
        if page.locator("#setup-reveal-ok").count():
            page.locator("#setup-reveal-ok").click()
        if page.locator("[data-bonus-draw]").count():
            page.locator("[data-bonus-draw]").first.click()
            mulligan_choices += 1
        page.locator(".setup-card[data-setup-card]:enabled").first.click()
        page.locator("#setup-confirm").click()
        page.locator("#setup-start").click()
        page.wait_for_function("""() => {
            const selected=JSON.parse(localStorage.getItem('pokeca.deck-builder.v1')).decks
                .find(deck=>deck.name==='選択デッキ');
            return PokecaMobile.port.getSnapshot().referenceEffectValidation?.sourceDeckIds?.[0]===selected.id;
        }""")
        assert not page.evaluate("""() => {
            const choice=PokecaMobile.port.getSnapshot().pendingReferenceChoice;
            return choice?.kind==='MULLIGAN';
        }"""), "no mulligan choice may interrupt the battle"
        expect(page.locator('#sheet')).not_to_be_visible()
        expect(page.locator("#save-status")).to_have_text("自動保存済")
        assert page.evaluate("""() => {
            const game = PokecaMobile.port.getResumeSnapshot().game;
            const selected = JSON.parse(localStorage.getItem('pokeca.deck-builder.v1')).decks
                .find(deck => deck.name === '選択デッキ');
            const player = game.players.find(player => player.id === 'you');
            const cards = [player.active,...player.bench,...player.deck,...player.hand,...player.prizeCards];
            return game.referenceEffectValidation.sourceDeckIds[0] === selected.id &&
                cards.length === 60 &&
                cards.filter(card => card.validationReference.officialCardId === '49011').length === 4 &&
                cards.filter(card => card.validationReference.officialCardId === '48251').length === 1 &&
                cards.filter(card => card.validationReference.officialCardId === '49463').length === 55;
        }""")
        expect(page.locator("#self-active").get_by_role("button",name="マリル・HP 70")).to_be_visible()
        assert page.evaluate("""() => {
            const hand = document.querySelector('.hand-panel').getBoundingClientRect();
            return hand.top >= 0 && hand.bottom <= visualViewport.height + 1;
        }""")
        Path('test-results').mkdir(exist_ok=True)
        page.screenshot(path='test-results/deck-work-002-battle.png',full_page=True)
        # Wait for the opponent's visible action sequence before taking the resume baseline.
        page.wait_for_function('!PokecaMobile.isOpponentBusy()',timeout=120000)
        match_id = page.evaluate("PokecaMobile.port.getSessionId()")
        saved_game = page.evaluate("PokecaMobile.port.getResumeSnapshot().game")
        page.get_by_role("link", name="デッキ一覧").click()
        expect(tile).to_be_visible()
        page.reload()
        page.get_by_role("link", name="対戦・再開").click()
        expect(page.locator("#save-status")).to_have_text("自動保存済")
        assert page.evaluate("PokecaMobile.port.getSessionId()") == match_id
        assert page.evaluate("PokecaMobile.port.getResumeSnapshot().game") == saved_game
        expect(page.locator("#self-active").get_by_role("button",name="マリル・HP 70")).to_be_visible()
        # Put the exact saved I print into hand without changing its physical identity,
        # then play it through the same UI controls as a normal drawn card.
        scoop = page.evaluate("""() => {
            const game = PokecaMobile.port.getResumeSnapshot().game;
            const p = game.players[0];
            const isScoop = card => card.validationReference.officialCardId === '48251';
            const slot = p.deck.findIndex(isScoop);
            const prize = p.prizeCards.findIndex(isScoop);
            if (slot >= 0) p.hand.push(p.deck.splice(slot,1)[0]);
            if (prize >= 0) p.hand.push(p.prizeCards.splice(prize,1,p.deck.pop())[0]);
            const ids = p.deck.slice(0,2).map(card=>card.id);
            const card = p.hand.find(isScoop);
            if (!PokecaMobile.port.loadGame(game).ok) throw Error('I/J fixture could not load');
            return {id:card.id,ids};
        }""")
        page.locator(f'#self-hand [data-card-id="{scoop["id"]}"]').click()
        page.locator('#hand-actions button[data-action-type="play_item"]:enabled').click()
        page.wait_for_function("""fixture => {
            const discard = PokecaMobile.port.getSnapshot().players[0].discard.map(card=>card.id);
            return discard.includes(fixture.id) && fixture.ids.every(id=>discard.includes(id));
        }""",arg=scoop)
        assert page.evaluate("""() => {
            const game = PokecaMobile.port.getResumeSnapshot().game;
            game.status = 'finished';
            game.winner = 'you';
            return PokecaMobile.port.loadGame(game).ok;
        }""")
        expect(page.locator("#turn-label")).to_contain_text("対戦終了")
        page.get_by_role("link", name="デッキ一覧").click()
        expect(tile).to_be_visible()
        assert not errors, errors
        Path('test-results').mkdir(exist_ok=True)
        page.screenshot(path='test-results/deck-work-002-home.png',full_page=True)
        report={'result':'PASS','viewport':{'width':320,'height':700},'classified':len(classification['records']),
                'classificationBlocked':len(classification['blocked']),'browserErrors':errors,'images':image_checks,
                'officialCode':'kbvV5V-TEZjLI-dVfVVk','officialCodeMethod':'actual official HTML import','mulliganChoicesResolved':mulligan_choices,
                'checks':['H/I/J x six categories','official image loaded','long press and backdrop close','ordinary tap',
                          'same-name four','ACE SPEC one','60-card maximum','save/reload/duplicate','official HTML code import and unknown ID blocked',
                          'I/J 60-card saved deck starts battle','official I print discards top two through battle UI','battle save/resume','narrow viewport']}
        Path('test-results/deck-work-002-browser.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
        browser.close()
        print("Mobile Chromium deck search, limits, save/reload, duplication and import editing PASS")


if __name__ == "__main__":
    public_url = os.environ.get("POKECA_TEST_URL")
    if public_url:
        run(public_url.rstrip("/"))
        raise SystemExit(0)
    server = ThreadingHTTPServer(("127.0.0.1", 0), SimpleHTTPRequestHandler)
    with server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        run(f"http://127.0.0.1:{server.server_port}")
        server.shutdown()
