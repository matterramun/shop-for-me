'use strict';

const $ = (selector) => document.querySelector(selector);

$('#form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#error').hidden = true;
  $('#send').disabled = true;
  const response = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: $('#message').value,
      contact: $('#contact').value,
      page: new URLSearchParams(location.search).get('from') ?? '',
    }),
  }).catch(() => null);
  if (response?.ok) {
    $('#form').hidden = true;
    $('#thanks').hidden = false;
    return;
  }
  const result = await response?.json().catch(() => null);
  $('#error').textContent = result?.error ?? "That didn't send. Check your connection and try again.";
  $('#error').hidden = false;
  $('#send').disabled = false;
});
