import json, hashlib, pathlib, urllib.request
from playwright.sync_api import sync_playwright
base="https://card-play-sim.github.io/pokeca-play-table-/"
with sync_playwright() as p:
    browser=p.chromium.launch(args=["--no-sandbox"])
    context=browser.new_context(**p.devices["Pixel 5"])
    page=context.new_page()
    page.goto(base,wait_until="domcontentloaded",timeout=90000)
    page.locator("#pwa-install-button").wait_for(timeout=60000)
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("!!navigator.serviceWorker.controller",timeout=180000)
    cdp=context.new_cdp_session(page)
    manifest=cdp.send("Page.getAppManifest")
    assert not [e for e in manifest.get("errors",[]) if e.get("critical")],manifest
    result=cdp.send("Page.getInstallabilityErrors")
    print("CHROMIUM_INSTALLABILITY",json.dumps(result))
    assert result.get("installabilityErrors")==[],result
    for name in ("manifest.webmanifest","icon-192.png","icon-512.png","ui/pwa-install.js"):
        with urllib.request.urlopen(base+name,timeout=60) as response:
            data=response.read()
        assert data==pathlib.Path(name).read_bytes(),name
        print("PUBLIC_INSTALL_ASSET",name,hashlib.sha256(data).hexdigest())
    print("PASS actual public Chromium installability, active worker, visible button, exact icon bytes")
    browser.close()
