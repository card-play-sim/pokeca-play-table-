import json, os
from playwright.sync_api import sync_playwright, expect

base=os.environ.get("POKECA_TEST_URL","http://127.0.0.1:8765/")
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":360,"height":800},is_mobile=True,has_touch=True,accept_downloads=True)
    page.goto(base+"#battle")
    quick=page.locator("#match-log-download")
    expect(quick).to_be_visible(timeout=60000)
    expect(quick).to_be_enabled(timeout=60000)
    expect(quick).to_have_text("↓ 練習ログ")
    assert page.locator("#deck-home-log-download").evaluate("(el)=>el.hidden")
    with page.expect_download() as d:
        quick.click()
    first=d.value
    assert first.suggested_filename.startswith("pokeca-practice-log-")
    with open(first.path(),encoding="utf-8") as f:
        log=json.load(f)
    assert log["schemaVersion"]==2 and log["matchKind"]=="practice"
    assert log["matchId"] and log["exportedAt"] and log["events"]
    assert all(set(e)=={"turnNumber","player","type","summary"} for e in log["events"])
    assert set(log)=={"schemaVersion","matchId","exportedAt","matchKind","mode","status","winner","events"}
    page.locator("#history-open").click()
    export=page.locator("#export-log")
    expect(export).to_be_visible()
    assert export.evaluate("(el)=>!el.closest('details')")
    with page.expect_download() as d:
        export.click()
    with open(d.value.path(),encoding="utf-8") as f:
        history=json.load(f)
    assert history["matchId"]==log["matchId"] and history["events"]==log["events"]
    browser.close()
print("PASS one-tap download, practice identity and visible history export")
