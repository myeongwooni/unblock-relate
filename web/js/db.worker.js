/**
 * db.worker.js — the Relate engine, off the page thread.
 *
 * The database is the Relate WebAssembly build (@relate/relate-wasm 1.6.0,
 * vendored in web/vendor/relate-wasm so the demo has no build step and no CDN
 * dependency).
 *
 * Store: a dedicated worker is required for OPFS, so the demo tries
 * `RelateDb.open('opfs://unblock')` — a durable store in the browser that
 * survives a reload — and falls back to an in-memory store (re-seeded from
 * data/seed.cypher on every load) where OPFS is unavailable, e.g. some private
 * windows. Either way the graph is the same one data/unblock.rl carries.
 */
import init, { RelateDb } from '../vendor/relate-wasm/relate.js';
import { splitStatements } from './cypher.js';

let db = null;
let mode = 'memory';
let version = null;

const respond = (id, ok, payload) => self.postMessage({ id, ok, ...payload });

function envelope(sql, params) {
  const raw = db.execute(sql, params ? JSON.stringify(params) : null);
  const parsed = JSON.parse(raw);
  if (parsed.error) {
    const error = new Error(parsed.error);
    error.cypher = parsed.error;
    error.envelope = parsed;
    throw error;
  }
  return {
    columns: parsed.columns ?? [],
    rows: parsed.rows ?? [],
    elapsed: parsed.elapsed_ms ?? 0,
    stats: parsed.stats ?? {},
    plan: parsed.plan ?? null,
    notifications: parsed.notifications ?? [],
  };
}

function readVersion() {
  try {
    const result = envelope('MATCH (m:Meta {id: "seed"}) RETURN m.version AS version');
    return result.rows[0]?.version ?? null;
  } catch (error) {
    return null;
  }
}

async function seed(seedUrl) {
  const text = await (await fetch(seedUrl, { cache: 'no-store' })).text();
  const statements = splitStatements(text);
  if (statements.length === 0) throw new Error('seed script is empty');
  db.begin();
  try {
    for (let i = 0; i < statements.length; i += 100) {
      const chunk = statements.slice(i, i + 100);
      const results = db.executeScript(chunk.join(';\n'));
      for (const result of results) {
        const parsed = JSON.parse(result);
        if (parsed.error) throw new Error(parsed.error);
      }
    }
    db.execute(`MERGE (m:Meta {id: 'seed'}) SET m.version = '${version}'`);
    db.commit();
  } catch (error) {
    db.rollback();
    throw error;
  }
  return statements.length;
}

async function open(seedUrl, seedVersion) {
  if (db) return summary();
  version = seedVersion;
  const wasmUrl = new URL('../vendor/relate-wasm/relate_bg.wasm', import.meta.url);
  await init(wasmUrl);
  try {
    db = await RelateDb.open('opfs://unblock');
    mode = 'opfs';
  } catch (error) {
    db = new RelateDb();
    mode = 'memory';
    self.postMessage({ type: 'log', message: `OPFS unavailable (${error.message}); using an in-memory store.` });
  }
  let seeded = 0;
  if (readVersion() !== version) {
    if (mode === 'opfs') {
      db.reset(); // a stale or half-written store is wiped before the reseed
    }
    seeded = await seed(seedUrl);
  }
  const stats = await summary();
  return { ...stats, seeded };
}

async function summary() {
  const counts = envelope('MATCH (n) RETURN count(n) AS nodes');
  const rels = envelope('MATCH ()-[r]->() RETURN count(r) AS relationships');
  return {
    mode,
    version: readVersion(),
    nodes: counts.rows[0]?.nodes ?? 0,
    relationships: rels.rows[0]?.relationships ?? 0,
  };
}

self.onmessage = async (event) => {
  const { id, op, sql, params, seedUrl, seedVersion } = event.data;
  try {
    switch (op) {
      case 'open':
        respond(id, true, { result: await open(seedUrl, seedVersion) });
        break;
      case 'query':
        respond(id, true, { result: envelope(sql, params) });
        break;
      case 'script': {
        const results = db.executeScript(sql, params ? JSON.stringify(params) : null);
        respond(id, true, { result: results.map((r) => JSON.parse(r)) });
        break;
      }
      case 'begin':
        db.begin();
        respond(id, true, { result: true });
        break;
      case 'commit':
        respond(id, true, { result: db.commit() });
        break;
      case 'rollback':
        db.rollback();
        respond(id, true, { result: true });
        break;
      case 'reset': {
        db.reset();
        const seeded = await seed(seedUrl);
        respond(id, true, { result: { ...(await summary()), seeded } });
        break;
      }
      case 'classify':
        respond(id, true, { result: JSON.parse(db.classify(sql)) });
        break;
      default:
        respond(id, false, { error: `unknown op ${op}` });
    }
  } catch (error) {
    respond(id, false, { error: error.cypher ?? error.message });
  }
};
