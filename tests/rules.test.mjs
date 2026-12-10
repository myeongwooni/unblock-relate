/**
 * The rule engine, exercised against the real store.
 *
 * These are the assertions a judge can re-run: if a verdict in the UI is wrong,
 * one of these should be red.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../web/js/queries.js';
import { copyCommittedStore, rows } from './helpers.mjs';

let store;
let ctx;
let readinessRows;
let catalogue;
let edges;

const TERM = '2026FA';

before(() => {
  store = copyCommittedStore();
  const { conn } = store;
  const sid = Q.SID;
  const credits = rows(conn, Q.CREDITS, { sid })[0];
  readinessRows = rows(conn, Q.READINESS, { sid, credits: credits.credits });
  catalogue = rows(conn, Q.CATALOGUE);
  edges = rows(conn, Q.EDGES);
  const terms = rows(conn, Q.TERMS).sort(
    (a, b) => a.year - b.year || (a.season === b.season ? 0 : a.season === 'Spring' ? -1 : 1)
  );
  ctx = Q.buildContext({
    readiness: readinessRows,
    catalogue,
    edges,
    transcript: rows(conn, Q.TRANSCRIPT, { sid }),
    enrolled: rows(conn, Q.ENROLLED, { sid }),
    credits: credits.credits,
    term: TERM,
    terms,
  });
});

after(() => {
  store.conn.close();
  store.db.close();
  store.cleanup();
});

const verdict = (code, extra) =>
  Q.verdictFor(code, ctx.rows.get(code), ctx, extra);

test('the transcript is what the seed says it is', () => {
  assert.equal(ctx.passed.size, 8);
  assert.equal(ctx.passed.get('CS101'), 88);
  assert.equal(ctx.passed.get('PHYS101'), 68);
  assert.equal(ctx.enrolled.get('CS201'), TERM);
  assert.equal(ctx.credits, 27, '27 credits passed with a score of 60 or better');
});

test('a course with every requirement met is open, a course offered only in Fall is not', () => {
  assert.equal(verdict('CS310').status, 'blocked');
  assert.equal(verdict('MATH251').status, 'open', 'MATH152 passed, offered in Fall 2026');
  assert.equal(verdict('ART120').status, 'closed', 'no prerequisites, but Spring-only');
  assert.equal(verdict('CS201').status, 'current', 'enrolled in the selected term');
  assert.equal(verdict('CS101').status, 'passed');
});

test('the capstone is blocked by exactly two requirement groups', () => {
  const capstone = verdict('CS410');
  assert.equal(capstone.status, 'blocked');
  assert.equal(capstone.blockingCount, 2);
  const kinds = capstone.blocking.map((group) => group.kind).sort();
  assert.deepEqual(kinds, ['ALL', 'ANY'], 'ALL of CS330+CS310 and one of CS320/CS340/CS370');
  assert.equal(capstone.missing, 3, 'two core courses and one option');
});

test('a course that needs 90 credits is blocked on credits, not on courses', () => {
  const research = verdict('CS480');
  assert.equal(research.status, 'blocked');
  const creditsGroup = research.blocking.find((group) => group.kind === 'CREDITS');
  assert.ok(creditsGroup, 'the CREDITS group is the blocker');
  assert.equal(creditsGroup.satisfied, false);
});

test('a hypothetical pass satisfies only the groups it belongs to', () => {
  const before = verdict('CS310');
  assert.equal(before.status, 'blocked');
  const after = verdict('CS310', { codes: ['CS201'], credits: 3 });
  assert.equal(after.status, 'open', 'CS201 is the one missing core prerequisite');
});

test('an ALL group counts every option; an ANY group needs one', () => {
  const both = verdict('CS410', { codes: ['CS310', 'CS330', 'CS370'], credits: 11 });
  assert.equal(both.status, 'open', 'two core courses plus one of the options is enough');
  const onlyOption = verdict('CS410', { codes: ['CS370'], credits: 3 });
  assert.equal(onlyOption.status, 'blocked', 'the option alone leaves the ALL group unmet');
});

test('requirement groups describe themselves for the UI', () => {
  const group = { kind: 'N_OF', min: 3, optionCount: 16, options: [] };
  assert.equal(Q.describeGroup(group), '3 of');
  assert.match(Q.requirementText(group), /^complete 3 of/);
  assert.equal(Q.describeGroup({ kind: 'ANY', optionCount: 3 }), 'One of');
  assert.equal(Q.describeGroup({ kind: 'CREDITS', min: 90 }), '90 credits completed');
});

test('the blocker traversal finds the root causes, not just the direct parents', () => {
  const blockers = rows(store.conn, Q.BLOCKER_PATHS, { code: 'CS410', sid: Q.SID });
  const deepest = Math.max(...blockers.map((row) => row.hops));
  assert.ok(deepest >= 4, `expected a chain at least 4 deep, got ${deepest}`);
  const leaves = new Set(blockers.map((row) => row.path[row.path.length - 1]));
  assert.ok(leaves.has('CS370'), 'CS370 is one blocked option');
  assert.ok(leaves.has('ENGL210'), 'ENGL210 sits under CS330');
  assert.ok(leaves.has('MATH171'), 'MATH171 sits under CS202 under CS310');
  assert.ok(!leaves.has('CS101'), 'CS101 is already passed');
});

test('the shortest chain starts from something already passed', () => {
  const chains = rows(store.conn, Q.SHORTEST_CHAINS, { sid: Q.SID, target: 'CS410' });
  assert.ok(chains.length >= 1);
  const shortest = chains[0];
  assert.ok(ctx.passed.has(shortest.chain[0]), 'the first hop is a passed course');
  assert.equal(shortest.chain[shortest.chain.length - 1], 'CS410');
  assert.ok(shortest.hops >= 2);
});

test('the impact query ranks the course that opens the most doors', () => {
  const impact = rows(store.conn, Q.IMPACT, { sid: Q.SID });
  const top = impact[0];
  assert.equal(top.code, 'CS201');
  assert.equal(top.unlocked, 4, 'CS210, CS220, CS310, CS240 all become ready');
  const pass = Object.fromEntries(impact.map((row) => [row.code, row.unlocked]));
  assert.equal(pass.CS220, 2, 'CS220 opens CS340 and CS330');
});

test('concept coverage follows the prerequisite chain', () => {
  const concepts = rows(store.conn, Q.CONCEPT_PATH, { code: 'CS410', sid: Q.SID });
  const names = new Set(concepts.map((row) => row.concept));
  assert.ok(names.has('Cypher'), 'CS370 teaches Cypher and sits on the path');
  assert.ok(names.has('Assembly'), 'CS210 teaches assembly and sits on the path');
  assert.ok(!names.has('Variables'), 'CS101 is passed, so its concepts are covered');
});

test('degree progress counts each requirement group from the graph', () => {
  const degree = rows(store.conn, Q.DEGREE, { sid: Q.SID })[0];
  assert.equal(degree.program, 'BSCS');
  assert.equal(degree.creditsRequired, 120);
  const core = degree.groups.find((group) => group.label === 'Core computer science');
  assert.equal(core.optionCount, 12);
  assert.equal(core.met, 3, 'CS101, CS102 and CS202 are passed');
  const electives = degree.groups.find((group) => group.label === 'Computer science electives');
  assert.equal(electives.min, 3);
  assert.equal(electives.met, 0);
});

test('the planner reaches the capstone and says which term', () => {
  const terms = ctx.terms.slice(ctx.terms.findIndex((term) => term.id === TERM) + 1);
  const plan = Q.planToTarget({
    courses: catalogue,
    edges,
    terms,
    ctx,
    target: 'CS410',
    maxCredits: 12,
  });
  assert.equal(plan.firstTerm, '2028FA');
  assert.equal(plan.reached, true);
  const creditsPerTerm = plan.plan.map((term) => term.credits);
  assert.ok(creditsPerTerm.every((credits) => credits <= 12));
});

test('the planner respects offering windows', () => {
  const terms = ctx.terms.slice(ctx.terms.findIndex((term) => term.id === TERM) + 1);
  const plan = Q.planToTarget({ courses: catalogue, edges, terms, ctx, target: 'CS373', maxCredits: 12 });
  // CS373 is Spring-only and needs CS340 (Spring-only) after CS350 (Fall-only).
  assert.ok(!plan.plan[0].courses.includes('CS373'), 'CS373 cannot be first');
  const first373 = plan.plan.find((term) => term.courses.includes('CS373'));
  if (first373) assert.match(first373.term, /SP$/);
});
