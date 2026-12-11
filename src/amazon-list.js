// Reads a public Amazon wishlist for its gifts: real product links, pictures and
// prices. Like the product-page lookup it only runs when AMAZON_LOOKUP is "on",
// and Amazon's terms don't allow it.
import { BROWSER, decode, fetchPage } from './preview.js';
import { Invalid } from './validate.js';

const MAX_PAGES = 10;
const MAX_ITEMS = 100;

export function wishlistId(value) {
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new Invalid("That doesn't look like a link"); }
  const id = url.pathname.match(/^\/(?:hz\/wishlist\/ls|gp\/registry\/wishlist|registry\/wishlist)\/([A-Z0-9]{8,20})\/?$/i)?.[1];
  if (!/(^|\.)amazon\.com$/.test(url.hostname) || !id) throw new Invalid("That doesn't look like an Amazon wishlist link. It looks like amazon.com/hz/wishlist/ls/…");
  return id.toUpperCase();
}

// "Mini Cordless Curling Iron USB Rechargeable 3 Setting Temp | 200 Million Negative Ion…"
// becomes something a person would write. The full title stays in the Amazon link.
function shortName(title, brand) {
  let name = title.split(/\s[|–—-]\s|,\s|\s\(/)[0].trim();
  if (name.length < 12) name = title;
  if (name.length > 70) name = `${name.slice(0, 70).replace(/\s+\S*$/, '')}`;
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = `${brand} ${name}`;
  return name.slice(0, 120);
}

export function parseWishlist(html) {
  const items = [];
  const seen = new Set();
  for (const [, tag, block] of html.matchAll(/(<li\b[^>]*\sdata-itemid="[^"]*"[^>]*>)([\s\S]*?)(?=<li\b[^>]*\sdata-itemid=|$)/gi)) {
    const asin = block.match(/id="itemName_[^"]*"[^>]*\shref="[^"]*?\/dp\/([A-Z0-9]{10})/i)?.[1]?.toUpperCase();
    const title = decode(block.match(/id="itemName_[^"]*"[^>]*\stitle="([^"]*)"/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    if (!asin || !title || seen.has(asin)) continue;
    seen.add(asin);

    const byline = decode(block.match(/id="item-byline-[^"]*"[^>]*>\s*([^<]+)/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const brand = byline.match(/^by\s+(.+?)(?:\s*\(|$)/i)?.[1]?.trim();
    const kind = byline.match(/\(([^)]+)\)\s*$/)?.[1];
    const price = Number(tag.match(/data-price="([^"]*)"/i)?.[1]);
    const picture = block.match(/<img[^>]*\ssrc="(https:\/\/[^"]*media-amazon\.com\/images\/I\/[^"]+)"/i)?.[1];
    items.push({
      name: shortName(title, brand && !/^(unknown|generic)$/i.test(brand) ? brand : undefined),
      fullName: title.slice(0, 300),
      category: kind && !/binding|paperback|hardcover|kindle|audio|unknown|dvd|blu-ray|cd$/i.test(kind) ? kind.slice(0, 60) : undefined,
      price: price > 0 && price < 1e6 ? price : undefined,
      image: picture?.replace(/\._[A-Z0-9,_]+_\./, '._SX342_.'),
      links: [{ store: 'Amazon', url: `https://www.amazon.com/dp/${asin}` }],
    });
  }
  const next = html.match(/"lastEvaluatedKey":"([^"]+)","showMoreUrl":"([^"]*)"/);
  return { items, next: next && { key: next[1], path: decode(next[2]) } };
}

export async function readWishlist(env, value) {
  const id = wishlistId(value);
  let url = `https://www.amazon.com/hz/wishlist/ls/${id}?type=wishlist`;
  const items = [];
  const seen = new Set();
  let partial = false;
  for (let page = 0; page < MAX_PAGES && url; page++) {
    let got = null;
    try { got = await fetchPage(env, url, BROWSER); } catch (error) { if (error instanceof Invalid) throw error; }
    if (!got) { partial = page > 0; if (page === 0) throw new Invalid("Couldn't read that Amazon list. Amazon may be busy: try again in a minute."); break; }
    const { items: more, next } = parseWishlist(got.html);
    for (const item of more) {
      const asin = item.links[0].url.slice(-10);
      if (!seen.has(asin) && items.length < MAX_ITEMS) { seen.add(asin); items.push(item); }
    }
    url = next && items.length < MAX_ITEMS ? new URL(next.path.replace(/paginationToken=[^&]*/, `paginationToken=${encodeURIComponent(next.key)}`), 'https://www.amazon.com').href : null;
    if (next && !url) partial = true;
  }
  if (!items.length) throw new Invalid("Couldn't find any gifts on that Amazon list. It may be private, empty, or the link may be wrong.");
  return { items, partial };
}
