'use strict';

// Reads the list a chatbot gave someone to paste. It finds the JSON inside
// whatever else got copied, and tidies it so the editor and server accept it.
(() => {
  const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);
  const drop = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined));

  function webUrl(value, httpsOnly) {
    try {
      const url = new URL(value);
      const ok = url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:');
      return ok && url.href.length <= 600 ? url.href : undefined;
    } catch {
      return undefined;
    }
  }

  // One emoji, never a word (an agent once sent " spatula").
  function emoji(value) {
    const glyph = text(value, 12);
    return glyph && /\p{Extended_Pictographic}/u.test(glyph) && !/[A-Za-z0-9]/.test(glyph) ? glyph : undefined;
  }

  function amount(value) {
    const n = typeof value === 'string' && value.trim() ? Number(value.replace(/[$,\s]/g, '')) : value;
    return typeof n === 'number' && n >= 0 && n < 1e6 ? n : undefined;
  }

  function link(raw) {
    const url = webUrl(typeof raw === 'string' ? raw : raw?.url);
    if (!url) return null;
    const host = new URL(url).hostname.replace(/^www\./, '');
    const store = text(raw.store, 40) ?? (/(^|\.)amazon\./.test(host) ? 'Amazon' : host.slice(0, 40));
    return drop({ store, url, price: text(raw.price, 20) });
  }

  function gift(raw) {
    const name = text(raw?.name, 120);
    if (!name) return null;
    return drop({
      id: typeof raw.id === 'string' && /^[a-z0-9-]{1,48}$/i.test(raw.id) ? raw.id : undefined,
      name,
      category: text(raw.category, 60),
      group: text(raw.group, 80),
      price: amount(raw.price),
      priceText: text(raw.priceText, 30),
      image: webUrl(raw.image, true),
      glyph: emoji(raw.glyph),
      blurb: text(raw.blurb, 300),
      note: text(raw.note, 300),
      options: Array.isArray(raw.options) ? raw.options.map((o) => text(o, 80)).filter(Boolean).slice(0, 6) : undefined,
      shared: raw.shared === true ? true : undefined,
      got: typeof raw.got === 'boolean' ? raw.got : undefined,
      links: [raw.links ?? raw.url ?? raw.link].flat().map(link).filter(Boolean).slice(0, 5),
    });
  }

  function parse(source) {
    // As written first, then with the usual copy-and-paste damage undone.
    for (const attempt of [source, source.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1')]) {
      try { return JSON.parse(attempt); } catch { /* try the next one */ }
    }
    return null;
  }

  globalThis.readPasted = (pasted) => {
    const fenced = pasted.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    const body = fenced ?? pasted.slice(pasted.indexOf('{'), pasted.lastIndexOf('}') + 1);
    const data = parse(body.trim());
    const rows = Array.isArray(data) ? data : data?.items ?? (data?.name ? [data] : []);
    const items = (Array.isArray(rows) ? rows : []).map(gift).filter(Boolean).slice(0, 200);
    if (!items.length) throw new Error("Couldn't find a list in that. Copy the whole code box your chatbot gave you.");
    return drop({
      title: text(data.title, 80),
      occasion: text(data.occasion, 60),
      message: text(data.message, 300),
      theme: ['holiday', 'birthday', 'simple'].includes(data.theme) ? data.theme : undefined,
      sourceUrl: webUrl(data.sourceUrl, true),
      sourceLabel: text(data.sourceLabel, 60),
      color: ['forest', 'plum', 'navy', 'burgundy', 'teal', 'indigo', 'brown', 'charcoal'].includes(data.color) ? data.color : undefined,
      items,
    });
  };
})();
