'use strict';
// Regression: the Cloudflare Workers password gate (worker/gate.js) must
//  - refuse every app file (HTML/JS/JSON) to requests without the gate
//    cookie, so the app content cannot be fetched without the password;
//  - send page navigations to the Japanese login form instead;
//  - accept the password once and let the cookie through for 30 days;
//  - let the PWA release check (sw.js install: fetch + SHA-256 of all 64
//    manifest files) pass unchanged when the cookie is present, because
//    those fetches carry the same-origin cookie;
//  - invalidate every cookie when the password (GATE_PASSWORD) changes;
//  - stay fully open while GATE_PASSWORD is not set yet (pre-configuration
//    window documented in docs/cloudflare-workers-migration.md).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = 'https://pokeca-play-table.example.workers.dev';

// Assemble the real delivery set exactly like the deploy workflow does.
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-workers-dist.cjs')], {
  stdio: 'inherit',
});

function loadGate() {
  const source = fs.readFileSync(path.join(ROOT, 'worker', 'gate.js'), 'utf8');
  const sandbox = {
    module: { exports: {} },
    crypto,
    TextEncoder,
    URL,
    Request,
    Response,
    Headers,
    setTimeout,
    console,
  };
  vm.runInNewContext(source.replace('export default', 'module.exports ='), sandbox, {
    filename: 'worker/gate.js',
  });
  return sandbox.module.exports;
}

// Minimal stand-in for the Workers static-assets binding: serves dist/
// files, with the single-page-application fallback to index.html.
const assets = {
  async fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname);
    let file = path.join(DIST, pathname);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(DIST, 'index.html');
    }
    return new Response(fs.readFileSync(file), { status: 200 });
  },
};

const gate = loadGate();
const PASSWORD = 'test-gate-password';
const env = { ASSETS: assets, GATE_PASSWORD: PASSWORD };

function request(pathname, { method = 'GET', cookie, body, navigation = false } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (navigation) headers['Sec-Fetch-Mode'] = 'navigate';
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return new Request(ORIGIN + pathname, { method, headers, body, redirect: 'manual' });
}

