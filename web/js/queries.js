/**
 * queries.js — every Cypher statement the app runs, plus the handful of
 * JavaScript helpers that turn rows into verdicts.
 *
 * Design rule: the engine is the authority. Pass/fail counts and the `ready`
 * flag come from Cypher, never from re-implementing the rulebook in JS. The
 * helpers below only apply *hypothetical* extra passes to those counts (for
 * the what-if panel and the term planner), which is arithmetic on numbers the
 * database produced.
 */

export const SID = 'demo';

export const READINESS = `
MATCH (s:Student {id: $sid}), (c:Course)
WHERE NOT EXISTS { MATCH (s)-[:PASSED]->(c) }
OPTIONAL MATCH (c)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (s)-[p:PASSED]->(o)
OPTIONAL MATCH (s)-[e:ENROLLED_IN]->(o)
WITH s, c, g, collect(DISTINCT o.code) AS optionCodes, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met,
     sum(CASE WHEN p.score >= coalesce(g.minScore, 60) OR e IS NOT NULL THEN 1 ELSE 0 END) AS active
WITH s, c, collect({id: g.id, kind: g.kind, min: g.min, minScore: g.minScore,
                    options: optionCodes, optionCount: optionCount, met: met, active: active}) AS allGroups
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

export const CATALOGUE = `
MATCH (c:Course)
OPTIONAL MATCH (c)-[:OFFERED_IN]->(t:Term)
OPTIONAL MATCH (c)-[:TEACHES]->(k:Concept)
RETURN c.code AS code, c.title AS title, c.credits AS credits, c.level AS level, c.summary AS summary,
       [x IN collect(DISTINCT t.id) WHERE x IS NOT NULL] AS terms,
       [x IN collect(DISTINCT k.name) WHERE x IS NOT NULL] AS concepts
ORDER BY code`;

export const EDGES = `
MATCH (a:Course)-[r:PREREQ_OF]->(b:Course)
RETURN a.code AS from, b.code AS to, r.kind AS kind
ORDER BY from, to`;

export const TRANSCRIPT = `
MATCH (s:Student {id: $sid})-[p:PASSED]->(c:Course)
RETURN c.code AS code, p.score AS score, p.term AS term
ORDER BY p.term, c.code`;

export const ENROLLED = `
MATCH (s:Student {id: $sid})-[e:ENROLLED_IN]->(c:Course)
RETURN c.code AS code, e.term AS term
ORDER BY c.code`;

export const STUDENT = `
MATCH (s:Student {id: $sid})-[:STUDIES]->(p:Program)
RETURN s.displayName AS name, s.program AS program, p.name AS programName,
       p.creditsRequired AS creditsRequired, s.startTerm AS startTerm`;

export const TARGETS = `
MATCH (:Student {id: $sid})-[:TARGETS]->(c:Course)
RETURN c.code AS code ORDER BY code`;

export const CREDITS = `
MATCH (s:Student {id: $sid})-[p:PASSED]->(c:Course)
WHERE p.score >= 60
RETURN sum(c.credits) AS credits, count(c) AS courses`;

export const TERMS = `
MATCH (t:Term)
RETURN t.id AS id, t.label AS label, t.year AS year, t.season AS season, t.status AS status
ORDER BY t.year, t.season DESC`;

export const DEGREE = `
MATCH (s:Student {id: $sid})-[:STUDIES]->(p:Program)
OPTIONAL MATCH (p)-[:HAS_REQUIREMENT]->(g)
OPTIONAL MATCH (g)-[:OPTION]->(o:Course)
OPTIONAL MATCH (s)-[pp:PASSED]->(o)
WITH p, g, count(DISTINCT o) AS optionCount,
     sum(CASE WHEN pp.score >= coalesce(g.minScore, 60) THEN 1 ELSE 0 END) AS met
WITH p, collect({id: g.id, kind: g.kind, min: g.min, minScore: g.minScore,
                 label: g.label, optionCount: optionCount, met: met}) AS allGroups
