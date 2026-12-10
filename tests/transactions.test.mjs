/**
 * The what-if panel is a real transaction: write, ask, roll back — or commit.
 * Both paths are checked here, including durability across a reopen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '@relate/relate';
import * as Q from '../web/js/queries.js';
import { copyCommittedStore, rows } from './helpers.mjs';

const passedCount = (conn) =>
  conn.query('MATCH (:Student {id: $sid})-[:PASSED]->(c:Course) RETURN count(c) AS n', { sid: Q.SID })
    .single().n;

test('a simulated pass changes the answers inside the transaction and vanishes on rollback', () => {
  const store = copyCommittedStore();
  try {
    const before = rows(store.conn, Q.READINESS, { sid: Q.SID, credits: 27 });
    const beforeRow = before.find((row) => row.code === 'CS310');
    assert.equal(beforeRow.ready, false, 'CS310 starts locked');

    store.conn.begin();
    store.conn.query(Q.SIM_PASS, { sid: Q.SID, code: 'CS201', score: 70, term: '2026FA' });
    const inside = rows(store.conn, Q.READINESS, { sid: Q.SID, credits: 30 });
    const insideRow = inside.find((row) => row.code === 'CS310');
    assert.equal(insideRow.ready, true, 'inside the transaction CS310 is open');
    assert.equal(passedCount(store.conn), 9);
    store.conn.rollback();

    assert.equal(passedCount(store.conn), 8, 'the rollback took the pass back');
    const after = rows(store.conn, Q.READINESS, { sid: Q.SID, credits: 27 });
    assert.equal(after.find((row) => row.code === 'CS310').ready, false);
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});

test('a committed pass survives closing and reopening the store', () => {
  const store = copyCommittedStore();
  const path = store.path;
  try {
    store.conn.query(Q.SIM_PASS, { sid: Q.SID, code: 'CS201', score: 70, term: '2026FA' });
    store.db.checkpoint();
  } finally {
    store.conn.close();
    store.db.close();
  }
  const reopened = Database.open(path);
  const conn = reopened.connect();
  try {
    assert.equal(passedCount(conn), 9, 'the write is on disk');
    const row = rows(conn, Q.READINESS, { sid: Q.SID, credits: 30 }).find((item) => item.code === 'CS310');
    assert.equal(row.ready, true);
  } finally {
    conn.close();
    reopened.close();
    store.cleanup();
  }
});

test('a failed statement inside a transaction leaves the store untouched', () => {
  const store = copyCommittedStore();
  try {
    store.conn.begin();
    store.conn.query('CREATE (:Course {code: "ZZ999"})');
    assert.throws(() => store.conn.query('CREATE (:Course) SET nope.nope = 1 MATCH'));
    store.conn.rollback();
    const created = store.conn
      .query('MATCH (c:Course {code: "ZZ999"}) RETURN count(c) AS n')
      .single().n;
    assert.equal(created, 0);
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});

test('every console example runs against the store', () => {
  const store = copyCommittedStore();
  try {
    for (const example of Q.EXAMPLES) {
      const result = rows(store.conn, example.cypher, example.params ?? {});
      assert.ok(Array.isArray(result), `${example.id} returned rows`);
    }
  } finally {
    store.conn.close();
    store.db.close();
    store.cleanup();
  }
});
