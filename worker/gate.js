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
<title>合言葉が必要です | ポケカ・プレイテーブル</title>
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

export default {
  async fetch(request, env) {
    const password = env.GATE_PASSWORD;

    // Gate not configured yet: deliver as before (no lock). The migration
    // guide requires setting the secret right after the first gated deploy.
    if (!password) return serveAsset(request, env);

    const url = new URL(request.url);
    const expectedToken = await gateToken(password);
    const cookies = parseCookies(request.headers.get('Cookie'));
    const authenticated = timingSafeEqual(cookies[COOKIE_NAME] || '', expectedToken);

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
