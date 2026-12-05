from playwright.sync_api import sync_playwright, expect
import time
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    page.goto("http://127.0.0.1:8765/")
    page.locator("#deck-home-ai-toggle").click()
    page.locator("#ai-deck-training-open").wait_for(state="visible",timeout=30000)
    page.evaluate("""async()=>{
      const saved=window.PokecaSavedDecks;
      await saved.loadCatalog();
      const store=window.PokecaDeckStorage;
      await store.mutate(s=>s.setItem(saved.key,JSON.stringify({decks:[{id:'fixture-a',name:'保存59枚',cards:{}},{id:'fixture-b',name:'未照合カード',cards:{},blocked:[{officialCardId:'999999',name:'未登録テスト',count:60,reason:'OFFICIAL_PRINT_NOT_FOUND'}]}]})));
    }""")
    page.locator("#ai-deck-training-open").click()
    expect(page.locator("#ai-deck-training-status")).to_contain_text("保存 2件",timeout=60000)
    expect(page.locator("#ai-deck-training-status")).to_contain_text("育成可能 0件")
    for field in page.locator("#ai-deck-training-fields select").all():
        expect(field.locator("option")).to_have_count(3)
        assert field.locator("option").nth(1).evaluate("e=>e.disabled")
        assert field.locator("option").nth(2).evaluate("e=>e.disabled")
    expect(page.locator("#ai-deck-training-reasons")).to_contain_text("保存59枚")
    expect(page.locator("#ai-deck-training-reasons")).to_contain_text("999999")
    expect(page.locator("#ai-deck-training-start")).to_be_disabled()
    browser.close()