RETURN p.code AS program, p.name AS name, p.creditsRequired AS creditsRequired,
       [x IN allGroups WHERE x.id IS NOT NULL] AS groups`;

export const BLOCKER_PATHS = `
MATCH p = (c:Course {code: $code})<-[:PREREQ_OF*1..8]-(leaf:Course)
WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(leaf) }
RETURN [n IN nodes(p) | n.code] AS path, length(p) AS hops
ORDER BY hops`;

export const SHORTEST_CHAINS = `
MATCH (done:Course) WHERE EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(done) }
MATCH p = shortestPath((done)-[:PREREQ_OF*1..10]->(:Course {code: $target}))
RETURN [n IN nodes(p) | n.code] AS chain, length(p) AS hops
ORDER BY hops LIMIT 6`;

export const UNLOCKS = `
MATCH p = (c:Course {code: $code})<-[:PREREQ_OF*1..8]-(leaf:Course)
WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(leaf) }
RETURN DISTINCT leaf.code AS code, min(length(p)) AS hops
ORDER BY hops, code`;

export const CONCEPT_PATH = `
MATCH p = (c:Course {code: $code})<-[:PREREQ_OF*0..8]-(src:Course)-[:TEACHES]->(k:Concept)
WHERE NOT EXISTS { MATCH (:Student {id: $sid})-[:PASSED]->(src) }
RETURN k.name AS concept, collect(DISTINCT src.code) AS taughtBy, min(length(p)) AS hops
ORDER BY hops, concept`;

export const IMPACT = `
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
RETURN x.code AS code, unlocked ORDER BY unlocked DESC, code`;

export const SIM_PASS = `
MATCH (s:Student {id: $sid}), (c:Course {code: $code})
MERGE (s)-[p:PASSED]->(c)
SET p.score = $score, p.term = $term, p.simulated = true
RETURN c.code AS code, p.score AS score`;

export const GRAPH_SUMMARY = `
MATCH (n)
WITH labels(n)[0] AS label, count(*) AS nodes
RETURN label, nodes ORDER BY nodes DESC`;

export const REL_SUMMARY = `
MATCH ()-[r]->()
RETURN type(r) AS type, count(*) AS relationships ORDER BY relationships DESC`;

/** The console's example shelf. Every entry is a real statement the app runs. */
export const EXAMPLES = [
  {
    id: 'readiness',
    title: 'Every course, and whether you can take it',
    blurb: 'One statement: the rulebook, your transcript, and the verdict per course.',
    cypher: READINESS,
    params: { sid: SID, credits: 27 },
  },
  {
    id: 'blockers',
    title: 'Why CS410 is still locked (every path down)',
    blurb: 'Variable-length traversal over the derived PREREQ_OF projection.',
    cypher: BLOCKER_PATHS,
    params: { code: 'CS410', sid: SID },
  },
  {
    id: 'chains',
    title: 'Shortest chain from something you have passed',
    blurb: 'shortestPath over PREREQ_OF, from any passed course to the target.',
    cypher: SHORTEST_CHAINS,
    params: { sid: SID, target: 'CS410' },
  },
  {
    id: 'impact',
    title: 'Which single course unlocks the most doors',
    blurb: 'Every (x, y) pair: would passing x make y ready? Counted per x.',
    cypher: IMPACT,
    params: { sid: SID },
  },
  {
    id: 'concepts',
    title: 'Concepts on your path you have not been taught',
    blurb: 'Target ← prereq chain ← teaching course → concept.',
    cypher: CONCEPT_PATH,
    params: { code: 'CS410', sid: SID },
  },
  {
    id: 'degree',
    title: 'Degree progress by requirement group',
    blurb: 'Programme rulebook: ALL / ANY / N_OF groups and how much is met.',
    cypher: DEGREE,
    params: { sid: SID },
  },
  {
    id: 'catalogue',
    title: 'Catalogue: offerings and concepts per course',
    blurb: 'Courses with their terms and the concepts they teach.',
    cypher: CATALOGUE,
    params: {},
  },
  {
    id: 'summary',
    title: 'What is in the store',
    blurb: 'Node and relationship counts — the shape of the graph.',
    cypher: GRAPH_SUMMARY,
    params: {},
  },
];

// ------------------------------------------------------------------ helpers

const PASS = 60;

/** "All of", "One of", "2 of", "Taken with", "90 credits". */
export function describeGroup(group) {
  switch (group.kind) {
    case 'ALL':
      return group.optionCount === 1 ? 'Requires' : 'All ' + group.optionCount + ' of';
    case 'ANY':
      return 'One of';
    case 'N_OF':
      return group.min + ' of';
    case 'COREQ':
      return 'Taken with or before';
    case 'CREDITS':
      return group.min + ' credits completed';
    default:
      return group.kind;
  }
}

/** Requirement text for tooltips and screen readers. */
export function requirementText(group) {
  const options = group.options ?? [];
  switch (group.kind) {
    case 'ALL':
      return 'complete ' + options.join(' and ');
    case 'ANY':
      return 'complete any one of ' + options.join(', ');
    case 'N_OF':
      return 'complete ' + group.min + ' of ' + options.join(', ');
    case 'COREQ':
      return 'be enrolled in or have passed ' + options.join(' or ');
    case 'CREDITS':
      return 'have ' + group.min + ' credits';
    default:
      return group.kind;
  }
}

/**
 * Apply a hypothetical pass to a group the database already counted.
 * `extraCodes` are courses the user is pretending to pass right now, and
 * `extraCredits` the credits those passes would add (both only ever affect
 * the arithmetic, never the store).
 */
export function groupStatus(
  group,
  { extraCodes = [], extraCredits = 0, credits = 0, passed = new Map() } = {}
) {
  const alreadyMet = group.met ?? 0;
  const alreadyActive = group.active ?? 0;
  const options = group.options ?? [];
  const optionCount = group.optionCount ?? options.length;
  const minScore = group.minScore ?? PASS;
  const isMet = (code) => (passed.get(code) ?? -1) >= minScore;
  // Only count assumed passes the transcript does not already count.
  const extraMet = extraCodes.filter((code) => options.includes(code) && !isMet(code)).length;
  const met = Math.min(alreadyMet + extraMet, optionCount || 1);
  const active = Math.min(alreadyActive + extraMet, optionCount || 1);

  let satisfied;
  let need = 0;
  switch (group.kind) {
    case 'ALL':
      satisfied = met >= optionCount;
      need = Math.max(0, optionCount - met);
      break;
    case 'ANY':
      satisfied = met >= 1;
      need = satisfied ? 0 : 1;
      break;
    case 'N_OF':
      satisfied = met >= group.min;
      need = Math.max(0, group.min - met);
      break;
    case 'COREQ':
      satisfied = active >= 1;
      need = satisfied ? 0 : 1;
      break;
    case 'CREDITS':
      satisfied = credits + extraCredits >= group.min;
      need = satisfied ? 0 : 1;
      break;
    default:
      satisfied = true;
  }
  return { satisfied, met, need };
}

/**
 * The verdict for one course.
 *
 * @param {string} code      course code
 * @param {object|null} row  that course's row of READINESS (null once passed)
 * @param {object} ctx       { passed, enrolled, credits, term, offerings }
 * @param {object} extra     { codes: [], credits: 0 } hypothetical passes
 */
export function verdictFor(code, row, ctx, extra = { codes: [], credits: 0 }) {
  const score = ctx.passed.get(code);
  if (score !== undefined && score >= PASS) {
    return { status: 'passed', score, groups: [] };
  }
  if (!row) return { status: 'unknown', groups: [] };
  const groups = (row.groups ?? []).map((group) => ({
    ...group,
    ...groupStatus(group, {
      extraCodes: extra.codes ?? [],
      extraCredits: extra.credits ?? 0,
      credits: ctx.credits ?? 0,
      passed: ctx.passed,
    }),
  }));
  const blocking = groups.filter((group) => !group.satisfied);
  const offered = (ctx.offerings.get(code) ?? []).includes(ctx.term);
  if (ctx.enrolled.get(code) === ctx.term) {
    return { status: 'current', groups };
  }
  if (blocking.length > 0) {
    return {
      status: 'blocked',
      groups,
      blocking,
      blockingCount: blocking.length,
      missing: blocking.reduce((n, group) => n + group.need, 0),
    };
  }
  if (!offered) return { status: 'closed', groups };
  return { status: 'open', groups };
}

/** Requirement groups keyed by course code, ready for the planner. */
export function groupsByCourse(readinessRows) {
  const map = new Map();
  for (const row of readinessRows) map.set(row.code, row.groups ?? []);
  return map;
}

/**
 * Greedy term-by-term plan to a target course.
 *
 * A heuristic, not an optimiser: each term it takes the on-path courses it can
 * take, up to a credit cap, and assumes they are all passed. The UI labels it
 * "earliest feasible term (greedy)".
 */
export function planToTarget({ courses, edges, terms, ctx, target, maxCredits = 12 }) {
  const passed = new Set();
  for (const [code, score] of ctx.passed) if (score >= PASS) passed.add(code);
  // Courses being taken right now are assumed to pass — the plan starts after them.
  const assumed = new Set(ctx.enrolled.keys());
  for (const code of assumed) passed.add(code);

  const parents = new Map();
  for (const edge of edges) {
    if (!parents.has(edge.to)) parents.set(edge.to, []);
    parents.get(edge.to).push(edge.from);
  }
  const needed = new Set();
  const stack = [target];
  while (stack.length) {
    const code = stack.pop();
    for (const parent of parents.get(code) ?? []) {
      if (!needed.has(parent)) {
        needed.add(parent);
        stack.push(parent);
      }
    }
  }
  const depthTo = new Map([[target, 0]]);
  const queue = [target];
  while (queue.length) {
    const code = queue.shift();
    for (const parent of parents.get(code) ?? []) {
      if (!depthTo.has(parent)) {
        depthTo.set(parent, depthTo.get(code) + 1);
        queue.push(parent);
      }
    }
  }

  const groupsByCodeMap = ctx.groupsByCode;
  const satisfied = (code) =>
    (groupsByCodeMap.get(code) ?? []).every(
      (group) =>
        groupStatus(group, {
          extraCodes: [...assumed],
          extraCredits: creditBuffer,
          credits: ctx.credits ?? 0,
          passed: ctx.passed,
        }).satisfied
    );

  const plan = [];
  let firstTerm = null;
  let creditBuffer = 0;
  for (const term of terms) {
    if (
      firstTerm === null &&
      (ctx.offerings.get(target) ?? []).includes(term.id) &&
      satisfied(target)
    ) {
      firstTerm = term.id;
    }
    const candidates = courses
      .filter((course) => !passed.has(course.code))
      .filter((course) => (ctx.offerings.get(course.code) ?? []).includes(term.id))
      .filter((course) => satisfied(course.code))
      .sort((a, b) => {
        const pathA = needed.has(a.code) ? 1 : 0;
        const pathB = needed.has(b.code) ? 1 : 0;
        if (pathA !== pathB) return pathB - pathA;
        const depthA = depthTo.get(a.code) ?? 99;
        const depthB = depthTo.get(b.code) ?? 99;
        if (depthA !== depthB) return depthA - depthB;
        return a.code.localeCompare(b.code);
      });

    const chosen = [];
    let credits = 0;
    for (const course of candidates) {
      if (credits + course.credits > maxCredits) continue;
      chosen.push(course);
      credits += course.credits;
    }
    plan.push({ term: term.id, label: term.label, courses: chosen.map((c) => c.code), credits });
    for (const course of chosen) {
      passed.add(course.code);
      assumed.add(course.code);
      creditBuffer += course.credits;
    }
  }
  return { plan, firstTerm, reached: passed.has(target) };
}

/**
 * Assemble the evaluation context from the rows the app fetches once.
 * Everything here is read from the store; nothing is inferred.
 */
export function buildContext({ readiness, catalogue, transcript, enrolled, credits, term, terms }) {
  const passed = new Map();
  for (const row of transcript) passed.set(row.code, row.score);
  const enrolledMap = new Map();
  for (const row of enrolled) enrolledMap.set(row.code, row.term);
  const offerings = new Map();
  const courseByCode = new Map();
  for (const row of catalogue) {
    offerings.set(row.code, row.terms);
    courseByCode.set(row.code, row);
  }
  const rows = new Map();
  for (const row of readiness) rows.set(row.code, row);
  return {
    term,
    terms,
    passed,
    enrolled: enrolledMap,
    credits,
    offerings,
    rows,
    courseByCode,
    groupsByCode: groupsByCourse(readiness),
  };
}
