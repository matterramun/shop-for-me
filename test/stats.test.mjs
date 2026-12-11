import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import worker, { DAILY_LIMITS } from '../src/worker.js';
import { pageName, referrerName } from '../src/stats.js';

const env = () => ({ DB: database(':memory:'), ASSETS: assets, ADMIN_KEY: 'boss' });
const hit = (e, body, headers = {}) => worker.fetch(new Request('https://wish.test/api/hit', { method: 'POST', body: JSON.stringify(body), headers }), e);
const stats = async (e, key = 'boss') =>
  (await worker.fetch(new Request('https://wish.test/api/admin/stats?days=7', { headers: { Authorization: `Bearer ${key}` } }), e)).json();

test('page names are a fixed list', () => {
  assert.equal(pageName('/'), 'home');
  assert.equal(pageName('/l/demo'), 'demo');
  assert.equal(pageName('/l/abc123'), 'list');
  assert.equal(pageName('/edit'), 'edit');
  assert.equal(pageName('/secret'), null);
  assert.equal(pageName('/l/ABC/../x'), null);
});

test('referrers keep only the site name', () => {
  assert.equal(referrerName('https://www.google.com/search?q=gifts+for+mom', 'wish.test'), 'google.com');
  assert.equal(referrerName('https://wish.test/edit#abc.key', 'wish.test'), '(this site)');
  assert.equal(referrerName('android-app://com.google.android.gm', 'wish.test'), '');
  assert.equal(referrerName('not a url', 'wish.test'), '');
  assert.equal(referrerName('', 'wish.test'), '');
});

test('views are counted per page and referring site, and only the owner can read them', async () => {
  const e = env();
  assert.equal((await hit(e, { path: '/', ref: 'https://www.reddit.com/r/gifts/comments/1' })).status, 204);
  await hit(e, { path: '/', ref: '' });
  await hit(e, { path: '/l/0123456789abcdef', ref: '' });
  await hit(e, { path: '/nope', ref: '' });
  const report = await stats(e);
  const total = (page) => report.pages.filter((r) => r.page === page).reduce((s, r) => s + r.n, 0);
  assert.equal(total('home'), 2);
  assert.equal(total('list'), 1);
  assert.equal(report.pages.length, 2);
  assert.deepEqual(report.referrers, [{ ref: 'reddit.com', n: 1 }]);
  assert.equal((await worker.fetch(new Request('https://wish.test/api/admin/stats'), e)).status, 403);
  // Nothing identifying is stored: no list id, no address, no full address of the referrer.
  const rows = e.DB.prepare('SELECT * FROM hits').all ? (await e.DB.prepare('SELECT * FROM hits').bind().all()).results : [];
  assert.ok(rows.every((r) => !JSON.stringify(r).includes('0123456789abcdef') && !JSON.stringify(r).includes('/r/gifts')));
});

test('bots and bad bodies are not counted', async () => {
  const e = env();
  await hit(e, { path: '/', ref: '' }, { 'User-Agent': 'Googlebot/2.1' });
  assert.equal((await hit(e, 'nonsense')).status, 204);
  assert.equal((await hit(e, { path: 42 })).status, 204);
  assert.equal((await stats(e)).pages.length, 0);
});

test('counting is limited per visitor per day', async () => {
  const e = env();
  for (let i = 0; i < DAILY_LIMITS.hit + 5; i++) await hit(e, { path: '/', ref: '' });
  assert.equal((await stats(e)).pages[0].n, DAILY_LIMITS.hit);
});

test('key actions are counted', async () => {
  const e = env();
  const list = { title: 'Sam', items: [{ id: 'mug', name: 'Mug' }] };
  const made = await (await worker.fetch(new Request('https://wish.test/api/lists', { method: 'POST', body: JSON.stringify(list) }), e)).json();
  const claim = await worker.fetch(new Request(`https://wish.test/api/lists/${made.id}/claims`, {
    method: 'POST', headers: { 'X-Viewer': 'viewer-token-1234567890' }, body: JSON.stringify({ id: 'mug', name: 'Pat' }),
  }), e);
  assert.equal(claim.status, 200);
  const pages = (await stats(e)).pages.map((r) => r.page).sort();
  assert.deepEqual(pages, ['event:gift claimed', 'event:list created']);
});
