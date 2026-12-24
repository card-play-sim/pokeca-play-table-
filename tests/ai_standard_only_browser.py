import os
from playwright.sync_api import sync_playwright, expect

base=os.environ.get("POKECA_TEST_URL","http://127.0.0.1:8765/")
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    page.add_init_script("localStorage.setItem('pokeca-ai-training-match-v1:legacy:trial','true')")
    page.goto(base)
    expect(page.locator("#ai-training-mode option")).to_have_count(2,timeout=60000)
    expect(page.locator("#ai-training-mode")).to_have_value("standard")
    assert page.locator("#ai-training-mode option").all_text_contents()==["標準AI","AIプロ（試験版）"]
    for ident in ("ai-training-open","ai-deck-training-open","ai-deck-transfer-open","ai-duel-open"):
        expect(page.locator("#"+ident)).to_have_count(0)
    page.evaluate("document.getElementById('deck-home-confirm').showModal()")
    expect(page.locator("#deck-home-confirm .match-ai-choice")).to_be_visible()
    expect(page.locator("#ai-pro-disclosure")).to_be_hidden()
    page.locator("#ai-training-mode").select_option("pro")
    expect(page.locator("#ai-pro-disclosure")).to_be_visible()
    page.locator("#ai-training-mode").select_option("standard")
    assert page.evaluate("localStorage.getItem('pokeca-ai-training-match-v1:legacy:trial')")=="true"
    page.goto(base+"?aiTraining=1")
    expect(page.locator("#ai-training-mode option")).to_have_count(5,timeout=60000)
    expect(page.locator("#deck-home-ai-toggle")).to_be_visible()
    assert page.evaluate("localStorage.getItem('pokeca-ai-training-match-v1:legacy:trial')")=="true"
    browser.close()
print("PASS standard default, explicit Pro selection, optional diagnostics, saved settings preserved")
