import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import { parseAmazon, parseProduct, preview, publicUrl } from '../src/preview.js';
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

test('a shop\'s generic share image (payment cards, logo) is not taken as the product picture', () => {
  const page = (image) => `<html><head><meta property="og:image" content="${image}"><meta property="og:title" content="Spatulas"></head></html>`;
  const url = new URL('https://shop.example.com/products/spatulas');
  assert.equal(parseProduct(page('https://shop.example.com/cdn/Cards.jpg?v=1&width=1200'), url).image, undefined);
  assert.equal(parseProduct(page('https://shop.example.com/cdn/site-logo.png'), url).image, undefined);
  assert.equal(parseProduct(page('https://shop.example.com/cdn/shop/files/spatula-set_1024x1024.jpg'), url).image, 'https://shop.example.com/cdn/shop/files/spatula-set_1024x1024.jpg');
  assert.equal(parseProduct(page('https://shop.example.com/cdn/ATK-No-12_PDP_2000x.jpg'), url).image?.endsWith('ATK-No-12_PDP_2000x.jpg'), true);
});

const AMAZON_PAGE = `<html><head><title>Amazon.com: Kettle</title></head><body>
<span id="productTitle" class="a-size-large">  Hario V60 Buono &amp; Co  Drip Kettle  </span>
<img id="landingImage" src="x" data-a-dynamic-image="{&quot;https://m.media-amazon.com/images/I/AAA._AC_SY355_.jpg&quot;:[355,355],&quot;https://m.media-amazon.com/images/I/AAA._AC_SY679_.jpg&quot;:[679,679],&quot;https://m.media-amazon.com/images/I/AAA._AC_SL1500_.jpg&quot;:[1500,1500]}">
<span class="a-price"><span class="a-offscreen">$1,092.75</span></span></body></html>`;

test('reads the name, picture and price from an Amazon product page', () => {
  const found = parseAmazon(AMAZON_PAGE);
  assert.equal(found.name, 'Hario V60 Buono & Co Drip Kettle');
  assert.equal(found.image, 'https://m.media-amazon.com/images/I/AAA._AC_SY679_.jpg'); // largest up to 700 wide
  assert.equal(found.price, 1092.75);
  assert.equal(parseAmazon('<html><title>Robot Check</title>Enter the characters you see</html>'), null);
});

test('Amazon pages are only read when AMAZON_LOOKUP is on, and a robot check falls back to the address', async () => {
  const fetched = [];
  const page = (html) => async (url) => { fetched.push(String(url)); return new Response(html, { headers: { 'Content-Type': 'text/html' } }); };
  const link = 'https://www.amazon.com/Hario-Kettle/dp/B00FLYWNYQ/ref=sr_1_1?tag=x';
  const off = await preview({ fetch: page(AMAZON_PAGE) }, link);
  assert.equal(fetched.length, 0);
  assert.equal(off.name, 'Hario Kettle');
  assert.match(off.note, /Couldn't read that Amazon page/);
  const on = await preview({ AMAZON_LOOKUP: 'on', fetch: page(AMAZON_PAGE) }, link);
  assert.deepEqual(fetched, ['https://www.amazon.com/dp/B00FLYWNYQ']); // tracking junk is not sent
  assert.equal(on.price, 1092.75);
  assert.equal(on.url, 'https://www.amazon.com/dp/B00FLYWNYQ');
  const blocked = await preview({ AMAZON_LOOKUP: 'on', fetch: page('<html><title>Robot Check</title></html>') }, link);
  assert.equal(blocked.name, 'Hario Kettle');
  assert.ok(blocked.note);
});
