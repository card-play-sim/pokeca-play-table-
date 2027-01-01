'use strict';
// Regression: the Cloudflare Pages delivery must run the same password
// gate as the Workers delivery. scripts/build-pages-dist.cjs installs
// worker/gate.js as dist/_worker.js (Pages advanced mode), and this test
// drives that built file against a Pages-like ASSETS binding that —
// unlike the Workers binding — returns real 404s for unknown paths (no
// single-page-application fallback), proving that:
//  - app files are refused without the gate cookie and navigations are
//    sent to the login form, exactly like the Workers delivery;
//  - after login, the PWA release check (all 64 manifest files, hashed)
//    passes through the gate unchanged;
//  - unknown navigation paths fall back to the app shell (index.html)
//    for signed-in users, while missing files still return a real 404.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = 'https://pokeca-play-table.pages.dev';

// Assemble the real Pages delivery set exactly like the Pages build does.
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-pages-dist.cjs')], {
  stdio: 'inherit',
});

// The built worker must be byte-identical to the shared gate source.
{
  const built = fs.readFileSync(path.join(DIST, '_worker.js'), 'utf8');
  const source = fs.readFileSync(path.join(ROOT, 'worker', 'gate.js'), 'utf8');
  assert.equal(built, source, 'dist/_worker.js must match worker/gate.js');
}

function loadGate() {
  const source = fs.readFileSync(path.join(DIST, '_worker.js'), 'utf8');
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
    filename: 'dist/_worker.js',
  });
  return sandbox.module.exports;
}

// Pages-like assets binding: serves dist/ files (a directory path serves
// its index.html, as Pages does), real 404 otherwise.
const assets = {
  async fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname);
    let file = path.join(DIST, pathname);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, 'index.html');
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return new Response('not found', { status: 404 });
    }
    return new Response(fs.readFileSync(file), { status: 200 });
  },
};

const gate = loadGate();
const PASSWORD = 'test-pages-gate-password';
const env = { ASSETS: assets, GATE_PASSWORD: PASSWORD };

function request(pathname, { method = 'GET', cookie, body, navigation = false } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (navigation) headers['Sec-Fetch-Mode'] = 'navigate';
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return new Request(ORIGIN + pathname, { method, headers, body, redirect: 'manual' });
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

(async () => {
  // --- Locked out -------------------------------------------------------
  {
    const nav = await gate.fetch(request('/', { navigation: true }), env);
    assert.equal(nav.status, 302, 'navigation without cookie redirects to login');
    assert.match(nav.headers.get('Location'), /\/__gate\/login\?next=%2F$/);

    const file = await gate.fetch(request('/sw.js'), env);
    assert.equal(file.status, 401, 'app file without cookie is refused');
  }

  // --- Login ------------------------------------------------------------
  let cookie;
  {
    const wrong = await gate.fetch(
      request('/__gate/login', {
        method: 'POST',
        body: new URLSearchParams({ password: 'nope' }).toString(),
      }),
      env,
    );
    assert.equal(wrong.status, 401, 'wrong password is rejected');

    const ok = await gate.fetch(
      request('/__gate/login', {
        method: 'POST',
        body: new URLSearchParams({ password: PASSWORD, next: '/' }).toString(),
      }),
      env,
    );
    assert.equal(ok.status, 302, 'correct password redirects into the app');
    cookie = ok.headers.get('Set-Cookie').split(';')[0];
  }

  // --- Authenticated: app, SPA fallback, real 404 ------------------------
  {
    const home = await gate.fetch(request('/', { cookie, navigation: true }), env);
    assert.equal(home.status, 200);
    assert.equal(
      sha256(Buffer.from(await home.arrayBuffer())),
      sha256(fs.readFileSync(path.join(DIST, 'index.html'))),
    );

    const deep = await gate.fetch(request('/no/such/route', { cookie, navigation: true }), env);
    assert.equal(deep.status, 200, 'unknown navigation falls back to the app shell');
    assert.equal(
      sha256(Buffer.from(await deep.arrayBuffer())),
      sha256(fs.readFileSync(path.join(DIST, 'index.html'))),
    );

    const missing = await gate.fetch(request('/data/no-such-file.json', { cookie }), env);
    assert.equal(missing.status, 404, 'missing files keep their real 404');
  }

  // --- PWA release check: all 64 manifest files through the gate ---------
  {
    const swSource = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
    const manifest = JSON.parse(swSource.match(/const FILES=(\{[\s\S]*?\});/)[1]);
    const entries = Object.entries(manifest);
    assert.equal(entries.length, 64, 'release manifest size');
    for (const name of ['release-identity.js', 'learning-online.mjs', 'learning-online-worker.mjs', 'pro-continuation.mjs', 'pro-continuation-worker.mjs','human-exact-review.mjs','action-order-review.mjs','archive-tactical-evidence.mjs','opponent-target-evidence.mjs','tactical-comparison-metrics.mjs','tactical-review-worker.mjs']) {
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

  console.log('pages-gate.test.cjs: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
