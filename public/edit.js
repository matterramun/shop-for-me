'use strict';

const $ = (selector) => document.querySelector(selector);

// The edit link looks like /edit#<list id>.<edit key>. No "#" means a new list.
let [listId, key] = location.hash.slice(1).split('.');
// Items are edited in place, so fields this form doesn't show (options, extra
// links, emoji) survive a save.
let items = [];
const hints = new WeakMap(); // per-item notes from the link lookup
let dirty = false;

let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), message.length > 90 ? 7000 : 3000);
}

function showError(message) {
  $('#error').textContent = message;
  $('#error').hidden = !message;
}

// Remembered on this device, so the home page can list your wishlists.
function remember(title) {
  try {
    const mine = JSON.parse(localStorage.getItem('wishlist.mine')) ?? [];
    const others = mine.filter((l) => l.id !== listId);
    localStorage.setItem('wishlist.mine', JSON.stringify(title ? [{ id: listId, key, title }, ...others] : others));
  } catch { /* private window: the links on screen still work */ }
}

const hostName = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, '').slice(0, 40); } catch { return 'Shop'; }
};

function setField(item, field, input) {
  const value = input.type === 'checkbox' ? input.checked : input.value.trim();
  if (field === 'url') {
    const rest = (item.links ?? []).slice(1);
    item.links = value ? [{ store: /(^|\.)amazon\./.test(hostName(value)) ? 'Amazon' : hostName(value), url: value }, ...rest] : rest;
    return;
  }
  if (field === 'price') {
    delete item.priceText;
    if (item.links?.[0]) delete item.links[0].price;
  }
  if (value === '' || value === false) delete item[field];
  else item[field] = field === 'price' ? Number(value) : value;
}

// Shrinks a photo before uploading. Redrawing it also drops the hidden details
// phones attach, such as where it was taken.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  for (const [size, quality] of [[800, 0.85], [800, 0.7], [600, 0.7], [400, 0.6]]) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // see-through areas would otherwise turn black
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob.size <= 200_000) return blob;
  }
  throw new Error('too big');
}

