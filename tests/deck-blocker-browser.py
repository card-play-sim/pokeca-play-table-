"""Mobile browser regression for the collapsed exact-print blocker list.

Uses synthetic counts selected from the actual catalog; does not read any
user's real deck or assert that these are the user's sixteen missing cards.
"""
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright
from test_fixed_deck_browser_images import session_ca_args

def run(base):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=session_ca_args())
        page = browser.new_page(viewport={"width":320,"height":700},is_mobile=True,has_touch=True)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(base+"/deck-builder.html")
        expect(page.locator("#save")).to_be_enabled(timeout=60000)
        # Real current catalog: exact print IDs, not distinct Pokemon names.
        # Same-name printings may coexist up to the actual four-card limit.
        ids=page.evaluate("""async () => {
          const {cards,plans}=await PokecaSavedDecks.loadCatalog();
          const counts=new Map(),uncovered=[];
          const categories=['goods','item','support','supporter','tool','stadium','pokemon'];
          for(const category of categories){
            for(const card of cards.values()){
              if(card.category!==category||plans.has(card.id)||card.aceSpec===true||(counts.get(card.name)||0)>=4)continue;
              uncovered.push(card);counts.set(card.name,(counts.get(card.name)||0)+1);
              if(uncovered.length===16)break;
            }
            if(uncovered.length===16)break;
          }
          const deck={id:'real-current-coverage',name:'現在の診断検証',
            cards:Object.fromEntries(uncovered.map(card=>[card.id,1])),blocked:[]};
          const issues=PokecaSavedDecks.diagnoseDeck(deck,cards,plans).issues;
          if(issues.length!==uncovered.length||issues.some(issue=>!uncovered.some(card=>card.id===issue.id)||issue.reason!=='NO_EFFECT_PLAN'))
            throw Error('real current catalog blocker mismatch');
          return uncovered.map(card=>({id:card.id,name:card.name}));
        }""")
        if len(ids)<16:
            # As real coverage approaches 100%, replay the known historical
            # missing-print state (main 6a8c0df1 + Ninetales candidate).
            # This is a browser-local test fixture only; production JSON and
            # the real-catalog check above remain untouched. Keep 16 rows.
            historical=["45268","46432","46777","47417","47462","47750","47801","47846",
                        "48387","48494","48637","49650","49682","50145","50246","50688"]
            def replay_historical(route):
                response=route.fetch()
                payload=response.json()
                payload["records"]=[r for r in payload["records"] if str(r["officialCardId"]) not in historical]
                route.fulfill(response=response,json=payload)
            page.route("**/data/reference-effects/plans.json",replay_historical)
            page.route("**/data/effect-extensions/compiled.json",replay_historical)
            ids=page.evaluate("""async ids => {
              const {cards,plans}=await PokecaSavedDecks.loadCatalog();
              const counts=new Map();
              return ids.map(id=>{
                const card=cards.get(id);
                if(!card||plans.has(id)||card.aceSpec===true)throw Error('historical print unavailable:'+id);
                counts.set(card.name,(counts.get(card.name)||0)+1);
                if(counts.get(card.name)>4)throw Error('historical name limit');
                return {id,name:card.name};
              });
            }""",historical)
        assert len(ids)==16 and len({card['id'] for card in ids})==16
        page.evaluate("""ids => {
          sessionStorage.setItem('pokeca.deck-draft.v1:new',JSON.stringify({
            id:'mobile-diagnosis-fixture',name:'おまつり・診断検証',
            cards:Object.fromEntries(ids.map(card=>[card.id,1])),blocked:[]
          }));
        }""",ids)
        page.reload()
        expect(page.locator("#save")).to_be_enabled(timeout=60000)
        expect(page.locator("#message")).to_contain_text("対戦未対応のカードが16種類")
        panel=page.locator("#battle-diagnostics")
        expect(panel).to_be_visible()
        expect(page.locator("#battle-diagnostics-title")).to_contain_text("16種類")
        # Blockers are now expanded by default; verify visibility and that
        # manual collapse/reopen still works before testing the copy action.
        expect(page.locator("#copy-battle-diagnostics")).to_be_visible()
        panel.locator("summary").click()
        expect(page.locator("#copy-battle-diagnostics")).to_be_hidden()
        panel.locator("summary").click()
        expect(page.locator("#copy-battle-diagnostics")).to_be_visible()
        expect(page.locator("#battle-diagnostics-items li")).to_have_count(16)
        for card in ids:
            expect(page.locator("#battle-diagnostics-items")).to_contain_text("ID "+card['id'])
        # The clipboard action is local and only runs when explicitly clicked.
        page.evaluate("""() => {
          Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
            writeText:async value=>{window.__diagnosticCopied=value}
          }});
        }""")
        page.locator("#copy-battle-diagnostics").click()
        page.wait_for_function("typeof window.__diagnosticCopied === 'string'")
        report=page.evaluate("window.__diagnosticCopied")
        assert "おまつり・診断検証" in report
        assert "未対応・未照合: 16種類" in report
        assert "全カード構成（公式印刷版IDと枚数）:" in report
        for card in ids:
            assert "[ID "+card['id']+"]" in report
        assert not errors, errors
        browser.close()
        print("PASS mobile 16 exact-print blockers displayed and clipboard report generated on explicit click")

if __name__=="__main__":
    server=ThreadingHTTPServer(("127.0.0.1",0),SimpleHTTPRequestHandler)
    try:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        run(f"http://127.0.0.1:{server.server_port}")
    finally:
        server.shutdown()
