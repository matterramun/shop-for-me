'use strict';

const listId = location.pathname.split('/').pop();
document.querySelector('#feedback-link').href = `/feedback?from=/l/${encodeURIComponent(listId)}`;
let items = [];
let categories = [];
let groups = [];
let theme = 'simple';
const $ = (selector) => document.querySelector(selector);
const byId = (id) => items.find((i) => i.id === id);
const groupOf = (item) => groups.find((g) => g.id === item.group);
// The other items in an item's "pick one" group.
const alternatives = (item) => (groupOf(item)?.items ?? []).filter((id) => id !== item.id).map(byId);

// Storage can throw in private windows and some file:// contexts.
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`wishlist.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`wishlist.${key}`, JSON.stringify(value)); } catch { /* not persisted */ }
  },
};

// A random id for this browser, so only you can undo your own picks.
// (crypto.randomUUID is unavailable over plain http, getRandomValues is not.)
let viewer = store.get('viewer');
if (!viewer) {
  viewer = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  store.set('viewer', viewer);
}

const params = new URLSearchParams(location.search);
if (params.has('owner')) store.set(`owner.${listId}`, true);

const state = {
  category: '',
  claims: {},
  owner: store.get(`owner.${listId}`, false), // hides who's buying what
};

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const claimsFor = (id) => (state.owner ? [] : state.claims[id] ?? []);
const isMine = (id) => claimsFor(id).some((c) => c.mine);
const otherNames = (id) => claimsFor(id).filter((c) => !c.mine).map((c) => c.name);
// Someone else chose a different option from the same group.
const passedOver = (item) => alternatives(item).find((alt) => otherNames(alt.id).length);
// The owner has this gift, or one of its "pick one" alternatives, covered.
const gotItem = (item) => [item, ...alternatives(item)].find((i) => i.got);
const isTaken = (item) => Boolean(gotItem(item)) || Boolean(passedOver(item)) || (!item.shared && otherNames(item.id).length > 0);
const myAlternative = (item) => alternatives(item).find((alt) => isMine(alt.id));

// ---- Claims ----------------------------------------------------------------

async function api(method, { id, body } = {}) {
  const response = await fetch(`/api/lists/${listId}/claims${id ? `?id=${encodeURIComponent(id)}` : ''}`, {
    method,
    headers: { 'X-Viewer': viewer, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  return { ok: response.ok, status: response.status, claims: data.claims };
}

async function claim(item, name) {
  const switching = Boolean(myAlternative(item));
  try {
    const { ok, status, claims } = await api('POST', { body: { id: item.id, name } });
    if (claims) state.claims = claims;
    if (!ok) {
      toast(status === 409 ? 'Someone else just claimed that one.' : "That didn't save. Please try again.");
      render();
      return;
    }
  } catch {
    toast("Couldn't reach the list. Please try again.");
    return;
  }
  toast(switching ? `Switched to ${item.name}.` : `${item.name} is yours. Happy shopping!`);
  render();
  return true;
}

// Choosing a gift gets a little shower to match the occasion. (Renaming doesn't.)
async function choose(item, name) {
  if (await claim(item, name)) window.celebrate?.(theme);
}

async function unclaim(item) {
  try {
    const { claims } = await api('DELETE', { id: item.id });
    if (claims) state.claims = claims;
  } catch {
    toast("Couldn't reach the list. Please try again.");
    return;
  }
  toast('Removed. It’s open again.');
  render();
}

// ---- Rendering --------------------------------------------------------------

function linkHtml(link, index) {
  const detail = link.status ?? link.price;
  const classes = ['shop', index === 0 && !link.status ? 'shop-main' : '', link.status ? 'shop-off' : ''];
  return `<a class="${classes.join(' ').trim()}" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">
    <span>${escapeHtml(link.store)}</span>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</a>`;
}

function claimHtml(item) {
  const got = gotItem(item);
  if (got) {
    const text = got === item ? '✓ Already covered' : `Not needed: ${escapeHtml(got.name)} is already covered`;
    return `<div class="claim claim-taken">${text}</div>`;
  }
  if (state.owner) return '';
  const others = otherNames(item.id);
  if (isMine(item.id)) {
    return `<div class="claim claim-mine"><span>✓ ${item.shared ? "You're chipping in" : "You're getting this"}</span>
      <button type="button" class="link" data-unclaim="${item.id}">Undo</button></div>`;
  }
  const chosen = passedOver(item);
  if (chosen) {
    const names = escapeHtml(otherNames(chosen.id).join(', '));
    return `<div class="claim claim-taken">Not needed: ${names} chose ${escapeHtml(chosen.name)}</div>`;
  }
  if (isTaken(item)) return `<div class="claim claim-taken">Taken by ${escapeHtml(others.join(', '))}</div>`;
  if (myAlternative(item)) return `<button type="button" class="claim claim-switch" data-switch="${item.id}">Switch to this one</button>`;
  const chipping = item.shared && others.length ? `<p class="chipping">Chipping in: ${escapeHtml(others.join(', '))}</p>` : '';
  return `${chipping}<button type="button" class="claim claim-open" data-claim="${item.id}">${item.shared ? "I'll chip in" : "I'll get this"}</button>`;
}

function cardHtml(item) {
  const picture = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="glyph">${escapeHtml(item.glyph ?? '🎁')}</span>`;
  const mark = item.got ? ' taken' : isMine(item.id) ? ' mine' : isTaken(item) ? ' taken' : !state.owner && myAlternative(item) ? ' passed' : '';
  return `<article class="card${mark}">
    <div class="picture${item.image ? '' : ' plain'}">${picture}</div>
    <div class="info">
      <h3>${escapeHtml(item.name)}</h3>
      ${item.priceText ? `<p class="price">${escapeHtml(item.priceText)}</p>` : ''}
      <p class="blurb">${escapeHtml(item.blurb)}</p>
      ${item.options?.length ? `<ul class="options">${item.options.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>` : ''}
      ${item.note ? `<p class="note">${escapeHtml(item.note)}</p>` : ''}
      <div class="actions">
        ${item.links.length ? `<div class="shops">${item.links.map(linkHtml).join('')}</div>` : ''}
        ${claimHtml(item)}
      </div>
    </div>
  </article>`;
}

