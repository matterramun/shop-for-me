'use strict';

// Counts this page view: which page and which site sent the visitor, nothing else.
// No cookies, nothing stored on the device. Skipped for Do Not Track, for the
// owner's own view of a list, and if you run localStorage.setItem('wishlist.nostats', '1').
try {
  const skip = navigator.doNotTrack === '1' || localStorage.getItem('wishlist.nostats')
    || new URLSearchParams(location.search).has('owner');
  if (!skip) {
    navigator.sendBeacon('/api/hit', JSON.stringify({ path: location.pathname, ref: document.referrer }));
  }
} catch { /* counting is optional */ }
