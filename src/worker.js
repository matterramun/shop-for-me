// Cloudflare Worker: the whole server. Page files in public/ are served by
// Cloudflare directly; only /api, /l/<id> and /agent.md reach this code.
import { amazonIds, withAffiliate } from './affiliate.js';
import { agentGuide } from './agent-guide.js';
import { amazonProducts } from './amazon.js';
import { readWishlist } from './amazon-list.js';
import { preview } from './preview.js';
import { addPhoto, keepPhotos, showPhoto } from './photos.js';
import { count, looksLikeBot, pageName, referrerName, report } from './stats.js';
import { cleanList, Invalid, PHOTO } from './validate.js';

const MAX_LIST_BYTES = 200_000;
const MAX_CONTRIBUTORS = 30;
// Per visitor, per day.
export const DAILY_LIMITS = { create: 10, preview: 100, report: 5, photo: 50, feedback: 5, wishlist: 10, hit: 300 };

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' },
});

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256 = async (value) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

async function readJson(request, limit) {
  if (Number(request.headers.get('Content-Length') ?? 0) > limit) throw new Invalid('Request is too large');
  const body = await request.text();
  if (body.length > limit) throw new Invalid('Request is too large');
  try { return JSON.parse(body); } catch { throw new Invalid('Body must be valid JSON'); }
}

const findList = (env, id) => env.DB.prepare('SELECT edit_hash, data FROM lists WHERE id = ?').bind(id).first();

async function withinLimit(request, env, action) {
  const who = await sha256(`${action}:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`);
  const day = new Date().toISOString().slice(0, 10);
  const { n } = await env.DB.prepare(
    'INSERT INTO limits (who, day, n) VALUES (?, ?, 1) ON CONFLICT (who, day) DO UPDATE SET n = n + 1 RETURNING n',
  ).bind(who, day).first();
  if (n === 1) await env.DB.prepare('DELETE FROM limits WHERE day < ?').bind(day).run();
  return n <= DAILY_LIMITS[action];
}

const tooMany = () => json(429, { error: 'Too many requests today. Please try again tomorrow.' });
const bearer = (request) => request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
// The site owner's key, set as the ADMIN_KEY secret. Used to remove reported lists.
const isAdmin = (request, env) => Boolean(env.ADMIN_KEY) && bearer(request) === env.ADMIN_KEY;

async function viewerKey(request) {
  const token = request.headers.get('X-Viewer') ?? '';
  return /^[A-Za-z0-9-]{16,64}$/.test(token) ? sha256(token) : null;
}

async function claimsView(env, listId, viewer) {
  const { results } = await env.DB.prepare('SELECT item_id, name, viewer FROM claims WHERE list_id = ? ORDER BY rowid').bind(listId).all();
  const claims = {};
  for (const row of results) (claims[row.item_id] ??= []).push({ name: row.name, mine: row.viewer === viewer });
  return claims;
}

// ---- Lists ------------------------------------------------------------------

async function createList(request, env, origin) {
  const list = cleanList(await readJson(request, MAX_LIST_BYTES));
  if (!(await withinLimit(request, env, 'create'))) return tooMany();
  const id = randomHex(8);
  const editKey = randomHex(24);
  await env.DB.prepare('INSERT INTO lists (id, edit_hash, data) VALUES (?, ?, ?)')
    .bind(id, await sha256(editKey), JSON.stringify(list)).run();
  await keepPhotos(env, id, list);
  await count(env, 'event:list created');
  const shareUrl = `${origin}/l/${id}`;
  // The key sits after "#", which browsers never send to the server or other sites.
  const editUrl = `${origin}/edit#${id}.${editKey}`;
  return json(201, { id, shareUrl, ownerUrl: `${shareUrl}?owner`, editUrl, editKey, items: list.items.length });
}

async function changeList(request, env, id, row) {
  const key = bearer(request);
  const allowed = (key && (await sha256(key)) === row.edit_hash) || (request.method === 'DELETE' && isAdmin(request, env));
  if (!allowed) return json(403, { error: 'Wrong or missing edit key' });

  if (request.method === 'DELETE') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM claims WHERE list_id = ?').bind(id),
      env.DB.prepare('DELETE FROM reports WHERE list_id = ?').bind(id),
      env.DB.prepare('DELETE FROM images WHERE list_id = ?').bind(id),
      env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(id),
    ]);
    return json(200, { deleted: true });
  }

  const list = cleanList(await readJson(request, MAX_LIST_BYTES));
  // Drop claims on items that are no longer on the list.
  const kept = new Set(list.items.map((i) => i.id));
  const gone = JSON.parse(row.data).items.filter((i) => !kept.has(i.id));
  await env.DB.batch([
    env.DB.prepare('UPDATE lists SET data = ?, updated = CURRENT_TIMESTAMP WHERE id = ?').bind(JSON.stringify(list), id),
    ...gone.map((i) => env.DB.prepare('DELETE FROM claims WHERE list_id = ? AND item_id = ?').bind(id, i.id)),
  ]);
  await keepPhotos(env, id, list);
  return json(200, { id, items: list.items.length });
}

