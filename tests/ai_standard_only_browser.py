import os
from playwright.sync_api import sync_playwright, expect

base=os.environ.get("POKECA_TEST_URL","http://127.0.0.1:8765/")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    page.add_init_script("localStorage.setItem('pokeca-ai-training-match-v1:legacy:trial','true')")
    page.goto(base)
    expect(page.locator("#deck-home-confirm .match-ai-choice strong")).to_have_text("対戦AI：AIプロ",timeout=60000)
    for ident in ("ai-training-mode","ai-training-open","ai-deck-training-open","ai-deck-transfer-open","ai-duel-open"):
        expect(page.locator("#"+ident)).to_have_count(0)
    page.evaluate("document.getElementById('deck-home-confirm').showModal()")
    expect(page.locator("#deck-home-confirm .match-ai-choice")).to_be_visible()
    expect(page.locator("#ai-pro-disclosure")).to_be_visible()
    expect(page.locator("#ai-pro-disclosure")).to_contain_text("裏向きのサイド")
    assert page.evaluate("localStorage.getItem('pokeca-ai-training-match-v1:legacy:trial')")=="true"
    page.goto(base+"?validation=1")
    expect(page.locator("#deck-home-confirm .match-ai-choice strong")).to_have_text("対戦AI：標準AI（検証用）",timeout=60000)
    expect(page.locator("#ai-pro-disclosure")).to_have_count(0)
    page.goto(base+"?aiTraining=1")
    expect(page.locator("#ai-training-mode option")).to_have_count(5,timeout=60000)
    expect(page.locator("#deck-home-ai-toggle")).to_be_visible()
    assert page.evaluate("localStorage.getItem('pokeca-ai-training-match-v1:legacy:trial')")=="true"
    browser.close()
print("PASS public Pro-only UI; opt-in standard diagnostics and saved settings preserved")
