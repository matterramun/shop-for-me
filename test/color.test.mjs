import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLORS, cleanList } from '../src/validate.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const editHtml = readFileSync(new URL('../public/edit.html', import.meta.url), 'utf8');
const importJs = readFileSync(new URL('../public/import.js', import.meta.url), 'utf8');

const channel = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (bg, fg, alpha) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(bg.slice(i, i + 2), 16) * (1 - alpha) + parseInt(fg.slice(i, i + 2), 16) * alpha).toString(16).padStart(2, '0')).join('');

const hexes = Object.fromEntries([...css.matchAll(/--c-([a-z]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));

test('every header color has a swatch, a CSS rule and an editor option', () => {
  assert.deepEqual(Object.keys(hexes).sort(), [...COLORS].sort());
  for (const name of COLORS) {
    assert.match(css, new RegExp(`body\\[data-color="${name}"\\] \\{ --hero: var\\(--c-${name}\\)`), `${name} header rule`);
    assert.match(editHtml, new RegExp(`name="color" value="${name}"`), `${name} editor radio`);
    assert.ok(importJs.includes(`'${name}'`), `${name} accepted when pasted`);
  }
  assert.ok(COLORS.length >= 5 && COLORS.length <= 10);
});

test('header text passes WCAG AA (4.5:1) on every color, including under the dots and step cards', () => {
  // Text colors used in the header (public/styles.css).
  const text = { title: '#f6f2ea', kicker: '#e9c46a', lede: '#d5e0d9', link: '#f6e3ab' };
  for (const [name, bg] of Object.entries(hexes)) {
    // The decorative dots, worst case behind text. Read from the CSS so a stronger dot fails here.
    const strongest = Math.max(...[...css.matchAll(/radial-gradient\([^)]*?#ffffff([0-9a-f]{2})/g)].map((m) => parseInt(m[1], 16)));
    const dots = over(bg, '#ffffff', strongest / 255);
    for (const [what, color] of Object.entries(text)) {
      assert.ok(ratio(color, bg) >= 4.5, `${name}: ${what} on the header is ${ratio(color, bg).toFixed(2)}`);
      assert.ok(ratio(color, dots) >= 4.5, `${name}: ${what} under a dot is ${ratio(color, dots).toFixed(2)}`);
    }
    const card = over(bg, '#ffffff', 0x12 / 255); // the steps boxes
    assert.ok(ratio('#e3ebe6', card) >= 4.5, `${name}: step text is ${ratio('#e3ebe6', card).toFixed(2)}`);
    // The white card title shown on a dark background in dark mode is covered above; the number badges are fixed.
  }
});

test('lists can choose a header color, only from the list', () => {
  const base = { title: 'T', items: [{ name: 'x' }] };
  assert.equal(cleanList({ ...base, color: 'plum' }).color, 'plum');
  assert.equal(cleanList(base).color, undefined);
  assert.throws(() => cleanList({ ...base, color: '#ff0000' }), /color must be one of/);
  assert.throws(() => cleanList({ ...base, color: 'plum; background: red' }), /color must be one of/);
});
