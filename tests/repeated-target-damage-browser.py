import pathlib
from playwright.sync_api import sync_playwright
source=pathlib.Path("ui/mobile.js").read_text()
start=source.index("  function selectReferenceCounters(request)")
end=source.index("  async function fixedPracticeMenu()",start)
with sync_playwright() as p:
    browser=p.chromium.launch(args=["--no-sandbox"])
    page=browser.new_page(**p.devices["Pixel 5"])
    page.set_content('<dialog id="sheet"><h2 id="title"></h2><div id="content"></div></dialog>')
    page.evaluate("""() => {
      window.$=id=>document.getElementById(id);window.sheet=$('sheet');
      window.openSheet=(title,html)=>{$('title').textContent=title;$('content').innerHTML=html;sheet.showModal()};
      window.closeSheet=()=>{if(sheet.open)sheet.close()};
      window.selectionArt=()=>'<span>card</span>';
      window.button=(text,fn,options={})=>{const b=document.createElement('button');b.textContent=text;b.onclick=fn;b.disabled=!!options.disabled;return b};
    }""")
    page.add_script_tag(content=source[start:end])
    page.evaluate("""() => {window.result='pending';window.req={kind:'COUNTERS',key:'allocation',min:6,max:6,allocationUnit:'selection',damagePerSelection:20,candidates:[{id:'a',name:'バトルポケモン'},{id:'b',name:'ベンチポケモン'}]};selectReferenceCounters(req).then(x=>window.result=x)}""")
    assert page.locator("#title").inner_text()=="相手のポケモンを6回選ぶ"
    confirm=page.get_by_role("button",name="この配分で決定")
    assert confirm.is_disabled()
    for _ in range(4): page.get_by_role("button",name="バトルポケモンの選択を1回増やす").click()
    for _ in range(2): page.get_by_role("button",name="ベンチポケモンの選択を1回増やす").click()
    assert "80ダメージ" in page.locator(".counter-target").nth(0).inner_text()
    assert "40ダメージ" in page.locator(".counter-target").nth(1).inner_text()
    assert "残り 0回" in page.locator("#reference-counter-progress").inner_text()
    assert page.get_by_role("button",name="バトルポケモンの選択を1回増やす").is_disabled()
    page.get_by_role("button",name="バトルポケモンの選択を1回減らす").click()
    assert confirm.is_disabled()
    page.get_by_role("button",name="ベンチポケモンの選択を1回増やす").click()
    confirm.click()
    assert page.evaluate("window.result")=={"a":3,"b":3}
    page.evaluate("""() => {window.result='pending';selectReferenceCounters(req).then(x=>window.result=x)}""")
    page.evaluate("sheet.close()")
    page.wait_for_function("window.result===null")
    page.evaluate("""() => {window.result='pending';selectReferenceCounters({min:6,max:6,candidates:req.candidates}).then(x=>window.result=x)}""")
    assert page.locator("#title").inner_text()=="ダメカン6個をのせる"
    page.get_by_role("button",name="キャンセル").click()
    assert page.evaluate("window.result") is None
    browser.close()
    print("PASS repeated-target six choices, 20 damage preview, correction, exact limit, close/cancel and damage-counter compatibility")
