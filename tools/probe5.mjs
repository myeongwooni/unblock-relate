import { Database } from '@relate/relate';
import * as Q from '../web/js/queries.js';

const db = Database.open('../work/unblock/data/unblock.rl'.replace('../work/unblock/', '/workspace/work/unblock/'), { readOnly: true });
const conn = db.connect();
const run = (sql, params = {}) => conn.query(sql, params).rows;

const readiness = run(Q.READINESS, { sid: Q.SID, credits: 27 });
const catalogue = run(Q.CATALOGUE);
const transcript = run(Q.TRANSCRIPT, { sid: Q.SID });
const enrolled = run(Q.ENROLLED, { sid: Q.SID });
const terms = run(Q.TERMS);
const credits = run(Q.CREDITS, { sid: Q.SID })[0];
const edges = run(Q.EDGES);

console.log('terms order:', terms.map((t) => t.id).join(' '));
const ctx = Q.buildContext({ readiness, catalogue, transcript, enrolled, credits: credits.credits, term: '2026FA', terms });

const statuses = {};
for (const row of readiness) {
  const v = Q.verdictFor(row.code, row, ctx);
  statuses[row.code] = v;
}
const byStatus = {};
for (const [code, v] of Object.entries(statuses)) {
  byStatus[v.status] = byStatus[v.status] ?? [];
  byStatus[v.status].push(code);
}
console.log('statuses:', Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [k, v.join(' ')])));

for (const code of ['CS410', 'CS310', 'CS373', 'CS370', 'CS480', 'HIST110', 'CS201']) {
  const v = statuses[code];
  console.log(code, v.status, v.blocking ? v.blocking.map((g) => `${g.kind}${g.min ?? ''}:${g.met}/${g.optionCount}`) : '', v.groups?.length);
}

const target = 'CS410';
const upcoming = terms.slice(terms.findIndex((t) => t.id === '2026FA') + 1);
const plan = Q.planToTarget({ courses: catalogue, edges, terms: upcoming, ctx, target, maxCredits: 12 });
console.log('plan firstTerm', plan.firstTerm, 'reached', plan.reached);
for (const term of plan.plan) console.log(' ', term.label, term.credits, term.courses.join(','));

const blockers = run(Q.BLOCKER_PATHS, { code: target, sid: Q.SID });
console.log('blocker paths:', blockers.length, 'deepest', Math.max(...blockers.map((b) => b.hops)));
const shortest = run(Q.SHORTEST_CHAINS, { sid: Q.SID, target });
console.log('chains:', shortest.map((c) => c.chain.join('>')));
const impact = run(Q.IMPACT, { sid: Q.SID }).slice(0, 5);
console.log('impact:', impact);
const degree = run(Q.DEGREE, { sid: Q.SID })[0];
console.log('degree groups:', degree.groups.map((g) => `${g.label}:${g.met}/${g.kind === 'ALL' ? g.optionCount : g.min}`));
conn.close();
db.close();
