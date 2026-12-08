import pathlib
from playwright.sync_api import sync_playwright
source=pathlib.Path("ui/mobile.js").read_text()
start=source.index("  function selectReferenceCounters(request)")
end=source.index("  async function fixedPracticeMenu()",start)
with sync_playwright() as p:
    browser=p.chromium.launch(args=["--no-sandbox"])
    page=browser.new_page(**p.devices["Pixel 5"])
    page.set_content('<dialog id="sheet"><h2 id="title"></h2><div id="content"></div></dialog>')
    page.add_style_tag(content=pathlib.Path('ui/mobile.css').read_text())
    page.add_style_tag(content='#sheet { box-sizing:border-box; }')
    page.evaluate("""() => {
      window.$=id=>document.getElementById(id);window.sheet=$('sheet');
      window.openSheet=(title,html)=>{$('title').textContent=title;$('content').innerHTML=html;sheet.showModal()};
      window.closeSheet=()=>{if(sheet.open)sheet.close()};
      window.selectionArt=c=>'<img alt="'+c.name+'" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E">';
      window.fieldTarget=id=>({owner:{id:'ai'},position:id==='a'?'バトル場':'ベンチ 1',mon:{id,name:'同名ポケモン',damage:id==='a'?30:50,hp:100,energyCards:id==='b'?[{name:'基本草エネルギー'}]:[],tools:[]}});
      window.button=(text,fn,options={})=>{const b=document.createElement('button');b.textContent=text;b.onclick=fn;b.disabled=!!options.disabled;return b};
    }""")
    page.add_script_tag(content=source[start:end])
    page.evaluate("""() => {window.result='pending';window.req={kind:'COUNTERS',key:'allocation',min:6,max:6,allocationUnit:'selection',damagePerSelection:20,candidates:[{id:'a',name:'同名ポケモン'},{id:'b',name:'同名ポケモン'}]};selectReferenceCounters(req).then(x=>window.result=x)}""")
    assert page.locator("#title").inner_text()=="相手のポケモンを6回選ぶ"
    confirm=page.get_by_role("button",name="この配分で決定")
    assert confirm.is_disabled()
    for _ in range(4): page.get_by_role("button",name="相手 バトル場 同名ポケモンの選択を1回増やす").click()
    for _ in range(2): page.get_by_role("button",name="相手 ベンチ 1 同名ポケモンの選択を1回増やす").click()
    assert "相手 バトル場" in page.locator(".counter-target").nth(0).inner_text()
    assert "相手 ベンチ 1" in page.locator(".counter-target").nth(1).inner_text()
    assert page.locator(".counter-target img").count()==2
    assert "現在：30ダメージ" in page.locator(".counter-target").nth(0).inner_text()
    assert "配分後（予測）：110ダメージ" in page.locator(".counter-target").nth(0).inner_text()
    assert "きぜつの可能性" in page.locator(".counter-target").nth(0).inner_text()
    assert "基本草エネルギー" in page.locator(".counter-target").nth(1).inner_text()
    assert "80ダメージ" in page.locator(".counter-target").nth(0).inner_text()
    assert "40ダメージ" in page.locator(".counter-target").nth(1).inner_text()
    assert "残り 0回" in page.locator("#reference-counter-progress").inner_text()
    assert page.get_by_role("button",name="相手 バトル場 同名ポケモンの選択を1回増やす").is_disabled()
    page.get_by_role("button",name="相手 バトル場 同名ポケモンの選択を1回減らす").click()
    assert confirm.is_disabled()
    page.get_by_role("button",name="相手 ベンチ 1 同名ポケモンの選択を1回増やす").click()
    confirm.click()
    assert page.evaluate("window.result")=={"a":3,"b":3}
    page.evaluate("""() => {window.result='pending';selectReferenceCounters(req).then(x=>window.result=x)}""")
    page.evaluate("sheet.close()")
    page.wait_for_function("window.result===null")
    page.evaluate("""() => {window.result='pending';selectReferenceCounters({min:6,max:6,candidates:req.candidates}).then(x=>window.result=x)}""")
    assert page.locator("#title").inner_text()=="ダメカン6個をのせる"
    page.get_by_role("button",name="キャンセル").click()
    assert page.evaluate("window.result") is None
    # A dialog close event is queued by Chromium. Drain it before reopening
    # so the preceding test's close cannot cancel the new selection session.
    page.evaluate("() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
    page.evaluate("""() => {window.result='pending';selectReferenceCounters({...req,candidates:Array.from({length:6},(_,i)=>({id:String(i),name:'同名ポケモン'}))}).then(x=>window.result=x)}""")
    page.locator('#sheet[open] .counter-target').first.wait_for(state='visible')
    tiles=page.locator('.counter-target')
    assert tiles.count()==6
    for width in (360,390,430,936):
        page.set_viewport_size({'width':width,'height':850})
        page.evaluate('() => new Promise(resolve=>requestAnimationFrame(resolve))')
        boxes=[tiles.nth(i).bounding_box() for i in range(6)]
        assert all(b is not None for b in boxes), (width, boxes, page.locator('#sheet').evaluate('(e)=>e.open'))
        assert len({round(b['x']) for b in boxes[:4]})==4,boxes
        assert len({round(b['y']) for b in boxes[:4]})==1,boxes
        assert boxes[4]['y']>boxes[0]['y'] and abs(boxes[4]['x']-boxes[0]['x'])<1,boxes
        assert page.locator('#reference-counter-choices').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
        assert all(tiles.nth(i).locator('button').first.bounding_box()['width']>=44 for i in range(6))
    page.get_by_role('button',name='キャンセル').click()
    browser.close()
    print("PASS repeated-target six choices, 20 damage preview, correction, exact limit, close/cancel and damage-counter compatibility")