async function login(password, next) {
  const form = new URLSearchParams({ password });
  if (next !== undefined) form.set('next', next);
  return gate.fetch(request('/__gate/login', { method: 'POST', body: form.toString() }), env);
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

(async () => {
  // --- Gate disabled while the secret is unset -------------------------
  {
    const open = await gate.fetch(request('/', { navigation: true }), { ASSETS: assets });
    assert.equal(open.status, 200, 'unset GATE_PASSWORD must pass through');
    assert.match(await open.text(), /<html/i);
  }

  // --- Locked out -------------------------------------------------------
  {
    const nav = await gate.fetch(request('/', { navigation: true }), env);
    assert.equal(nav.status, 302, 'navigation without cookie redirects to login');
    assert.match(nav.headers.get('Location'), /\/__gate\/login\?next=%2F$/);

    const file = await gate.fetch(request('/ui/mobile.js'), env);
    assert.equal(file.status, 401, 'app file without cookie is refused');
    assert.doesNotMatch(await file.text(), /PokecaMobile|use strict/);

    const data = await gate.fetch(request('/data/effect-extensions/compiled.json'), env);
    assert.equal(data.status, 401, 'data file without cookie is refused');
  }

  // --- Login form -------------------------------------------------------
  let cookie;
  {
    const page = await gate.fetch(request('/__gate/login?next=%2F'), env);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /合言葉が必要です/);
    assert.match(html, /name="password"/);

    const wrong = await login('not-the-password', '/');
    assert.equal(wrong.status, 401, 'wrong password is rejected');
    assert.match(await wrong.text(), /合言葉が違います/);
    assert.equal(wrong.headers.get('Set-Cookie'), null);

    const ok = await login(PASSWORD, '/');
    assert.equal(ok.status, 302, 'correct password redirects into the app');
    assert.equal(new URL(ok.headers.get('Location')).pathname, '/');
    const setCookie = ok.headers.get('Set-Cookie');
    assert.match(setCookie, /^pokeca_gate=[0-9a-f]{64};/);
    assert.match(setCookie, /Max-Age=2592000/);
    assert.match(setCookie, /HttpOnly/);
    assert.doesNotMatch(setCookie, new RegExp(PASSWORD), 'cookie must not contain the password');
    cookie = setCookie.split(';')[0];
  }

  // --- Open redirect attempts stay on the site --------------------------
  {
    for (const evil of ['https://evil.example/', '//evil.example/path']) {
      const res = await login(PASSWORD, evil);
      assert.equal(new URL(res.headers.get('Location')).origin, ORIGIN);
      assert.equal(new URL(res.headers.get('Location')).pathname, '/');
    }
    const deep = await login(PASSWORD, '/deck-builder.html');
    assert.equal(new URL(deep.headers.get('Location')).pathname, '/deck-builder.html');
  }

  // --- Authenticated requests reach the app ------------------------------
  {
    const home = await gate.fetch(request('/', { cookie, navigation: true }), env);
    assert.equal(home.status, 200);
    assert.equal(sha256(Buffer.from(await home.arrayBuffer())), sha256(fs.readFileSync(path.join(DIST, 'index.html'))));
  }

  // --- PWA release check: all 64 manifest files through the gate ---------
  {
    const swSource = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
    const manifest = JSON.parse(swSource.match(/const FILES=(\{[\s\S]*?\});/)[1]);
    const entries = Object.entries(manifest);
    assert.equal(entries.length, 64, 'release manifest size');
    for (const name of ['release-identity.js','learning-online.mjs', 'learning-online-worker.mjs', 'pro-continuation.mjs', 'pro-continuation-worker.mjs','human-exact-review.mjs','action-order-review.mjs','archive-tactical-evidence.mjs','opponent-target-evidence.mjs','tactical-comparison-metrics.mjs','tactical-review-worker.mjs']) {
      assert(entries.some(([url]) => url.split('?')[0] === './ui/'+name), 'online learning asset required: '+name);
    }
    for (const [fileUrl, expectedHash] of entries) {
      const target = new URL(fileUrl, ORIGIN + '/').href;
      const authed = await gate.fetch(new Request(target, { headers: { Cookie: cookie } }), env);
      assert.equal(authed.status, 200, `release file with cookie: ${fileUrl}`);
      assert.equal(sha256(Buffer.from(await authed.arrayBuffer())), expectedHash, `release hash: ${fileUrl}`);

      const locked = await gate.fetch(new Request(target), env);
      assert.equal(locked.status, 401, `release file without cookie: ${fileUrl}`);
    }
  }

  // --- Changing the password locks everyone out ---------------------------
  {
    const changed = { ASSETS: assets, GATE_PASSWORD: 'a-different-password' };
    const res = await gate.fetch(request('/', { cookie, navigation: true }), changed);
    assert.equal(res.status, 302, 'old cookie must stop working after a password change');
    assert.match(res.headers.get('Location'), /\/__gate\/login/);
  }

  // --- Deploy routing guard ------------------------------------------------
  // The gate only runs first if wrangler.toml asks for it AND the deploy
  // workflow uses wrangler v4. wrangler v3 (wrangler-action@v3) ignores
  // `run_worker_first` and deploys assets-first routing, so every existing
  // app file bypasses the gate while the login page still works — the
  // exact silent failure seen in production on 2026-12-23.
  {
    const toml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
    assert.match(toml, /run_worker_first\s*=\s*true/, 'wrangler.toml must keep run_worker_first = true');
    const workflow = fs.readFileSync(
      path.join(ROOT, '.github', 'workflows', 'deploy-cloudflare-workers.yml'),
      'utf8',
    );
    assert.match(workflow, /cloudflare\/wrangler-action@v4/, 'deploy workflow must use wrangler-action@v4');
    assert.doesNotMatch(workflow, /cloudflare\/wrangler-action@v3/, 'wrangler-action@v3 silently drops run_worker_first');
  }

  console.log('workers-gate.test.cjs: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
