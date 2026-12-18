"""Production Standard and Pro policy match, actual Chromium worker, verified tournament decks."""
import asyncio
import hashlib
import time
import json
import os
import re
import subprocess
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("POKECA_TEST_URL", "http://127.0.0.1:8765")
SCRIPT = r"""
async ({decks,seed,first,source,build}) => {
 const clone=x=>JSON.parse(JSON.stringify(x));
 const check=(ok,message)=>{if(!ok)throw Error(message);};
 window.PokecaMobileBuild=build;
 let n=seed>>>0;
 const executionRng=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
 Math.random=executionRng;
 const E=window.Pokeca;
 const init=E.createReferenceValidationMatch({decks},{rng:executionRng,firstPlayer:first,firstDeck:0});
 check(init.ok,'match initialization: '+JSON.stringify(init.errors));
 let game=init.game;
 const port=E.createUIPort({getGame:()=>game,setGame:g=>{game=g;}});
 check(port.loadGame(game).ok,'canonical port load');
 for(const [i,d] of decks.entries()){
  const p=game.players.find(p=>p.id===(i===0?'you':'ai'));
  const counts=new Map();
  for(const c of [p.active,...p.bench,...p.hand,...p.deck,...p.prizeCards,...p.discard].filter(Boolean)){
   const id=String(c.validationReference?.officialCardId??'');
   counts.set(id,(counts.get(id)||0)+1);
  }
  check(counts.size===d.cards.length&&d.cards.every(c=>counts.get(c.referenceOfficialCardId)===c.count),'exact submitted match deck mismatch');
 }
 // Execute the actual mobile policy closures, including the real Worker,
 // deadline, session, stale response, fallback and receipt handling.
 const policy=new Function('port','getGame','clone',source.replaceAll("game.status","getGame().status")+
   ';return {start(){proConfig={version:proVersion,turnNumber:null,thinkMs:0};proSession=port.getSessionId();},standardChoice,chooseProAction,stopProWorker,receipts:()=>({standard:clone(standardReceipts),pro:clone(proReceipts)})};')(port,()=>game,clone);
 policy.start();
 const session=port.getSessionId(),rows=[],times={},actors={ai:0,you:0};
 let maxActionMs=0;
 try {
  while(game.status==='active'&&rows.length<500){
   const who=game.pendingPrizeSelection?.playerId||game.pendingReferenceChoice?.playerId||game.turnPlayer;
   check(who==='you'||who==='ai','unexpected actor');
   const turn=game.turnNumber,started=performance.now();
   let chosen,decisionMs=0;
   const result=await E.chooseAndDispatch(port,who,async input=>{
    const {observation:g,legalActions}=input;
    check(!input.truncated&&legalActions.length,'empty or truncated menu');
    check(!Object.hasOwn(g,'referenceRngState')&&!g.players.some(p=>p.deck?.length||p.prizeCards?.length||p.id!==who&&(p.hand?.length||p.strategyDeckProfile)),'private policy observation');
    const before=JSON.stringify(input);
    const withoutDraw=legalActions.filter(a=>a.type!=='draw');
    const candidates=withoutDraw.length?withoutDraw:legalActions;
    const gateStart=performance.now();
    const safety=E.publicTerminalSafety(g,who,candidates,{expired:()=>performance.now()-gateStart>=120});
    const menuMs=(input.menuMs||0)+performance.now()-gateStart;
    const start=performance.now();
    Math.random=()=>{throw Error('policy consumed execution RNG');};
    try{
     chosen=who==='ai'?await policy.chooseProAction(g,safety.actions,session,menuMs):
       policy.standardChoice({observation:g,legalActions:safety.actions},session);
    }finally{Math.random=executionRng;}
    decisionMs=performance.now()-start;
    check(JSON.stringify(input)===before,'policy mutated projected input');
    check(legalActions.includes(chosen),'selected action not from canonical legal menu');
    return chosen;
   });
   check(result.ok&&!result.aiDiagnostic?.truncated,'dispatch failed: '+JSON.stringify(result.errors));
   const ms=performance.now()-started;
   maxActionMs=Math.max(maxActionMs,ms);
   times[who+':'+turn]=(times[who+':'+turn]||0)+ms;
   rows.push({actor:who,turn,type:chosen.type,ms,decisionMs});
   actors[who]++;
  }
  const receipts=policy.receipts();
  const report={seed,first,deckIds:decks.map(d=>d.id),status:game.status,winner:game.winner??null,actions:rows.length,actors,maxActionMs,maxTurnMs:Math.max(0,...Object.values(times)),standardReceipts:receipts.standard.length,proReceipts:receipts.pro.length,proStrategyReceipts:receipts.pro.filter(r=>r.strategy?.schema===2).length,rows,receipts};
  return report;
 }finally{policy.stopProWorker();}
}
"""

def load_decks():
    cmd = ["node", "-e", "require('./research/teacher-ai/teacher-real-match-smoke.cjs').loadTournamentDecks().then(d=>process.stdout.write(JSON.stringify(d))).catch(e=>{console.error(e);process.exitCode=1})"]
    return json.loads(subprocess.check_output(cmd, cwd=ROOT, text=True, timeout=100))

