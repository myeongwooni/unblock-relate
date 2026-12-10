/**
 * wasm-check.mjs — runs the browser engine (the WebAssembly build) in Node with
 * the same code path as web/js/db.worker.js: in-memory store, seed script inside
 * one transaction, then the app's queries. Catches "works in Node client, breaks
 * in the browser build" differences such as schema DDL inside a transaction.
 */
import { readFileSync } from 'node:fs';
import init, { RelateDb } from '@relate/relate-wasm';
import { splitStatements } from '../web/js/cypher.js';
import * as Q from '../web/js/queries.js';

const wasm = readFileSync('node_modules/@relate/relate-wasm/relate_bg.wasm');
await init({ module_or_path: wasm });

const db = new RelateDb();
const statements = splitStatements(readFileSync('web/data/seed.cypher', 'utf8'));
console.log('statements:', statements.length);

const exec = (sql, params) => {
  const parsed = JSON.parse(db.execute(sql, params ? JSON.stringify(params) : null));
  if (parsed.error) throw new Error(parsed.error);
  return parsed;
};

const t0 = Date.now();
db.begin();
try {
  for (let i = 0; i < statements.length; i += 100) {
    const chunk = statements.slice(i, i + 100).join(';\n');
    const results = db.executeScript(chunk);
    for (const r of results) {
      const parsed = JSON.parse(r);
      if (parsed.error) throw new Error('chunk at ' + i + ': ' + parsed.error);
    }
  }
  db.commit();
} catch (error) {
  db.rollback();
  throw error;
}
console.log('seeded in', Date.now() - t0, 'ms');

const nodes = exec('MATCH (n) RETURN count(n) AS n').rows[0].n;
const rels = exec('MATCH ()-[r]->() RETURN count(r) AS n').rows[0].n;
console.log('nodes', nodes, 'relationships', rels);

const meta = exec('MATCH (m:Meta {id: "seed"}) RETURN m.version AS v').rows[0];
console.log('seed version', meta.v);

const credits = exec(Q.CREDITS, { sid: Q.SID }).rows[0];
const t1 = Date.now();
const readiness = exec(Q.READINESS, { sid: Q.SID, credits: credits.credits });
console.log('readiness rows', readiness.rows.length, 'in', Date.now() - t1, 'ms');

for (const [name, sql, params] of [
  ['catalogue', Q.CATALOGUE, {}],
  ['edges', Q.EDGES, {}],
  ['transcript', Q.TRANSCRIPT, { sid: Q.SID }],
  ['enrolled', Q.ENROLLED, { sid: Q.SID }],
  ['student', Q.STUDENT, { sid: Q.SID }],
  ['targets', Q.TARGETS, { sid: Q.SID }],
  ['terms', Q.TERMS, {}],
  ['degree', Q.DEGREE, { sid: Q.SID }],
  ['blockers', Q.BLOCKER_PATHS, { code: 'CS410', sid: Q.SID }],
  ['chains', Q.SHORTEST_CHAINS, { sid: Q.SID, target: 'CS410' }],
  ['concepts', Q.CONCEPT_PATH, { code: 'CS410', sid: Q.SID }],
  ['impact', Q.IMPACT, { sid: Q.SID }],
  ['summary', Q.GRAPH_SUMMARY, {}],
  ['relsummary', Q.REL_SUMMARY, {}],
]) {
  const started = Date.now();
  const result = exec(sql, params);
  console.log(`  ${name.padEnd(10)} ${String(result.rows.length).padStart(3)} rows  ${String(Date.now() - started).padStart(4)} ms  ${result.error ?? ''}`);
}

// counterfactual through the wasm engine
db.begin();
exec(Q.SIM_PASS, { sid: Q.SID, code: 'CS201', score: 70, term: '2026FA' });
const inside = exec(Q.READINESS, { sid: Q.SID, credits: 30 }).rows;
db.rollback();
const after = exec('MATCH (:Student {id: $sid})-[:PASSED]->(c) RETURN count(c) AS n', { sid: Q.SID }).rows[0].n;
console.log('transaction: CS310 ready inside =', inside.find((r) => r.code === 'CS310').ready, '| passes after rollback =', after);

// a second open of the seed must not duplicate anything
const before = exec('MATCH (n) RETURN count(n) AS n').rows[0].n;
db.begin();
for (const statement of statements) db.execute(statement);
db.commit();
const afterReseed = exec('MATCH (n) RETURN count(n) AS n').rows[0].n;
console.log('re-seed idempotent:', before === afterReseed, `(${before} -> ${afterReseed})`);
