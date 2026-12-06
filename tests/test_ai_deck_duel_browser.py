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
    page.locator("#ai-duel-open").wait_for(state="visible",timeout=30000)
    page.locator("#ai-duel-open").click()
    expect(page.locator("#ai-duel-dialog")).to_be_visible()
    expect(page.locator("#ai-duel-status")).to_contain_text("2つ必要",timeout=60000)
    expect(page.locator("#ai-duel-start")).to_be_disabled()
    expect(page.locator("#ai-duel-export")).to_be_disabled()
    page.locator("#ai-duel-stop").click()
    expect(page.locator("#ai-duel-dialog")).to_have_count(0)
    assert not errors,errors
    browser.close()
