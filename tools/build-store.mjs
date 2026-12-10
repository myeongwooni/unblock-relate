#!/usr/bin/env node
/**
 * build-store.mjs — builds the persistent Relate store committed at
 * data/unblock.rl from data/seed.cypher.
 *
 * Mode: single file (`.rl` bundle). One file holds the WAL, the snapshot and
 * the catalogue, which is the easiest thing to hand to somebody: `relate -d
 * data/unblock.rl "MATCH (n) RETURN count(n)"` and they are looking at the
 * same graph the demo uses.
 *
 * Run: npm run build:store
 */
import { existsSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Database } from '@relate/relate';
import { splitStatements } from '../web/js/cypher.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const storePath = join(root, 'data/unblock.rl');
const seedPath = join(root, 'data/seed.cypher');

process.env.RELATE_SNAPSHOT_FORMAT ||= 'json'; // keep the snapshot readable + wasm-compatible

const { readFileSync } = await import('node:fs');
const statements = splitStatements(readFileSync(seedPath, 'utf8'));
if (statements.length === 0) {
  console.error('data/seed.cypher has no statements — run npm run build:seed first');
  process.exit(1);
}

if (existsSync(storePath)) rmSync(storePath, { force: true });

const db = Database.open(storePath);
const conn = db.connect();
let executed = 0;
try {
  for (const statement of statements) {
    try {
      conn.query(statement);
      executed += 1;
    } catch (error) {
      console.error(`statement ${executed + 1} failed:\n${statement}\n${error.message}`);
      process.exitCode = 1;
      throw error;
    }
  }
  db.checkpoint();
} finally {
  conn.close();
  db.close();
}

const counts = (() => {
  const readOnly = Database.open(storePath, { readOnly: true });
  const c = readOnly.connect();
  const rows = c
    .query(
      `MATCH (n) WITH labels(n)[0] AS label, count(*) AS n
       RETURN label, n ORDER BY n DESC`
    )
    .rows;
  const rels = c.query(`MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS n ORDER BY n DESC`).rows;
  const total = c.query('MATCH (n) RETURN count(n) AS n').single().n;
  c.close();
  readOnly.close();
  return { rows, rels, total };
})();

console.log(`store: ${storePath} (${(statSync(storePath).size / 1024).toFixed(0)} KiB, ${executed} statements)`);
console.log('nodes:', counts.rows.map((r) => `${r.label}=${r.n}`).join(' '));
console.log('relationships:', counts.rels.map((r) => `${r.type}=${r.n}`).join(' '));
console.log('total nodes:', counts.total);
