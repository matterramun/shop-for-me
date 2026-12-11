// Checks a list sent by an agent and returns a clean copy. Errors name the
// exact field, so the agent can fix it and try again.

export const THEMES = ['holiday', 'birthday', 'simple'];
// Header colors a list can choose. Only these, so the header text always has enough
// contrast. The colors themselves are in public/styles.css (checked by a test).
export const COLORS = ['forest', 'plum', 'navy', 'burgundy', 'teal', 'indigo', 'brown', 'charcoal'];
export const MAX_ITEMS = 200;
const MAX_GROUP = 10;
export const PHOTO = /^\/img\/([a-f0-9]{32})$/; // a photo uploaded to this site

export class Invalid extends Error {}

// A gift's stand-in picture: one emoji, never a word.
export const isEmoji = (value) => /\p{Extended_Pictographic}/u.test(value) && !/[A-Za-z0-9]/.test(value);
const fail = (message) => { throw new Invalid(message); };

function object(value, path, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${path} must be an object`);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) fail(`${path} has an unknown field "${unknown}". Allowed: ${allowed.join(', ')}`);
  return value;
}

function text(value, path, max, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) fail(`${path} is required`);
    return undefined;
  }
  if (typeof value !== 'string') fail(`${path} must be text`);
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (!clean && required) fail(`${path} is required`);
  if (clean.length > max) fail(`${path} is longer than ${max} characters`);
  return clean || undefined;
}

function emoji(value, path) {
  const glyph = text(value, path, 12);
  if (glyph !== undefined && !isEmoji(glyph)) fail(`${path} must be one emoji, like "🫖", not a word. Leave it out if unsure`);
  return glyph;
}

function list(value, path, max) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(`${path} must be an array`);
  if (value.length > max) fail(`${path} has more than ${max} entries`);
  return value;
}

// Only web addresses: anything else (javascript:, data:) could run code on the page.
function url(value, path, { required = false, httpsOnly = false } = {}) {
  const clean = text(value, path, 600, required);
  if (!clean) return undefined;
  let parsed;
  try { parsed = new URL(clean); } catch { fail(`${path} is not a valid URL`); }
  const ok = parsed.protocol === 'https:' || (!httpsOnly && parsed.protocol === 'http:');
  if (!ok) fail(`${path} must start with https://`);
  return parsed.href;
}

function price(value, path) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !(value >= 0 && value < 1e6)) fail(`${path} must be a number, like 24.99`);
  return value;
}

const drop = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';

export function cleanList(input) {
  object(input, 'list', ['title', 'occasion', 'message', 'theme', 'color', 'sourceUrl', 'sourceLabel', 'items']);
  const theme = input.theme ?? 'simple';
  if (!THEMES.includes(theme)) fail(`theme must be one of: ${THEMES.join(', ')}`);
  if (input.color !== undefined && !COLORS.includes(input.color)) fail(`color must be one of: ${COLORS.join(', ')}`);

  const rawItems = list(input.items, 'items', MAX_ITEMS);
  if (!rawItems.length) fail('items needs at least one entry');

  const ids = new Set();
  // Ids given by the caller are reserved first, so generated ones never collide with them.
  rawItems.forEach((raw, i) => {
    if (raw?.id === undefined) return;
    if (typeof raw.id !== 'string' || !/^[a-z0-9-]{1,48}$/i.test(raw.id)) fail(`items[${i}].id may only use letters, numbers and dashes`);
    if (ids.has(raw.id)) fail(`items[${i}].id "${raw.id}" is used twice`);
    ids.add(raw.id);
  });

  const groupSizes = new Map();
  const items = rawItems.map((raw, i) => {
    const at = `items[${i}]`;
    object(raw, at, ['id', 'name', 'category', 'group', 'price', 'priceText', 'image', 'glyph', 'blurb', 'note', 'options', 'links', 'shared', 'got']);
    const name = text(raw.name, `${at}.name`, 120, true);

    let id = raw.id;
    if (id === undefined) {
      id = slug(name);
      for (let n = 2; ids.has(id); n++) id = `${slug(name)}-${n}`;
      ids.add(id);
    }

    const group = text(raw.group, `${at}.group`, 80);
    if (group) {
      groupSizes.set(group, (groupSizes.get(group) ?? 0) + 1);
      if (groupSizes.get(group) > MAX_GROUP) fail(`group "${group}" has more than ${MAX_GROUP} items`);
    }

    const links = list(raw.links, `${at}.links`, 5).map((link, j) => {
      const path = `${at}.links[${j}]`;
      object(link, path, ['store', 'url', 'price']);
      return drop({
        store: text(link.store, `${path}.store`, 40, true),
        url: url(link.url, `${path}.url`, { required: true }),
        price: text(link.price, `${path}.price`, 20),
      });
    });

    for (const flag of ['shared', 'got']) {
      if (raw[flag] !== undefined && typeof raw[flag] !== 'boolean') fail(`${at}.${flag} must be true or false`);
    }

    return drop({
      id,
      name,
      category: text(raw.category, `${at}.category`, 60),
      group,
      price: price(raw.price, `${at}.price`),
      priceText: text(raw.priceText, `${at}.priceText`, 30),
      image: PHOTO.test(raw.image) ? raw.image : url(raw.image, `${at}.image`, { httpsOnly: true }),
      glyph: emoji(raw.glyph, `${at}.glyph`),
      blurb: text(raw.blurb, `${at}.blurb`, 300),
      note: text(raw.note, `${at}.note`, 300),
      options: raw.options ? list(raw.options, `${at}.options`, 6).map((o, j) => text(o, `${at}.options[${j}]`, 80, true)) : undefined,
      links,
      shared: raw.shared || undefined,
      got: raw.got || undefined,
    });
  });

  return drop({
    title: text(input.title, 'title', 80, true),
    occasion: text(input.occasion, 'occasion', 60),
    message: text(input.message, 'message', 300),
    theme,
    color: input.color,
    sourceUrl: url(input.sourceUrl, 'sourceUrl'),
    sourceLabel: text(input.sourceLabel, 'sourceLabel', 60),
    items,
  });
}