// A line under the group's title saying where the wish stands.
function groupStatus(members) {
  const mine = members.find((m) => isMine(m.id));
  if (mine) return { covered: true, text: `✓ You've got this one: ${mine.name}.` };
  const got = members.find((m) => m.got);
  if (got) return { covered: true, text: `✓ Covered: ${got.name}.` };
  const taken = members.find((m) => otherNames(m.id).length);
  if (!taken) return { covered: false, text: 'I only need one of these.' };
  const names = otherNames(taken.id).join(', ');
  return taken.shared
    ? { covered: false, text: `${names} started chipping in on ${taken.name}. You can join in.` }
    : { covered: true, text: `✓ Covered: ${names} is getting ${taken.name}.` };
}

function groupHtml(group) {
  const members = group.items.map(byId);
  const { covered, text } = groupStatus(members);
  const or = '<div class="or"><span>or</span></div>';
  return `<div class="group${covered ? ' covered' : ''}" role="group" aria-label="Pick one: ${escapeHtml(group.title)}" style="--choices: ${members.length}">
    <div class="group-head"><span class="badge">Pick one</span><p class="group-title">${escapeHtml(group.title)}</p>
      <p class="group-status">${escapeHtml(text)}</p></div>
    <div class="choices">${members.map(cardHtml).join(or)}</div>
  </div>`;
}

// Collapse each group into a single entry. A group shows, whole, if any of its items match.
function toEntries(list) {
  const seen = new Set();
  return list.flatMap((item) => {
    const group = groupOf(item);
    if (!group) return [{ item, prices: [item.price] }];
    if (seen.has(group.id)) return [];
    seen.add(group.id);
    return [{ group, prices: group.items.map((id) => byId(id).price) }];
  });
}

function matches(item) {
  const query = $('#search').value.trim().toLowerCase();
  const range = $('#price').value;
  if (query) {
    const category = categories.find((c) => c.id === item.cat)?.title ?? '';
    const text = [item.name, item.blurb, category, groupOf(item)?.title, ...item.links.map((l) => l.store)].join(' ').toLowerCase();
    if (!query.split(/\s+/).every((word) => text.includes(word))) return false;
  }
  if (range) {
    const [min, max] = range.split('-').map(Number);
    if (item.price == null || item.price < min || item.price >= max) return false;
  }
  const claimed = [item, ...alternatives(item)].some((i) => claimsFor(i.id).length);
  return !($('#open-only').checked && (gotItem(item) || (!item.shared && claimed)));
}

