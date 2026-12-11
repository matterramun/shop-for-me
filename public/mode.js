'use strict';

// Dark is the default. The corner button switches to light and remembers the choice.
// This file loads in <head> so the right colours are set before the page paints.
(() => {
  const root = document.documentElement;
  let mode = 'dark';
  try { if (localStorage.getItem('wishlist.mode') === 'light') mode = 'light'; } catch { /* storage blocked: stay dark */ }
  root.dataset.mode = mode;

  addEventListener('DOMContentLoaded', () => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'mode-switch' });
    const show = () => {
      button.textContent = mode === 'dark' ? '☀️' : '🌙';
      button.setAttribute('aria-label', mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
      button.title = button.getAttribute('aria-label');
    };
    button.addEventListener('click', () => {
      mode = mode === 'dark' ? 'light' : 'dark';
      root.dataset.mode = mode;
      try { localStorage.setItem('wishlist.mode', mode); } catch { /* not saved */ }
      show();
    });
    show();
    document.body.append(button);
  });
})();
