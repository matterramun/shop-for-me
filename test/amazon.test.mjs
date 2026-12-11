import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import { roughly } from '../src/affiliate.js';
import { asinOf } from '../src/amazon.js';
import worker from '../src/worker.js';

const env = (extra) => ({ DB: database(':memory:'), ASSETS: assets, AMAZON_TAG: 'ours-20', ...extra });

const send = (e, method, path, body) => worker.fetch(new Request(`https://wish.test${path}`, { method, body: body && JSON.stringify(body) }), e);

// A list with `count` Amazon gifts, as a shopper sees it.
async function shown(e, count = 1) {
  const items = Array.from({ length: count }, (_, i) => ({
    name: `Gift ${i}`, price: 39.96,
    links: [{ store: 'Amazon', url: `https://www.amazon.com/dp/B0000000${String(i).padStart(2, '0')}` }],
  }));
  const made = await (await send(e, 'POST', '/api/lists', { title: 'T', items })).json();
  const view = async () => (await send(e, 'GET', `/api/lists/${made.id}?view`)).json();
  return { view, first: await view() };
}

// Stands in for Amazon, answering in the shape its documentation shows.
function fakeAmazon(calls, { fail = false } = {}) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body, headers: options.headers });
    if (fail) return new Response('no', { status: 429 });
    if (url.endsWith('/auth/o2/token')) return Response.json({ access_token: 'tok', expires_in: 3600 });
    return Response.json({ itemsResult: { items: body.itemIds.map((asin) => ({
      asin,
      images: { primary: { large: { url: `https://m.media-amazon.com/images/I/${asin}.jpg` } } },
      offersV2: { listings: [
        { isBuyBoxWinner: false, price: { money: { amount: 99, currency: 'USD' } } },
        { isBuyBoxWinner: true, price: { money: { amount: 37.5, currency: 'USD' } } },
      ] },
    })) } });
  };
}

test('prices are rounded sensibly', () => {
  assert.deepEqual([4.99, 12.5, 39.96, 109.96, 239].map(roughly), [5, 15, 40, 110, 250]);
});

test('approximate prices show only when switched on', async () => {
  const on = (await shown(env({ APPROX_PRICES: 'on' }))).first.list.items[0];
  assert.deepEqual([on.priceText, on.price], ['About $40', 40]);
  const off = (await shown(env({ APPROX_PRICES: 'off' }))).first.list.items[0];
  assert.equal(off.priceText, undefined);
});

test('reads the product id from Amazon addresses only', () => {
  assert.equal(asinOf('https://www.amazon.com/Some-Name/dp/B09B2SBHQK/ref=x?psc=1'), 'B09B2SBHQK');
  assert.equal(asinOf('https://www.amazon.com/gp/product/B09B2SBHQK'), 'B09B2SBHQK');
  assert.equal(asinOf('https://notamazon.com/dp/B09B2SBHQK'), null);
});

test("with API keys, Amazon's own price and photo replace the estimate", async () => {
  const calls = [];
  const e = env({ APPROX_PRICES: 'on', AMAZON_CLIENT_ID: 'id-1', AMAZON_CLIENT_SECRET: 's', fetch: fakeAmazon(calls) });
  const { first, view } = await shown(e, 23);
  const item = first.list.items[0];
  assert.equal(item.price, 37.5);
  assert.match(item.priceText, /^\$37\.50 as of .+ UTC$/);
  assert.match(item.image, /media-amazon/);
  assert.match(first.priceNote, /accurate as of/);

  const lookups = calls.filter((c) => c.url.endsWith('getItems'));
  assert.deepEqual(lookups.map((c) => c.body.itemIds.length), [10, 10, 3]);
  assert.equal(lookups[0].headers.Authorization, 'Bearer tok');
  assert.equal(lookups[0].body.partnerTag, 'ours-20');

  const before = calls.length;
  await view();
  assert.equal(calls.length, before, 'a second view uses the saved answer');
});

test('if Amazon fails, the list still loads with the estimate', async () => {
  const e = env({ APPROX_PRICES: 'on', AMAZON_CLIENT_ID: 'id-2', AMAZON_CLIENT_SECRET: 's', fetch: fakeAmazon([], { fail: true }) });
  const { first } = await shown(e);
  assert.equal(first.list.items[0].priceText, 'About $40');
});
