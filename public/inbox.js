'use strict';

// The private link is /inbox#<admin key>. Browsers never send the part after "#".
const $ = (selector) => document.querySelector(selector);
const key = location.hash.slice(1);

// Everything here was typed by strangers, so it is only ever added as text.
function line(tag, text) {
  return Object.assign(document.createElement(tag), { textContent: text });
}

function entry(title, ...details) {
  const item = document.createElement('li');
  item.append(line('p', title), ...details.filter(Boolean).map((d) => line('small', d)));
  return item;
}

async function get(path) {
  const response = await fetch(path, { headers: { Authorization: `Bearer ${key}` } });
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

async function load() {
  try {
    const [{ feedback }, { reports }] = await Promise.all([get('/api/admin/feedback'), get('/api/admin/reports')]);
    $('#feedback ul').replaceChildren(...feedback.map((f) =>
      entry(f.message, f.contact && `Reply to: ${f.contact}`, `${f.created} UTC${f.page && ` · from ${f.page}`}`)));
    $('#reports ul').replaceChildren(...reports.map((r) => entry(r.reason, `List: /l/${r.list_id}`, `${r.created} UTC`)));
    $('#feedback').hidden = !feedback.length;
    $('#reports').hidden = !reports.length;
    $('#status').textContent = feedback.length || reports.length ? '' : 'Nothing here yet.';
  } catch {
    $('#status').textContent = 'This page only opens with your private inbox link.';
  }
}

addEventListener('hashchange', () => location.reload());
load();
