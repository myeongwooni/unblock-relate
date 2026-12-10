import { Database } from '@relate/relate';
import { readFileSync } from 'node:fs';

const store = '/workspace/work/unblock/data/unblock.rl';
const db = Database.open(store, { readOnly: true });
const conn = db.connect();

const show = (label, rows) => {
  console.log(`\n### ${label}`);
  console.log(rows.slice(0, 12));
};

const SID = 'demo';

const readiness = `
MATCH (s:Student {id: $sid}), (c:Course)
WHERE NOT EXISTS { MATCH (s)-[:PASSED]->(c) }
OPTIONAL MATCH (c)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (s)-[p:PASSED]->(o)
OPTIONAL MATCH (s)-[e:ENROLLED_IN]->(o)
WITH s, c, g, count(o) AS options,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) OR e IS NOT NULL THEN 1 ELSE 0 END) AS active
WITH s, c, collect({id: g.id, kind: g.kind, min: g.min, options: options, met: met, active: active}) AS allGroups
WITH s, c, [x IN allGroups WHERE x.id IS NOT NULL] AS groups
RETURN c.code AS code, c.title AS title, c.credits AS credits, groups,
       all(x IN groups WHERE CASE x.kind
             WHEN 'ALL' THEN x.met = x.options
             WHEN 'ANY' THEN x.met >= 1
             WHEN 'N_OF' THEN x.met >= x.min
             WHEN 'COREQ' THEN x.active >= 1
             WHEN 'CREDITS' THEN $credits >= x.min
             ELSE true END) AS ready
ORDER BY code`;

try {
  const rows = conn.query(readiness, { sid: SID, credits: 24 }).rows;
  show('readiness', rows.map((r) => ({ code: r.code, ready: r.ready, groups: r.groups })));
  console.log('ready count', rows.filter((r) => r.ready).length);
  console.log('ready courses', rows.filter((r) => r.ready).map((r) => r.code).join(' '));
} catch (e) {
  console.log('READINESS FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH p = (c:Course {code: $code})-[:PREREQ_OF*1..8]->(leaf:Course)
     WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(leaf) }
     RETURN [n IN nodes(p) | n.code] AS path, length(p) AS hops
     ORDER BY hops`,
    { code: 'CS410', sid: SID }
  ).rows;
  show('blocker paths CS410', rows.map((r) => r.path.join(' > ')));
} catch (e) {
  console.log('BLOCKERS FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH (done:Course) WHERE EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(done) }
     MATCH p = shortestPath((done)-[:PREREQ_OF*1..10]->(:Course {code: $target}))
     RETURN [n IN nodes(p) | n.code] AS chain, length(p) AS hops ORDER BY hops LIMIT 5`,
    { sid: SID, target: 'CS410' }
  ).rows;
  show('shortest chains to CS410', rows);
} catch (e) {
  console.log('SHORTEST FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH (target:Course {code: $code})-[:TEACHES]->(k:Concept)<-[:TEACHES]-(other:Course)
     WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(other) }
     RETURN k.name AS concept, collect(DISTINCT other.code) AS courses ORDER BY concept`,
    { code: 'CS410', sid: SID }
  ).rows;
  show('concept gaps CS410', rows);
} catch (e) {
  console.log('CONCEPTS FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH (s:Student {id: $sid})-[:STUDIES]->(p:Program)
     OPTIONAL MATCH (p)-[:HAS_REQUIREMENT]->(g)
     OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
     OPTIONAL MATCH (s)-[pp:PASSED]->(o)
     WITH p, g, count(o) AS options, sum(CASE WHEN pp.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met
     WITH p, collect({id: g.id, kind: g.kind, min: g.min, label: g.label, options: options, met: met}) AS gs
     RETURN p.code AS program, p.creditsRequired AS creditsRequired, [x IN gs WHERE x.id IS NOT NULL] AS groups`,
    { sid: SID }
  ).rows;
  show('degree progress', rows);
} catch (e) {
  console.log('PROGRESS FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH (s:Student {id: $sid})-[p:PASSED]->(c:Course)
     RETURN sum(c.credits) AS credits, count(c) AS courses`,
    { sid: SID }
  ).rows;
  show('credits', rows);
} catch (e) {
  console.log('CREDITS FAILED:', e.message);
}

try {
  const rows = conn.query(
    `MATCH (c:Course {code: $code})-[:OFFERED_IN]->(t:Term) RETURN t.id AS term ORDER BY term`,
    { code: 'CS373' }
  ).rows;
  show('offerings CS373', rows);
} catch (e) {
  console.log('OFFERINGS FAILED:', e.message);
}
conn.close();
db.close();

// counterfactual on a writable copy
import { copyFileSync } from 'node:fs';
copyFileSync(store, '/tmp/cf.rl');
const wdb = Database.open('/tmp/cf.rl');
const w = wdb.connect();
try {
  w.begin();
  w.query(`MATCH (s:Student {id: $sid}), (c:Course {code: $code}) MERGE (s)-[p:PASSED]->(c) SET p.score = 70, p.term = '2026FA', p.simulated = true`, { sid: SID, code: 'CS201' });
  const before = w.query(`MATCH (:Student {id:$sid})-[:PASSED]->(c:Course) RETURN count(c) AS n`, { sid: SID }).single().n;
  const ready = w.query(readiness, { sid: SID, credits: 24 }).rows.filter((r) => r.ready).map((r) => r.code);
  w.rollback();
  const after = w.query(`MATCH (:Student {id:$sid})-[:PASSED]->(c:Course) RETURN count(c) AS n`, { sid: SID }).single().n;
  console.log('\n### counterfactual: passed count inside tx', before, 'after rollback', after);
  console.log('ready with CS201:', ready.join(' '));
} catch (e) {
  console.log('COUNTERFACTUAL FAILED:', e.message);
}
w.close();
wdb.close();
