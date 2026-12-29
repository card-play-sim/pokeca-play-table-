"""Real Chromium IndexedDB: uploaded match and local review cursor are independent.
Worker responses are controlled to exercise interruption, not engine accuracy.
All requests are local; no actual D1 or live site involved.
"""
import asyncio, os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=os.getenv('CHROMIUM_EXECUTABLE'),args=['--no-sandbox'])
        ctx=await browser.new_context(service_workers='block')
        posts=[]
        async def route(r):
            path=urlsplit(r.request.url).path
            if path=='/api/learning/status':return await r.fulfill(json={'enabled':True,'schema':2})
            if path=='/api/learning/records':
                posts.append(r.request.post_data_json)
                return await r.fulfill(status=201,json={'status':'stored'})
            if path=='/':return await r.fulfill(content_type='text/html',body='<!doctype html><title>isolated test</title>')
            file=(ROOT/path.lstrip('/')).resolve()
            if file.is_relative_to(ROOT) and file.is_file():return await r.fulfill(path=file,content_type='text/javascript')
            return await r.abort()
        await ctx.route('**/*',route)
        page=await ctx.new_page()
        await page.goto('https://test.pokeca-play-table.pages.dev/')
        init="""async (interrupt)=>{
          const {openLearningStore,createLearningClient}=await import('/ui/learning-client.mjs');
          const store=openLearningStore(indexedDB);
          const id='a'.repeat(64),engineVersion='b'.repeat(64),aiVersion='c'.repeat(64);
          const payload={schema:2,matchId:id,engineVersion,aiVersion};
          window.store=store;window.payload=payload;
          class TestWorker {
            postMessage(data){setTimeout(()=>{
              if(data.revision===1&&interrupt){this.onerror();return;}
              this.onmessage({data:{localReview:{version:2,matchId:id,engineVersion,revision:data.revision+1,complete:data.revision===1,positions:[{seq:1,status:data.revision===1?'good':'pending'}]}}});
            },20)}
            terminate(){}
          }
          window.Worker=TestWorker;
          window.client=createLearningClient({store,storage:localStorage,origin:location.origin,idle:()=>true});
          return true;
        }"""
        await page.evaluate(init,True)
        await page.evaluate("""async()=>{await store.save({id:payload.matchId,engineVersion:payload.engineVersion,payload,blob:new Blob(['archive']),review:true,prepare:false,bytes:1000,finishedAt:1});}""")
        assert (await page.evaluate("client.flush()"))['sent']==1
        await page.evaluate("client.reviewPending()")
        assert len(posts)==1 and 'localReview' not in posts[0]
        state=await page.evaluate("""async()=>[(await store.pending()).length,(await store.reviewQueue()).length,(await store.localReview(payload.matchId)).revision,(await store.stats()).pending]""")
        assert state==[0,1,1,0],state
        # New page on same profile (no JS state survives).
        await page.close()
        page=await ctx.new_page()
        await page.goto('https://test.pokeca-play-table.pages.dev/')
        await page.evaluate(init,False)
        result=await page.evaluate("client.reviewPending()")
        assert result['status']=='complete',result
        state=await page.evaluate("""async()=>[(await store.pending()).length,(await store.reviewQueue()).length,(await store.localReview(payload.matchId)).revision,(await store.stats()).pending]""")
        assert state==[0,0,2,0],state
        assert len(posts)==1
        print('PASS Chromium IndexedDB: DB upload succeeded before review completed; reopen resumed cursor 1→2; unique upload')
        await browser.close()
if __name__=='__main__':asyncio.run(main())
