from playwright.sync_api import sync_playwright, expect
import time,json
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True,accept_downloads=True)
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    for i in range(10):
        try:
            page.goto("http://127.0.0.1:8765/?aiTraining=1")
            break
        except Exception:
            time.sleep(1)
    page.locator("#deck-home-ai-toggle").click()
    page.locator("#ai-deck-transfer-open").wait_for(state="visible",timeout=30000)
    payload=page.evaluate("""async()=>{
      const saved=window.PokecaSavedDecks,{cards,plans}=await saved.loadCatalog();
      const p=[...plans.values()].filter(r=>r.category==='pokemon'&&r.facts?.basic===true&&cards.has(String(r.officialCardId))&&!saved.connectionError(String(r.officialCardId),cards.get(String(r.officialCardId)),r)).find(r=>['H','I','J'].includes(cards.get(String(r.officialCardId)).regulationMark));
      const e=[...cards.entries()].find(([id,c])=>saved.basicEnergy(c)&&plans.has(id)&&!saved.connectionError(id,c,plans.get(id)));
      if(!p||!e)throw Error('no legal test prints');
      return {format:'pokeca-deck-ai',version:1,policy:'deck-specialist-v1',deck:{name:'共有AIテスト',cards:[{id:String(p.officialCardId),count:4},{id:e[0],count:56}]},profile:{version:1,evolution:1,bench:0,energy:1},stats:{games:8,wins:6,adoptions:1,evaluations:1,history:[]}};
    }""")
    page.locator("#ai-deck-transfer-open").click()
    expect(page.locator("#ai-deck-transfer-dialog")).to_be_visible()
    expect(page.locator("#ai-transfer-status")).to_contain_text("ファイル読み込みは可能",timeout=60000)
    page.locator("#ai-transfer-file").set_input_files({"name":"ai.json","mimeType":"application/json","buffer":json.dumps(payload).encode()})
    expect(page.locator("#ai-transfer-preview")).to_contain_text("60枚")
    page.locator("#ai-transfer-import").click()
    expect(page.locator("#ai-transfer-status")).to_contain_text("60枚と共有AIを追加")
    page.locator("#ai-transfer-close").click()
    expect(page.locator("#deck-home-grid")).to_contain_text("共有AIテスト")
    page.reload()
    page.locator("#deck-home-ai-toggle").click()
    page.locator("#ai-deck-transfer-open").click()
    expect(page.locator("#ai-transfer-export")).to_be_enabled(timeout=60000)
    with page.expect_download() as download:
        page.locator("#ai-transfer-export").click()
    restored=json.loads(download.value.path().read_text())
    assert sorted(restored["deck"]["cards"],key=lambda x:x["id"])==sorted(payload["deck"]["cards"],key=lambda x:x["id"])
    assert restored["profile"]==payload["profile"]
    assert not errors,errors
    browser.close()
