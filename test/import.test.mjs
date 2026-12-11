import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanList } from '../src/validate.js';
import '../public/import.js';

const { readPasted } = globalThis;

test('finds the list inside a chat reply, and the server accepts it', () => {
  const reply = `Here's your list!\n\n\`\`\`json
{ "title": "Test", "occasion": "Birthday", "theme": "birthday", "items": [
  { "name": "Curling Iron", "category": "Beauty", "price": "$46.99", "url": "https://shop.example.com/iron" },
  { "name": "Atomizer", "price": 16.99, "colour": "pink", "image": "not a url", "links": [{ "url": "https://www.amazon.com/dp/B000000000" }] },
  { "category": "no name, so skipped" }
] }
\`\`\`\nTap Copy, then open the site.`;
  const list = readPasted(reply);
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items[0].links, [{ store: 'shop.example.com', url: 'https://shop.example.com/iron' }]);
  assert.equal(list.items[0].price, 46.99);
  assert.equal(list.items[1].links[0].store, 'Amazon');
  assert.equal(list.items[1].image, undefined);
  cleanList(list);
});

test('copes with bare JSON, curly quotes, trailing commas and a plain array', () => {
  assert.equal(readPasted('{“items”: [{“name”: “Mug”},]}').items[0].name, 'Mug');
  assert.equal(readPasted('```\n[{"name": "Mug"}]\n```').items[0].name, 'Mug');
});

test('unsafe links are dropped', () => {
  const [item] = readPasted('{"items":[{"name":"x","image":"javascript:alert(1)","links":[{"url":"javascript:alert(1)"}]}]}').items;
  assert.deepEqual(item, { name: 'x', links: [] });
});

test('says so when there is no list', () => {
  for (const junk of ['', 'hello there', '{"title":"empty"}', '{broken']) assert.throws(() => readPasted(junk), /Couldn't find a list/);
});

test('keeps a gift\'s id and got flag so a pasted list can update it', () => {
  const list = readPasted('```json\n{"title":"T","items":[{"id":"mug-1","name":"Mug","got":true},{"id":"bad id!","name":"Cup","got":"yes"}]}\n```');
  assert.equal(list.items[0].id, 'mug-1');
  assert.equal(list.items[0].got, true);
  assert.equal(list.items[1].id, undefined);
  assert.equal(list.items[1].got, undefined);
  cleanList(list);
});

test('a glyph must be an emoji: words are dropped when pasted and refused by the server', () => {
  const list = readPasted('```json\n{"title":"T","items":[{"name":"Spatulas","glyph":" spatula"},{"name":"Curler","glyph":"💇‍♀️"},{"name":"Kettle","glyph":"🫖"}]}\n```');
  assert.equal(list.items[0].glyph, undefined);
  assert.equal(list.items[1].glyph, '💇‍♀️');
  assert.equal(list.items[2].glyph, '🫖');
  cleanList(list);
  assert.throws(() => cleanList({ title: 'T', items: [{ name: 'x', glyph: ' spatula' }] }), /glyph must be one emoji/);
  assert.throws(() => cleanList({ title: 'T', items: [{ name: 'x', glyph: 'A' }] }), /glyph must be one emoji/);
});

test('prices from a pasted Amazon list survive the import', () => {
  const list = readPasted('```json\n{"items":[{"name":"Curler","price":49.99,"links":[{"store":"Amazon","url":"https://www.amazon.com/s?k=curler"}]}]}\n```');
  assert.equal(list.items[0].price, 49.99);
});
