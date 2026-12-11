import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import { parseProduct, preview, publicUrl } from '../src/preview.js';
import worker, { DAILY_LIMITS } from '../src/worker.js';

const env = (extra) => ({ DB: database(':memory:'), ASSETS: assets, ...extra });

async function call(e, method, path, { body, key, ip = '203.0.113.1' } = {}) {
  const response = await worker.fetch(new Request(`https://wish.test${path}`, {
    method,
    headers: { 'CF-Connecting-IP': ip, ...(key && { Authorization: `Bearer ${key}` }) },
    body: body && JSON.stringify(body),
  }), e);
  return { status: response.status, body: await response.json() };
}

const amazonList = {
  title: 'T',
  items: [
    { name: 'From Amazon', price: 20, priceText: '$20', image: 'https://m.media-amazon.com/images/I/x.jpg',
      links: [{ store: 'Amazon', url: 'https://www.amazon.com/dp/B000000000?psc=1&tag=someoneelse-20', price: '$20' }] },
    { name: 'Elsewhere', price: 5, links: [{ store: 'Shop', url: 'https://shop.example.com/amazon.com' }] },
    { name: 'Look-alike', price: 5, links: [{ store: 'Fake', url: 'https://notamazon.com/dp/B000000000' }] },
  ],
};

test('affiliate tag is added when shown, never saved', async () => {
  const e = env({ AMAZON_TAG: 'ours-20' });
  const { body: made } = await call(e, 'POST', '/api/lists', { body: amazonList });
  const { body: shown } = await call(e, 'GET', `/api/lists/${made.id}?view`);
  const [amazon, other, lookalike] = shown.list.items;
  assert.equal(shown.affiliate, true);
  assert.equal(amazon.links[0].url, 'https://www.amazon.com/dp/B000000000?psc=1&tag=ours-20');
  assert.deepEqual([amazon.price, amazon.priceText, amazon.image, amazon.links[0].price], [undefined, undefined, undefined, undefined]);
  assert.equal(other.price, 5);
  assert.doesNotMatch(lookalike.links[0].url, /ours-20/);

  const { body: saved } = await call(e, 'GET', `/api/lists/${made.id}`);
  assert.equal(saved.list.items[0].price, 20);
  assert.match(saved.list.items[0].links[0].url, /someoneelse-20/);
});

test('without a tag nothing changes', async () => {
  const e = env();
  const { body: made } = await call(e, 'POST', '/api/lists', { body: amazonList });
  const { body } = await call(e, 'GET', `/api/lists/${made.id}?view`);
  assert.equal(body.list.items[0].price, 20);
  assert.equal(body.affiliate, undefined);
});

test('reads name, picture and price from a product page', () => {
  const html = `<title>ignored</title>
    <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Nice Kettle","image":["/k.jpg"],"offers":[{"price":"39.50","priceCurrency":"USD"}]}]}</script>
    <meta property="og:site_name" content="Kettles &amp; Co">`;
  assert.deepEqual(parseProduct(html, new URL('https://shop.example.com/p/1')),
    { name: 'Nice Kettle', image: 'https://shop.example.com/k.jpg', price: 39.5, store: 'Kettles & Co' });
  const plain = parseProduct('<meta property="og:title" content="Mug"><meta property="og:price:amount" content="9"><meta property="og:price:currency" content="EUR">', new URL('https://www.shop.example.com/'));
  assert.deepEqual(plain, { name: 'Mug', image: undefined, price: undefined, store: 'shop.example.com' });
});

test('link lookup refuses private addresses, including through a redirect', async () => {
  for (const bad of ['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://192.168.1.1/',
    'https://box.tail1234.ts.net/', 'https://printer.local/', 'https://example.com:8080/', 'https://user:pw@example.com/', 'file:///etc/passwd']) {
    assert.throws(() => publicUrl(bad), undefined, bad);
  }
  const redirect = async () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/admin' } });
  await assert.rejects(preview({ fetch: redirect }, 'https://shop.example.com/'));
});

test('Amazon pages are not fetched; the name comes from the address', async () => {
  const found = await preview({ fetch: () => assert.fail('fetched Amazon') }, 'https://www.amazon.com/Stovetop-Kettle-Black/dp/B000000000/ref=sr_1?tag=x');
  assert.equal(found.name, 'Stovetop Kettle Black');
  assert.equal(found.url, 'https://www.amazon.com/dp/B000000000');
});

test('a shop that blocks us still gives a usable result', async () => {
  const found = await preview({ fetch: async () => new Response('no', { status: 403 }) }, 'https://shop.example.com/x');
  assert.equal(found.url, 'https://shop.example.com/x');
  assert.ok(found.note);
});

test('one visitor can only create so many lists a day', async () => {
  const e = env();
  const list = { title: 'T', items: [{ name: 'x' }] };
  for (let i = 0; i < DAILY_LIMITS.create; i++) assert.equal((await call(e, 'POST', '/api/lists', { body: list })).status, 201);
  assert.equal((await call(e, 'POST', '/api/lists', { body: list })).status, 429);
  assert.equal((await call(e, 'POST', '/api/lists', { body: list, ip: '203.0.113.2' })).status, 201);
});

test('visitors can report a list and the site owner can remove it', async () => {
  const e = env({ ADMIN_KEY: 'boss' });
  const { body: made } = await call(e, 'POST', '/api/lists', { body: { title: 'Spam', items: [{ name: 'x' }] } });
  assert.equal((await call(e, 'POST', `/api/lists/${made.id}/report`, { body: { reason: 'spam' } })).status, 200);
  assert.equal((await call(e, 'GET', '/api/admin/reports')).status, 403);
  assert.equal((await call(e, 'GET', '/api/admin/reports', { key: 'boss' })).body.reports[0].list_id, made.id);
  assert.equal((await call(e, 'PUT', `/api/lists/${made.id}`, { key: 'boss', body: { title: 'T', items: [{ name: 'x' }] } })).status, 403);
  assert.equal((await call(e, 'DELETE', `/api/lists/${made.id}`, { key: 'boss' })).status, 200);
});

test('with no admin key set, nobody is the admin', async () => {
  assert.equal((await call(env(), 'GET', '/api/admin/reports', { key: 'undefined' })).status, 403);
});
