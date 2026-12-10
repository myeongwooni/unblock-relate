/**
 * Shared test fixture: a freshly seeded Relate store in a temp directory.
 *
 * The tests run against the real engine (@relate/relate native module) and the
 * real seed script, not a mock: if the Cypher in web/js/queries.js stops
 * matching the graph, these fail.
 */
import { Database } from '@relate/relate';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitStatements } from '../web/js/cypher.js';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function tempStore(prefix = 'unblock-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const path = join(dir, 'store.rl');
  return {
    path,
    dir,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Execute data/seed.cypher into a new store and hand back an open handle. */
export function seedStore(onProgress) {
  const temp = tempStore();
  const statements = splitStatements(readFileSync(join(root, 'data/seed.cypher'), 'utf8'));
  const db = Database.open(temp.path);
  const conn = db.connect();
  conn.begin();
  for (const statement of statements) conn.query(statement);
  conn.commit();
  onProgress?.(statements.length);
  return { ...temp, db, conn };
}

/** Copy the committed store so a test can write to it. */
export function copyCommittedStore() {
  const source = join(root, 'data/unblock.rl');
  if (!existsSync(source)) throw new Error('data/unblock.rl is missing — run npm run build:store');
  const temp = tempStore('unblock-copy-');
  copyFileSync(source, temp.path);
  const db = Database.open(temp.path);
  return { ...temp, db, conn: db.connect() };
}

export const rows = (conn, sql, params) => conn.query(sql, params).rows;
