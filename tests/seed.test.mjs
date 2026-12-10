import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '@relate/relate';
import { splitStatements } from '../web/js/cypher.js';
import { root, seedStore, copyCommittedStore } from './helpers.mjs';

test('the seed script parses into statements without splitting quoted semicolons', () => {
  const statements = splitStatements(readFileSync(join(root, 'data/seed.cypher'), 'utf8'));
  assert.ok(statements.length > 700, `expected a large seed, got ${statements.length}`);
  assert.ok(statements.every((statement) => statement.trim().length > 0));
  assert.ok(
    statements.some((statement) => statement.includes("Newton\\'s laws")),
    'escaped apostrophes survive the splitter'
  );
});

test('seeding a fresh store creates the whole graph', () => {
  const store = seedStore();
  try {
    const counts = store.conn.query(
      `MATCH (n) WITH labels(n)[0] AS label, count(*) AS n RETURN label, n ORDER BY label`
    ).rows;
    const byLabel = Object.fromEntries(counts.map((row) => [row.label, row.n]));
    assert.equal(byLabel.Course, 50);
    assert.equal(byLabel.Requirement, 52);
    assert.equal(byLabel.Term, 5);
    assert.equal(byLabel.Program, 1);
    assert.equal(byLabel.Student, 1);
    assert.equal(byLabel.Meta, 1);

    const rels = store.conn.query(
      `MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS n ORDER BY type`
    ).rows;
    const byType = Object.fromEntries(rels.map((row) => [row.type, row.n]));
    assert.equal(byType.OPTION, 118, 'every requirement option is an edge to a course');
    assert.equal(byType.PREREQ_OF, 78, 'the derived projection covers every option');
    assert.equal(byType.HAS_REQUIREMENT, 52);
    assert.equal(byType.PASSED, 8);
    assert.equal(byType.ENROLLED_IN, 3);
    assert.equal(byType.OFFERED_IN, 149);
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});

test('seeding twice is idempotent', () => {
  const store = seedStore();
  try {
    const before = store.conn.query('MATCH (n) RETURN count(n) AS n').single().n;
    const statements = splitStatements(readFileSync(join(root, 'data/seed.cypher'), 'utf8'));
    store.conn.begin();
    for (const statement of statements) store.conn.query(statement);
    store.conn.commit();
    const after = store.conn.query('MATCH (n) RETURN count(n) AS n').single().n;
    assert.equal(after, before);
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});

test('the committed data/unblock.rl matches the seed', () => {
  const store = copyCommittedStore();
  try {
    const committed = store.conn.query('MATCH (n) RETURN count(n) AS n').single().n;
    const seed = seedStore();
    try {
      const fresh = seed.conn.query('MATCH (n) RETURN count(n) AS n').single().n;
      assert.equal(committed, fresh, 'rebuild the store with npm run build:store');
      const meta = store.conn.query('MATCH (m:Meta {id: "seed"}) RETURN m.version AS version').single();
      const freshMeta = seed.conn.query('MATCH (m:Meta {id: "seed"}) RETURN m.version AS version').single();
      assert.equal(meta.version, freshMeta.version);
    } finally {
      seed.conn.close();
      seed.db.close();
      seed.cleanup();
    }
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});

test('the store opens read-only and refuses writes', () => {
  const path = join(root, 'data/unblock.rl');
  const db = Database.open(path, { readOnly: true });
  const conn = db.connect();
  try {
    assert.equal(conn.query('MATCH (c:Course) RETURN count(c) AS n').single().n, 50);
    assert.throws(() => conn.query('CREATE (:Course {code: "HACK"})'), /read|read-only|read access/i);
  } finally {
    conn.close();
    db.close();
  }
});
