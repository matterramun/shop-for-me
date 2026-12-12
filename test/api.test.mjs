import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import worker from '../src/worker.js';

const env = () => ({ DB: database(':memory:'), ASSETS: assets });
const ALICE = 'alice-token-0000000000';
const BOB = 'bobby-token-0000000000';

async function call(e, method, path, { body, viewer, key } = {}) {
  const response = await worker.fetch(new Request(`https://wish.test${path}`, {
    method,
    headers: { ...(viewer && { 'X-Viewer': viewer }), ...(key && { Authorization: `Bearer ${key}` }) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }), e);
  const text = await response.text();
  return { status: response.status, body: response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : text };
}

const sample = () => ({
  title: 'Test list',
  items: [
    { name: 'Kettle', group: 'coffee' },
    { name: 'Grinder', group: 'coffee' },
    { name: 'Book' },
    { name: 'Big trip', shared: true },
  ],
});

async function make(e, list = sample()) {
  const { status, body } = await call(e, 'POST', '/api/lists', { body: list });
  assert.equal(status, 201, JSON.stringify(body));
  const claim = (id, viewer, name = 'Someone') => call(e, 'POST', `/api/lists/${body.id}/claims`, { viewer, body: { id, name } });
  return { ...body, claim, path: `/api/lists/${body.id}` };
}

test('creating a list returns share, owner and edit details', async () => {
  const e = env();
  const list = await make(e);
  assert.equal(list.shareUrl, `https://wish.test/l/${list.id}`);
  assert.equal(list.ownerUrl, `${list.shareUrl}?owner`);
  assert.equal(list.editKey.length, 48);
  const { body } = await call(e, 'GET', list.path);
  assert.deepEqual(body.list.items.map((i) => i.id), ['kettle', 'grinder', 'book', 'big-trip']);
  assert.ok(!JSON.stringify(body).includes(list.editKey));
});

test('bad input is refused with the field named', async () => {
  const e = env();
  const cases = [
    [{ items: [{ name: 'x' }] }, /title/],
    [{ title: 't', items: [] }, /items/],
    [{ title: 't', items: [{ name: 'x', links: [{ store: 's', url: 'javascript:alert(1)' }] }] }, /links\[0\]\.url/],
    [{ title: 't', items: [{ name: 'x', image: 'data:image/png;base64,AA' }] }, /image/],
    [{ title: 't', sourceUrl: 'javascript:alert(1)', items: [{ name: 'x' }] }, /sourceUrl/],
    [{ title: 't', items: [{ name: 'x', id: '"><img>' }] }, /id/],
    [{ title: 't', items: [{ name: 'x', colour: 'red' }] }, /colour/],
    ['not json', /JSON/],
  ];
  for (const [input, expected] of cases) {
    const { status, body } = await call(e, 'POST', '/api/lists', { body: input });
    assert.equal(status, 400);
    assert.match(body.error, expected);
  }
});

test('only one person can get an item, and only they can undo it', async () => {
  const e = env();
  const list = await make(e);
  assert.equal((await list.claim('book', ALICE, 'Alice')).status, 200);
  const second = await list.claim('book', BOB, 'Bob');
  assert.equal(second.status, 409);
  assert.deepEqual(second.body.claims.book, [{ name: 'Alice', mine: false }]);
  assert.equal((await call(e, 'DELETE', `${list.path}/claims?id=book`, { viewer: BOB })).status, 403);
  assert.equal((await call(e, 'DELETE', `${list.path}/claims?id=book`, { viewer: ALICE })).status, 200);
  assert.equal((await list.claim('book', BOB, 'Bob')).status, 200);
});

test('"pick one" groups block others and let you switch', async () => {
  const e = env();
  const list = await make(e);
  await list.claim('kettle', ALICE, 'Alice');
  assert.equal((await list.claim('grinder', BOB, 'Bob')).status, 409);
  const switched = await list.claim('grinder', ALICE, 'Alice');
  assert.equal(switched.status, 200);
  assert.deepEqual(Object.keys(switched.body.claims), ['grinder']);
});

test('shared items take several people', async () => {
  const list = await make(env());
  await list.claim('big-trip', ALICE, 'Alice');
  const { status, body } = await list.claim('big-trip', BOB, 'Bob');
  assert.equal(status, 200);
  assert.equal(body.claims['big-trip'].length, 2);
});

test('lists keep their claims separate', async () => {
  const e = env();
  const one = await make(e);
  const two = await make(e);
  await one.claim('book', ALICE);
  assert.equal((await two.claim('book', BOB)).status, 200);
});

test('editing needs the key, keeps claims, and drops those for removed items', async () => {
  const e = env();
  const list = await make(e);
  await list.claim('book', ALICE);
  await list.claim('big-trip', ALICE);
  const current = (await call(e, 'GET', list.path)).body.list;
  const edited = { ...current, items: current.items.filter((i) => i.id !== 'big-trip') };

  assert.equal((await call(e, 'PUT', list.path, { body: edited })).status, 403);
  assert.equal((await call(e, 'PUT', list.path, { body: edited, key: 'wrong' })).status, 403);
  assert.equal((await call(e, 'PUT', list.path, { body: edited, key: list.editKey })).status, 200);
  const { body } = await call(e, 'GET', `${list.path}/claims`, { viewer: ALICE });
  assert.deepEqual(Object.keys(body.claims), ['book']);

  assert.equal((await call(e, 'DELETE', list.path, { key: list.editKey })).status, 200);
  assert.equal((await call(e, 'GET', list.path)).status, 404);
});

test('the sample list and the example in the agent guide are both accepted', async () => {
  const e = env();
  const guide = (await call(e, 'GET', '/agent.md')).body;
  assert.match(guide, /POST https:\/\/wish\.test\/api\/lists/);
  await make(e, JSON.parse(guide.match(/```json\n([\s\S]*?)```/)[1]));
  await make(e, JSON.parse(readFileSync(new URL('../examples/demo.json', import.meta.url))));
});

test('a list link serves the list page', async () => {
  const { status, body } = await call(env(), 'GET', '/l/abc123');
  assert.equal(status, 200);
  assert.match(body, /list\.js/);
});

test('a gift marked "got it" can no longer be claimed, nor can its alternatives', async () => {
  const e = env();
  const list = await make(e, {
    title: 'T',
    items: [{ name: 'Kettle', group: 'coffee', got: true }, { name: 'Grinder', group: 'coffee' }, { name: 'Book' }, { name: 'Socks', got: true }],
  });
  assert.equal((await list.claim('kettle', ALICE)).status, 409);
  assert.equal((await list.claim('grinder', ALICE)).status, 409);
  assert.equal((await list.claim('socks', ALICE)).status, 409);
  assert.equal((await list.claim('book', ALICE)).status, 200);
});

test('"got" must be true or false', async () => {
  const { status } = await call(env(), 'POST', '/api/lists', { body: { title: 'T', items: [{ name: 'x', got: 'yes' }] } });
  assert.equal(status, 400);
});

test('clientIp: the connection address, or the last X-Forwarded-For entry behind a trusted proxy', async () => {
  const { clientIp } = await import('../dev/serve.mjs');
  const req = { headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, socket: { remoteAddress: '10.0.0.1' } };
  assert.equal(clientIp(req, false), '10.0.0.1');
  assert.equal(clientIp(req, true), '203.0.113.9');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '10.0.0.1' } }, true), '10.0.0.1');
});