async function uploadPhoto(file) {
  let blob;
  try { blob = await shrink(file); } catch { throw new Error("Couldn't read that photo. Try a JPEG or PNG."); }
  const response = await fetch('/api/images', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (!response?.ok) throw new Error(result?.error ?? "Couldn't upload. Check your connection and try again.");
  return result.image;
}

function itemElement(item) {
  const element = $('#item-template').content.firstElementChild.cloneNode(true);
  const picture = element.querySelector('img');
  const isUpload = () => Boolean(item.image?.startsWith('/img/'));
  const removePhoto = element.querySelector('[data-no-photo]');
  const showPicture = () => {
    picture.hidden = !(item.image?.startsWith('https://') || isUpload());
    if (!picture.hidden) picture.src = item.image;
    removePhoto.hidden = !item.image;
    element.querySelector('.upload span').textContent = item.image ? 'Use my own photo' : 'Add your own photo';
  };
  for (const input of element.querySelectorAll('[data-field]')) {
    const field = input.dataset.field;
    if (field === 'shared') input.checked = Boolean(item.shared);
    else if (field === 'image' && isUpload()) input.placeholder = 'Using your photo';
    else input.value = (field === 'url' ? item.links?.[0]?.url : item[field]) ?? '';
    input.addEventListener(field === 'url' ? 'change' : 'input', () => {
      setField(item, field, input);
      dirty = true;
      if (field === 'image') showPicture();
    });
  }
  showPicture();

  const pictureLink = element.querySelector('[data-field="image"]');
  element.querySelector('[data-photo]').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    showError('');
    $('#save').disabled = true; // don't publish before the photo has arrived
    toast('Uploading photo…');
    try {
      item.image = await uploadPhoto(file);
      dirty = true;
      pictureLink.value = '';
      pictureLink.placeholder = 'Using your photo';
      showPicture();
      toast('Photo added.');
    } catch (error) {
      showError(error.message);
    } finally {
      $('#save').disabled = false;
      event.target.value = '';
    }
  });
  removePhoto.addEventListener('click', () => {
    delete item.image;
    dirty = true;
    pictureLink.value = '';
    pictureLink.placeholder = '';
    showPicture();
  });

  // Picture and price from another shop's page, kept as an extra link on the gift.
  const findInput = element.querySelector('[data-find]');
  const findButton = element.querySelector('[data-find-go]');
  findButton.addEventListener('click', async () => {
    let value = findInput.value.trim();
    if (!value) return findInput.focus();
    if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
    showError('');
    findButton.disabled = true;
    findButton.textContent = 'Looking…';
    try {
      const response = await fetch(`/api/preview?url=${encodeURIComponent(value)}`);
      const found = await response.json();
      if (!response.ok) return showError(found.error);
      if (!found.image && found.price === undefined) return showError(isAmazon(found.url) ? "Couldn't read that Amazon page. Paste the maker's own page, or a shop that sells it." : (found.note ?? "Couldn't find a picture or price on that page."));
      if (found.image) item.image = found.image;
      if (found.price !== undefined && item.price === undefined) item.price = found.price;
      item.links ??= [];
      if (!item.links.some((l) => l.url === found.url) && item.links.length < 5) item.links.push({ store: found.store, url: found.url });
      hints.set(item, `${found.image ? 'Picture' : 'Price'} found on ${found.store}. Check it.`);
      dirty = true;
      render();
    } catch {
      showError("Couldn't look that up. Check the address and try again.");
    } finally {
      findButton.disabled = false;
      findButton.textContent = 'Find';
    }
  });

  const hint = element.querySelector('.hint');
  hint.textContent = hints.get(item) ?? '';
  hint.hidden = !hints.has(item);

  const gotButton = element.querySelector('[data-got]');
  const showGot = () => {
    element.classList.toggle('got', Boolean(item.got));
    element.querySelector('.got-note').hidden = !item.got;
    gotButton.textContent = item.got ? 'Not got it' : 'Got it';
  };
  gotButton.addEventListener('click', () => {
    if (item.got) delete item.got;
    else item.got = true;
    dirty = true;
    showGot();
  });
  showGot();

  for (const button of element.querySelectorAll('[data-move]')) {
    button.addEventListener('click', () => {
      const from = items.indexOf(item);
      const to = from + Number(button.dataset.move);
      if (to < 0 || to >= items.length) return;
      [items[from], items[to]] = [items[to], items[from]];
      dirty = true;
      render();
    });
  }
  element.querySelector('[data-remove]').addEventListener('click', () => {
    items = items.filter((other) => other !== item);
    dirty = true;
    render();
  });
  return element;
}

function render() {
  $('#items').replaceChildren(...items.map(itemElement));
}

function add(item) {
  items.push(item);
  dirty = true;
  render();
  $('#items').lastElementChild.querySelector('[data-field="name"]').focus();
}

async function addLink() {
  const input = $('#new-link');
  let value = input.value.trim();
  if (!value) return input.focus();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  showError('');
  $('#add-link').disabled = true;
  $('#add-link').textContent = 'Looking…';
  try {
    const response = await fetch(`/api/preview?url=${encodeURIComponent(value)}`);
    const found = await response.json();
    if (!response.ok) return showError(found.error);
    const item = { links: [{ store: found.store, url: found.url }] };
    for (const field of ['name', 'image', 'price']) if (found[field]) item[field] = found[field];
    if (found.note) hints.set(item, found.note);
    input.value = '';
    add(item);
  } catch {
    showError("Couldn't look that up. Use “Add without a link” and paste it in.");
  } finally {
    $('#add-link').disabled = false;
    $('#add-link').textContent = 'Add';
  }
}

const isAmazon = (url) => /(^|\.)(amazon\.[a-z.]+|amzn\.to|a\.co)$/.test(hostName(url));

