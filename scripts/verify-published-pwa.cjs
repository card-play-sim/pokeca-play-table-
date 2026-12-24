'use strict';
// Verify the locally built Pages dist byte-for-byte against the repository
// sources. Production is gated by a passphrase, so published bytes are no
// longer fetched over HTTP; the dist assembled by
// scripts/build-pages-dist.cjs is exactly what Cloudflare Pages serves.
// The external side is covered by scripts/verify-gate-locked.cjs, which only
// confirms the production address stays locked without the passphrase.
// This does not claim a physical Android device was tested.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const distDir=path.join(root,'dist');
// Receipts bind to the origin that serves the verified bytes. The dist is
// served locally during the checks, so the base is the local test origin.
const base='http://127.0.0.1:8765/';
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const build=html.match(/name="pokeca-build" content="(\d+)"/)?.[1];
assert(build,'missing PWA build');
const local=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const release=local.match(/const CACHE='([^']+)'/)?.[1];
assert(release,'missing local PWA release id');
const releaseFiles=JSON.parse(local.match(/const FILES=(\{[\s\S]*?\});/)[1]);
const paths=[...new Set(['index.html','sw.js','update.html','ui/pwa-recovery.js','data/reference-effects/plans.json',...Object.keys(releaseFiles).map(url=>url==='./'?'':url.replace(/^\.\//,''))])];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function verify(){
 assert(fs.existsSync(path.join(distDir,'sw.js')),'dist is missing; run node scripts/build-pages-dist.cjs first');
 const results=[];
 for(const p of paths){
  const rel=(p||'index.html').split('?')[0];
  const expected=fs.readFileSync(path.join(root,rel));
  const distFile=path.join(distDir,rel);
  const actual=fs.existsSync(distFile)?fs.readFileSync(distFile):null;
  results.push({path:p||'./',localSha256:hash(expected),distSha256:actual?hash(actual):null,match:actual!==null&&hash(actual)===hash(expected)});
 }
 const gateSource=fs.readFileSync(path.join(root,'worker','gate.js'));
 const gateDist=path.join(distDir,'_worker.js');
 const gateActual=fs.existsSync(gateDist)?fs.readFileSync(gateDist):null;
 results.push({path:'_worker.js',localSha256:hash(gateSource),distSha256:gateActual?hash(gateActual):null,match:gateActual!==null&&hash(gateActual)===hash(gateSource)});
 const success=results.every(r=>r.match);
 return {schemaVersion:1,kind:'local-dist-byte-verification',build,release,
  base,success,results,androidDeviceVerified:false};
}
(async()=>{
 const attempts=Number(process.env.RELEASE_VERIFY_ATTEMPTS||1);
 const waitMs=Number(process.env.RELEASE_VERIFY_INTERVAL_MS||0);
 assert(Number.isInteger(attempts)&&attempts>=1&&attempts<=30);
 assert(Number.isInteger(waitMs)&&waitMs>=0&&waitMs<=120000);
 let report;
 for(let i=1;i<=attempts;i++){
  try{report=verify();}catch(e){report={schemaVersion:1,kind:'local-dist-byte-verification',build,release,base,success:false,error:String(e),androidDeviceVerified:false};}
  report.attempt=i;
  fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
  fs.writeFileSync(path.join(root,'test-results','published-pwa-verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
  if(report.success)break;
  if(i<attempts)await new Promise(resolve=>setTimeout(resolve,waitMs));
 }
 if(!report.success)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
