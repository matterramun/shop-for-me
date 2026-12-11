// Prints the SQL that adds the sample list (/l/demo) to the database:
//   node dev/demo-sql.mjs > demo.sql && npx wrangler d1 execute wishlist --remote --file demo.sql
import { readFileSync } from 'node:fs';
import { cleanList } from '../src/validate.js';

const demo = cleanList(JSON.parse(readFileSync(new URL('../examples/demo.json', import.meta.url))));
const quote = (text) => `'${text.replaceAll("'", "''")}'`;
// The edit hash matches no key, so visitors can't change the sample.
console.log(`INSERT INTO lists (id, edit_hash, data) VALUES ('demo', '-', ${quote(JSON.stringify(demo))}) ON CONFLICT (id) DO UPDATE SET data = excluded.data;`);