// ---- Claims -----------------------------------------------------------------

async function addClaim(request, env, listId, list, viewer) {
  const body = await readJson(request, 1024);
  const item = list.items.find((i) => i.id === body?.id);
  const name = typeof body?.name === 'string' ? body.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 40) : '';
  if (!item) return json(400, { error: 'No such item' });
  if (!name) return json(400, { error: 'A name is required' });

  // The owner has marked this gift (or a "pick one" alternative) as already covered.
  const covered = item.got || (item.group && list.items.some((i) => i.group === item.group && i.got));
  if (covered) return json(409, { claims: await claimsView(env, listId, viewer) });

  // "Pick one" groups: nobody else may hold an alternative, and your own claim
  // on one moves to this item. The check and the insert are a single statement,
  // so two people can't both win.
  const alternatives = item.group ? list.items.filter((i) => i.group === item.group && i.id !== item.id).map((i) => i.id) : [];
  const marks = alternatives.map(() => '?').join(', ');
  const free = ['(SELECT COUNT(*) FROM claims WHERE list_id = ? AND item_id = ? AND viewer <> ?) < ?'];
  const freeArgs = [listId, item.id, viewer, item.shared ? MAX_CONTRIBUTORS : 1];
  if (alternatives.length) {
    free.push(`NOT EXISTS (SELECT 1 FROM claims WHERE list_id = ? AND viewer <> ? AND item_id IN (${marks}))`);
    freeArgs.push(listId, viewer, ...alternatives);
  }

  const statements = [
    env.DB.prepare(
      `INSERT INTO claims (list_id, item_id, viewer, name) SELECT ?, ?, ?, ? WHERE ${free.join(' AND ')}
       ON CONFLICT (list_id, item_id, viewer) DO UPDATE SET name = excluded.name`,
    ).bind(listId, item.id, viewer, name, ...freeArgs),
  ];
  if (alternatives.length) {
    statements.push(env.DB.prepare(
      `DELETE FROM claims WHERE list_id = ? AND viewer = ? AND item_id IN (${marks})
       AND EXISTS (SELECT 1 FROM claims WHERE list_id = ? AND item_id = ? AND viewer = ?)`,
    ).bind(listId, viewer, ...alternatives, listId, item.id, viewer));
  }
  const [inserted] = await env.DB.batch(statements);
  if (inserted.meta.changes) await count(env, 'event:gift claimed');
  return json(inserted.meta.changes ? 200 : 409, { claims: await claimsView(env, listId, viewer) });
}

async function claimsRoute(request, env, url, listId, list) {
  const viewer = await viewerKey(request);
  if (request.method === 'GET') return json(200, { claims: await claimsView(env, listId, viewer) });
  if (!viewer) return json(400, { error: 'Missing X-Viewer header' });
  if (request.method === 'POST') return addClaim(request, env, listId, list, viewer);
  if (request.method === 'DELETE') {
    const result = await env.DB.prepare('DELETE FROM claims WHERE list_id = ? AND item_id = ? AND viewer = ?')
      .bind(listId, url.searchParams.get('id') ?? '', viewer).run();
    return json(result.meta.changes ? 200 : 403, { claims: await claimsView(env, listId, viewer) });
  }
  return json(405, { error: 'Method not allowed' });
}

// ---- Reports ----------------------------------------------------------------

async function addReport(request, env, listId) {
  const body = await readJson(request, 2048);
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
  if (!reason) return json(400, { error: 'Tell us what is wrong' });
  if (!(await withinLimit(request, env, 'report'))) return tooMany();
  await env.DB.prepare('INSERT INTO reports (list_id, reason) VALUES (?, ?)').bind(listId, reason).run();
  return json(200, { reported: true });
}

// ---- Feedback ---------------------------------------------------------------