// Pasted lists rarely come with pictures, so fetch them from the shop links.
async function fillPictures(added) {
  // Amazon /dp/ pages count too: the server only reads them if its owner has turned that on.
  const readable = (l) => !isAmazon(l.url) || /\/dp\/[A-Z0-9]{10}/.test(l.url);
  const wanting = added.filter((item) => !item.image && item.links.some(readable)).slice(0, 30);
  if (!wanting.length) return;
  $('#save').disabled = true;
  toast('Looking for pictures…');
  await Promise.all(wanting.map(async (item) => {
    const { url } = item.links.find(readable);
    const response = await fetch(`/api/preview?url=${encodeURIComponent(url)}`).catch(() => null);
    const found = response?.ok ? await response.json() : null;
    if (found?.image) item.image ??= found.image;
    if (found?.price) item.price ??= found.price;
  }));
  $('#save').disabled = false;
}

// Applies a chatbot's list. Gifts already on the list (same id, else same name)
// are updated with what the chatbot sent; the rest are added. Nothing is removed.
async function usePasted(pasted, ready) {
  $('#paste-error').hidden = true;
  let found;
  const added = [];
  const changed = [];
  try {
    found = ready ?? readPasted(pasted);
    const byId = new Map(items.filter((i) => i.id).map((i) => [i.id, i]));
    const byName = new Map(items.filter((i) => i.name).map((i) => [i.name.toLowerCase(), i]));
    // The same Amazon product, even if it has been renamed since.
    const asinOf = (item) => item.links?.map((l) => l.url.match(/\/dp\/([A-Z0-9]{10})/)?.[1]).find(Boolean);
    const byAsin = new Map(items.filter(asinOf).map((i) => [asinOf(i), i]));
    for (const sent of found.items) {
      const have = (sent.id && byId.get(sent.id)) || (asinOf(sent) && byAsin.get(asinOf(sent))) || byName.get(sent.name.toLowerCase());
      if (!have) {
        if (sent.got === false) delete sent.got;
        added.push(sent);
        continue;
      }
      const before = JSON.stringify(have);
      const { id, links, ...fields } = sent;
      Object.assign(have, fields);
      if (links?.length) have.links = links;
      if (have.got === false) delete have.got;
      if (JSON.stringify(have) !== before) changed.push(have);
    }
    if (!added.length && !changed.length) throw new Error('Nothing in that is new or different from your list.');
  } catch (error) {
    if (!ready) $('#paste-box').hidden = false;
    $('#paste-error').textContent = error.message;
    $('#paste-error').hidden = false;
    return;
  }
  // A pasted gift with no link would be impossible to buy: point it at an Amazon search.
  const noLink = new Set(added.filter((i) => !i.links.length));
  for (const item of noLink) item.links = [{ store: 'Amazon', url: `https://www.amazon.com/s?k=${encodeURIComponent(item.name).replace(/%20/g, '+')}` }];
  for (const field of ['title', 'occasion', 'message']) {
    if (found[field] && !$(`#${field}`).value) $(`#${field}`).value = found[field];
  }
  if (found.theme && !listId) $('#theme').value = found.theme;
  // The original list this one came from (such as an Amazon wishlist), if the chatbot named it.
  if (found.sourceUrl && !source.sourceUrl) source = { sourceUrl: found.sourceUrl, sourceLabel: found.sourceLabel };
  if (found.color && !chosenColor()) showColor(found.color);
  items = [...items.filter((i) => i.name || i.links?.length), ...added];
  dirty = true;
  $('#paste-box').hidden = true;
  $('#paste-text').value = '';
  render();
  await fillPictures(added);
  for (const item of changed) hints.set(item, 'Updated from your chatbot. Check it.');
  for (const item of added) {
    if (noLink.has(item)) hints.set(item, 'Linked to an Amazon search. Swap in the exact product link, or remove it if it can\'t be bought.');
    else if (!item.image) hints.set(item, 'No picture found. You can add your own photo.');
  }
  render();
  $('#items').children[items.indexOf(changed[0] ?? added[0])]?.scrollIntoView({ behavior: 'smooth' });
  const count = (n) => `${n} ${n === 1 ? 'gift' : 'gifts'}`;
  const did = [changed.length && `Updated ${count(changed.length)}`, added.length && `Added ${count(added.length)}`].filter(Boolean).join(', ');
  const bare = added.filter((i) => !i.image).length;
  const pictures = bare ? `${added.length === bare ? ' No pictures were found.' : ` ${added.length - bare} of ${added.length} new gifts have a picture.`} For the rest, paste the maker's page under "Find a picture", or add your own photo.` : '';
  toast(`${did}. Check, then ${listId ? 'save' : 'publish'}.${pictures}`);
}

