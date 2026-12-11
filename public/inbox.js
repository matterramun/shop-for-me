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

const LABELS = { home: 'Home page', edit: 'Editor', demo: 'Sample list', list: 'Shared lists', feedback: 'Feedback page' };
const total = (rows, since) => rows.filter((r) => r.day >= since).reduce((sum, r) => sum + r.n, 0);
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function showVisits({ pages, referrers }) {
  const names = [...new Set(pages.map((r) => r.page))].sort((a, b) => a.startsWith('event:') - b.startsWith('event:') || a.localeCompare(b));
  $('#visits tbody').replaceChildren(...names.map((name) => {
    const rows = pages.filter((r) => r.page === name);
    const row = document.createElement('tr');
    const label = name.startsWith('event:') ? `✓ ${name.slice(6)}` : LABELS[name] ?? name;
    row.append(line('td', label), ...[0, 6, 29].map((n) => line('td', String(total(rows, daysAgo(n))))));
    return row;
  }));
  $('#referrers').replaceChildren(...referrers.map((r) => entry(r.ref, `${r.n} views`)));
  $('#visits').hidden = !names.length;
}

async function load() {
  try {
    showVisits(await get('/api/admin/stats?days=30'));
    const [{ feedback }, { reports }] = await Promise.all([get('/api/admin/feedback'), get('/api/admin/reports')]);
    $('#feedback ul').replaceChildren(...feedback.map((f) =>
      entry(f.message, f.contact && `Reply to: ${f.contact}`, `${f.created} UTC${f.page && ` · from ${f.page}`}`)));
    $('#reports ul').replaceChildren(...reports.map((r) => entry(r.reason, `List: /l/${r.list_id}`, `${r.created} UTC`)));
    $('#feedback').hidden = !feedback.length;
    $('#reports').hidden = !reports.length;
    $('#status').textContent = $('#visits').hidden && !feedback.length && !reports.length ? 'Nothing here yet.' : '';
  } catch {
    $('#status').textContent = 'This page only opens with your private inbox link.';
  }
}

addEventListener('hashchange', () => location.reload());
load();