async function addFeedback(request, env) {
  const body = await readJson(request, 8192);
  const field = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const message = field(body?.message, 2000);
  if (!message) return json(400, { error: 'Write a message first' });
  if (!(await withinLimit(request, env, 'feedback'))) return tooMany();
  await env.DB.prepare('INSERT INTO feedback (message, contact, page) VALUES (?, ?, ?)')
    .bind(message, field(body.contact, 200), field(body.page, 100)).run();
  await count(env, 'event:feedback sent');
  return json(200, { sent: true });
}

// ---- Router -----------------------------------------------------------------

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = env.PUBLIC_URL || url.origin;

  if (path === '/agent.md') {
    return new Response(agentGuide(origin), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' } });
  }
  if (/^\/l\/[a-z0-9-]+$/.test(path)) return env.ASSETS.fetch(new Request(new URL('/list', url)));

  if (path === '/api/lists') {
    return request.method === 'POST' ? createList(request, env, origin) : json(405, { error: 'Use POST to create a list' });
  }

  if (path === '/api/images') {
    if (request.method !== 'POST') return json(405, { error: 'Use POST to upload a photo' });
    if (!(await withinLimit(request, env, 'photo'))) return tooMany();
    return json(201, { image: await addPhoto(request, env, randomHex(16)) });
  }

  const photo = path.match(PHOTO);
  if (photo) return (await showPhoto(env, photo[1])) ?? json(404, { error: 'No such photo' });

  if (path === '/api/preview') {
    if (!(await withinLimit(request, env, 'preview'))) return tooMany();
    return json(200, await preview(env, url.searchParams.get('url') ?? ''));
  }

  if (path === '/api/amazon-list') {
    if (env.AMAZON_LOOKUP !== 'on') return json(403, { error: "Importing an Amazon list isn't turned on on this site." });
    if (!(await withinLimit(request, env, 'wishlist'))) return tooMany();
    const read = await readWishlist(env, url.searchParams.get('url') ?? '');
    await count(env, 'event:amazon list imported');
    return json(200, read);
  }

  if (path === '/api/hit') {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });
    const body = await readJson(request, 1024).catch(() => null);
    const page = typeof body?.path === 'string' ? pageName(body.path) : null;
    if (page && !looksLikeBot(request) && (await withinLimit(request, env, 'hit'))) {
      await count(env, page, typeof body.ref === 'string' ? referrerName(body.ref, url.hostname) : '');
    }
    return new Response(null, { status: 204 });
  }

  if (path === '/api/admin/stats') {
    if (!isAdmin(request, env)) return json(403, { error: 'Not allowed' });
    return json(200, await report(env, Math.min(Math.max(Number(url.searchParams.get('days')) || 30, 1), 365)));
  }

  if (path === '/api/feedback') {
    return request.method === 'POST' ? addFeedback(request, env) : json(405, { error: 'Use POST to send feedback' });
  }

  if (path === '/api/admin/feedback') {
    if (!isAdmin(request, env)) return json(403, { error: 'Not allowed' });
    const { results } = await env.DB.prepare('SELECT message, contact, page, created FROM feedback ORDER BY rowid DESC LIMIT 200').bind().all();
    return json(200, { feedback: results });
  }

  if (path === '/api/admin/reports') {
    if (!isAdmin(request, env)) return json(403, { error: 'Not allowed' });
    const { results } = await env.DB.prepare('SELECT list_id, reason, created FROM reports ORDER BY rowid DESC LIMIT 100').bind().all();
    return json(200, { reports: results });
  }

  const match = path.match(/^\/api\/lists\/([a-z0-9-]+)(\/claims|\/report)?$/);
  if (match) {
    const [, id, sub] = match;
    const row = await findList(env, id);
    if (!row) return json(404, { error: 'No such list' });
    if (sub === '/claims') return claimsRoute(request, env, url, id, JSON.parse(row.data));
    if (sub === '/report') return request.method === 'POST' ? addReport(request, env, id) : json(405, { error: 'Method not allowed' });
    if (request.method === 'GET') {
      // "?view" is what the list page asks for. Without it you get the list
      // exactly as saved, which is what editing needs.
      const list = JSON.parse(row.data);
      if (!url.searchParams.has('view')) return json(200, { list });
      const products = env.AMAZON_TAG ? await amazonProducts(env, amazonIds(list)) : undefined;
      return json(200, withAffiliate(list, env.AMAZON_TAG, { approximate: env.APPROX_PRICES === 'on', products }));
    }
    if (request.method === 'PUT' || request.method === 'DELETE') return changeList(request, env, id, row);
    return json(405, { error: 'Method not allowed' });
  }

  return json(404, { error: 'Not found' });
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof Invalid) return json(400, { error: error.message });
      console.error(error);
      return json(500, { error: 'Something went wrong' });
    }
  },
};
