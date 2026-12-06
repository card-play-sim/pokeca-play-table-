from playwright.sync_api import sync_playwright, expect
import time
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    for i in range(10):
        try:
            page.goto("http://127.0.0.1:8765/?aiTraining=1")
            break
        except Exception:
            time.sleep(1)
    page.locator("#ai-training-open").wait_for(state="attached",timeout=30000)
    page.locator("#ai-training-open").evaluate("el=>el.click()")
    expect(page.locator("#ai-growth-panel")).to_be_visible()
    expect(page.locator("#ai-growth-panel")).to_contain_text("育成AI Lv.1")
    expect(page.locator("#ai-growth-panel")).to_contain_text("未測定")
    expect(page.locator("#ai-growth-panel")).to_contain_text("進化判断")
    page.locator("#ai-training-stop").click()
    page.evaluate("""()=>localStorage.setItem('pokeca-ai-growth-v1',JSON.stringify({version:1,adoptions:2,games:8,wins:5,evaluations:2,history:[],legacy:false}))""")
    page.reload()
    page.locator("#ai-training-open").wait_for(state="attached",timeout=30000)
    page.locator("#ai-training-open").evaluate("el=>el.click()")
    expect(page.locator("#ai-growth-panel")).to_contain_text("育成AI Lv.3")
    expect(page.locator("#ai-growth-panel")).to_contain_text("62.5%")
    expect(page.locator("#ai-growth-panel")).to_contain_text("改善採用 2回")
    assert not errors, errors
    browser.close()
