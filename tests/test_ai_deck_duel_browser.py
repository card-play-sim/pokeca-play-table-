from playwright.sync_api import sync_playwright, expect
import time
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True)
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    for i in range(10):
        try:
            page.goto("http://127.0.0.1:8765/")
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
    # Exercise actual saved decks, not only the empty-state dialog.
    page.evaluate("""async()=>{
      const {cards,plans}=await PokecaSavedDecks.loadCatalog();
      const picks=[],names=new Set();
      for(const r of plans.values()){
        if(r.category!=='pokemon'||r.facts?.basic!==true||names.has(r.name))continue;
        const card=cards.get(String(r.officialCardId));
        if(!card||PokecaSavedDecks.connectionError(String(r.officialCardId),card,r))continue;
        picks.push(String(r.officialCardId));names.add(r.name);
        if(picks.length===30)break;
      }
      if(picks.length!==30)throw Error('Not enough verified prints');
      const make=(id,name,ids)=>({id,name,cards:Object.fromEntries(ids.map(x=>[x,4])),blocked:[]});
      const decks=[make('duel-A','対戦用A',picks.slice(0,15)),make('duel-B','対戦用B',picks.slice(15)),{id:'duel-bad',name:'未完成デッキ',cards:{[picks[0]]:1},blocked:[]}];
      await PokecaDeckStorage.mutate(storage=>storage.setItem(PokecaSavedDecks.key,JSON.stringify({decks})));
    }""")
    page.reload(wait_until="domcontentloaded")
    expect(page.locator("#deck-home-grid .deck-home-card")).to_have_count(3,timeout=90000)
    page.locator("#ai-duel-open").click()
    grids=page.locator(".ai-duel-deck-choices")
    expect(grids).to_have_count(2,timeout=90000)
    for grid in (grids.nth(0),grids.nth(1)):
        expect(grid.locator("button")).to_have_count(3)
        assert grid.evaluate('el=>getComputedStyle(el).gridTemplateColumns.split(" ").length===4')
        assert grid.locator("img").evaluate_all('els=>els.every(e=>getComputedStyle(e).objectFit==="contain")')
    start=page.locator("#ai-duel-start")
    grids.nth(0).get_by_role("button",name="AI A：未完成デッキ（対戦不可）",exact=True).tap()
    expect(start).to_be_disabled()
    expect(page.locator("#ai-duel-status")).to_contain_text("AI A：")
    grids.nth(0).get_by_role("button",name="AI A：対戦用B（標準AI）",exact=True).tap()
    grids.nth(1).get_by_role("button",name="AI B：対戦用A（標準AI）",exact=True).tap()
    expect(start).to_be_enabled()
    expect(page.locator("#ai-duel-status")).to_have_text("準備完了")
    for grid in (grids.nth(0),grids.nth(1)):
        expect(grid.locator('[aria-pressed="true"]')).to_have_count(1)
    page.locator("#ai-duel-stop").click()
    assert not errors,errors
    print("PASS real saved decks displayed, touch selection, blocked explanation, legal start",flush=True)
    browser.close()
