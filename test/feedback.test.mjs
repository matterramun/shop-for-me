import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assets, database } from '../dev/serve.mjs';
import worker, { DAILY_LIMITS } from '../src/worker.js';

const env = () => ({ DB: database(':memory:'), ASSETS: assets, ADMIN_KEY: 'boss' });

const send = (e, body) => worker.fetch(new Request('https://wish.test/api/feedback', { method: 'POST', body: JSON.stringify(body) }), e);
const inbox = (e, key) => worker.fetch(new Request('https://wish.test/api/admin/feedback', { headers: key ? { Authorization: `Bearer ${key}` } : {} }), e);

test('feedback reaches the inbox, which only the owner can read', async () => {
  const e = env();
  assert.equal((await send(e, { message: ' Add dark mode ', contact: 'a@example.com', page: '/l/demo' })).status, 200);
  assert.equal((await inbox(e)).status, 403);
  assert.equal((await inbox(e, 'guess')).status, 403);
  const { feedback } = await (await inbox(e, 'boss')).json();
  assert.deepEqual([feedback[0].message, feedback[0].contact, feedback[0].page], ['Add dark mode', 'a@example.com', '/l/demo']);
});

test('empty or odd messages are refused', async () => {
  const e = env();
  for (const body of [{}, { message: '   ' }, { message: 42 }, null]) assert.equal((await send(e, body)).status, 400);
});

test('feedback is limited per visitor per day', async () => {
  const e = env();
  for (let i = 0; i < DAILY_LIMITS.feedback; i++) assert.equal((await send(e, { message: 'hi' })).status, 200);
  assert.equal((await send(e, { message: 'hi' })).status, 429);
});
