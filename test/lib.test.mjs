// Library and CLI basics (offline).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKey, loadKey, createLink, createBatch, linkUrl, linkQrSvg, getLink, updateLink, linkStatus } from '../lib/permapath.js';
import { createFakeArweave } from './fake-arweave.mjs';
import { RESOLVER_BASE } from '../editor/config.js';

test('linkUrl and QR SVG use the current resolver', () => {
  assert.equal(linkUrl('X'.repeat(43)), `${RESOLVER_BASE}?l=${'X'.repeat(43)}`);
  assert.match(linkQrSvg('X'.repeat(43)), /^<svg [^>]*viewBox="0 0 53 53"/);
});

test('createLink and createBatch validate input before touching the network', async () => {
  const key = await loadKey(generateKey());
  await assert.rejects(createLink(key, { destination: 'javascript:alert(1)' }), /http and https/);
  await assert.rejects(createBatch(key, { count: 0 }), /count must be/);
});

test('createBatch makes codes that open setup when scanned; setting one makes it live', async () => {
  const restore = createFakeArweave().installNode();
  try {
    const key = await loadKey(generateKey());
    const [one, two] = await createBatch(key, { count: 2, prefix: 'Sticker' });
    const link = await getLink(one.id);
    assert.equal(linkStatus(link.current), 'not set up');
    assert.equal(link.current.setup, `https://tools.christopheraylward.com/permapath/?setup=${link.created}`);
    await updateLink(key, one.id, { destination: 'https://example.com/found' });
    const set = await getLink(one.id);
    assert.equal(set.current.destination, 'https://example.com/found');
    assert.equal(linkStatus(set.current), 'live');
    await updateLink(key, two.id, { disabled: true });
    assert.equal(linkStatus((await getLink(two.id)).current), 'off');
  } finally {
    restore();
  }
});

test('CLI prints help and fails clearly without a key', () => {
  assert.match(execFileSync('node', ['cli/permapath.mjs', 'help'], { encoding: 'utf8' }), /Usage: permapath/);
  assert.match(execFileSync('node', ['cli/permapath.mjs', 'keygen'], { encoding: 'utf8' }).trim(), /^[1-9A-HJ-NP-Za-km-z]{40,44}$/);
  assert.throws(() => execFileSync('node', ['cli/permapath.mjs', 'list'], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PERMAPATH_KEY: '' } }),
    (err) => /No key/.test(err.stderr));
});

test('CLI network: straight to the Arweave services, never permapath.link', async () => {
  const { listLinks, getLink: get } = await import('../lib/permapath.js');
  const key = await loadKey(generateKey());
  const empty = () => new Response(JSON.stringify({ data: { transactions: { pageInfo: { hasNextPage: false }, edges: [] } } }), { headers: { 'content-type': 'application/json' } });
  const original = globalThis.fetch;
  const hosts = [];
  try {
    globalThis.fetch = async (url) => { hosts.push(new URL(url).host); return empty(); };
    assert.deepEqual(await listLinks(key), []);
    assert.equal(await get('X'.repeat(43)), null);
    assert.ok(hosts.includes('arweave.net'), 'asks arweave.net directly');
    assert.ok(!hosts.some((h) => h.endsWith('permapath.link')), hosts.join());
  } finally {
    globalThis.fetch = original;
  }
});

test('scan counts and suggestions have ended: plain errors, no requests', async () => {
  const { getScans, suggestFeature } = await import('../lib/permapath.js');
  const original = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('no request expected'); };
  try {
    await assert.rejects(getScans('X'.repeat(43)), { message: 'Scan counting has ended.' });
    await assert.rejects(suggestFeature({ text: 'x' }), { message: 'Suggestions are closed.' });
  } finally {
    globalThis.fetch = original;
  }
});

test('CLI: scans, count on and suggest say they have ended and exit non-zero; help matches', () => {
  const run = (...args) => {
    try {
      execFileSync('node', ['cli/permapath.mjs', ...args], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PERMAPATH_KEY: '' } });
      return null;
    } catch (err) { return err; }
  };
  for (const [args, message] of [[['scans', 'X'.repeat(43)], /Scan counting has ended\./], [['count', 'X'.repeat(43), 'on'], /Scan counting has ended\./], [['suggest', 'more colors'], /Suggestions are closed\./]]) {
    const err = run(...args);
    assert.ok(err, `${args[0]} exits non-zero`);
    assert.equal(err.status, 1);
    assert.match(err.stderr, message);
  }
  const help = execFileSync('node', ['cli/permapath.mjs', 'help'], { encoding: 'utf8' });
  assert.doesNotMatch(help, /suggest|scans <|--no-count|count <link-id> on/);
  assert.match(help, /count <link-id> off/);
  assert.match(help, /https:\/\/tools\.christopheraylward\.com\/permapath\//);
  assert.doesNotMatch(help, /permapath\.link/);
});

test('password options validate before touching the network', async () => {
  const { lockLink } = await import('../lib/permapath.js');
  const key = await loadKey(generateKey());
  await assert.rejects(createLink(key, { password: 'x' }), /needs a destination/);
  await assert.rejects(lockLink(key, 'X'.repeat(43), {}), /password is required/);
});
