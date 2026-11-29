// The permapath.link Worker, with fetch stubbed (offline).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { EDITOR_URL } from '../worker/src/index.js';

function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url));
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

const req = (path, method = 'GET') => new Request(`https://permapath.link${path}`, { method });

const NEW = 'https://tools.christopheraylward.com/permapath/';

test('the editor address is one constant', () => {
  assert.equal(EDITOR_URL, NEW);
});

test('pages redirect permanently to the new editor, query kept, without fetching', async () => {
  const stub = stubFetch(() => { throw new Error('should not fetch'); });
  const cases = [
    ['/', NEW],
    ['/?new&dest=https%3A%2F%2Fexample.com&name=Menu', `${NEW}?new&dest=https%3A%2F%2Fexample.com&name=Menu`],
    [`/?edit=${'A'.repeat(43)}&dest=https%3A%2F%2Fa.b`, `${NEW}?edit=${'A'.repeat(43)}&dest=https%3A%2F%2Fa.b`],
    ['/?setup=123', `${NEW}?setup=123`],
    ['/index.html', NEW],
    ['/index.html?setup=5', `${NEW}?setup=5`],
    [`/history.html?l=${'B'.repeat(43)}`, `${NEW}history?l=${'B'.repeat(43)}`],
    ['/help.html', `${NEW}help`],
    ['/suggest.html', NEW],
    ['/suggest.html?source=ai&text=hello', NEW],
    ['/suggest', NEW],
    ['/robots.txt', 'https://tools.christopheraylward.com/robots.txt'],
    ['/sitemap.xml', 'https://tools.christopheraylward.com/sitemap.xml'],
    ['/llms.txt', `${NEW}llms.txt`],
    ['/og.png', `${NEW}og.png`],
    ['/apple-touch-icon.png', `${NEW}apple-touch-icon.png`],
    ['/print-test-letter.pdf', `${NEW}print-test-letter.pdf`],
    ['/vendor/qrcode.mjs?v=2', `${NEW}vendor/qrcode.mjs?v=2`],
    ['/anything/else', `${NEW}anything/else`],
  ];
  try {
    for (const [from, to] of cases) {
      const res = await worker.fetch(req(from));
      assert.equal(res.status, 301, from);
      assert.equal(res.headers.get('location'), to, from);
      assert.match(res.headers.get('cache-control'), /max-age=86400/, from);
      assert.match(await res.text(), /^Moved to /, from);
    }
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

test('HEAD redirects with no body', async () => {
  const res = await worker.fetch(req('/history.html?l=x', 'HEAD'));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), `${NEW}history?l=x`);
  assert.equal(await res.text(), '');
});

test('cli.mjs is gone, never redirected', async () => {
  for (const method of ['GET', 'HEAD']) {
    const res = await worker.fetch(req('/cli.mjs', method));
    assert.equal(res.status, 410);
    assert.equal(res.headers.get('location'), null);
    assert.match(res.headers.get('content-type'), /^text\/plain/);
    const body = await res.text();
    if (method === 'GET') {
      assert.match(body, /no longer maintained/);
      assert.ok(body.includes(NEW));
      assert.equal(body.trim().split('\n').length, 1, 'one line');
    } else {
      assert.equal(body, '');
    }
  }
  assert.equal((await worker.fetch(req('/cli.mjs?x=1'))).status, 410);
});

test('other methods are 405 and dot-dot paths 404', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await worker.fetch(req('/', method))).status, 405);
  assert.equal((await worker.fetch(req('/history.html', 'POST'))).status, 405);
  // A real Request resolves the dots, so pass the address as sent.
  const raw = { url: 'https://permapath.link/vendor/../../secret', method: 'GET', headers: new Headers() };
  assert.equal((await worker.fetch(raw)).status, 404);
});

test('health reports the new address without fetching', async () => {
  const stub = stubFetch(() => { throw new Error('should not fetch'); });
  try {
    const res = await worker.fetch(req('/health'));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', moved: NEW });
  } finally {
    stub.restore();
  }
});

test('api: relays GraphQL and uploads to fixed upstreams only', async () => {
  const stub = stubFetch((url) => new Response(`from ${url}`, { headers: { 'content-type': 'application/json' } }));
  try {
    const post = (path, body = '{}') => worker.fetch(new Request(`https://permapath.link${path}`, { method: 'POST', body, headers: { 'content-type': 'application/json' } }));
    let res = await post('/api/graphql/goldsky', '{"query":"{x}"}');
    assert.equal(await res.text(), 'from https://arweave-search.goldsky.com/graphql');
    assert.equal(stub.calls[0].init.method, 'POST');
    res = await post('/api/upload', 'bytes');
    assert.equal(await res.text(), 'from https://upload.ardrive.io/v1/tx');
    assert.equal((await post('/api/graphql/evil')).status, 404);
    assert.equal((await post('/api/anything')).status, 404);
    assert.equal((await worker.fetch(req('/api/graphql/goldsky'))).status, 404, 'GET is not relayed');
    assert.equal((await post('/api/upload', 'x'.repeat(300 * 1024))).status, 413);
    assert.equal(stub.calls.length, 2);
  } finally {
    stub.restore();
  }
});

