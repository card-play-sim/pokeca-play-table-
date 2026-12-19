from playwright.sync_api import sync_playwright, expect
import time, os
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    page.goto(os.environ.get("POKECA_TEST_URL","http://127.0.0.1:8765/")+"?aiTraining=1")
    page.locator("#deck-home-ai-toggle").wait_for(state="visible",timeout=60000)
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
    for field in page.locator("#ai-deck-training-fields button").all():
        field.click()
        expect(page.locator("#ai-specialist-picker-list button")).to_have_count(2)
        assert page.locator("#ai-specialist-picker-list button").evaluate_all("es=>es.every(e=>e.disabled)")
        page.locator("#ai-specialist-picker-back").click()
    page.locator("#ai-deck-training-unavailable-summary").click()
    expect(page.locator("#ai-deck-training-reasons")).to_contain_text("保存59枚")
    expect(page.locator("#ai-deck-training-reasons")).to_contain_text("999999")
    expect(page.locator("#ai-deck-training-start")).to_be_disabled()
    page.locator("#ai-deck-training-stop").click()
    page.locator("#ai-training-open").click()
    expect(page.locator("#ai-training-progress")).to_contain_text("保存 2件")
    expect(page.locator("#ai-training-start")).to_be_disabled()
    page.locator('.ai-training-slot[data-slot="0"]').click()
    expect(page.locator("#ai-training-picker-list button")).to_have_count(2)
    assert page.locator("#ai-training-picker-list button").evaluate_all("es=>es.every(e=>e.disabled)")
    page.locator("#ai-training-stop").click()
    page.evaluate("""async()=>{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();
      const picks=[],names=new Set();
      for(const r of plans.values()){
        if(r.category!=='pokemon'||r.facts?.basic!==true||names.has(r.name))continue;
        const id=String(r.officialCardId),card=cards.get(id);
        if(!card||saved.connectionError(id,card,r))continue;
        picks.push(id);names.add(r.name);if(picks.length===18)break;
      }
      if(picks.length!==18)throw Error('不足');
      const decks=Array.from({length:4},(_,i)=>({id:'general-'+i,name:'保存'+i,cards:Object.fromEntries(picks.slice(i,i+15).map(id=>[id,4])),blocked:[]}));
      decks.push({...decks[0],id:'general-copy',name:'同構成の保存'});
      decks.push({id:'general-invalid',name:'未完成',cards:{},blocked:[]});
      await window.PokecaDeckStorage.mutate(s=>s.setItem(saved.key,JSON.stringify({decks})));
    }""")
    page.locator("#ai-training-open").click()
    expect(page.locator("#ai-training-progress")).to_contain_text("保存 6件 ／ 育成可能 5件")
    expect(page.locator("#ai-training-start")).to_be_enabled()
    for width in (320,360,412):
        page.set_viewport_size({"width":width,"height":800})
        assert page.locator("#ai-training-dialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator(".ai-training-slot").evaluate_all("es=>es.every(e=>e.getBoundingClientRect().height>=44)")
    page.locator('.ai-training-slot[data-slot="0"]').click()
    expect(page.locator("#ai-training-picker-title")).to_have_text("練習用1を選択")
    expect(page.locator("#ai-training-picker-list button")).to_have_count(6)
    expect(page.locator('[data-deck-id="general-invalid"]')).to_be_disabled()
    for width in (320,360,412):
        page.set_viewport_size({"width":width,"height":800})
        assert page.locator("#ai-training-picker-list").evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===4")
        assert page.locator("#ai-training-dialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator(".ai-training-choice").evaluate_all("es=>es.every(e=>e.getBoundingClientRect().width>=44&&e.getBoundingClientRect().height>=44&&e.scrollWidth<=e.clientWidth+1)")
        assert page.locator(".ai-training-choice img").evaluate_all("es=>es.length===6&&es.every(e=>getComputedStyle(e).objectFit==='contain'&&e.getBoundingClientRect().width>0)")
    # Picker art is the deck's representative (main-axis) card, not the
    # first card returned by cover(); see PokecaSavedDecks.representative.
    assert page.locator('[data-deck-id="general-0"] img').evaluate("""async img=>{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();
      const deck=saved.read().decks.find(d=>d.id==='general-0');
      const rep=saved.representative(deck,cards,plans);
      return !!rep&&img.getAttribute('src')===rep.url;
    }""")
    page.locator('[data-deck-id="general-1"]').click()
    expect(page.locator('.ai-training-slot[data-slot="0"]')).to_contain_text("保存1")
    expect(page.locator('.ai-training-slot[data-slot="1"]')).to_contain_text("同構成の保存")
    expect(page.locator("#ai-training-start")).to_be_enabled()
    page.locator('.ai-training-slot[data-slot="0"]').click()
    page.locator('[data-deck-id="general-0"]').click()
    expect(page.locator('.ai-training-slot[data-slot="0"]')).to_contain_text("保存0")
    expect(page.locator('.ai-training-slot[data-slot="1"]')).to_contain_text("保存1")
    expect(page.locator("#ai-training-start")).to_be_enabled()
    page.locator("#ai-training-stop").click()
    page.locator("#ai-deck-training-open").click()
    expect(page.locator("#ai-deck-training-status")).to_contain_text("保存 6件 ／ 育成可能 5件",timeout=60000)
    expect(page.locator("#ai-deck-training-start")).to_be_enabled()
    page.locator('#ai-deck-training-fields [data-slot="0"]').click()
    expect(page.locator("#ai-specialist-picker-list button")).to_have_count(6)
    expect(page.locator('#ai-specialist-picker-list [data-deck-id="general-invalid"]')).to_be_disabled()
    for width in (320,360,412):
        page.set_viewport_size({"width":width,"height":800})
        assert page.locator("#ai-specialist-picker-list").evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===4")
        assert page.locator("#ai-deck-training-dialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator("#ai-specialist-picker-list button").evaluate_all("es=>es.every(e=>e.getBoundingClientRect().width>=44&&e.getBoundingClientRect().height>=44)")
        assert page.locator("#ai-specialist-picker-list img").evaluate_all("es=>es.length===6&&es.every(e=>getComputedStyle(e).objectFit==='contain'&&e.getBoundingClientRect().width>0)")
    assert page.locator('#ai-specialist-picker-list [data-deck-id="general-0"] img').evaluate("""async img=>{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();
      const deck=saved.read().decks.find(d=>d.id==='general-0');
      const rep=saved.representative(deck,cards,plans);
      return !!rep&&img.getAttribute('src')===rep.url;
    }""")
    page.locator('#ai-specialist-picker-list [data-deck-id="general-3"]').click()
    expect(page.locator('#ai-deck-training-fields [data-slot="0"]')).to_contain_text("保存3")
    page.locator('#ai-deck-training-fields [data-slot="1"]').click()
    page.locator('#ai-specialist-picker-list [data-deck-id="general-2"]').click()
    expect(page.locator('#ai-deck-training-fields [data-slot="1"]')).to_contain_text("保存2")
    expect(page.locator('#ai-deck-training-fields [data-slot="2"]')).to_contain_text("保存1")
    expect(page.locator("#ai-deck-training-start")).to_be_enabled()
    page.locator("#ai-deck-training-stop").click()
    browser.close()