function render() {
  const visible = items.filter(matches);
  const sort = $('#sort').value;
  const shown = visible.filter((i) => !state.category || i.cat === state.category);

  // Rebuilding the chips would otherwise scroll the row back to the start.
  const chipScroll = $('#chips').scrollLeft;
  $('#chips').innerHTML = [{ id: '', title: 'Everything' }, ...categories]
    .map((c) => {
      const count = c.id ? visible.filter((i) => i.cat === c.id).length : visible.length;
      return `<button type="button" class="chip" data-category="${c.id}" aria-pressed="${c.id === state.category}">${escapeHtml(c.title)} <span>${count}</span></button>`;
    })
    .join('');
  $('#chips').scrollLeft = chipScroll;

  const grid = (entries) => `<div class="grid">${entries.map((e) => (e.group ? groupHtml(e.group) : cardHtml(e.item))).join('')}</div>`;
  let html = '';
  if (!shown.length) {
    html = '<p class="empty">Nothing matches. Try a different search or price range.</p>';
  } else if (sort) {
    // A group sorts by its cheapest (or priciest) option. No price goes last.
    const best = sort === 'low' ? Math.min : Math.max;
    const key = (entry) => {
      const prices = entry.prices.filter((p) => p != null);
      return prices.length ? best(...prices) : sort === 'low' ? Infinity : -Infinity;
    };
    const direction = sort === 'low' ? 1 : -1;
    html = `<section>${grid(toEntries(shown).sort((a, b) => direction * (key(a) - key(b)) || 0))}</section>`;
  } else {
    html = categories
      .map((c) => {
        const list = shown.filter((i) => i.cat === c.id);
        if (!list.length) return '';
        // Groups first, so they don't leave holes in the grid.
        const entries = toEntries(list).sort((a, b) => Boolean(b.group) - Boolean(a.group));
        const blurb = c.blurb ? `<p class="section-blurb">${escapeHtml(c.blurb)}</p>` : '';
        return `<section><h2>${escapeHtml(c.title)}</h2>${blurb}${grid(entries)}</section>`;
      })
      .join('');
  }
  $('#list').innerHTML = html;
  renderChrome();
}

function renderChrome() {
  const mine = items.filter((i) => isMine(i.id));
  $('#picks-button').hidden = !mine.length;
  $('#picks-button').textContent = `🎁 Your gifts (${mine.length})`;
  $('#open-only-label').hidden = state.owner;
  $('#steps').hidden = state.owner;
  const name = store.get('name', '');
  $('#name-line').hidden = !name;
  $('#my-name').textContent = name;
  $('#owner-toggle').textContent = state.owner
    ? "Not my list after all? Show who's getting what"
    : "This is my list. Hide who's getting what";

  $('#banner').hidden = !state.owner;
  $('#banner').textContent = "Spoiler-safe view: claims are hidden so you won't ruin your own surprise.";
}

// ---- Interaction ------------------------------------------------------------

let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3000);
}

let pending; // the item waiting on a name; unset when just changing the name
function askName(item) {
  pending = item;
  $('#name-input').value = store.get('name', '');
  $('#name-submit').textContent = item ? "I'll get it" : 'Save name';
  $('#name-dialog').showModal();
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target) return;

  if (target.dataset.switch) {
    choose(byId(target.dataset.switch), store.get('name', 'Someone'));
  } else if (target.dataset.claim) {
    const item = byId(target.dataset.claim);
    const name = store.get('name', '');
    if (name) choose(item, name);
    else askName(item);
  } else if (target.dataset.unclaim) {
    unclaim(byId(target.dataset.unclaim));
    $('#picks-dialog').close();
  } else if (target.dataset.category !== undefined) {
    state.category = target.dataset.category;
    render();
    const top = $('#list').getBoundingClientRect().top + scrollY - $('.toolbar').offsetHeight;
    if (scrollY > top) scrollTo({ top });
  } else if (target.hasAttribute('data-close')) {
    target.closest('dialog').close();
  }
});

$('#name-dialog form').addEventListener('submit', async () => {
  const name = $('#name-input').value.trim();
  if (!name) return;
  store.set('name', name);
  if (pending) return choose(pending, name);
  // Changing the name also updates gifts already picked.
  for (const item of items.filter((i) => isMine(i.id))) await claim(item, name);
  render();
  toast('Name updated.');
});

$('#change-name').addEventListener('click', () => {
  $('#picks-dialog').close();
  askName();
});