// For chatbots that can't send requests: the list as text to paste into the chat.
function listForChatbot() {
  const keep = ['id', 'name', 'category', 'group', 'price', 'priceText', 'glyph', 'blurb', 'note', 'options', 'links', 'shared', 'got'];
  const data = {
    title: $('#title').value || undefined,
    occasion: $('#occasion').value || undefined,
    message: $('#message').value || undefined,
    items: items.filter((i) => i.name).map((i) => Object.fromEntries(keep.filter((k) => i[k] !== undefined).map((k) => [k, i[k]]))),
  };
  return `Here is my wishlist. Read ${location.origin}/agent.md first. Then make the changes I ask for below. Reply with the WHOLE updated list as one JSON code block that keeps every "id", because I can't let you send requests: I'll copy your code block and paste it back into my editor. Only change what I ask. Never guess links or prices. Never tell me who bought anything or which gifts were bought unless I confirm twice.

What I want changed:

\`\`\`json
${JSON.stringify(data, null, 2)}
\`\`\`
`;
}

$('#copy-list').addEventListener('click', async () => {
  const text = listForChatbot();
  try {
    await navigator.clipboard.writeText(text);
    $('#copy-text').hidden = true;
    toast('Copied. Paste it into your chatbot and say what to change.');
  } catch {
    $('#copy-text').value = text; // the clipboard needs https
    $('#copy-text').hidden = false;
    $('#copy-text').select();
    toast('Press Ctrl+C to copy.');
  }
});

$('#paste-button').addEventListener('click', async () => {
  let clipboard = '';
  try { clipboard = await navigator.clipboard.readText(); } catch { /* not allowed: use the box */ }
  if (clipboard.includes('{')) return usePasted(clipboard);
  $('#paste-box').hidden = false;
  $('#paste-text').focus();
});
$('#paste-go').addEventListener('click', () => usePasted($('#paste-text').value));

