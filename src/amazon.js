// Real prices and photos from Amazon's Creators API. Does nothing until
// AMAZON_CLIENT_ID and AMAZON_CLIENT_SECRET are set.
// Docs: https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction

const TOKEN_URL = 'https://api.amazon.com/auth/o2/token'; // North America
const ITEMS_URL = 'https://creatorsapi.amazon/catalog/v1/getItems';
const MARKETPLACE = 'www.amazon.com';
const HOUR = 3_600_000;

export function asinOf(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!/(^|\.)amazon\.com$/.test(url.hostname)) return null;
  return url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/)?.[1] ?? null;
}

async function post(env, url, headers, body) {
  const response = await (env.fetch ?? fetch)(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Amazon answered ${response.status} for ${url}`);
  return response.json();
}

const tokens = new Map(); // one token lasts an hour
async function accessToken(env) {
  const saved = tokens.get(env.AMAZON_CLIENT_ID);
  if (saved && saved.expires > Date.now()) return saved.value;
  const reply = await post(env, TOKEN_URL, {}, {
    grant_type: 'client_credentials',
    client_id: env.AMAZON_CLIENT_ID,
    client_secret: env.AMAZON_CLIENT_SECRET,
    scope: 'creatorsapi::default',
  });
  tokens.set(env.AMAZON_CLIENT_ID, { value: reply.access_token, expires: Date.now() + (reply.expires_in - 60) * 1000 });
  return reply.access_token;
}

function read(item) {
  const listings = item.offersV2?.listings ?? [];
  const money = (listings.find((l) => l.isBuyBoxWinner) ?? listings[0])?.price?.money;
  return {
    price: money?.currency === 'USD' ? money.amount : undefined,
    image: item.images?.primary?.large?.url,
  };
}

// Returns a Map of ASIN to {price, image, fetched}. Answers are reused for an
// hour; Amazon allows at most a day. Anything that fails is simply left out.
export async function amazonProducts(env, asins) {
  const found = new Map();
  if (!env.AMAZON_CLIENT_ID || !env.AMAZON_CLIENT_SECRET || !asins.length) return found;
  const now = Date.now();
  const { results } = await env.DB.prepare('SELECT asin, data, fetched FROM amazon WHERE fetched > ? AND asin IN (SELECT value FROM json_each(?))')
    .bind(now - HOUR, JSON.stringify(asins)).all();
  for (const row of results) found.set(row.asin, { ...JSON.parse(row.data), fetched: row.fetched });

  const missing = [...new Set(asins)].filter((asin) => !found.has(asin));
  const fresh = [];
  try {
    for (let i = 0; i < missing.length; i += 10) {
      const batch = missing.slice(i, i + 10); // the most one request allows
      const reply = await post(env, ITEMS_URL, {
        Authorization: `Bearer ${await accessToken(env)}`,
        'x-marketplace': MARKETPLACE,
      }, {
        itemIds: batch,
        itemIdType: 'ASIN',
        marketplace: MARKETPLACE,
        partnerTag: env.AMAZON_TAG,
        resources: ['images.primary.large', 'offersV2.listings.price', 'offersV2.listings.isBuyBoxWinner'],
      });
      const byAsin = new Map((reply.itemsResult?.items ?? []).map((item) => [item.asin, read(item)]));
      // Products Amazon doesn't return are remembered too, so we don't keep asking.
      for (const asin of batch) fresh.push({ asin, data: byAsin.get(asin) ?? {} });
    }
  } catch (error) {
    console.error(error.message);
  }

  if (fresh.length) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM amazon WHERE fetched < ?').bind(now - 24 * HOUR),
      env.DB.prepare(`INSERT INTO amazon (asin, data, fetched)
        SELECT json_extract(value, '$.asin'), json_extract(value, '$.data'), ? FROM json_each(?) WHERE true
        ON CONFLICT (asin) DO UPDATE SET data = excluded.data, fetched = excluded.fetched`).bind(now, JSON.stringify(fresh)),
    ]);
    for (const { asin, data } of fresh) found.set(asin, { ...data, fetched: now });
  }
  return found;
}