test('/agent.md is plain text, so chatbot fetch tools that reject markdown still read it', async () => {
  const response = await worker.fetch(new Request('https://wish.test/agent.md'), env());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  assert.match(await response.text(), /Read this whole file/);
});

test('the agent guide gives a fallback link when product pages cannot be opened', async () => {
  const text = await (await worker.fetch(new Request('https://wish.test/agent.md'), env())).text();
  assert.match(text, /If you can't get a real page, use an Amazon search link/);
  assert.match(text, /Try to find the real\s+product page first/);
  assert.match(text, /amazon\.com\/s\?k=/);
  assert.doesNotMatch(text, /Only use links you have actually opened/);
  assert.match(text, /never tell the person to add links/i);
});

test('the agent guide asks for a non-Amazon link too, without inventing one', async () => {
  const text = await (await worker.fetch(new Request('https://wish.test/agent.md'), env())).text();
  assert.match(text, /at least one link that isn't Amazon/);
  assert.match(text, /never invent an address/);
});

test('search engines may list the home page only', async () => {
  const headers = async (path) => (await assets.fetch(new Request(`https://wish.test${path}`))).headers;
  assert.equal((await headers('/')).get('x-robots-tag'), null);
  assert.match((await headers('/')).get('content-security-policy'), /default-src 'self'/);
  for (const path of ['/list', '/edit', '/feedback', '/inbox']) assert.match((await headers(path)).get('x-robots-tag'), /noindex/);
  const home = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /name="robots"/);
  for (const tag of [/<meta name="description" content="[^"]{60,170}"/, /property="og:image" content="https:\/\/[^"]+preview\.png"/, /twitter:card/, /<h1>/]) assert.match(home, tag);
  assert.ok(readFileSync(new URL('../public/preview.png', import.meta.url)).length > 10_000);
});
