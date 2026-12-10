import { Database } from '@relate/relate';

const db = Database.open('/workspace/work/unblock/data/unblock.rl', { readOnly: true });
const conn = db.connect();
const SID = 'demo';

const readiness = `
MATCH (s:Student {id: $sid}), (c:Course)
WHERE NOT EXISTS { MATCH (s)-[:PASSED]->(c) }
OPTIONAL MATCH (c)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (s)-[p:PASSED]->(o)
OPTIONAL MATCH (s)-[e:ENROLLED_IN]->(o)
WITH s, c, g, collect(DISTINCT o.code) AS optionCodes, count(DISTINCT o) AS options,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) OR e IS NOT NULL THEN 1 ELSE 0 END) AS active
WITH s, c, collect({id: g.id, kind: g.kind, min: g.min, minScore: g.minScore, options: optionCodes, optionCount: options, met: met, active: active}) AS allGroups
WITH s, c, [x IN allGroups WHERE x.id IS NOT NULL] AS groups
RETURN c.code AS code, groups,
       all(x IN groups WHERE CASE x.kind
             WHEN 'ALL' THEN x.met = x.optionCount
             WHEN 'ANY' THEN x.met >= 1
             WHEN 'N_OF' THEN x.met >= x.min
             WHEN 'COREQ' THEN x.active >= 1
             WHEN 'CREDITS' THEN $credits >= x.min
             ELSE true END) AS ready
ORDER BY code`;

console.log('### readiness with option codes');
const rows = conn.query(readiness, { sid: SID, credits: 27 }).rows;
console.log(JSON.stringify(rows.find((r) => r.code === 'CS410'), null, 1));
console.log('ready:', rows.filter((r) => r.ready).map((r) => r.code).join(' '));

console.log('\n### impact: which single pass unlocks the most courses');
const impact = `
MATCH (x:Course) WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(x) }
MATCH (y:Course) WHERE y <> x AND NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(y) }
OPTIONAL MATCH (y)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (:Student {id: $sid})-[p:PASSED]->(o)
WITH x, y, g, collect(DISTINCT o.code) AS optionCodes, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN x.code IN collect(DISTINCT o.code) THEN 1 ELSE 0 END) AS isOption
WITH x, y, collect({id: g.id, kind: g.kind, min: g.min, optionCount: optionCount, met: met, isOption: isOption}) AS gs
WITH x, y, [z IN gs WHERE z.id IS NOT NULL] AS gs
WITH x, y, all(z IN gs WHERE CASE z.kind
       WHEN 'ALL' THEN z.met + z.isOption >= z.optionCount
       WHEN 'ANY' THEN z.met + z.isOption >= 1
       WHEN 'N_OF' THEN z.met + z.isOption >= z.min
       ELSE true END) AS unlocks
WITH x, count(CASE WHEN unlocks THEN y END) AS unlocked
RETURN x.code AS code, unlocked ORDER BY unlocked DESC, code LIMIT 8`;
try {
  console.time('impact');
  console.log(conn.query(impact, { sid: SID }).rows);
  console.timeEnd('impact');
} catch (e) {
  console.log('IMPACT FAILED:', e.message);
}

console.log('\n### constraints');
try {
  console.log(conn.query('SHOW CONSTRAINTS').rows);
} catch (e) {
  console.log('SHOW CONSTRAINTS failed:', e.message);
}
conn.close();
db.close();
