"""Research-only actual browser Worker speed test. Pixel 5 emulation, not physical Android."""
import json, pathlib, time
from playwright.sync_api import sync_playwright
cases=json.loads(pathlib.Path('/tmp/early-mxo7-integrated-browser-fixtures.json').read_text())
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    device=dict(p.devices['Pixel 5']);device.pop('default_browser_type',None)
    context=browser.new_context(**device,service_workers='block')
    page=context.new_page()
    page.goto('http://127.0.0.1:8765/manifest.webmanifest')
    cdp=context.new_cdp_session(page)
    cdp.send('Emulation.setCPUThrottlingRate',{'rate':4})
    result=page.evaluate("""async cases=>{
      const worker=new Worker('/ui/teacher-pro-worker.js?build=261');
      const rows=[];
      try {
        for (let repeat=0;repeat<3;repeat++) for(const c of cases) {
          const requestId=rows.length+1;
          const start=performance.now();
          const result=await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error('worker timeout '+c.mode)),5000);
            worker.onmessage=e=>{if(e.data.requestId===requestId&&e.data.done){clearTimeout(timer);resolve(e.data);}};
            worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};
            worker.postMessage({requestId,...c.input,build:'261',budgetMs:950});
          });
          if(result.error)throw Error(result.error);
          const ms=performance.now()-start;
          if(JSON.stringify(result.action)!==JSON.stringify(c.expected))throw Error('choice mismatch '+c.mode+' '+JSON.stringify(result));
          rows.push({mode:c.mode,step:c.step,repeat,ms,reason:result.receipt?.reason});
        }
      }finally{worker.terminate();}
      return rows;
    }""",cases)
    browser.close()
assert len(result)==99
from collections import defaultdict
totals=defaultdict(float)
for r in result: totals[(r['repeat'],r['mode'])]+=r['ms']
assert max(totals.values())<=10000,totals
assert all(r['ms']<=5000 for r in result),result
assert max(r['ms'] for r in result)<=3000,result
print(json.dumps({'physicalAndroidVerified':False,'pixel5Emulation':True,'cpuThrottleRate':4,'workerDecisions':result,'maxMs':max(r['ms'] for r in result),'maxSequenceMs':max(totals.values())},ensure_ascii=False))
