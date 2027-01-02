// Password gate for the Cloudflare delivery of pokeca-play-table.
//
// The same source serves both deliveries:
//  - Workers: wrangler.toml sets main = "worker/gate.js" with
//    run_worker_first = true, so every request passes through this code
//    before the static assets.
//  - Pages: scripts/build-pages-dist.cjs copies this file to
//    dist/_worker.js (Pages "advanced mode"), where it likewise runs in
//    front of the static assets (env.ASSETS).
// Requests without a valid gate cookie never reach the static assets, so
// the app files (HTML/JS/JSON) cannot be fetched at all without the
// password.
//
// The password itself lives in the GATE_PASSWORD secret (set with
// `wrangler secret put GATE_PASSWORD` or in the Cloudflare dashboard);
// it is never stored in this repository. While GATE_PASSWORD is not set,
// the gate is disabled and requests pass through unchanged — set the
// secret immediately after the first gated deploy (see
// docs/cloudflare-workers-migration.md).
//
// The cookie carries an HMAC of the password, not the password itself.
// Changing the password changes the HMAC, so every existing cookie stops
// working and everyone has to enter the new password once.

const COOKIE_NAME = 'pokeca_gate';
const COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days
const LOGIN_PATH = '/__gate/login';
const TOKEN_MESSAGE = 'pokeca-play-table gate v1';
const FAILED_ATTEMPT_DELAY_MS = 500;

async function gateToken(password) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(TOKEN_MESSAGE));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (name) cookies[name] = part.slice(eq + 1).trim();
  }
  return cookies;
}

function isNavigationRequest(request) {
  if (request.method !== 'GET') return false;
  const accept = request.headers.get('Accept') || '';
  return request.headers.get('Sec-Fetch-Mode') === 'navigate' || accept.includes('text/html');
}

// Serve the app through the assets binding. The Workers delivery sets
// not_found_handling = "single-page-application" in wrangler.toml, so its
// ASSETS binding already falls back to index.html. The Cloudflare Pages
// delivery (dist/_worker.js, advanced mode) has no such setting, so an
// unknown navigation path would 404 there; fall back to the app shell for
// navigations only, so real file misses still return their real status.
async function serveAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  if (response.status !== 404 || !isNavigationRequest(request)) return response;
  const url = new URL(request.url);
  url.pathname = '/index.html';
  url.search = '';
  const shell = await env.ASSETS.fetch(new Request(url.href, { method: 'GET', headers: request.headers }));
  return shell.status === 404 ? response : shell;
}

// Only same-origin absolute paths may be used as the post-login target.
function sanitizeNext(raw) {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (raw === LOGIN_PATH || raw.startsWith(LOGIN_PATH + '?')) return '/';
  return raw;
}