test('api: raw data tries gateways in order', async () => {
  const stub = stubFetch((url) => (url.startsWith('https://arweave.net/') ? new Response('', { status: 403 }) : new Response('data')));
  try {
    const res = await worker.fetch(req(`/api/raw/${'A'.repeat(43)}`));
    assert.equal(await res.text(), 'data');
    assert.equal(stub.calls[1].url, `https://turbo-gateway.com/raw/${'A'.repeat(43)}`);
    assert.equal((await worker.fetch(req('/api/raw/short'))).status, 404);
  } finally {
    stub.restore();
  }
});

test('api: upload relay falls back to up.arweave.net on 402/5xx', async () => {
  const stub = stubFetch((url) => (url.startsWith('https://upload.ardrive.io')
    ? new Response('payment required', { status: 402 })
    : new Response('{"bundle-status":"complete"}', { headers: { 'content-type': 'application/json' } })));
  try {
    const res = await worker.fetch(new Request('https://permapath.link/api/upload', { method: 'POST', body: 'bytes' }));
    assert.equal(res.status, 200);
    assert.deepEqual(stub.calls.map((c) => c.url), ['https://upload.ardrive.io/v1/tx', 'https://up.arweave.net/tx']);
  } finally {
    stub.restore();
  }
});

// ---------- scan counts: the real ScanCounter on Node's SQLite ----------

const { DatabaseSync } = await import('node:sqlite');
const { ScanCounter } = await import('../worker/src/index.js');

// A Durable Object namespace with one in-memory object, shaped like Cloudflare's.
function fakeScans() {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec: (query, ...params) => {
      const stmt = db.prepare(query);
      const rows = /^\s*select/i.test(query) ? stmt.all(...params) : (stmt.run(...params), []);
      return { toArray: () => rows };
    },
  };
  const counter = new ScanCounter({ storage: { sql } });
  return { idFromName: (n) => n, get: () => ({ fetch: (u) => counter.fetch(new Request(u)) }) };
}

test('api: counts scans per link and reports them', async () => {
  const env = { SCANS: fakeScans() };
  const A = 'A'.repeat(43), B = 'B'.repeat(43), C = 'C'.repeat(43);
  const scan = (l) => worker.fetch(new Request(`https://permapath.link/api/scan?l=${l}`, { method: 'POST' }), env);
  for (const l of [A, A, A, B]) assert.equal((await scan(l)).status, 204);
  assert.equal((await scan('short')).status, 400);
  assert.equal((await worker.fetch(req(`/api/scan?l=${A}`), env)).status, 405, 'scans are POSTs (sendBeacon)');

  let res = await worker.fetch(req(`/api/scans?l=${A},${B},${C}`), env);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await res.json(), { counts: { [A]: 3, [B]: 1, [C]: 0 } });
  assert.equal((await worker.fetch(req('/api/scans?l=nope'), env)).status, 400);
  assert.equal((await worker.fetch(req(`/api/scans?l=${Array(101).fill(A).map((x, i) => x.slice(0, 40) + String(i).padStart(3, '0')).join(',')}`), env)).status, 400);

  res = await (await worker.fetch(req(`/api/scans/${A}`), env)).json();
  assert.equal(res.total, 3);
  assert.deepEqual(res.days, [{ day: new Date().toISOString().slice(0, 10), n: 3 }]);
  assert.equal((await (await worker.fetch(req(`/api/scans/${C}`), env)).json()).total, 0);

  res = await (await worker.fetch(req('/api/scans/summary'), env)).json();
  assert.equal(res.scans, 4);
  assert.equal(res.links, 2);
  assert.equal(res.days[0].scans, 4);
});

test('api: scan endpoints say so when counting is not configured', async () => {
  assert.equal((await worker.fetch(new Request(`https://permapath.link/api/scan?l=${'A'.repeat(43)}`, { method: 'POST' }))).status, 503);
});

// ---------- feature suggestions ----------

const { SuggestionBox } = await import('../worker/src/index.js');
function fakeBox() {
  const db = new DatabaseSync(':memory:');
  const sql = { exec: (q, ...p) => { const st = db.prepare(q); const rows = /^\s*select/i.test(q) ? st.all(...p) : (st.run(...p), []); return { toArray: () => rows }; } };
  const box = new SuggestionBox({ storage: { sql } });
  return { idFromName: (n) => n, get: () => ({ fetch: (u, init) => box.fetch(new Request(u, init)) }) };
}

test('api: suggestions are closed; the admin read still works', async () => {
  const env = { SUGGESTIONS: fakeBox(), SUGGEST_ADMIN_KEY: 'k'.repeat(32) };
  for (const e of [env, undefined]) {
    const res = await worker.fetch(new Request('https://permapath.link/api/suggest', {
      method: 'POST', body: JSON.stringify({ text: 'Please add NFC tags too' }), headers: { 'content-type': 'application/json' },
    }), e);
    assert.equal(res.status, 410);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await res.json(), { error: 'Suggestions are closed.' });
  }
  const pre = await worker.fetch(new Request('https://permapath.link/api/suggest', { method: 'OPTIONS' }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-methods'), 'POST');
  assert.equal((await worker.fetch(req('/api/suggest'), env)).status, 405);

  assert.equal((await worker.fetch(req('/api/suggestions'), env)).status, 404, 'hidden without the key');
  const res = await worker.fetch(new Request('https://permapath.link/api/suggestions?after=0', { headers: { authorization: `Bearer ${'k'.repeat(32)}` } }), env);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).suggestions, []);
});
