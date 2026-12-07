import json, os, pathlib, struct, subprocess, sys, time
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
manifest=json.loads(pathlib.Path("manifest.webmanifest").read_text())
assert manifest["start_url"]==manifest["scope"]=="./" and manifest["display"]=="standalone"
for size in (192,512):
    icon=next(i for i in manifest["icons"] if i["sizes"]==f"{size}x{size}")
    assert icon["type"]=="image/png"
    assert struct.unpack(">II",pathlib.Path(icon["src"]).read_bytes()[16:24])==(size,size)
server=subprocess.Popen([sys.executable,"-m","http.server","8765","--bind","127.0.0.1"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    time.sleep(1)
    with sync_playwright() as p:
        browser=p.chromium.launch(args=["--no-sandbox"])
        base=os.environ.get("POKECA_INSTALL_TEST_URL","http://127.0.0.1:8765/")
        # Simulate an Android browser which supports the native prompt.
        page=browser.new_page(**p.devices["Pixel 5"])
        page.goto(base,wait_until="domcontentloaded")
        page.locator("#pwa-install-button").wait_for()
        page.evaluate("""() => {const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{window.__promptCount=(window.__promptCount||0)+1};e.userChoice=Promise.resolve({outcome:'accepted'});window.dispatchEvent(e);}""")
        page.locator("#pwa-install-button").click()
        assert page.evaluate("window.__promptCount") == 1
        assert "インストールを選択" in page.locator("#pwa-install-help").inner_text()
        page.evaluate("window.dispatchEvent(new Event('appinstalled'))")
        assert not page.locator("#pwa-install-panel").is_visible()
        # iOS manual instructions, with no native prompt support.
        ios=browser.new_page(**p.devices["iPhone 13"])
        ios.add_init_script("""window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();e.stopImmediatePropagation();},true)""")
        ios.goto(base,wait_until="domcontentloaded")
        ios.locator("#pwa-install-button").click()
        assert "Safari" in ios.locator("#pwa-install-help").inner_text()
        assert "ホーム画面に追加" in ios.locator("#pwa-install-help").inner_text()
        # Standalone launch must not display the installer.
        app=browser.new_page(**p.devices["Pixel 5"])
        app.add_init_script("""const real=window.matchMedia.bind(window);window.matchMedia=q=>q==='(display-mode: standalone)'?{matches:true,addEventListener(){}}:real(q);""")
        app.goto(base,wait_until="domcontentloaded")
        assert not app.locator("#pwa-install-panel").is_visible()
        browser.close()
        print("PASS install prompt, iOS guide, standalone launch, icon dimensions and unchanged app identity")
finally:
    server.terminate()
    server.wait()
