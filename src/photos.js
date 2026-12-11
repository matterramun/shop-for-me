// Photos people upload for their gifts, kept in the database.
import { Invalid, PHOTO } from './validate.js';

const MAX_BYTES = 200_000;

// Checked by content, not by what the sender says it is. SVG is left out
// because it can carry code.
function typeOf(b) {
  const text = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function addPhoto(request, env, id) {
  const tooBig = 'Photo is too large (200 KB at most)';
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) throw new Invalid(tooBig);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Invalid(tooBig);
  const type = typeOf(bytes);
  if (!type) throw new Invalid('Photo must be a JPEG, PNG or WebP');
  await env.DB.batch([
    // Throw away uploads that never made it onto a list.
    env.DB.prepare("DELETE FROM images WHERE list_id IS NULL AND created < datetime('now', '-7 days')").bind(),
    env.DB.prepare('INSERT INTO images (id, type, bytes) VALUES (?, ?, ?)').bind(id, type, bytes),
  ]);
  return `/img/${id}`;
}

export async function showPhoto(env, id) {
  const row = await env.DB.prepare('SELECT type, bytes FROM images WHERE id = ?').bind(id).first();
  if (!row) return null;
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      'Content-Type': row.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}

// After a list is saved: it takes ownership of the new photos it uses, and
// photos it owns but no longer uses are deleted. A list can never delete
// another list's photo.
export async function keepPhotos(env, listId, list) {
  const used = JSON.stringify(list.items.map((i) => i.image?.match(PHOTO)?.[1]).filter(Boolean));
  await env.DB.batch([
    env.DB.prepare('UPDATE images SET list_id = ? WHERE list_id IS NULL AND id IN (SELECT value FROM json_each(?))').bind(listId, used),
    env.DB.prepare('DELETE FROM images WHERE list_id = ? AND id NOT IN (SELECT value FROM json_each(?))').bind(listId, used),
  ]);
}
