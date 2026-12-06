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
    page.locator("#deck-home-ai-toggle").click()
    page.locator("#ai-deck-training-open").wait_for(state="attached",timeout=30000)
    expect(page.locator("#ai-deck-training-open")).to_be_visible()
    page.locator("#ai-deck-training-open").click()
    expect(page.locator("#ai-deck-training-dialog")).to_be_visible()
    expect(page.locator("#ai-deck-training-start")).to_be_disabled()
    expect(page.locator("#ai-deck-training-status")).to_contain_text("対戦可能なデッキがありません",timeout=60000)
    page.locator("#ai-deck-training-stop").click()
    expect(page.locator("#ai-deck-training-dialog")).to_have_count(0)
    assert page.locator('#ai-training-mode option[value="deck-trained"]').evaluate("el=>el.disabled")
    assert not errors, errors
    browser.close()
