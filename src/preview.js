// "Paste a link": reads a product page and suggests a name, picture and price.
import { Invalid } from './validate.js';

const MAX_PAGE = 1_500_000;
const PRIVATE_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home', '.arpa', '.ts.net'];

// The server fetches whatever a stranger pastes, so only allow ordinary public
// websites: no IP addresses, internal names, odd ports or logins.
export function publicUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Invalid("That isn't a web address"); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const ok = ['http:', 'https:'].includes(url.protocol) && !url.port && !url.username && !url.password
    && host.includes('.') && !host.startsWith('[') && !/^[\d.]+$/.test(host)
    && !PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!ok) throw new Invalid("That address can't be looked up");
  return url;
}

export async function fetchPage(env, start, headers = { 'User-Agent': 'Mozilla/5.0 (compatible; WishlistPreview/1.0)', Accept: 'text/html' }) {
  const get = env.fetch ?? fetch;
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    url = publicUrl(url);
    await env.checkHost?.(url.hostname); // the local runner also checks where the name points
    const response = await get(url.href, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers,
    });
    const next = response.status >= 300 && response.status < 400 && response.headers.get('Location');
    if (next) {
      url = new URL(next, url).href;
      continue;
    }
    if (!response.ok || !response.headers.get('Content-Type')?.includes('html') || !response.body) return null;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    while (html.length < MAX_PAGE) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    reader.cancel().catch(() => {});
    return { html: html.slice(0, MAX_PAGE), url };
  }
  return null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = (text) => text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
});

function metaTags(html) {
  const tags = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]{0,2000}>/gi)) {
    const attrs = {};
    for (const [, key, double, single] of tag.matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      attrs[key.toLowerCase()] = double ?? single;
    }
    const name = (attrs.property ?? attrs.name ?? attrs.itemprop)?.toLowerCase();
    if (name && attrs.content) tags[name] ??= decode(attrs.content);
  }
  return tags;
}

// The "Product" block most shops include for search engines.
function productData(html) {
  for (const [, body] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(body); } catch { continue; }
    const queue = [data];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      if ([node['@type']].flat().includes('Product')) return node;
      queue.push(...(Array.isArray(node) ? node : [node['@graph']].flat()));
    }
  }
  return {};
}

// Shops without a product picture often share a logo, a banner or a row of payment
// cards instead. Those are worse than no picture, so skip them by file name.
const NOT_A_PRODUCT = /(^|[_.-])(cards?|payments?|logos?|banners?|placeholder|no-?image|icons?|sprites?|favicon|badges?)([_.-]|$)/i;
const looksGeneric = (url) => NOT_A_PRODUCT.test(decodeURIComponent(url.pathname.split('/').pop() ?? '').replace(/\.[a-z0-9]+$/i, ''));

export function parseProduct(html, pageUrl) {
  const meta = metaTags(html);
  const product = productData(html);
  const offer = [product.offers].flat()[0] ?? {};

  const name = [product.name, meta['og:title'], decode(html.match(/<title[^>]*>([^<]*)</i)?.[1] ?? '')]
    .find((v) => typeof v === 'string' && v.trim());

  const picture = [product.image].flat()[0];
  let image;
  try {
    const found = (typeof picture === 'string' ? picture : picture?.url) ?? meta['og:image'];
    const full = found && new URL(found, pageUrl);
    if (full) {
      full.protocol = 'https:';
      if (full.href.length <= 600 && !looksGeneric(full)) image = full.href;
    }
  } catch { /* no usable picture */ }

  // The page shows dollars, so skip prices in other currencies.
  const currency = offer.priceCurrency ?? meta['product:price:currency'] ?? meta['og:price:currency'] ?? meta.pricecurrency;
  const amount = Number(String(offer.price ?? offer.lowPrice ?? meta['product:price:amount'] ?? meta['og:price:amount'] ?? meta.price ?? '').replace(/,/g, ''));
  const price = amount > 0 && amount < 1e6 && (!currency || currency === 'USD') ? amount : undefined;

  return {
    name: name?.replace(/\s+/g, ' ').trim().slice(0, 120),
    image,
    price,
    store: (meta['og:site_name'] ?? pageUrl.hostname.replace(/^www\./, '')).slice(0, 40),
  };
}

// Title, picture and price from an Amazon product page (the shapes it has used for
// years). Returns nothing when Amazon shows a robot check instead of the product.
export function parseAmazon(html) {
  const title = decode(html.match(/id="productTitle"[^>]*>\s*([^<]+)/)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  let image;
  try {
    const sizes = JSON.parse(decode(html.match(/id="landingImage"[^>]*data-a-dynamic-image="([^"]+)"/)?.[1] ?? '{}'));
    // The largest picture up to about 700 pixels wide: sharp enough, and small to load.
    const [best] = Object.entries(sizes).filter(([u]) => new URL(u).hostname.endsWith('media-amazon.com'))
      .sort(([, a], [, b]) => (a[0] > 700) - (b[0] > 700) || b[0] - a[0]);
    image = best?.[0];
  } catch { /* no picture */ }
  const amount = Number((html.match(/class="a-offscreen">\s*\$([0-9][0-9,]*\.?[0-9]*)/)?.[1] ?? '').replace(/,/g, ''));
  if (!title && !image) return null;
  return { name: title.slice(0, 120) || undefined, image, price: amount > 0 && amount < 1e6 ? amount : undefined };
}

export const BROWSER = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml',
};

export async function preview(env, value) {
  const url = publicUrl(value);
  const store = url.hostname.replace(/^www\./, '').slice(0, 40);

  // Amazon's terms forbid reading its pages automatically. The address itself
  // usually holds the product name and ID.
  if (/(^|\.)(amazon\.[a-z.]+|amzn\.to|a\.co)$/.test(url.hostname)) {
    const [, slug, asin] = url.pathname.match(/^(?:\/([^/]+))?\/(?:dp|gp\/product)\/([A-Z0-9]{10})/) ?? [];
    let name;
    try { name = slug && decodeURIComponent(slug).replace(/-+/g, ' ').slice(0, 120); } catch { /* odd address */ }
    const clean = asin ? `https://${url.hostname}/dp/${asin}` : url.href;
    // Optional, and Amazon's terms don't allow it: a lookup of the product page itself.
    if (asin && env.AMAZON_LOOKUP === 'on' && /(^|\.)amazon\.com$/.test(url.hostname)) {
      let found = null;
      try {
        const page = await fetchPage(env, clean, BROWSER);
        found = page && parseAmazon(page.html);
      } catch (error) {
        if (error instanceof Invalid) throw error;
      }
      if (found) return { ...found, store: 'Amazon', url: clean };
    }
    return {
      name,
      store: 'Amazon',
      url: clean,
      note: "Couldn't read that Amazon page. Check the name, then add a price and a picture.",
    };
  }

  let page = null;
  try {
    page = await fetchPage(env, url.href);
  } catch (error) {
    if (error instanceof Invalid) throw error;
    // timeouts and network errors fall through to the note below
  }
  if (!page) return { store, url: url.href, note: "That shop didn't let us read the page. Type the details in." };
  return { ...parseProduct(page.html, page.url), url: url.href };
}