// Brings in a shared Amazon wishlist: real product links, pictures and prices.
$('#amazon-go').addEventListener('click', async () => {
  const input = $('#amazon-url');
  const error = $('#amazon-error');
  error.hidden = true;
  const value = input.value.trim();
  if (!value) return input.focus();
  $('#amazon-go').disabled = true;
  $('#amazon-go').textContent = 'Reading your list…';
  try {
    const response = await fetch(`/api/amazon-list?url=${encodeURIComponent(value)}`);
    const found = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(found.error ?? "Couldn't read that list. Try again in a minute.");
    const sourceUrl = value.match(/^https:\/\/[^\s?#]+/)?.[0];
    await usePasted('', { items: found.items.map(({ fullName, ...gift }) => gift), sourceUrl, sourceLabel: 'Amazon wishlist' });
    input.value = '';
    if (found.partial) toast('Only the first gifts could be read. You can import again later to add the rest.');
  } catch (problem) {
    error.textContent = problem.message;
    error.hidden = false;
    $('#amazon-help').open = /private|wishlist link/.test(problem.message); // the usual cause: the list is private
  } finally {
    $('#amazon-go').disabled = false;
    $('#amazon-go').textContent = 'Import';
  }
});
if (location.hash === '#amazon') {
  // Sent here from the home page with a link: read it straight away.
  let sent = '';
  try { sent = sessionStorage.getItem('wishlist.amazon') ?? ''; sessionStorage.removeItem('wishlist.amazon'); } catch { /* none */ }
  if (sent) {
    $('#amazon-url').value = sent;
    $('#amazon-go').click();
  } else {
    $('#amazon-url').focus();
  }
}

function showLinks() {
  const share = `${location.origin}/l/${listId}`;
  const edit = `${location.origin}/edit#${listId}.${key}`;
  $('#share-url').value = share;
  $('#owner-url').value = `${share}?owner`;
  $('#edit-url').value = edit;
  const body = `Share with friends and family:\n${share}\n\nMy own view (no spoilers):\n${share}?owner\n\nPrivate, for editing:\n${edit}\n`;
  $('#email-links').href = `mailto:?subject=${encodeURIComponent('My wishlist links')}&body=${encodeURIComponent(body)}`;
  $('#links').hidden = false;
  $('#heading').textContent = 'Edit your wishlist';
  $('#save').textContent = 'Save changes';
  $('#delete').hidden = false;
}

// The header color. Picking one also recolors this page's own header as a preview.
const chosenColor = () => document.querySelector('input[name="color"]:checked')?.value ?? '';
function showColor(color) {
  const radio = document.querySelector(`input[name="color"][value="${color}"]`) ?? document.querySelector('input[name="color"][value=""]');
  radio.checked = true;
  if (color) document.body.dataset.color = color;
  else delete document.body.dataset.color;
}
for (const radio of document.querySelectorAll('input[name="color"]')) {
  radio.addEventListener('change', () => showColor(chosenColor()));
}

async function save(event) {
  event.preventDefault();
  showError('');
  if (!items.length) return showError('Add at least one gift first.');
  const list = {
    title: $('#title').value,
    occasion: $('#occasion').value,
    theme: $('#theme').value,
    color: chosenColor() || undefined,
    message: $('#message').value,
    items,
  };
  // Keep a link to an original list that an agent may have set.
  Object.assign(list, source);

  $('#save').disabled = true;
  try {
    const response = await fetch(listId ? `/api/lists/${listId}` : '/api/lists', {
      method: listId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
      body: JSON.stringify(list),
    });
    const result = await response.json();
    if (!response.ok) return showError(result.error.replace(/items\[(\d+)\]\.?/, (_, n) => `Gift ${Number(n) + 1}: `));

    const isNew = !listId;
    if (isNew) {
      ({ id: listId, editKey: key } = result);
      history.replaceState(null, '', `/edit#${listId}.${key}`);
    }
    dirty = false;
    remember(list.title);
    await load(); // picks up the ids the server gave new items
    if (isNew) $('#links').scrollIntoView();
    toast(isNew ? 'Your list is live!' : 'Saved.');
  } catch {
    showError("Couldn't save. Check your connection and try again.");
  } finally {
    $('#save').disabled = false;
  }
}

let source = {};
async function load() {
  const response = await fetch(`/api/lists/${listId}`);
  if (!response.ok) {
    $('#heading').textContent = 'That list no longer exists';
    $('#form').hidden = true;
    return;
  }
  const { list } = await response.json();
  for (const field of ['title', 'occasion', 'theme', 'message']) $(`#${field}`).value = list[field] ?? '';
  showColor(list.color ?? '');
  source = { sourceUrl: list.sourceUrl, sourceLabel: list.sourceLabel };
  items = list.items;
  $('#copy-row').hidden = false;
  render();
  showLinks();
}

$('#form').addEventListener('submit', save);
$('#form').addEventListener('input', (event) => { if (event.target.id !== 'new-link') dirty = true; });
$('#add-link').addEventListener('click', addLink);
$('#new-link').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  addLink();
});
$('#add-blank').addEventListener('click', () => add({ links: [] }));

$('#delete').addEventListener('click', async () => {
  if (!confirm('Delete this list for everyone? This cannot be undone.')) return;
  const response = await fetch(`/api/lists/${listId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!response?.ok) return showError("Couldn't delete the list.");
  remember(null);
  dirty = false;
  location.assign('/');
});

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const input = $(`#${button.dataset.copy}`);
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Copied.');
    } catch {
      input.select(); // the clipboard needs https
      toast('Press Ctrl+C to copy.');
    }
  });
}

addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault(); });
addEventListener('hashchange', () => location.reload());

if (listId && key) load();
else listId = key = undefined;
