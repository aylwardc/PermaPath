// The last npm version (0.1.6) never contacts permapath.link and never makes
// anything that does: no request goes there, no record carries Count (which
// makes the published resolver ping it on every scan), and the built packages
// mention it only where that causes no request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFakeArweave } from './fake-arweave.mjs';
import { buildNpm } from '../scripts/build-npm.mjs';
import { createDataItem, upload } from '../editor/arweave.js';
import { linkTags } from '../editor/links.js';
import { RESOLVER_TX } from '../editor/config.js';
import {
  generateKey, loadKey, createLink, updateLink, listLinks, getLink, createBatch, createPage, editPage, readPage,
  draftLinkUrl, linkQrSvgDesigned, lockLink, unlockLink, revealLink,
} from '../lib/permapath.js';

const HOME = 'https://tools.christopheraylward.com/permapath/';
const BLOCKED = /^https?:\/\/([^/]*\.)?permapath\.link(?=[/:?#]|$)/i;

// Every permapath.link occurrence allowed in the built packages, each with why it
// causes no request. Anything else fails the test.
const ALLOWED = [
  {
    text: '"https://permapath.link/?setup="',
    why: 'the old "not set up" address, only compared against when reading links made before the editor moved (links.js isSetupUrl); never fetched or written',
  },
  {
    text: '@permapath.link`',
    why: 'the calendar file UID suffix (page.js buildIcs): an identifier inside an .ics file, not an address; only if the bundle includes it',
  },
];

test('the built packages mention permapath.link only where no request can follow', async () => {
  // Its own folder: npm-packages.test.mjs builds dist/npm at the same time.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-npm-'));
  await buildNpm({ out: root });
  const unexpected = [];
  let allowed = 0;
  for (const name of fs.readdirSync(root)) {
    for (const file of fs.readdirSync(path.join(root, name))) {
      const text = fs.readFileSync(path.join(root, name, file), 'utf8');
      for (const m of text.matchAll(/permapath\.link/g)) {
        const around = text.slice(Math.max(0, m.index - 40), m.index + 40);
        if (ALLOWED.some((a) => around.includes(a.text))) allowed++;
        else unexpected.push(`${name}/${file}: …${around}…`);
      }
    }
  }
  assert.deepEqual(unexpected, [], 'permapath.link outside the allow-list');
  assert.ok(allowed >= 3, 'the setup address is recognised in each bundle (cli, library, MCP server)');
  fs.rmSync(root, { recursive: true, force: true });
});

// The fake Arweave behind a fetch that fails the test on any permapath.link request.
function guardedFake() {
  const fake = createFakeArweave();
  const restoreFake = fake.installNode();
  const viaFake = globalThis.fetch;
  const blocked = [];
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (BLOCKED.test(url)) {
      blocked.push(url);
      return Promise.reject(new TypeError(`permapath.link is blocked: ${url}`));
    }
    return viaFake(input, init);
  };
  return { fake, blocked, restore: () => { globalThis.fetch = viaFake; restoreFake(); } };
}

const tagsOf = (item) => Object.fromEntries(item.tags.map((t) => [t.name, t.value]));

test('main library paths: no request to permapath.link and no Count tag written', async () => {
  const { fake, blocked, restore } = guardedFake();
  try {
    const key = await loadKey(generateKey());

    // create (with an old caller's count: true), update, list, read
    const { id } = await createLink(key, { destination: 'https://example.com/a', name: 'A', count: true });
    await updateLink(key, id, { destination: 'https://example.com/b', count: true });
    const link = await getLink(id);
    assert.equal(link.current.destination, 'https://example.com/b');
    assert.equal(link.current.count, false);
    assert.deepEqual((await listLinks(key)).map((l) => l.id), [id]);
    assert.match(await linkQrSvgDesigned(id), /^<svg /);

    // batch: setup links at the editor's new address
    const batch = await createBatch(key, { count: 2, prefix: 'Sticker' });
    for (const b of batch) assert.equal((await getLink(b.id)).current.setup.startsWith(`${HOME}?setup=`), true);

    // draft links
    const draft = new URL(draftLinkUrl({ dest: 'https://example.com/menu', name: 'Menu', count: true }));
    assert.equal(`${draft.origin}${draft.pathname}`, HOME);
    assert.equal(draft.searchParams.has('count'), false);
    assert.equal(new URL(draftLinkUrl({ linkId: id, dest: 'https://example.com/c' })).searchParams.get('edit'), id);

    // a page: create, read, edit; and password protection on and off
    const page = await createPage(key, { title: 'Found this bike?', text: 'Call 555-0100.' });
    assert.equal((await readPage(page.id)).title, 'Found this bike?');
    await editPage(key, page.id, { text: 'Call 555-0199.' });
    assert.match((await readPage(page.id)).text, /555-0199/);
    await lockLink(key, id, { password: 'correct horse battery staple' });
    assert.equal((await revealLink(key, id)).url, 'https://example.com/b');
    await unlockLink(key, id);
    assert.equal((await getLink(id)).current.destination, 'https://example.com/b');

    // A link made earlier with Count: true loses it on any update.
    const seq = Date.now() - 60_000;
    const old = await createDataItem(key, [...linkTags({ destination: 'https://example.com/old', name: 'Old', seq }),
      { name: 'Count', value: 'true' }, { name: 'Resolver', value: RESOLVER_TX }], '');
    await upload(old);
    assert.equal((await getLink(old.id)).current.count, true, 'the old link reads back as counting');
    const before = new Set(fake.items.keys());
    await updateLink(key, old.id, { name: 'Old, renamed' });
    const written = [...fake.items.values()].filter((it) => !before.has(it.id));
    assert.equal(written.length, 1);
    assert.equal(tagsOf(written[0]).Count, undefined, 'the update drops Count');
    const after = await getLink(old.id);
    assert.equal(after.current.count, false);
    assert.equal(after.current.name, 'Old, renamed');
    assert.equal(after.current.destination, 'https://example.com/old');

    // Nothing this library uploaded carries Count (the one record above was made by hand).
    const withCount = [...fake.items.values()].filter((it) => it.id !== old.id && tagsOf(it).Count !== undefined);
    assert.deepEqual(withCount.map((it) => it.id), []);
    assert.ok(fake.items.size >= 12, `uploads seen: ${fake.items.size}`);
    for (const it of fake.items.values()) {
      for (const t of it.tags) assert.doesNotMatch(t.value, /^https?:\/\/([^/]*\.)?permapath\.link\b/, `${t.name} points at permapath.link`);
    }
    assert.deepEqual(blocked, []);
    assert.equal(fake.passedThrough.size, 0, [...fake.passedThrough].join());
  } finally {
    restore();
  }
});
