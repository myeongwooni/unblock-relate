import { Database } from '@relate/relate';
import { readFileSync } from 'node:fs';

const store = '/workspace/work/unblock/data/unblock.rl';
const db = Database.open(store, { readOnly: true });
const conn = db.connect();
const SID = 'demo';

const rows = (q, p) => conn.query(q, p).rows;

console.log('### blocker tree for CS410 (reverse PREREQ_OF)');
const blockers = rows(
  `MATCH p = (c:Course {code: $code})<-[:PREREQ_OF*1..8]-(leaf:Course)
   WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(leaf) }
   RETURN [n IN nodes(p) | n.code] AS path, length(p) AS hops ORDER BY hops`,
  { code: 'CS410', sid: SID }
);
for (const r of blockers) console.log(' ', r.hops, r.path.join(' <- '));
console.log('deepest:', Math.max(...blockers.map((r) => r.hops)));

console.log('\n### concepts in the unmet prerequisite tree of CS410');
try {
  const conceptRows = rows(
    `MATCH p = (c:Course {code: $code})<-[:PREREQ_OF*0..8]-(src:Course)-[:TEACHES]->(k:Concept)
     WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(src) }
     RETURN k.name AS concept, collect(DISTINCT src.code) AS taughtBy ORDER BY concept`,
    { code: 'CS410', sid: SID }
  );
  console.log(conceptRows.slice(0, 10));
  console.log('total concepts', conceptRows.length);
} catch (e) {
  console.log('FAILED:', e.message);
}

console.log('\n### degree progress detail');
console.log(
  JSON.stringify(
    rows(
      `MATCH (s:Student {id: $sid})-[:STUDIES]->(p:Program)
       OPTIONAL MATCH (p)-[:HAS_REQUIREMENT]->(g)
       OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
       OPTIONAL MATCH (s)-[pp:PASSED]->(o)
       WITH p, g, count(o) AS options, sum(CASE WHEN pp.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met
       WITH p, collect({id: g.id, kind: g.kind, min: g.min, label: g.label, options: options, met: met}) AS gs
       RETURN p.code AS program, p.creditsRequired AS creditsRequired, [x IN gs WHERE x.id IS NOT NULL] AS groups`,
      { sid: SID }
    ),
    null,
    1
  )
);

console.log('\n### edges for the graph view');
const edges = rows(`MATCH (a:Course)-[r:PREREQ_OF]->(b:Course) RETURN a.code AS from, b.code AS to, r.kind AS kind`);
console.log('edges', edges.length, edges.slice(0, 4));

console.log('\n### course catalogue with terms');
const catalogue = rows(
  `MATCH (c:Course)
   OPTIONAL MATCH (c)-[:OFFERED_IN]->(t:Term)
   OPTIONAL MATCH (c)-[:TEACHES]->(k:Concept)
   RETURN c.code AS code, c.title AS title, c.credits AS credits, c.level AS level, c.summary AS summary,
          [x IN collect(DISTINCT t.id) WHERE x IS NOT NULL] AS terms,
          [x IN collect(DISTINCT k.name) WHERE x IS NOT NULL] AS concepts
   ORDER BY code`
);
console.log('courses', catalogue.length, catalogue.find((c) => c.code === 'CS410'));

console.log('\n### a course with no unmet prereqs but not offered in a term');
const offeringGap = rows(
  `MATCH (c:Course)
   WHERE NOT EXISTS { MATCH (c)-[:OFFERED_IN]->(:Term {id: $term}) }
   AND NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(c) }
   OPTIONAL MATCH (c)-[:OFFERED_IN]->(t:Term)
   RETURN c.code AS code, [x IN collect(DISTINCT t.id) WHERE x IS NOT NULL] AS terms ORDER BY code`,
  { term: '2027SP', sid: SID }
);
console.log(offeringGap.slice(0, 8), 'count', offeringGap.length);

console.log('\n### index / constraint listing');
try {
  console.log(rows('SHOW CONSTRAINTS'));
} catch (e) {
  console.log('SHOW CONSTRAINTS not supported:', e.message);
}
conn.close();
db.close();
