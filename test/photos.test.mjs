import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import worker from '../src/worker.js';

const env = (extra) => ({ DB: database(':memory:'), ASSETS: assets, ...extra });
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

const send = (e, method, path, body, key) => worker.fetch(new Request(`https://wish.test${path}`, {
  method, body, headers: key ? { Authorization: `Bearer ${key}` } : {},
}), e);
const upload = async (e, bytes = JPEG) => {
  const response = await send(e, 'POST', '/api/images', bytes);
  return { status: response.status, ...(await response.json()) };
};
const listWith = (image) => JSON.stringify({ title: 'T', items: [{ name: 'x', ...(image && { image }) }] });
const make = async (e, image) => (await send(e, 'POST', '/api/lists', listWith(image))).json();
const exists = async (e, image) => (await send(e, 'GET', image)).status === 200;

test('an uploaded photo can be used on a list and is served back unchanged', async () => {
  const e = env();
  const { status, image } = await upload(e);
  assert.equal(status, 201);
  const made = await make(e, image);
  assert.equal((await (await send(e, 'GET', `/api/lists/${made.id}`)).json()).list.items[0].image, image);
  const served = await send(e, 'GET', image);
  assert.equal(served.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await served.arrayBuffer()), JPEG);
});

test('only real, small images are accepted', async () => {
  const e = env();
  assert.equal((await upload(e, new TextEncoder().encode('<svg onload="alert(1)"/>'))).status, 400);
  const huge = new Uint8Array(200_001);
  huge.set(JPEG);
  assert.equal((await upload(e, huge)).status, 400);
});

test('other relative picture addresses are still refused', async () => {
  const response = await send(env(), 'POST', '/api/lists', listWith('/api/admin/reports'));
  assert.equal(response.status, 400);
});

test('replacing a photo or deleting the list removes it', async () => {
  const e = env();
  const first = (await upload(e)).image;
  const second = (await upload(e)).image;
  const made = await make(e, first);
  await send(e, 'PUT', `/api/lists/${made.id}`, listWith(second), made.editKey);
  assert.equal(await exists(e, first), false);
  assert.equal(await exists(e, second), true);
  await send(e, 'DELETE', `/api/lists/${made.id}`, undefined, made.editKey);
  assert.equal(await exists(e, second), false);
});

test("one list can't delete another list's photo", async () => {
  const e = env();
  const { image } = await upload(e);
  await make(e, image);
  const copycat = await make(e, image);
  await send(e, 'DELETE', `/api/lists/${copycat.id}`, undefined, copycat.editKey);
  assert.equal(await exists(e, image), true);
});

test('an uploaded photo stays visible with affiliate links on', async () => {
  const e = env({ AMAZON_TAG: 'ours-20' });
  const { image } = await upload(e);
  const body = JSON.stringify({ title: 'T', items: [{ name: 'x', image, links: [{ store: 'Amazon', url: 'https://www.amazon.com/dp/B000000000' }] }] });
  const made = await (await send(e, 'POST', '/api/lists', body)).json();
  const shown = await (await send(e, 'GET', `/api/lists/${made.id}?view`)).json();
  assert.equal(shown.list.items[0].image, image);
});