function escapeAttribute(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function loginPage({ next, error }) {
  const errorHtml = error ? `<p class="error">${error}</p>` : '';
  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>合言葉が必要です | Ctable</title>
<style>
  body { font-family: sans-serif; margin: 0; padding: 2rem 1rem; background: #f6f6f4; color: #222; }
  main { max-width: 22rem; margin: 10vh auto 0; background: #fff; border: 1px solid #ddd; border-radius: 12px; padding: 1.5rem; }
  h1 { font-size: 1.1rem; margin: 0 0 0.5rem; }
  p { font-size: 0.9rem; line-height: 1.6; }
  .error { color: #b00020; font-weight: bold; }
  label { display: block; font-size: 0.9rem; margin: 1rem 0 0.25rem; }
  input[type="password"] { width: 100%; box-sizing: border-box; font-size: 1rem; padding: 0.6rem; border: 1px solid #bbb; border-radius: 8px; }
  button { width: 100%; margin-top: 1rem; font-size: 1rem; padding: 0.7rem; border: 0; border-radius: 8px; background: #1b6ac9; color: #fff; }
</style>
</head>
<body>
<main>
  <h1>合言葉が必要です</h1>
  <p>このサイトは身内限定で公開しています。合言葉を入力してください。</p>
  ${errorHtml}
  <form method="post" action="${LOGIN_PATH}">
    <input type="hidden" name="next" value="${escapeAttribute(next)}">
    <label for="gate-password">合言葉</label>
    <input id="gate-password" type="password" name="password" autocomplete="current-password" required autofocus>
    <button type="submit">入る</button>
  </form>
</main>
</body>
</html>
`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// Learning routes are deliberately off until the administrator has enabled
// the informed private group and configured its existing D1 binding.
// Do not expose an approval-write endpoint or raw match observations.
const sharedLearningAPI=(()=>{
 const records=(()=>{
// Local prototype: no external services, deployment or secrets in this code.
// An outer production access gate must also verify the invited client identity.
// Incoming data is deliberately limited to coarse features, never raw observations.
const ACTIONS=new Set(['attach_energy','attach_tool','attack_turn','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw','other']);
const PHASES=new Set(['setup','exchange','closeout','unknown']);
const WINDOWS=new Set(['immediate','between_decisions','unknown']);
const ENDINGS=new Set(['win','loss','draw','concession','unknown']);
const hex=/^[a-f0-9]{64}$/;
const id=/^[A-Za-z0-9_-]{12,80}$/;
const int=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const keys=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k));
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
function validateV1(o,allowEmpty=false){
 if(!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions'])||
    o.schema!==1||o.consent!==true||o.completed!==true||!id.test(o.matchId)||!/^([A-Z]\/){1,5}[A-Z]$/.test(o.regulation)||
    !hex.test(o.engineVersion)||!hex.test(o.aiVersion)||!ENDINGS.has(o.ending)||!Array.isArray(o.decisions)||(!allowEmpty&&!o.decisions.length)||o.decisions.length>300)return false;
 return o.decisions.every(d=>keys(d,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow'])&&
   PHASES.has(d.phase)&&int(d.turn,500)&&int(d.ownPrizes,6)&&int(d.opponentPrizes,6)&&int(d.ownBench,8)&&int(d.opponentBench,8)&&
   Array.isArray(d.legalTypes)&&d.legalTypes.length>=1&&d.legalTypes.length<=17&&d.legalTypes.every(t=>ACTIONS.has(t))&&new Set(d.legalTypes).size===d.legalTypes.length&&
   ACTIONS.has(d.chosenType)&&d.legalTypes.includes(d.chosenType)&&int(d.nextOwnPrizes,6)&&int(d.nextOpponentPrizes,6)&&WINDOWS.has(d.resultWindow));
}
// Caller has already checked the existing gate cookie and same-origin POST.
// Anonymous per-installation random ID is not an authentication credential.
// Schema 2 adds only whitelisted reason and generalized target features.
const reasons=new Set(['search_resources','draw_resources','avoid_next_loss','close_win','disrupt','prepare_attack','draw_before_evolution','develop_board','prepare_energy','gather_information','develop_backup','develop_or_restore','attack_and_develop','only_legal_action','teacher_choice','unknown','activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect','maintain_item_lock','compare_retreat_exchange','develop_energy_route','develop_evolution_route','evaluate_public_plan','validated_experience','verified_experience','private_disrupt','private_gust','private_keep_hand','private_draw_evolution','private_prize_choice']);
const feature=f=>keys(f,['role','position','energyCount'])&&['primary','secondary','other'].includes(f.role)&&['active','bench'].includes(f.position)&&int(f.energyCount,3);
const ONLINE_ACTIONS=new Set(['attach_energy','attach_tool','attack_turn','attack','effect_attack','bench_basic','evolve','play_item','play_supporter','play_stadium','use_ability','retreat','end_turn','take_prizes','resolve_reference_choice','use_stadium','draw','promote','switch_active','concede','other']);
const onlinePrint=n=>int(n,9999999);
const onlinePokemon=p=>p===null||Array.isArray(p)&&p.length>=3&&p.length<=63&&onlinePrint(p[0])&&int(p[1],9999)&&int(p[2],9999)&&p.slice(3).every(onlinePrint);
const onlineBoard=b=>Array.isArray(b)&&b.length===2&&b.every(s=>Array.isArray(s)&&s.length>=2&&s.length<=10&&int(s[0],6)&&onlinePokemon(s[1])&&s.slice(2).every(p=>p!==null&&onlinePokemon(p)));
function validateOnline(o){
 if(!keys(o,['schema','source','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','winner','totalActions','decisions'])||
 o.schema!==3||o.source!=='human_online'||o.consent!==true||o.completed!==true||!hex.test(o.matchId)||!/^([A-Z]\/){1,5}[A-Z]$/.test(o.regulation)||!hex.test(o.engineVersion)||!hex.test(o.aiVersion)||
 !['win','loss','draw','concession'].includes(o.ending)||!['host','guest','draw'].includes(o.winner)||!int(o.totalActions,200000)||!Array.isArray(o.decisions)||!o.decisions.length||o.decisions.length>300||o.decisions.length>o.totalActions)return false;
 if(o.ending==='win'&&o.winner!=='host'||o.ending==='loss'&&o.winner!=='guest'||o.ending==='draw'&&o.winner!=='draw'||o.ending==='concession'&&o.winner==='draw')return false;
 let seq=0;
 return o.decisions.every(d=>{
  if(!keys(d,['seq','actor','turn','chosenType','selection','before','after'])||!int(d.seq,o.totalActions)||d.seq<=seq||!['host','guest'].includes(d.actor)||!int(d.turn,500)||!ONLINE_ACTIONS.has(d.chosenType)||!onlineBoard(d.before)||!onlineBoard(d.after))return false;
  const s=d.selection;if(!Array.isArray(s)||s.length!==2||!onlinePrint(s[0])||!(s[1]===null||Array.isArray(s[1])&&s[1].length===2&&int(s[1][0],1)&&int(s[1][1],8)))return false;
  seq=d.seq;return true;
 });
}
function validHumanPublic(h){
 if(!keys(h,['totalActions','actions'])||!int(h.totalActions,200000)||!Array.isArray(h.actions)||h.actions.length>300||h.actions.length>h.totalActions)return false;
 const types=new Set([...ONLINE_ACTIONS,'play_active_basic','switch','force_switch']);
 const effects=new Set(['DAMAGE','HEAL','PLACE_DAMAGE_COUNTERS','MOVE_DAMAGE_COUNTERS','ATTACH_ENERGY','attach_energy','MOVE_ENERGY','SWITCH','FORCE_SWITCH','knockout','attach_tool','evolve','PREVENT_DAMAGE']);
 const position=p=>Array.isArray(p)&&p.length===3&&int(p[0],1)&&int(p[1],8)&&onlinePrint(p[2]);
 let seq=0;
 return h.actions.every(a=>{
  if(!keys(a,['seq','turn','type','card','move','targets','effectCount','effects'])||!int(a.seq,200000)||a.seq<=seq||!int(a.turn,500)||!types.has(a.type)||!onlinePrint(a.card)||
   !(a.move===null||int(a.move,63)&&a.card>0&&['attack','attack_turn','effect_attack','use_ability'].includes(a.type))||
   !Array.isArray(a.targets)||a.targets.length>18||!a.targets.every(position)||
   !int(a.effectCount,200000)||!Array.isArray(a.effects)||a.effects.length>64||a.effects.length>a.effectCount||
   !a.effects.every(e=>Array.isArray(e)&&e.length===5&&effects.has(e[0])&&(e[1]===null||position(e[1]))&&(e[2]===null||position(e[2]))&&(e[1]!==null||e[2]!==null)&&int(e[3],9999)&&onlinePrint(e[4])))return false;
  seq=a.seq;return true;
 });
}
function validPriority(p,legal){
 return Array.isArray(p)&&p.length===4&&(p[3]===null||Array.isArray(p[3])&&p[3].length===3&&
   Array.isArray(legal)&&legal.includes(p[3][0])&&legal.includes(p[3][1])&&[0,1].includes(p[3][2]))&&['avoid_reply','win_now','approved_order','forced','public_rank','override','unknown'].includes(p[0])&&
  Array.isArray(legal)&&(p[1]===null||legal.includes(p[1]))&&(p[2]===null||Array.isArray(p[2])&&p[2].length===2&&p[2].every(n=>int(n,60)));
}
function validLine(v){
 return Array.isArray(v)&&v.length===9&&v.every(Number.isInteger)&&Math.abs(v[0])<=40&&Math.abs(v[1])<=12&&
  v[2]>=-2&&v[2]<=3&&Math.abs(v[3])<=60&&Math.abs(v[4])<=60&&[-1,0,1,2].includes(v[5])&&
  int(v[6],4)&&int(v[7],4)&&v[8]>0&&int(v[8],16)&&(v[5]!==0||v[6]&&v[7]&&v[8]>=3);
}
function validComparison(c,legal){
 const scores=v=>Array.isArray(v)&&v.length===5&&v.every(Number.isInteger)&&
  v[0]>=0&&v[0]<=40&&Math.abs(v[1])<=6&&v[2]>=0&&v[2]<=2&&v[3]>=0&&v[3]<=60&&v[4]>=0&&v[4]<=9;
 const paths=Object.hasOwn(c||{},'paths'),profiles=Object.hasOwn(c||{},'profiles');
 const limits=[10,4,15,3,5,2,3,3,1,1,2,1];
 if(profiles&&(!paths||!Array.isArray(c.profiles)||c.profiles.length!==c.alternatives?.length+1||
    !c.profiles.every(v=>Array.isArray(v)&&v.length===limits.length&&v.every((n,i)=>int(n,limits[i])))))return false;
 return keys(c,['chosen','alternatives',...(profiles?['profiles']:[]),...(paths?['paths']:[])])&&scores(c.chosen)&&Array.isArray(legal)&&
  Array.isArray(c.alternatives)&&c.alternatives.length>0&&c.alternatives.length<=8&&
  (!paths||Array.isArray(c.paths)&&c.paths.length===c.alternatives.length+1&&c.paths[0]!==null&&
    c.paths.every(pair=>pair===null||Array.isArray(pair)&&pair.length===2&&pair.every(validLine)))&&
  c.alternatives.every(a=>Array.isArray(a)&&legal.includes(a[0])&&[0,1].includes(a[1])&&scores(a.slice(2)));
}
// Full-information blocks (2026-12-28 policy): opening carries both deck
// lists, both prize sets, starting hands and the prebattle analysis; ids
// identifies the card and target of every kept decision plus its
// full-information flag; trace carries turn-boundary board snapshots.
// Unknown keys stay rejected; these keys are shape-checked when present.
const printValue=n=>int(n,9999999);
const CLASS_CODES=new Set(['basic_pattern','composite_pattern','board_condition','unparsed_text','unconnected','unknown_pattern','unknown_composite','unregistered']);
function validOpeningAnalysis(s){
 if(s===null)return true;
 if(!keys(s,['axes','noAttack','effects','routes']))return false;
 if(!Array.isArray(s.axes)||s.axes.length!==2||!s.axes.every(printValue))return false;
 if(!Array.isArray(s.noAttack)||s.noAttack.length>60||!s.noAttack.every(n=>printValue(n)&&n>0))return false;
 if(s.effects!==null){
  if(!Array.isArray(s.effects)||s.effects.length>80)return false;
  for(const e of s.effects){
   if(!Array.isArray(e)||e.length!==4||!printValue(e[0])||e[0]<=0||!int(e[1],2))return false;
   if(!Array.isArray(e[2])||e[2].length>4||!e[2].every(c=>CLASS_CODES.has(c)))return false;
   if(!Array.isArray(e[3])||e[3].length>8||!e[3].every(c=>typeof c==='string'&&c.length>=1&&c.length<=40))return false;
  }
 }
 if(!Array.isArray(s.routes)||s.routes.length>24)return false;
 for(const r of s.routes){
  if(!Array.isArray(r)||r.length!==5||!printValue(r[0])||r[0]<=0||!int(r[1],7)||
     !Array.isArray(r[2])||r[2].length>5||!r[2].every(t=>typeof t==='string'&&t.length>=1&&t.length<=8)||
     !int(r[3],9999)||!int(r[4],5))return false;
 }
 return true;
}
function validOpening(o){
 if(!keys(o,['decks','prizes','analysis',...(Object.hasOwn(o,'hands')?['hands']:[])]))return false;
 const deckPairs=d=>Array.isArray(d)&&d.length>=1&&d.length<=60&&d.every(p=>Array.isArray(p)&&p.length===2&&printValue(p[0])&&p[0]>0&&int(p[1],60)&&p[1]>=1)&&d.reduce((n,p)=>n+p[1],0)===60&&new Set(d.map(p=>p[0])).size===d.length;
 if(!Array.isArray(o.decks)||o.decks.length!==2||!o.decks.every(deckPairs))return false;
 if(!Array.isArray(o.prizes)||o.prizes.length!==2||!o.prizes.every(s=>Array.isArray(s)&&s.length===6&&s.every(n=>printValue(n)&&n>0)))return false;
 if(Object.hasOwn(o,'hands')&&(!Array.isArray(o.hands)||o.hands.length!==2||!o.hands.every(s=>Array.isArray(s)&&s.length<=30&&s.every(n=>printValue(n)&&n>0))))return false;
 if(!Array.isArray(o.analysis)||o.analysis.length!==2||!o.analysis.every(validOpeningAnalysis))return false;
 return true;
}
function validIds(ids,count){
 if(!keys(ids,['card','target','priv']))return false;
 if(!Array.isArray(ids.card)||!Array.isArray(ids.target)||!Array.isArray(ids.priv))return false;
 if(ids.card.length!==count||ids.target.length!==count||ids.priv.length!==count)return false;
 const target=t=>t===null||Array.isArray(t)&&t.length===3&&int(t[0],1)&&int(t[1],8)&&printValue(t[2]);
 return ids.card.every(printValue)&&ids.target.every(target)&&ids.priv.every(n=>int(n,2));
}
function validTrace(t){
 if(!Array.isArray(t)||!t.length||t.length>100)return false;
 const mon=m=>m===null||Array.isArray(m)&&m.length===4&&printValue(m[0])&&m[0]>0&&int(m[1],99)&&int(m[2],999)&&printValue(m[3]);
 const side=s=>Array.isArray(s)&&s.length>=2&&s.length<=10&&int(s[0],6)&&s.slice(1).every(mon);
 return t.every(s=>Array.isArray(s)&&s.length===4&&int(s[0],500)&&int(s[1],1)&&side(s[2])&&side(s[3]));
}
function validExactProfile(v){const limits=[10,4,15,3,5,2,3,3,1,1,2,1];return Array.isArray(v)&&v.length===limits.length&&v.every((n,i)=>int(n,limits[i]));}
function validExactPair(pair){
 if(!Array.isArray(pair)||pair.length!==3)return false;
 const [from,to,proof]=pair;
 if(!validExactProfile(from)||!validExactProfile(to))return false;
 if(from[0]<1||from[0]>8||from[0]===4||to[0]<1||to[0]>8||JSON.stringify(from)===JSON.stringify(to))return false;
 if(!Array.isArray(proof)||proof.length!==2)return false;
 return proof.every(s=>Array.isArray(s)&&s.length===2&&[1,2].includes(s[0])&&Array.isArray(s[1])&&s[1].length<=6&&
  s[1].every(m=>Array.isArray(m)&&m.length===3&&int(m[0],10)&&int(m[1],1)&&Number.isSafeInteger(m[2])&&m[2]!==0&&Math.abs(m[2])<=10000)&&
  (s[0]!==2||s[1].some(m=>m[2]>0)));
}
// Bundled exact-evidence block (design-567 port): same-board comparison
// pairs measured on the terminal from earlier matches, carried inside an
// ordinary schema-2 record. No dedicated route or table. The numeric
// caps are provisional (design §7.1): 32 pairs and 4096 serialized bytes
// per block, the values verified in PR #582.
function validExact(x){
 if(!keys(x,['v','groups'])||x.v!==1||!Array.isArray(x.groups)||!x.groups.length||x.groups.length>8)return false;
 let pairs=0;
 for(const g of x.groups){
  if(!keys(g,['src','eng','base','decks','pairs','bad'])||!hex.test(g.src)||!hex.test(g.eng)||!hex.test(g.base))return false;
  if(!Array.isArray(g.decks)||g.decks.length!==2||!g.decks.every(d=>hex.test(d)))return false;
  if(!Array.isArray(g.pairs)||!g.pairs.length||!g.pairs.every(validExactPair))return false;
  if(!Array.isArray(g.bad)||new Set(g.bad).size!==g.bad.length||!g.bad.every(i=>int(i,g.pairs.length-1)))return false;
  pairs+=g.pairs.length;if(pairs>32)return false;
 }
 return JSON.stringify(x).length<=4096;
}
function validate(o){
 if(o?.schema===3)return validateOnline(o);
 if(o?.schema===1)return validateV1(o);
 const human=Object.hasOwn(o||{},'humanPublic');
 const extra=['opening','ids','trace','exact'].filter(k=>Object.hasOwn(o||{},k));
 if(o?.schema!==2||!keys(o,['schema','consent','completed','matchId','regulation','engineVersion','aiVersion','ending','decisions',...(human?['humanPublic']:[]),...extra])||!Array.isArray(o.decisions)||o.decisions.length>300||human&&!validHumanPublic(o.humanPublic))return false;
 if(extra.includes('opening')&&!validOpening(o.opening))return false;
 if(extra.includes('ids')&&!validIds(o.ids,o.decisions.length))return false;
 if(extra.includes('trace')&&!validTrace(o.trace))return false;
 if(extra.includes('exact')&&!validExact(o.exact))return false;
 const base=[];
 for(const x of o.decisions){
  if(!keys(x,['phase','turn','ownPrizes','opponentPrizes','ownBench','opponentBench','legalTypes','chosenType','nextOwnPrizes','nextOpponentPrizes','resultWindow','reasonCode','attachment',...(Object.hasOwn(x||{},'priority')?['priority']:[]),...(Object.hasOwn(x||{},'comparison')?['comparison']:[])])||!reasons.has(x.reasonCode))return false;
  if(Object.hasOwn(x,'priority')&&!validPriority(x.priority,x.legalTypes))return false;
  if(Object.hasOwn(x,'comparison')&&!validComparison(x.comparison,x.legalTypes))return false;
  if(x.attachment!==null){
   if(x.chosenType!=='attach_energy'||!keys(x.attachment,['chosen','alternatives'])||!feature(x.attachment.chosen)||!Array.isArray(x.attachment.alternatives)||x.attachment.alternatives.length>8||!x.attachment.alternatives.every(feature))return false;
  }
  const {reasonCode,attachment,comparison,priority,...d}=x;base.push(d);
 }
 const {humanPublic,opening,ids,trace,exact,...legacy}=o;
 return validateV1({...legacy,schema:1,decisions:base},!!humanPublic?.actions.length);
}
async function identity(req){
 const device=req.headers.get('X-Pokeca-Learning-Device')||'';
 if(!/^[a-f0-9]{64}$/.test(device))return null;
 return (await hash('device:'+device)).slice(0,40);
}
async function boundedBody(req,limit=32768){
 const length=Number(req.headers.get('content-length'));if(length>limit)throw Error('SIZE');
 if(!req.body)throw Error('BODY');
 const reader=req.body.getReader();let bytes=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit){await reader.cancel();throw Error('SIZE');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const all=new Uint8Array(bytes);let at=0;for(const x of chunks){all.set(x,at);at+=x.byteLength;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
}
// Absence or partial migration is safe: no supplement writes are attempted.
async function supportsExact(env){
 try{const r=await env.LEARNING_DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE (type='table' AND name='learning_exact_supplements') OR (type='trigger' AND name IN ('learning_exact_before_insert','learning_exact_after_insert'))").bind().first();return r?.n===3;}catch{return false;}
}
async function saveExactSupplement(o,client,env){
 if(!keys(o,['kind','v','consent','chunk','group'])||o.kind!=='exact_supplement'||o.v!==1||o.consent!==true||!int(o.chunk,31)||!validExact({v:1,groups:[o.group]}))return response(400,{error:'INVALID_OR_UNCONSENTED_DATA'});
 if(!await supportsExact(env))return response(503,{error:'EXACT_UNAVAILABLE_KEEP_LOCAL'});
 const db=env.LEARNING_DB,g=o.group,payload=JSON.stringify(stable(o)),bytes=new TextEncoder().encode(payload).length;
 if(bytes>4352)return response(413,{error:'SIZE'});
 const digest=await hash(payload),day=new Date().toISOString().slice(0,10);
 const lookup=()=>db.prepare('SELECT digest FROM learning_exact_supplements WHERE client_id=? AND match_id=? AND chunk_index=?').bind(client,g.src,o.chunk).first();
 const receipt=status=>response(status==='stored'?201:200,{kind:o.kind,status,digest});
 try{
  const source=await db.prepare('SELECT regulation,engine_version,ai_version,payload FROM learning_matches WHERE client_id=? AND match_id=?').bind(client,g.src).first();
  if(!source||source.engine_version!==g.eng||source.ai_version!==g.base)return response(409,{error:'EXACT_SOURCE'});
  const p=JSON.parse(source.payload);
  if(!validate(p)||p.schema!==2||p.matchId!==g.src||p.engineVersion!==g.eng||p.aiVersion!==g.base||!p.opening?.decks)return response(409,{error:'EXACT_SOURCE'});
  const decks=await Promise.all(p.opening.decks.map(d=>hash(JSON.stringify(d))));
  if(JSON.stringify(decks.sort())!==JSON.stringify([...g.decks].sort()))return response(409,{error:'EXACT_SOURCE_DECKS'});
  const old=await lookup();
  if(old)return old.digest===digest?receipt('duplicate'):response(409,{error:'EXACT_CONFLICT'});
  const result=await db.prepare('INSERT INTO learning_exact_supplements(client_id,match_id,chunk_index,digest,regulation,engine_version,ai_version,payload,pair_count,bytes,created_day) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(client,g.src,o.chunk,digest,source.regulation,g.eng,g.base,payload,g.pairs.length,bytes,day).run();
  if(result.meta?.changes===1)return receipt('stored');
  const again=await lookup();return again?.digest===digest?receipt('duplicate'):response(409,{error:'EXACT_CONFLICT'});
 }catch(e){const s=String(e?.message||e);if(s.includes('LEARNING_CAP'))return response(507,{error:'CAPACITY_PAUSE_KEEP_LOCAL'});if(s.includes('LEARNING_DAILY_CAP'))return response(429,{error:'DAILY_PAUSE_KEEP_LOCAL'});if(s.includes('EXACT_'))return response(409,{error:'EXACT_CONFLICT'});return response(503,{error:'EXACT_UNAVAILABLE_KEEP_LOCAL'});}
}
async function handleLearningRequest(req,env){
 if(req.method!=='POST')return response(405,{error:'POST_ONLY'});
 if(!env.LEARNING_DB)return response(503,{error:'NOT_CONFIGURED'});
 const client=await identity(req,env);if(!client)return response(401,{error:'AUTH_REQUIRED'});
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return response(415,{error:'JSON_ONLY'});
 let o;try{o=await boundedBody(req);}catch(e){return response(e.message==='SIZE'?413:400,{error:'INVALID_PAYLOAD'});}
 if(o?.kind==='exact_supplement')return saveExactSupplement(o,client,env);
 if(!validate(o))return response(400,{error:'INVALID_OR_UNCONSENTED_DATA'});
 const payload=JSON.stringify(stable(o)),bytes=new TextEncoder().encode(payload).length;if(bytes>32768)return response(413,{error:'SIZE'});
 const digest=await hash(payload),day=new Date().toISOString().slice(0,10);
 try{
  const old=await env.LEARNING_DB.prepare('SELECT digest FROM learning_matches WHERE client_id=? AND match_id=?').bind(client,o.matchId).first();
  if(old)return old.digest===digest?response(200,{status:'duplicate'}):response(409,{error:'MATCH_CONFLICT'});
  const result=await env.LEARNING_DB.prepare('INSERT INTO learning_matches(client_id,match_id,digest,regulation,engine_version,ai_version,payload,bytes,created_day) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(client,o.matchId,digest,o.regulation,o.engineVersion,o.aiVersion,payload,bytes,day).run();
  if(result.meta?.changes===1)return response(201,{status:'stored'});
  // Races cannot overwrite either record or evade the quota trigger.
  const again=await env.LEARNING_DB.prepare('SELECT digest FROM learning_matches WHERE client_id=? AND match_id=?').bind(client,o.matchId).first();
  if(again)return again.digest===digest?response(200,{status:'duplicate'}):response(409,{error:'MATCH_CONFLICT'});
  const identical=await env.LEARNING_DB.prepare('SELECT 1 AS present FROM learning_matches WHERE digest=?').bind(digest).first();
  return identical?response(200,{status:'duplicate'}):response(409,{error:'MATCH_CONFLICT_OR_DUPLICATE_CONTENT'});
 }catch(e){const s=String(e?.message||e);if(s.includes('LEARNING_CAP'))return response(507,{error:'CAPACITY_PAUSE_KEEP_LOCAL'});if(s.includes('LEARNING_DAILY_CAP'))return response(429,{error:'DAILY_PAUSE_KEEP_LOCAL'});return response(503,{error:'SAVE_UNAVAILABLE_KEEP_LOCAL'});}
}

 return {handleLearningRequest,supportsExact};
 })();
 const profiles=(()=>{
const validSha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ROLES=new Set(['primary','secondary','other']);
const POS=new Set(['active','bench']);
const PHASE=new Set(['setup','exchange','closeout','unknown']);
const PURPOSE=new Set(['activate_ability','enable_retreat','develop_attack','complete_attack','develop_evolution','reserve_for_typed_cost','excess','other_effect']);
const purpose=receipt=>PURPOSE.has(receipt?.attachment?.reason)?receipt.attachment.reason:null;
const exactKeys=(o,ks)=>o&&typeof o==='object'&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const featureOK=f=>exactKeys(f,['role','position','energyCount'])&&ROLES.has(f.role)&&POS.has(f.position)&&Number.isInteger(f.energyCount)&&f.energyCount>=0&&f.energyCount<=3;
const prep=new Set(['attach_energy','evolve','bench_basic','use_ability','play_item','play_supporter','play_stadium','attach_tool']);
const validPairedProfile=v=>Array.isArray(v)&&v.length===5&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=[8,4,15,3,1][i])&&v[0]>0;
const validPairedRule=r=>exactKeys(r,['from','to','weight'])&&validPairedProfile(r.from)&&validPairedProfile(r.to)&&r.from[0]!==4&&
 JSON.stringify(r.from)!==JSON.stringify(r.to)&&r.from[4]===r.to[4]&&Number.isInteger(r.weight)&&r.weight>=2&&r.weight<=48;
const targetOperation=new Set([4,5,6,7]);
const validTargetProfile=v=>Array.isArray(v)&&v.length===10&&v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=[7,3,255,3,8,3,4,2,1,3][i])&&((v[0]===2&&v[1]===3&&v[2]<=3&&v[3]<=2&&v[9]>=1&&v[9]<=2)||(targetOperation.has(v[0])&&v[1]>=1&&v[1]<=2));
const validTargetRule=r=>exactKeys(r,['from','to','weight'])&&validTargetProfile(r.from)&&validTargetProfile(r.to)&&
 r.from[0]===r.to[0]&&r.from[1]===r.to[1]&&r.from[7]===r.to[7]&&(r.from[0]===2||r.from[8]===r.to[8])&&JSON.stringify(r.from)!==JSON.stringify(r.to)&&Number.isInteger(r.weight)&&r.weight>=2&&r.weight<=48;
function validProModel(m,c){
 return exactKeys(m,m?.schema===7?['schema','regulation','engineVersion','basePolicy','rules','approved','fallback']:['schema','regulation','engineVersion','basePolicy','rules','approved'])&&[4,5,6,7].includes(m.schema)&&m.approved===false&&
  (m.schema!==7||m.fallback===null||([4,5,6].includes(m.fallback?.schema)&&validProModel(m.fallback,c)))&&
  validSha(m.engineVersion)&&validSha(m.basePolicy)&&m.regulation===c.regulation&&m.engineVersion===c.engineVersion&&m.basePolicy===c.basePolicy&&
  Array.isArray(m.rules)&&m.rules.length>0&&m.rules.length<=16&&m.rules.every(r=>m.schema===7?validTargetRule(r):m.schema===6?validPairedRule(r):m.schema===5?
   exactKeys(r,['axis','from','to','context','when','weight'])&&
   [r.axis,r.from,r.to,r.context,r.when,r.weight].every(Number.isInteger)&&r.axis>=0&&r.axis<=7&&
   r.from!==r.to&&[r.from,r.to].every(n=>n>=0&&n<=[10,4,15,3,5,2,3,3][r.axis])&&
   r.context>=8&&r.context<=11&&r.when>=0&&r.when<=(r.context===10?2:1)&&r.weight>=2&&r.weight<=48:
   exactKeys(r,['race','space','from','to'])&&['ahead','behind','even'].includes(r.race)&&['open','crowded'].includes(r.space)&&
   prep.has(r.from)&&prep.has(r.to)&&r.from!==r.to);
}
function validModel(model,compatibility){
 if([4,5,6,7].includes(model?.schema))return validProModel(model,compatibility);
 return exactKeys(model,['schema','regulation','engineVersion','basePolicy','rules','approved'])&&model.schema===1&&model.approved===false&&
  model.regulation===compatibility.regulation&&model.engineVersion===compatibility.engineVersion&&model.basePolicy===compatibility.basePolicy&&
  validSha(model.engineVersion)&&validSha(model.basePolicy)&&Array.isArray(model.rules)&&model.rules.length<=32&&
  model.rules.every(r=>exactKeys(r,['phase','purpose','from','to'])&&PHASE.has(r.phase)&&PURPOSE.has(r.purpose)&&featureOK(r.from)&&featureOK(r.to)&&JSON.stringify(r.from)!==JSON.stringify(r.to));
}
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
async function verifyApprovedProfile(manifest,compatibility){
 if(!exactKeys(manifest,['approved','regulation','engineVersion','policyVersion','evidenceSha','modelJSON'])||
    manifest.approved!==true||manifest.regulation!==compatibility.regulation||manifest.engineVersion!==compatibility.engineVersion||
    !validSha(manifest.policyVersion)||!validSha(manifest.evidenceSha)||typeof manifest.modelJSON!=='string'||new TextEncoder().encode(manifest.modelJSON).length>32768||
    await sha(manifest.modelJSON)!==manifest.policyVersion)return null;
 let model;try{model=JSON.parse(manifest.modelJSON);}catch{return null;}
 return validModel(model,compatibility)?Object.freeze({model,policyVersion:manifest.policyVersion,evidenceSha:manifest.evidenceSha}):null;
}

const hex=/^[a-f0-9]{64}$/;
const reply=(status,data)=>new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function readApprovedProfile(req,env,authenticate){
 if(req.method!=='GET')return reply(405,{error:'READ_ONLY'});
 if(!env?.LEARNING_DB||typeof authenticate!=='function')return reply(503,{error:'NOT_CONFIGURED'});
 if(!await authenticate(req,env))return reply(401,{error:'AUTH_REQUIRED'});
 const url=new URL(req.url),regulation=url.searchParams.get('regulation'),engineVersion=url.searchParams.get('engineVersion'),basePolicy=url.searchParams.get('basePolicy');
 if(!/^([A-Z]\/){1,5}[A-Z]$/.test(regulation||'')||!hex.test(engineVersion||'')||!hex.test(basePolicy||''))return reply(400,{error:'INVALID_VERSION'});
 let row;
 try{row=await env.LEARNING_DB.prepare('SELECT a.policy_version,a.evidence_sha,p.model_json FROM approved_learning_policy a JOIN learning_policy_profiles p ON a.policy_version=p.policy_version AND a.regulation=p.regulation AND a.engine_version=p.engine_version WHERE a.regulation=? AND a.engine_version=? AND p.base_policy=? AND a.approved=1').bind(regulation,engineVersion,basePolicy).first();}catch{return reply(503,{error:'PROFILE_UNAVAILABLE'});}
 if(!row)return reply(204);
 const manifest={approved:true,regulation,engineVersion,policyVersion:row.policy_version,evidenceSha:row.evidence_sha,modelJSON:row.model_json};
 if(!await verifyApprovedProfile(manifest,{regulation,engineVersion,basePolicy}))return reply(204);
 return reply(200,manifest);
}

 return {readApprovedProfile};
 })();
 return {
  records:records.handleLearningRequest,
  supportsExact:records.supportsExact,
  policy:profiles.readApprovedProfile
 };
})();
const learningResponse=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
// Read-only inspection for the already authorized shared group. Return counts
// only: no client/match IDs, hashes, deck/hand/prize contents, or raw rows.
// The local #579 tactical archive is deliberately not uploaded and therefore
// cannot be certified by this endpoint. A reported rule-use marker is not a
// proof of improvement; registry approval is not proof of device application.
async function learningAudit(request,env,url){
 if(request.method!=='GET')return learningResponse(405,{error:'READ_ONLY'});
 if(url.search)return learningResponse(400,{error:'NO_QUERY_PARAMETERS'});
 try{
  const day=new Date().toISOString().slice(0,10);
  const usage=await env.LEARNING_DB.prepare('SELECT bytes,max_bytes FROM learning_usage WHERE id=1').bind().first();
  const writes=await env.LEARNING_DB.prepare('SELECT COALESCE(SUM(writes),0) AS total,COALESCE(SUM(CASE WHEN day=? THEN writes ELSE 0 END),0) AS today FROM learning_daily').bind(day).first();
  // Only the latest stored record is inspected; SQLite returns aggregate
  // counts and never materializes the full payload in the Worker response.
  const latest=await env.LEARNING_DB.prepare(`SELECT created_day AS day,rowid AS sequence,
    json_extract(payload,'$.schema') AS schema,
    COALESCE(json_array_length(payload,'$.decisions'),0) AS decisions,
    COALESCE(json_array_length(payload,'$.humanPublic.actions'),0) AS humanActions,
    (SELECT COUNT(*) FROM json_each(last.payload,'$.decisions') WHERE json_type(value,'$.comparison')='object') AS compared,
    (SELECT COUNT(*) FROM json_each(last.payload,'$.decisions') WHERE json_extract(value,'$.reasonCode') IN ('validated_experience','verified_experience') OR json_extract(value,'$.priority[0]')='approved_order') AS learningMarked
   FROM (SELECT rowid,created_day,payload FROM learning_matches ORDER BY rowid DESC LIMIT 1) last`).bind().first();
  const registry=await env.LEARNING_DB.prepare('SELECT COUNT(*) AS approved FROM approved_learning_policy a JOIN learning_policy_profiles p ON a.policy_version=p.policy_version AND a.regulation=p.regulation AND a.engine_version=p.engine_version WHERE a.approved=1').bind().first();
  if(!usage||!writes||!registry)return learningResponse(503,{error:'AUDIT_UNAVAILABLE'});
  const count=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;
  const out={auditVersion:1,dayUTC:day,storedCounter:count(writes.total),todayCounter:count(writes.today,1000),usedBytes:count(usage.bytes),maxBytes:count(usage.max_bytes),registryApproved:count(registry.approved),latest:null,localTacticalAnalysis:'not_shared'};
  if(await sharedLearningAPI.supportsExact(env)){
   const matches=await env.LEARNING_DB.prepare('SELECT COUNT(*) AS total,COALESCE(SUM(created_day=?),0) AS today FROM learning_matches').bind(day).first();
   const exact=await env.LEARNING_DB.prepare('SELECT COUNT(*) AS total,COALESCE(SUM(created_day=?),0) AS today FROM learning_exact_supplements').bind(day).first();
   out.writeCounter=out.storedCounter;out.todayWriteCounter=out.todayCounter;out.storedCounter=count(matches.total);out.todayCounter=count(matches.today,1000);
   out.exactSupplementCounter=count(exact.total);out.todayExactSupplementCounter=count(exact.today,1000);out.localTacticalAnalysis='supplement_supported';
  }
  if(latest){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(latest.day)||![1,2,3].includes(latest.schema))return learningResponse(503,{error:'AUDIT_UNAVAILABLE'});
    out.latest={dayUTC:latest.day,sequence:count(latest.sequence),schema:latest.schema,decisions:count(latest.decisions,300),humanActions:count(latest.humanActions,300),compared:count(latest.compared,300),learningMarked:count(latest.learningMarked,300)};
  }
  return learningResponse(200,out);
 }catch{return learningResponse(503,{error:'AUDIT_UNAVAILABLE'});}
}
// A currently signed-in group member can authorize a second browser to read
// aggregate learning counters without knowing or disclosing the game password.
// Domain-separated HMACs, short grant expiration, and an audit-path-only cookie
// never grant access to the game, raw observations, policy, or write routes.
const AUDIT_PATH='/api/learning/audit';
const AUDIT_GRANT_PATH='/__learning/audit-authorize';
const AUDIT_LOGIN_PATH='/__learning/audit-login';
const AUDIT_COOKIE='pokeca_audit_read';
const AUDIT_GRANT_SECONDS=600;
const AUDIT_SESSION_SECONDS=7*24*60*60;
async function auditSign(password,message){
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(password),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('pokeca-read-only-audit-v1:'+message))),x=>x.toString(16).padStart(2,'0')).join('');
}
async function issueAuditToken(password,kind,seconds){
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const value=kind+'.'+(Math.floor(Date.now()/1000)+seconds)+'.'+nonce;
 return value+'.'+await auditSign(password,value);
}
async function verifyAuditToken(password,token,kind,seconds){
 const m=typeof token==='string'&&/^(grant|session)\.(\d{1,12})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token);
 if(!m||m[1]!==kind)return false;
 const now=Math.floor(Date.now()/1000),exp=Number(m[2]);if(exp<=now||exp>now+seconds)return false;
 return timingSafeEqual(m[4],await auditSign(password,[m[1],m[2],m[3]].join('.')));
}
function auditHtml(body,status=200){return new Response('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>共有学習 読み取り許可</title><main style="font:16px sans-serif;max-width:32rem;margin:2rem auto;padding:1rem">'+body+'</main></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});}
async function auditAccessForm(request,env,url,authenticated){
 if(!env.GATE_PASSWORD||env.LEARNING_ENABLED!=='1'||!env.LEARNING_DB)return learningResponse(503,{error:'LEARNING_DISABLED'});
 const origin=request.headers.get('Origin');if((origin&&origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site'||(request.method==='POST'&&origin!==url.origin))return learningResponse(403,{error:'SAME_ORIGIN_REQUIRED'});
 if(url.search)return learningResponse(400,{error:'NO_QUERY_PARAMETERS'});
 if(!['GET','POST'].includes(request.method))return learningResponse(405,{error:'READ_ONLY'});
 if(url.pathname===AUDIT_GRANT_PATH){
  if(!authenticated)return learningResponse(401,{error:'AUTH_REQUIRED'});
  if(request.method==='GET')return auditHtml('<h1>DOT用の読み取り許可</h1><p>共有学習の保存件数・比較件数・学習利用印のみを確認できます。対戦や設定の変更はできません。コードは10分、読み取り許可は7日間です。</p><form method="post"><button type="submit">読み取りコードを発行</button></form>');
  const token=await issueAuditToken(env.GATE_PASSWORD,'grant',AUDIT_GRANT_SECONDS);
  return auditHtml('<h1>読み取りコード</h1><p>10分以内にDOTの安全な入力画面へ貼り付けてください。アプリの合言葉とは違います。</p><textarea readonly rows="4" style="width:100%">'+escapeAttribute(token)+'</textarea><p>ゲーム・非公開情報・書き込みには使えません。</p>');
 }
 if(request.method==='GET')return auditHtml('<h1>共有学習 読み取り認証</h1><p>発行済みの読み取りコードを入力してください。</p><form method="post"><label for="audit-code">読み取りコード</label><input id="audit-code" name="code" type="password" autocomplete="off" required maxlength="160"><button type="submit">読み取りのみ許可</button></form>');
 let code;try{
  if(Number(request.headers.get('Content-Length'))>512||!request.body||!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type')||''))throw Error('body');
  const reader=request.body.getReader(),parts=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>512){await reader.cancel();throw Error('size');}parts.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let i=0;for(const part of parts){bytes.set(part,i);i+=part.length;}
  code=new URLSearchParams(new TextDecoder().decode(bytes)).get('code');
 }catch{return learningResponse(400,{error:'INVALID_GRANT'});}
 if(!await verifyAuditToken(env.GATE_PASSWORD,code,'grant',AUDIT_GRANT_SECONDS)){await new Promise(r=>setTimeout(r,FAILED_ATTEMPT_DELAY_MS));return learningResponse(401,{error:'INVALID_OR_EXPIRED_GRANT'});}
 const session=await issueAuditToken(env.GATE_PASSWORD,'session',AUDIT_SESSION_SECONDS);
 return new Response(null,{status:302,headers:{Location:new URL(AUDIT_PATH,url.origin).href,'Set-Cookie':`${AUDIT_COOKIE}=${session}; Path=${AUDIT_PATH}; Max-Age=${AUDIT_SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
async function handleLearningRoute(request,env,url,authenticated){
 if(!env.GATE_PASSWORD||env.LEARNING_ENABLED!=='1'||!env.LEARNING_DB)return learningResponse(503,{error:'LEARNING_DISABLED'});
 if(!authenticated)return learningResponse(401,{error:'AUTH_REQUIRED'});
 const origin=request.headers.get('Origin');
 if((origin&&origin!==url.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site'||(request.method==='POST'&&origin!==url.origin))
  return learningResponse(403,{error:'SAME_ORIGIN_REQUIRED'});
 if(url.pathname==='/api/learning/status')return request.method==='GET'?learningResponse(200,{enabled:true,schema:2,...(await sharedLearningAPI.supportsExact(env)?{exactSupplement:1}:{})}):learningResponse(405,{error:'READ_ONLY'});
 if(url.pathname==='/api/learning/audit')return learningAudit(request,env,url);
 if(url.pathname==='/api/learning/records')return sharedLearningAPI.records(request,env);
 if(url.pathname==='/api/learning/policy')return sharedLearningAPI.policy(request,env,async()=>authenticated);
 return learningResponse(404,{error:'NOT_FOUND'});
}

export default {
  async fetch(request, env) {
    const password = env.GATE_PASSWORD;
    const url = new URL(request.url);
    if(url.pathname===AUDIT_GRANT_PATH||url.pathname===AUDIT_LOGIN_PATH){
      const auth=!!password&&timingSafeEqual(parseCookies(request.headers.get('Cookie'))[COOKIE_NAME]||'',await gateToken(password));
      return auditAccessForm(request,env,url,auth);
    }
    if(!password&&url.pathname.startsWith('/api/learning/'))return handleLearningRoute(request,env,url,false);

    // Gate not configured yet: deliver as before (no lock). The migration
    // guide requires setting the secret right after the first gated deploy.
    if (!password) return serveAsset(request, env);

    const expectedToken = await gateToken(password);
    const cookies = parseCookies(request.headers.get('Cookie'));
    const authenticated = timingSafeEqual(cookies[COOKIE_NAME] || '', expectedToken);

    if(url.pathname===AUDIT_PATH){
      const readOnly=authenticated||await verifyAuditToken(password,cookies[AUDIT_COOKIE]||'','session',AUDIT_SESSION_SECONDS);
      return handleLearningRoute(request,env,url,readOnly);
    }
    if(url.pathname.startsWith('/api/learning/'))return handleLearningRoute(request,env,url,authenticated);

    if (url.pathname === LOGIN_PATH) {
      if (request.method === 'POST') {
        const form = await request.formData();
        const submitted = form.get('password');
        const next = sanitizeNext(form.get('next') || url.searchParams.get('next'));
        if (typeof submitted === 'string' && timingSafeEqual(await gateToken(submitted), expectedToken)) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: new URL(next, url.origin).href,
              'Set-Cookie':
                `${COOKIE_NAME}=${expectedToken}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; ` +
                'HttpOnly; Secure; SameSite=Lax',
              'Cache-Control': 'no-store',
            },
          });
        }
        await new Promise((resolve) => setTimeout(resolve, FAILED_ATTEMPT_DELAY_MS));
        return loginPage({ next, error: '合言葉が違います。' });
      }
      if (authenticated) {
        return Response.redirect(new URL(sanitizeNext(url.searchParams.get('next')), url.origin).href, 302);
      }
      return loginPage({ next: sanitizeNext(url.searchParams.get('next')), error: null });
    }

    if (authenticated) return serveAsset(request, env);

    // Not authenticated: page navigations go to the login form; everything
    // else (app files, data, service-worker release checks) is refused so
    // no app content leaks. A 401 here also makes the PWA release check
    // fail closed instead of caching the login page as an app file.
    if (isNavigationRequest(request)) {
      const next = url.pathname + url.search;
      const loginUrl = new URL(LOGIN_PATH, url.origin);
      loginUrl.searchParams.set('next', next);
      return Response.redirect(loginUrl.href, 302);
    }
    return new Response('このサイトは合言葉が必要です。', {
      status: 401,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  },
};
