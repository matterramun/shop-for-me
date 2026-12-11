import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWishlist, readWishlist, wishlistId } from '../src/amazon-list.js';
import { assets, database } from '../dev/serve.mjs';
import worker from '../src/worker.js';

// Made-up page in the shape Amazon uses for a shared wishlist.
const item = (n, asin, title, price, byline) => `
<li data-id="LISTID" data-itemId="I${n}" data-price="${price}" class="a-spacing-none g-item-sortable">
  <img alt="" src="https://m.media-amazon.com/images/I/img${n}._SS135_.jpg">
  <h2 class="a-size-base"><a id="itemName_I${n}" class="a-link-normal" title="${title}" href="/dp/${asin}/?coliid=I${n}&amp;colid=LISTID&amp;psc=1">${title}</a></h2>
  <span id="item-byline-I${n}" class="a-size-base">   ${byline}  </span>
</li>`;
const page = (items, key = '') => `<html><body><ul>${items.join('')}</ul>
<script type="a-state" data-a-state="{&quot;key&quot;:&quot;scrollState&quot;}">{"lastEvaluatedKey":"${key}","showMoreUrl":"/hz/wishlist/slv/items?filter=unpurchased&paginationToken=&itemsLayout=LIST&sort=date-added&type=wishlist&lid=LISTID","itemsRenderedSoFar":2}</script></body></html>`;
const ONE = item(1, 'B000000001', 'Acme Cordless Travel Curling Iron USB Rechargeable | 200 Million Ions &amp; More', '49.99', 'by ACME (Beauty)');
const TWO = item(2, 'B000000002', 'Pocket Atomizer, 8ML Refillable Spray Bottle', '-Infinity', 'by Unknown (Unknown Binding)');

test('reads real product links, pictures and prices from a wishlist page', () => {
  const { items, next } = parseWishlist(page([ONE, TWO]));
  assert.equal(next, null);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].links, [{ store: 'Amazon', url: 'https://www.amazon.com/dp/B000000001' }]);
  assert.equal(items[0].price, 49.99);
  assert.equal(items[0].image, 'https://m.media-amazon.com/images/I/img1._SX342_.jpg');
  assert.equal(items[0].category, 'Beauty');
  assert.equal(items[0].name, 'Acme Cordless Travel Curling Iron USB Rechargeable');
  assert.equal(items[0].fullName, 'Acme Cordless Travel Curling Iron USB Rechargeable | 200 Million Ions & More');
  assert.equal(items[1].price, undefined); // no price shown
  assert.equal(items[1].category, undefined); // "Unknown Binding" is not a category
  assert.equal(items[1].name, 'Pocket Atomizer');
});

test('only amazon.com wishlist links are accepted', () => {
  assert.equal(wishlistId('https://www.amazon.com/hz/wishlist/ls/abc1234567?type=wishlist&ref_=x'), 'ABC1234567');
  assert.equal(wishlistId('https://www.amazon.com/registry/wishlist/ABC1234567'), 'ABC1234567');
  for (const bad of ['https://evil.example.com/hz/wishlist/ls/ABC1234567', 'https://www.amazon.com/dp/B000000001', 'nonsense', 'https://www.amazon.com.evil.com/hz/wishlist/ls/ABC1234567']) {
    assert.throws(() => wishlistId(bad), /doesn't look like/);
  }
});

test('follows the "show more" pages and stops when there are none', async () => {
  const asked = [];
  const pages = [page([ONE], 'TOKEN%1'), page([TWO, ONE])];
  const fetchPageStub = async (url) => { asked.push(String(url)); return new Response(pages[asked.length - 1], { headers: { 'Content-Type': 'text/html' } }); };
  const { items, partial } = await readWishlist({ fetch: fetchPageStub }, 'https://www.amazon.com/hz/wishlist/ls/ABC1234567?type=wishlist');
  assert.equal(items.length, 2); // the repeated gift is not added twice
  assert.equal(partial, false);
  assert.match(asked[0], /^https:\/\/www\.amazon\.com\/hz\/wishlist\/ls\/ABC1234567/);
  assert.match(asked[1], /^https:\/\/www\.amazon\.com\/hz\/wishlist\/slv\/items\?.*paginationToken=TOKEN%251/);
});

test('the route needs AMAZON_LOOKUP, and reports a list it cannot read', async () => {
  const ask = async (env, path) => {
    const response = await worker.fetch(new Request(`https://wish.test${path}`), env);
    return { status: response.status, body: await response.json() };
  };
  const link = encodeURIComponent('https://www.amazon.com/hz/wishlist/ls/ABC1234567');
  const off = await ask({ DB: database(':memory:'), ASSETS: assets }, `/api/amazon-list?url=${link}`);
  assert.equal(off.status, 403);
  const blocked = await ask({ DB: database(':memory:'), ASSETS: assets, AMAZON_LOOKUP: 'on', fetch: async () => new Response('x', { status: 503 }) }, `/api/amazon-list?url=${link}`);
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /Couldn't read that Amazon list/);
  const wrong = await ask({ DB: database(':memory:'), ASSETS: assets, AMAZON_LOOKUP: 'on' }, '/api/amazon-list?url=https%3A%2F%2Fexample.com%2F');
  assert.equal(wrong.status, 400);
});

test('an empty or unreadable Amazon list explains that it may be private, and the guide says how to share it', async () => {
  const ask = async (html) => {
    const env = { DB: database(':memory:'), ASSETS: assets, AMAZON_LOOKUP: 'on', fetch: async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }) };
    const response = await worker.fetch(new Request('https://wish.test/api/amazon-list?url=' + encodeURIComponent('https://www.amazon.com/hz/wishlist/ls/ABC1234567')), env);
    return { status: response.status, body: await response.json() };
  };
  const gone = await ask('<html><title>Looking for something?</title><body>Sign in to see more</body></html>');
  assert.equal(gone.status, 400);
  assert.match(gone.body.error, /may be private/);
  const guide = await (await worker.fetch(new Request('https://wish.test/agent.md'), { DB: database(':memory:'), ASSETS: assets })).text();
  assert.match(guide, /If their Amazon list is private/);
  assert.match(guide, /Manage\s+list/);
});
