import { Database } from '@relate/relate';

const db = Database.open('/workspace/work/unblock/data/unblock.rl', { readOnly: true });
const conn = db.connect();
const SID = 'demo';

const impact = `
MATCH (x:Course) WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(x) }
MATCH (y:Course) WHERE y <> x AND NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(y) }
OPTIONAL MATCH (y)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (:Student {id: $sid})-[p:PASSED]->(o)
WITH x, y, g, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN o.code = x.code THEN 1 ELSE 0 END) AS isOption
WITH x, y, collect({id: g.id, kind: g.kind, min: g.min, optionCount: optionCount, met: met, isOption: isOption}) AS allGroups
WITH x, y, [z IN allGroups WHERE z.id IS NOT NULL] AS gs
WITH x, y,
     all(z IN gs WHERE CASE z.kind WHEN 'ALL' THEN z.met >= z.optionCount WHEN 'ANY' THEN z.met >= 1 WHEN 'N_OF' THEN z.met >= z.min ELSE true END) AS currentlyReady,
     all(z IN gs WHERE CASE z.kind WHEN 'ALL' THEN z.met + z.isOption >= z.optionCount WHEN 'ANY' THEN z.met + z.isOption >= 1 WHEN 'N_OF' THEN z.met + z.isOption >= z.min ELSE true END) AS wouldBeReady
WITH x, count(CASE WHEN wouldBeReady AND NOT currentlyReady THEN y END) AS unlocked
RETURN x.code AS code, unlocked ORDER BY unlocked DESC, code LIMIT 10`;

try {
  console.time('impact');
  console.log(conn.query(impact, { sid: SID }).rows);
  console.timeEnd('impact');
} catch (e) {
  console.log('IMPACT FAILED:', e.message);
}

// who unlocks CS410 in one step?
const one = `
MATCH (x:Course) WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(x) }
MATCH (y:Course {code: $target})
OPTIONAL MATCH (y)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (:Student {id: $sid})-[p:PASSED]->(o)
WITH x, y, g, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN o.code = x.code THEN 1 ELSE 0 END) AS isOption
WITH x, y, collect({id: g.id, kind: g.kind, min: g.min, optionCount: optionCount, met: met, isOption: isOption}) AS allGroups
WITH x, y, [z IN allGroups WHERE z.id IS NOT NULL] AS gs
WITH x, y, all(z IN gs WHERE CASE z.kind WHEN 'ALL' THEN z.met + z.isOption >= z.optionCount WHEN 'ANY' THEN z.met + z.isOption >= 1 WHEN 'N_OF' THEN z.met + z.isOption >= z.min ELSE true END) AS wouldBeReady
WITH x, count(CASE WHEN wouldBeReady THEN y END) AS n
RETURN x.code AS code, n ORDER BY n DESC, code LIMIT 5`;
try {
  console.log('\none-step-to-CS410:', conn.query(one, { sid: SID, target: 'CS410' }).rows);
} catch (e) {
  console.log('ONE FAILED:', e.message);
}

// what if: transaction + rollback
conn.close();
db.close();
