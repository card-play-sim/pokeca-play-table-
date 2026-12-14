'use strict';
// EARLY-MXN33-002: repository-local installer for the existing research patch.
// From repo root: node research/teacher-ai/install-early-mxn33-002.cjs
// Then add --apply to write the three synchronized files to the worktree.
// This script never commits, pushes, starts CI, or publishes.
const fs=require('node:fs');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const paths=['engine/pokeca_ai_strategy.cjs','engine/pokeca_reference_effect_runtime.cjs','ui/engine.bundle.js'];
const original=['b8dd13b5c21dec43dc592f01b304245bbbc3a8bb','a5520141c9b2dde507c9d0ddb1ed92a5d8b7d399','6e7ca267b0abf28d4a11ae99283724000a6e0595'];
const expected=['346903221aefe462ac90a9c54d3289a0074e6872','77b93ebe7aa056709cf7b44335054d9d18046362','85ef0af26c9e86ce322cf3c96167cd97c5b4c7f9'];
const blob=s=>{const b=Buffer.from(s,'utf8');return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const once=(s,needle)=>{if(s.split(needle).length!==2)throw Error('Expected exactly one anchor');};
const args=process.argv.slice(2);
if(args.some(a=>a!=='--apply')||args.length>1)throw Error('Only --apply is supported');
const old=paths.map(p=>fs.readFileSync(p,'utf8'));
old.forEach((s,i)=>{if(blob(s)!==original[i])throw Error('Unexpected original blob: '+paths[i])});
const research=fs.readFileSync('research/teacher-ai/early-mxn33-002.cjs','utf8');
const q=String.fromCharCode(96);
const extract=(name,variable)=>{const re=new RegExp('function '+name+'\\(src\\)\\{\\s*const needle="([^"]+)";\\s*const '+variable+'='+q+'([\\s\\S]*?)'+q+';');const m=research.match(re);if(!m)throw Error('Cannot extract '+name);return m};
const s=extract('patchStrategy','patch'),t=extract('patchRuntime','replace');
once(old[0],s[1]);once(old[1],t[1]);once(old[2],old[0]);once(old[2],old[1]);
const ns=old[0].replace(s[1],()=>s[2]+s[1]),nt=old[1].replace(t[1],()=>t[2]);
const nb=old[2].replace(old[0],()=>ns).replace(old[1],()=>nt);
const next=[ns,nt,nb];
once(nb,ns);once(nb,nt);
expected.forEach((h,i)=>{if(blob(next[i])!==h)throw Error('Unexpected patched blob: '+paths[i])});
next.forEach((s,i)=>{const result=cp.spawnSync(process.execPath,['--check'],{input:s,encoding:'utf8',maxBuffer:1024*1024});if(result.status!==0)throw Error('Syntax check failed: '+paths[i]+' '+(result.stderr||result.error||''))});
if(args.includes('--apply')){
  const written=[];
  try{paths.forEach((p,i)=>{written.push(i);fs.writeFileSync(p,next[i],'utf8')});paths.forEach((p,i)=>{if(blob(fs.readFileSync(p,'utf8'))!==blob(next[i]))throw Error('Readback mismatch: '+p)})}
  catch(e){for(const i of written)fs.writeFileSync(paths[i],old[i],'utf8');throw e}
}
console.log(JSON.stringify({mode:args.includes('--apply')?'applied':'dry-run',syntax:'pass',bundleParity:'pass',files:paths.map((path,i)=>({path,before:blob(old[i]),after:blob(next[i])})),androidTiming:'not tested',publication:'not approved'},null,2));