$('#picks-button').addEventListener('click', () => {
  $('#picks-list').innerHTML = items
    .filter((i) => isMine(i.id))
    .map((i) => `<li><div><b>${escapeHtml(i.name)}</b>${i.links[0] ? ` <a href="${escapeHtml(i.links[0].url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.links[0].store)} ↗</a>` : ''}</div>
      <button type="button" class="link" data-unclaim="${i.id}">Undo</button></li>`)
    .join('');
  $('#picks-dialog').showModal();
});

$('#copy-picks').addEventListener('click', async () => {
  const text = items
    .filter((i) => isMine(i.id))
    .map((i) => `• ${i.name}${i.links[0] ? `\n  ${i.links[0].url}` : ''}`)
    .join('\n');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The clipboard API needs https; fall back to the older method.
    const area = Object.assign(document.createElement('textarea'), { value: text });
    $('#picks-dialog').append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    if (!copied) return toast("Couldn't copy on this browser.");
  }
  $('#picks-dialog').close();
  toast('Copied your list.');
});

$('#owner-toggle').addEventListener('click', () => {
  if (state.owner && !confirm('This will reveal who is getting what. Are you sure?')) return;
  state.owner = !state.owner;
  store.set(`owner.${listId}`, state.owner);
  if (params.has('owner')) history.replaceState(null, '', location.pathname);
  render();
});

for (const id of ['#search', '#price', '#sort', '#open-only']) $(id).addEventListener('input', render);

$('#report').addEventListener('click', async () => {
  const reason = prompt("What's wrong with this list?")?.trim();
  if (!reason) return;
  const response = await fetch(`/api/lists/${listId}/report`, { method: 'POST', body: JSON.stringify({ reason }) }).catch(() => null);
  toast(response?.ok ? 'Thanks, we’ll take a look.' : "That didn't send. Please try again.");
});

// ---- Loading ----------------------------------------------------------------

// Turn the stored list (categories and groups are plain names on each item)
// into what the page renders.
function useList(list) {
  theme = list.theme;
  const idFor = (seen, title, prefix) => {
    if (!seen.has(title)) seen.set(title, `${prefix}${seen.size}`);
    return seen.get(title);
  };
  const categoryIds = new Map();
  const groupIds = new Map();
  items = list.items.map((item) => ({
    ...item,
    blurb: item.blurb ?? '',
    priceText: item.priceText ?? (item.price == null ? undefined : `$${item.price.toFixed(Number.isInteger(item.price) ? 0 : 2)}`),
    cat: idFor(categoryIds, item.category ?? 'Wishlist', 'c'),
    group: item.group ? idFor(groupIds, item.group, 'g') : undefined,
  }));
  categories = [...categoryIds].map(([title, id]) => ({ id, title }));
  groups = [...groupIds].map(([title, id]) => ({ id, title, items: items.filter((i) => i.group === id).map((i) => i.id) }));

  document.body.dataset.theme = theme;
  if (list.color) document.body.dataset.color = list.color;
  document.title = list.occasion ? `${list.title} · ${list.occasion}` : list.title;
  $('#title').textContent = list.title;
  $('#occasion').textContent = list.occasion ?? '';
  if (list.message) $('#message').textContent = list.message;
  $('#source').hidden = !list.sourceUrl;
  if (list.sourceUrl) {
    $('#source a').href = list.sourceUrl;
    $('#source a').textContent = `${list.sourceLabel ?? 'See the original list'} ↗`;
  }
}

// Claims are checked when the page opens and when someone comes back to the
// tab. No timer, which keeps server requests (and hosting cost) low.
async function refresh() {
  try {
    const { ok, claims } = await api('GET');
    if (!ok || JSON.stringify(claims) === JSON.stringify(state.claims)) return;
    state.claims = claims;
    render();
  } catch { /* brief outage: keep what we have */ }
}

async function start() {
  const response = await fetch(`/api/lists/${listId}?view`).catch(() => null);
  if (!response?.ok) {
    $('#title').textContent = response?.status === 404 ? 'List not found' : "Couldn't load this list";
    $('#message').textContent = response?.status === 404 ? 'Check the link, or ask for it again.' : 'Please try again in a moment.';
    $('.toolbar').hidden = $('#steps').hidden = true;
    return;
  }
  const { list, priceNote, affiliate } = await response.json();
  useList(list);
  $('#price-note').textContent = priceNote ?? '';
  $('#price-note').hidden = !priceNote;
  $('#affiliate-note').hidden = !affiliate;
  $('#report').hidden = false;
  render();
  await refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
start();
