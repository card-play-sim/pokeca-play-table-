"""Real Chromium quota failure, atomic fallback, reload and old data preservation."""
import json,os
from playwright.sync_api import sync_playwright
from test_fixed_deck_browser_images import session_ca_args
BASE=os.environ.get('POKECA_TEST_URL','http://127.0.0.1:8765/')
def main():
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'),args=session_ca_args())
  context=browser.new_context(viewport={'width':393,'height':851},is_mobile=True,has_touch=True,service_workers='allow')
  page=context.new_page()
  # Use a same-origin lightweight resource to test the real browser storage
  # backend before any automatic app migration.
  context.route('**/__quota-test__',lambda route:route.fulfill(content_type='text/html',body='<html></html>'))
  page.goto(BASE+'__quota-test__')
  page.add_script_tag(url=BASE+'ui/deck-storage.js')
  result=page.evaluate("""async()=>{
   const store=PokecaDeckStorage,key='pokeca.deck-builder.v1',hist='pokeca.official-deck-imports.v1',mark='pokeca.import-to-deck-list.migration.v1';
   const old={decks:[{id:'existing',name:'既存',cards:{'49694':1,'49465':59},coverCardId:'49694'}]};
   localStorage.setItem(key,JSON.stringify(old));localStorage.setItem(hist,'[]');localStorage.setItem(mark,'done');
   localStorage.setItem('pokeca-ai-growth-v1','{"games":42}');
   localStorage.setItem('pokeca-ai-shared-v1:old','{"preserved":true}');
   await store.ready();if(store.usingIndexedDB())throw Error('unexpected prior DB');
   // Fill the real browser localStorage without removing any existing keys.
   let n=0;
   for(const size of [262144,16384,1024,64,1]){
    for(;;){try{localStorage.setItem('quota-fill-'+n,'x'.repeat(size));n++;}catch(e){if(e.name!=='QuotaExceededError')throw e;break;}}
   }
   let quota=false;try{localStorage.setItem('quota-probe','x'.repeat(8192));}catch(e){quota=e.name==='QuotaExceededError';}
   if(!quota)throw Error('quota not reproduced');
   const newer={id:'new60',name:'新規60枚',cards:{'49694':1,'49465':59}};
   await store.mutate(s=>{const before=JSON.parse(s.getItem(key));before.decks.push(newer);s.setItem(key,JSON.stringify(before));s.setItem(hist,JSON.stringify([{name:'新規',cards:'x'.repeat(8192)}]));});
   if(!store.usingIndexedDB())throw Error('fallback absent');
   if(localStorage.getItem(key)!==JSON.stringify(old)||localStorage.getItem(hist)!=='[]')throw Error('legacy modified');
   if(localStorage.getItem('pokeca-ai-growth-v1')!=='{"games":42}'||store.read.getItem('pokeca-ai-shared-v1:old')!=='{"preserved":true}')throw Error('AI lost');
   const before=store.read.getItem(key);
   try{await store.mutate(s=>{s.setItem(key,'corrupt');throw Error('forced abort');});throw Error('abort accepted');}catch(e){if(e.message!=='forced abort')throw e;}
   if(store.read.getItem(key)!==before)throw Error('failed write mutated DB');
   return {decks:JSON.parse(before).decks,quota,legacy:old};
  }""")
  assert result['quota'] and len(result['decks'])==2
  page.reload();page.add_script_tag(url=BASE+'ui/deck-storage.js')
  assert page.evaluate("""async()=>{await PokecaDeckStorage.ready();return PokecaDeckStorage.usingIndexedDB()&&JSON.parse(PokecaDeckStorage.read.getItem('pokeca.deck-builder.v1')).decks.length===2}""")
  # Verify the actual official import screen also writes to the canonical DB,
  # including both the deck list and its import history in one transaction.
  page.goto(BASE+'deck-code-import.html?savefix=20261205a')
  code='ABC123-DEF456-GHI789'
  fields={'saveDeckID':code,'deck_pke':'49694_1_1','deck_gds':'','deck_tool':'','deck_tech':'','deck_sup':'','deck_sta':'','deck_ene':'49465_59_1'}
  html=''.join(f'<input type="hidden" name="{k}" value="{v}">' for k,v in fields.items())
  page.locator('#code').fill(code)
  page.locator('#html-file').set_input_files({'name':'recipe.html','mimeType':'text/html','buffer':html.encode()})
  page.wait_for_function("document.getElementById('status').textContent.includes('60枚を解析')&&!document.getElementById('save').disabled",timeout=60000)
  page.locator('#save').click()
  page.wait_for_function("document.getElementById('status').textContent.includes('60枚を保存')",timeout=60000)
  assert page.evaluate("code=>{const s=PokecaDeckStorage.read;return JSON.parse(s.getItem('pokeca.deck-builder.v1')).decks.some(d=>d.id==='official-'+code)&&JSON.parse(s.getItem('pokeca.official-deck-imports.v1')).some(d=>d.deckCode===code)}",code)
  page.goto(BASE+'__quota-test__');page.add_script_tag(url=BASE+'ui/deck-storage.js')
  # Independent tab reads the migrated canonical state and edits it. Original
  # tab must refresh, not overwrite with its stale legacy snapshot.
  other=context.new_page();other.goto(BASE+'__quota-test__');other.add_script_tag(url=BASE+'ui/deck-storage.js')
  other.evaluate("""async()=>{await PokecaDeckStorage.ready();await PokecaDeckStorage.mutate(s=>{const k='pokeca.deck-builder.v1',d=JSON.parse(s.getItem(k));d.decks[1].name='編集後';s.setItem(k,JSON.stringify(d));});}""")
  assert page.evaluate("""async()=>{await PokecaDeckStorage.refresh();return JSON.parse(PokecaDeckStorage.read.getItem('pokeca.deck-builder.v1')).decks[1].name}""")=='編集後'
  # Actual editor uses the same canonical store and keeps all 60 exact IDs.
  page.goto(BASE+'deck-builder.html?deck=new60')
  page.locator('#deck-name').wait_for()
  page.wait_for_function("document.getElementById('deck-name').value==='編集後'&&!document.getElementById('save').disabled",timeout=60000)
  assert page.locator('#total').inner_text()=='60 / 60枚'
  page.locator('#deck-name').fill('再保存')
  page.locator('#save').click()
  page.wait_for_url(BASE,timeout=60000)
  page.wait_for_function("window.PokecaDeckStorage?.isReady()&&PokecaSavedDecks.read().decks.some(d=>d.id==='new60'&&d.name==='再保存')",timeout=60000)
  assert page.evaluate("PokecaSavedDecks.read().decks.find(d=>d.id==='existing')")==result['legacy']['decks'][0]
  assert page.evaluate("localStorage.getItem('pokeca-ai-growth-v1')")=='{"games":42}'
  browser.close()
 print('DECK_STORAGE_QUOTA_PASS real quota / migration / rollback / cross-tab / edit / legacy preservation')
if __name__=='__main__':main()
