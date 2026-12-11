'use strict';

const prompt = document.querySelector('#prompt');
const button = document.querySelector('#copy');
prompt.textContent = `Read ${location.origin}/agent.md and help me make a wishlist.`;

button.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent);
    button.textContent = 'Copied';
  } catch {
    // The clipboard needs https; select the text so it can be copied by hand.
    getSelection().selectAllChildren(prompt);
    button.textContent = 'Press Ctrl+C';
  }
});

let mine = [];
try { mine = JSON.parse(localStorage.getItem('wishlist.mine')) ?? []; } catch { /* nothing saved */ }
for (const { id, key, title } of mine) {
  const item = document.createElement('li');
  const view = Object.assign(document.createElement('a'), { href: `/l/${id}?owner`, textContent: title });
  const edit = Object.assign(document.createElement('a'), { href: `/edit#${id}.${key}`, textContent: 'Edit' });
  item.append(view, ' · ', edit);
  document.querySelector('#my-lists').append(item);
}
document.querySelector('#mine').hidden = !mine.length;
