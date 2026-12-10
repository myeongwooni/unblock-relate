#!/usr/bin/env node
/**
 * inspect.mjs — open the committed store the way a judge would and print what
 * it holds. Read-only; nothing is written.
 *
 *   npm run inspect
 */
import { Database } from '@relate/relate';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Q from '../web/js/queries.js';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const db = Database.open(join(root, 'data/unblock.rl'), { readOnly: true });
const conn = db.connect();
const rows = (sql, params) => conn.query(sql, params).rows;

const count = (sql) => rows(sql)[0];

console.log('store       data/unblock.rl (read-only)');
const nodes = rows('MATCH (n) WITH labels(n)[0] AS label, count(*) AS n RETURN label, n ORDER BY n DESC');
const rels = rows('MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS n ORDER BY n DESC');
console.log('nodes      ', nodes.map((row) => `${row.label}=${row.n}`).join(' '));
console.log('relationships', rels.map((row) => `${row.type}=${row.n}`).join(' '));
console.log('total      ', count('MATCH (n) RETURN count(n) AS n').n, 'nodes');

const meta = rows('MATCH (m:Meta {id: "seed"}) RETURN m.version AS version, m.institution AS institution')[0];
console.log('seed version', meta.version, `(${meta.institution})`);

const student = rows(Q.STUDENT, { sid: Q.SID })[0];
const credits = rows(Q.CREDITS, { sid: Q.SID })[0];
console.log(`\nstudent    ${student.name} · ${student.programName} · ${credits.credits}/${student.creditsRequired} credits`);

const readiness = rows(Q.READINESS, { sid: Q.SID, credits: credits.credits });
const open = readiness.filter((row) => row.ready).map((row) => row.code);
console.log('open now   ', open.join(' ') || '—');

const impact = rows(Q.IMPACT, { sid: Q.SID }).filter((row) => open.includes(row.code)).slice(0, 3);
console.log('best next  ', impact.map((row) => `${row.code} (+${row.unlocked})`).join('  '));

const target = rows(Q.TARGETS, { sid: Q.SID })[0]?.code ?? 'CS410';
const blockers = rows(Q.BLOCKER_PATHS, { code: target, sid: Q.SID });
console.log(`\n${target}      ${blockers.length} prerequisite paths, deepest ${Math.max(...blockers.map((row) => row.hops))} hops`);
for (const row of blockers.filter((item) => item.hops <= 2).slice(0, 6)) {
  console.log('  ', row.path.join(' <- '));
}

const chains = rows(Q.SHORTEST_CHAINS, { sid: Q.SID, target });
console.log('shortest chain', chains[0]?.chain.join(' → '));

conn.close();
db.close();