async def main():
    decks = load_decks()
    source = (ROOT / "ui/mobile.js").read_text()
    start, end = source.index("  let proConfig="), source.index("  let store=")
    policy_source = source[start:end]
    build = re.search(r'name="pokeca-build" content="(\d+)"', (ROOT / "index.html").read_text())[1]
    reports = []
    output = ROOT / "artifacts/teacher-pro/shared-live-chromium.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
        for seed, first, order in [(730011,"ai",decks),(730012,"you",list(reversed(decks)))]:
            context = await browser.new_context(**{k:v for k,v in p.devices["Pixel 5"].items() if k!="default_browser_type"},service_workers="block")
            page = await context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            diagnostic = {"pageerror": errors, "console": [], "requestfailed": [], "responses": [], "timeline": [], "artifact_sha256": "35057c68e09e803cdb06cf800308e6c118999257753aa9c1459d4cdb4abe4434", "local_policy_note": "Local URLBlocklist blocked navigation; not evidence of CI failure", "root": str(ROOT)}
            diagnostic["disk_sha256"] = hashlib.sha256((ROOT / "ui/engine.bundle.js").read_bytes()).hexdigest()
            diagnostic["matches_artifact"] = diagnostic["disk_sha256"] == diagnostic["artifact_sha256"]
            page.on("console", lambda m: diagnostic["console"].append({"type": m.type, "text": m.text}))
            page.on("requestfailed", lambda q: diagnostic["requestfailed"].append({"url": q.url, "failure": q.failure}))
            response_tasks = []
            async def record_response(response):
                row = {"url": response.url, "status": response.status}
                diagnostic["responses"].append(row)
                try:
                    body = await response.body()
                    row.update(bytes=len(body), response_body_sha256=hashlib.sha256(body).hexdigest())
                    row["disk_matches_artifact"] = diagnostic["matches_artifact"]
                except Exception as e:
                    row["error"] = str(e)
            def on_response(response):
                if response.url.split("?")[0].endswith("/ui/engine.bundle.js"):
                    response_tasks.append(asyncio.create_task(record_response(response)))
            page.on("response", on_response)
            started = time.monotonic()
            async def sample():
                while True:
                    row = {"seconds": round(time.monotonic()-started, 3)}
                    try:
                        row.update(await page.evaluate("() => ({pokeca: typeof window.Pokeca, receipt: typeof window.Pokeca?.getStrategicDecisionReceipt})"))
                    except Exception as e:
                        row["error"] = str(e)
                    diagnostic["timeline"].append(row)
                    await asyncio.sleep(1)
            sampler = asyncio.create_task(sample())
            await page.route(URL+"/shared-strategy-test.html", lambda route: route.fulfill(content_type="text/html; charset=utf-8",body='<html><meta charset="utf-8"><script src="/ui/engine.bundle.js"></script></html>'))
            try:
                await page.goto(URL+"/shared-strategy-test.html")
                try:
                    await page.wait_for_function("typeof (window.Pokeca && Pokeca.getStrategicDecisionReceipt) === 'function'")
                    diagnostic["ready_seconds"] = time.monotonic()-started
                except Exception as e:
                    diagnostic["wait_error"] = str(e)
                    raise
                finally:
                    sampler.cancel()
                    await asyncio.gather(sampler, return_exceptions=True)
                    if response_tasks:
                        await asyncio.gather(*response_tasks, return_exceptions=True)
                    diagnostic["final_types"] = await page.evaluate("() => ({pokeca: typeof window.Pokeca, receipt: typeof window.Pokeca?.getStrategicDecisionReceipt})") if not diagnostic.get("wait_error") else None
                report = await asyncio.wait_for(page.evaluate(SCRIPT,{"decks":order,"seed":seed,"first":first,"source":policy_source,"build":build}),timeout=360)
                reports.append(report)
                output.write_text(json.dumps(reports,ensure_ascii=False,indent=2))
                print("SHARED_LIVE_CHROMIUM",json.dumps({k:v for k,v in report.items() if k not in ("rows","receipts")},ensure_ascii=False),flush=True)
                assert not errors,errors
                assert report["status"]=="finished",report["status"]
                assert min(report["actors"].values())>0
                assert report["standardReceipts"]>0 and report["proStrategyReceipts"]>0,"actual worker strategy receipts unavailable"
                assert report["maxActionMs"]<=5000, "action speed budget exceeded"
                assert report["maxTurnMs"]<=10000, "turn speed budget exceeded"
            except Exception as e:
                diagnostic["test_error"] = str(e)
                raise
            finally:
                sampler.cancel()
                await asyncio.gather(sampler, return_exceptions=True)
                try:
                    if response_tasks:
                        await asyncio.gather(*response_tasks, return_exceptions=True)
                    print("SHARED_STARTUP_DIAGNOSTIC", json.dumps(diagnostic, ensure_ascii=False), flush=True)
                    (output.parent / f"shared-startup-{seed}.json").write_text(json.dumps(diagnostic, ensure_ascii=False, indent=2))
                finally:
                    await context.close()
        await browser.close()

if __name__=="__main__":
    asyncio.run(main())
