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

// For chatbots that can't open links: the whole guide, ready to paste into the chat.
const guideButton = document.querySelector('#copy-guide');
const guideText = document.createElement('textarea');
guideText.readOnly = true;
guideText.rows = 8;
guideText.hidden = true;
guideText.setAttribute('aria-label', 'Full instructions for your chatbot');
guideButton.parentElement.after(guideText);
guideButton.addEventListener('click', async () => {
  const guide = await fetch('/agent.md').then((r) => r.text()).catch(() => '');
  if (!guide) return;
  const text = `Follow these instructions to help me make a wishlist. They came from ${location.origin}/agent.md.\n\n${guide}`;
  try {
    await navigator.clipboard.writeText(text);
    guideButton.textContent = 'Copied. Paste it into your chat';
  } catch {
    guideText.value = text; // the clipboard needs https
    guideText.hidden = false;
    guideText.select();
    guideButton.textContent = 'Press Ctrl+C to copy';
  }
});

// Import an Amazon wishlist: hand the link to the editor, which reads the list.
document.querySelector('#import-form').addEventListener('submit', (event) => {
  event.preventDefault();
  try { sessionStorage.setItem('wishlist.amazon', document.querySelector('#import-url').value.trim()); } catch { /* the editor box is still there */ }
  location.assign('/edit#amazon');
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
