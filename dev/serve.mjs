// Runs the whole site with plain Node (24 or newer): a SQLite file holds the
// data and public/ holds the pages. Use it to try changes, or to host the site
// anywhere Node runs.
//
//   node dev/serve.mjs --host 127.0.0.1 --port 8796
//
// Settings come from environment variables:
//   DB_FILE      where the SQLite database lives (default: data/dev.sqlite)
//   TRUST_PROXY  set to 1 when a reverse proxy (nginx, Caddy...) sits in front,
//                so visitors are told apart by X-Forwarded-For, not the proxy's address
//   ADMIN_KEY, AMAZON_TAG, APPROX_PRICES, AMAZON_LOOKUP, AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { BlockList, isIPv6 } from 'node:net';
import { dirname, extname, join, normalize } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import worker from '../src/worker.js';
import { cleanList, Invalid } from '../src/validate.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
// public/_headers: a path on its own line, then its headers indented below it.
// "*" matches anything, as it does on Cloudflare.
const RULES = [];
for (const line of readFileSync(join(PUBLIC, '_headers'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  if (/^\s/.test(line)) {
    const colon = line.indexOf(':');
    RULES.at(-1).headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  } else {
    RULES.push({ pattern: new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`), headers: {} });
  }
}
const headersFor = (path) => Object.assign({}, ...RULES.filter((rule) => rule.pattern.test(path)).map((rule) => rule.headers));

// The few parts of the D1 API the Worker uses.
export function database(file) {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(join(ROOT, 'schema.sql'), 'utf8'));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => statement(sql, args).runNow(),
    runNow: () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      db.exec('BEGIN');
      try {
        const results = statements.map((s) => s.runNow());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export const assets = {
  async fetch(request) {
    const requested = new URL(request.url).pathname;
    let path = requested;
    if (path === '/') path = '/index.html';
    if (!extname(path)) path += '.html';
    const file = normalize(join(PUBLIC, path));
    if (!file.startsWith(PUBLIC + '/') || !TYPES[extname(file)]) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(file), { headers: { ...headersFor(requested), 'Content-Type': TYPES[extname(file)], 'Cache-Control': 'no-cache' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  },
};

// Unlike Cloudflare, this computer can reach its own network, so pasted links
// must not point there.
const internal = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) {
  internal.addSubnet(net, bits);
}
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]]) internal.addSubnet(net, bits, 'ipv6');

async function checkHost(name) {
  for (const { address } of await lookup(name, { all: true })) {
    if (internal.check(address, isIPv6(address) ? 'ipv6' : 'ipv4')) throw new Invalid("That address can't be looked up");
  }
}

async function seedDemo(DB) {
  const demo = cleanList(JSON.parse(readFileSync(join(ROOT, 'examples', 'demo.json'), 'utf8')));
  // The edit hash matches no key, so visitors can't change the demo.
  await DB.prepare('INSERT INTO lists (id, edit_hash, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data')
    .bind('demo', '-', JSON.stringify(demo)).run();
}

// The visitor's address, which the per-day limits are counted by. Behind one
// trusted reverse proxy the real address is the last one it appended.
export function clientIp(req, trustProxy) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  return (trustProxy && forwarded.at(-1)) || req.socket.remoteAddress;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { host: { type: 'string', default: '127.0.0.1' }, port: { type: 'string', default: '8796' } } });
  const { AMAZON_TAG, ADMIN_KEY, APPROX_PRICES, AMAZON_LOOKUP, AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET, DB_FILE, TRUST_PROXY } = process.env;
  const dbFile = DB_FILE || join(ROOT, 'data', 'dev.sqlite');
  mkdirSync(dirname(dbFile), { recursive: true });
  const env = {
    DB: database(dbFile), ASSETS: assets, checkHost,
    AMAZON_TAG, ADMIN_KEY, APPROX_PRICES, AMAZON_LOOKUP, AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET,
  };
  await seedDemo(env.DB);

  createServer(async (req, res) => {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 300_000) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    const url = `http://${req.headers.host}${req.url}`;
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    // The worker reads the visitor's address from this header (Cloudflare sets
    // it itself). Here it is worked out from the connection.
    const headers = { ...req.headers, 'cf-connecting-ip': clientIp(req, TRUST_PROXY === '1') };
    const request = new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
    const path = new URL(url).pathname;
    // As on Cloudflare: a matching file is served directly, everything else goes to the Worker.
    const isFile = ['/', '/edit', '/feedback', '/inbox'].includes(path) || (extname(path) && path !== '/agent.md');
    const response = isFile ? await assets.fetch(request) : await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(Number(values.port), values.host, () => console.log(`Shop For Me! on http://${values.host}:${values.port}/`));
}
