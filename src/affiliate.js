// Adds the site's Amazon affiliate tag to links as a list is shown. The stored
// list is never changed, so the tag can be changed or removed at any time.
//
// Amazon's program rules only allow prices and product pictures that come from
// its own API. With the API set up (see amazon.js) those are shown. Without it,
// Amazon pictures are left off, and prices are too unless `approximate` is on.
// Approximate prices go against those rules: the site owner chose to show them.
import { asinOf } from './amazon.js';

//
// The "As an Amazon Associate" notice is on the home page (public/index.html);
// list pages with tagged links get a short line in the footer.

// Wording required by Amazon wherever its API prices are shown.
export const PRICE_NOTE = 'Product prices and availability are accurate as of the date/time indicated and are subject to change. Any price and availability information displayed on Amazon.com at the time of purchase will apply to the purchase of this product.';

const hostOf = (url) => {
  try { return new URL(url).hostname; } catch { return ''; }
};
const isAmazonLink = (url) => /(^|\.)amazon\.com$/.test(hostOf(url));
const isAmazonImage = (url) => /(^|\.)(amazon\.com|media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com)$/.test(hostOf(url));

export const amazonIds = (list) => list.items.flatMap((item) => item.links.map((l) => asinOf(l.url)).filter(Boolean));

// $39.96 becomes 40, $109.96 becomes 110, $239 becomes 250.
export function roughly(price) {
  const step = price < 50 ? 5 : price < 200 ? 10 : 25;
  return Math.max(step, Math.round(price / step) * step);
}

const when = (time) => new Date(time).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function withAffiliate(list, tag, { approximate = false, products = new Map() } = {}) {
  if (!tag) return { list };
  let tagged = false;
  let livePrices = false;
  const items = list.items.map((item) => {
    if (!item.links.some((link) => isAmazonLink(link.url))) return item;
    tagged = true;
    const links = item.links.map((link) => {
      if (!isAmazonLink(link.url)) return link;
      const url = new URL(link.url);
      url.searchParams.set('tag', tag); // replaces anyone else's tag
      const { price, ...rest } = link;
      return { ...rest, url: url.href };
    });
    const { price, priceText, image, ...rest } = item;
    const live = products.get(item.links.map((l) => asinOf(l.url)).find(Boolean));

    let shown = {};
    if (live?.price !== undefined) {
      livePrices = true;
      shown = { price: live.price, priceText: `$${live.price.toFixed(2)} as of ${when(live.fetched)} UTC` };
    } else if (approximate && price !== undefined && price > 0) {
      shown = { price: roughly(price), priceText: `About $${roughly(price)}` };
    }
    const picture = live?.image ?? (image && !isAmazonImage(image) ? image : undefined);
    return { ...rest, links, ...shown, ...(picture && { image: picture }) };
  });
  return { list: { ...list, items }, ...(tagged && { affiliate: true }), ...(livePrices && { priceNote: PRICE_NOTE }) };
}
