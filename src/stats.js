// Visitor counts without tracking people. We keep one number per day, per page,
// per referring site: no addresses, no cookies, no list ids, nothing per visitor.

const BOT = /bot|crawl|spider|slurp|preview|headless|facebookexternalhit/i;
const INTERNAL = '(this site)';

// Only these page names are ever stored, so strangers can't fill the table.
export function pageName(path) {
  if (path === '/') return 'home';
  if (path === '/edit') return 'edit';
  if (path === '/feedback') return 'feedback';
  if (path === '/l/demo') return 'demo';
  if (/^\/l\/[a-z0-9-]+$/.test(path)) return 'list';
  return null;
}

// "https://www.google.com/search?q=x" becomes "google.com". Nothing else is kept.
export function referrerName(ref, ownHost) {
  try {
    const url = new URL(ref);
    if (!/^https?:$/.test(url.protocol)) return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '').slice(0, 60);
    return host === ownHost.replace(/^www\./, '') ? INTERNAL : host;
  } catch { return ''; }
}

export async function count(env, page, ref = '') {
  const day = new Date().toISOString().slice(0, 10);
  try {
    await env.DB.prepare(
      'INSERT INTO hits (day, page, ref, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, page, ref) DO UPDATE SET n = n + 1',
    ).bind(day, page, ref).run();
  } catch (error) {
    console.error('stats', error); // counting must never break the page
  }
}

export const looksLikeBot = (request) => BOT.test(request.headers.get('User-Agent') ?? '');

export async function report(env, days) {
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const { results: pages } = await env.DB.prepare(
    'SELECT day, page, SUM(n) AS n FROM hits WHERE day >= ? GROUP BY day, page ORDER BY day',
  ).bind(since).all();
  const { results: referrers } = await env.DB.prepare(
    "SELECT ref, SUM(n) AS n FROM hits WHERE day >= ? AND ref <> '' AND ref <> ? AND page NOT LIKE 'event:%' GROUP BY ref ORDER BY n DESC LIMIT 15",
  ).bind(since, INTERNAL).all();
  return { since, pages, referrers };
}
