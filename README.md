# Unblock

[한국어 버전 (README.ko.md)](README.ko.md)

**A prerequisite graph that explains every locked course — and finds the one course that opens it.**

Live demo: **https://myeongwooni.github.io/unblock-relate/** (no install, no API key, no account — Relate runs as WebAssembly in the tab)

<!-- TODO(before submission): replace with a screenshot committed to the repo -->
![Unblock: the prerequisite map, with CS410 selected](docs/screenshot-map.png)

Unblock is a degree-planning demo for a fictional university. It answers the three questions a course catalogue cannot:

1. **Why is this course locked?** Not "prerequisite not met", but the exact requirement group that fails, the courses underneath it, and the deepest courses that are actually the root cause.
2. **What single course opens the most doors?** Computed across every (course, course) pair in the graph, in one Cypher statement.
3. **When could I actually take it?** Prerequisites decide *order*; offering windows decide *time*. Unblock plans term by term and says "Fall 2028", not "sometime".

---

## Use case

Course catalogues state prerequisites as prose ("CS 310 or consent; one of CS 320/340/370; 90 credits"). Registration systems collapse all of that into one sentence — *prerequisite not met* — and students are left to reconstruct a five-course chain by hand. The interesting part is not a list of missing courses; it is the **shape of the dependency**:

- Which missing course is the *real* root cause, and which are just consequences of it?
- If I pass this one course, how many doors actually open?
- The chain `CS101 → CS102 → CS201 → CS310 → CS370 → CS410` is six courses deep — where does it start, and which term can each link be taken in?
- A course offered only in Spring that requires a course offered only in Fall silently costs a student a whole year. Nobody tells them until they fail to register.

**Who benefits:** students planning a term (the demo persona, Alex Rivera, is trying to reach the CS capstone); academic advisors, who answer these questions one student at a time; and department schedulers, who can see which offering windows make a programme unreachable.

**The relationships that carry the answer:**

| Relationship | Why it matters |
| --- | --- |
| `(:Course)-[:HAS_REQUIREMENT]->(:Requirement)-[:OPTION]->(:Course)` | The rulebook itself: a requirement group is `ALL`, `ANY`, `N_OF`, a corequisite, or a credit floor. A correct verdict is a traversal of this tree, not a flat lookup. |
| `(:Course)-[:PREREQ_OF]->(:Course)` | A derived projection of the rulebook (built by `tools/build-seed.mjs`) so that "how deep is this door" and "what is the shortest chain" are single-hop-type path queries. |
| `(:Course)-[:OFFERED_IN]->(:Term)` | Turns an eligibility answer into a *date*. A course can be perfectly eligible and still not run this term. |
| `(:Student)-[:PASSED {score,term}]->(:Course)` / `[:ENROLLED_IN]` | The transcript. Every verdict is evaluated against it, and the what-if panel writes hypotheticals into this same edge. |
| `(:Course)-[:TEACHES]->(:Concept)` | The second graph: which concepts sit on the unmet path and which courses could teach them. |
| `(:Program)-[:HAS_REQUIREMENT]->(:Requirement)` | Degree progress, using exactly the same group semantics as course prerequisites. |

## How it uses Relate

- **Mode: single file** — `data/unblock.rl` (one `.rl` bundle: WAL, snapshot and catalogue in one file). A `.rl` file is the thing you can hand to somebody: `relate -d data/unblock.rl "MATCH (n) RETURN count(n)"`, or open it read-only with the Node or Python client, and you are looking at the exact graph the demo shows.
- **Why this mode:** the graph belongs to *one* application (one student's plan), it is small (232 nodes, 545 relationships), and it should be disposable and portable — clone the repo and the data is there, with no server, no signup, no connection string. In the browser the same seed runs as the published **WebAssembly** build, in a durable **OPFS** store (`opfs://unblock`) that re-seeds itself when the dataset's version hash changes.
- **What the graph models:** 50 courses, 52 requirement groups, 118 option edges, 5 terms, 149 offering edges, 122 concepts, 135 teaching edges, 1 programme, 1 student, 8 passed edges, 3 in-progress edges. `npm run inspect` prints all of it.

Relate capabilities exercised (all on the current Cypher 25 dialect):

- **Embedded, in-process**: the rulebook queries run inside the page, in the WASM build — `@relate/relate-wasm` 1.6.0, vendored in `web/vendor/relate-wasm` so the demo has no build step and no CDN dependency.
- **Cypher**: pattern predicates (`EXISTS { … }`), list comprehensions with `CASE`, quantified paths (`[:PREREQ_OF*1..8]`), `shortestPath`, `collect`/`sum(CASE …)` aggregation to evaluate requirement groups **inside the database**, `MERGE`, and schema DDL (uniqueness constraints on `Course.code`, `Requirement.id`, `Term.id`, `Concept.name`, `Program.code`).
- **Transactions**: the what-if panel opens a transaction, writes a hypothetical pass with `MERGE`, re-runs the same readiness statement, and rolls back — or commits, if you ask it to keep the change.
- **Persistence and read-only opens**: `data/unblock.rl` is opened read-only by `tools/inspect.mjs` and by the test suite; the tests prove a committed write survives a close/reopen.
- **One graph, two engines**: the same `data/seed.cypher` seeds the `.rl` store (Node client) and the browser store (WASM), so the demo and the repository cannot drift apart — `tests/seed.test.mjs` fails if they do.

The whole rulebook is evaluated with Cypher, not re-implemented in JavaScript. The flagship statement returns a verdict for **every** course in one shot:

```cypher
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
ORDER BY code
```

`web/js/queries.js` holds this statement and the seven others the app runs; the page's Cypher console runs the same text, editable.

## Setup and run

Prerequisites: **Node.js 20 or newer** and npm. Nothing else — no database server, no Python, no API key.

```bash
git clone https://github.com/myeongwooni/unblock-relate.git
cd unblock-relate
npm ci

# 1. Look at the graph the way a judge would: read-only, no server.
npm run inspect
#    store       data/unblock.rl (read-only)
#    nodes       Course=50 Concept=122 Requirement=52 Term=5 ...
#    student     Alex Rivera · BSc Computer Science · 27/120 credits
#    open now    CS201 CS230 ENGL210 MATH171 MATH251 PHYS102 STAT210 ...
#    CS410       21 prerequisite paths, deepest 4 hops

# 2. Run the tests (30 tests, against the real engine).
npm test

# 3. Open the demo locally.
npm run serve          # http://localhost:8080
```

The hosted demo is the same `web/` directory published by GitHub Pages:
**https://myeongwooni.github.io/unblock-relate/**

Rebuild everything from the authored dataset (`data/curriculum.json`):

```bash
npm run build     # seed.cypher -> data/unblock.rl -> web/data/*
```

**A five-click tour of the demo:**

1. **Click `CS410`** (a red node, bottom right). The right panel says *Locked*, with two unmet requirement groups — `All 2 of CS310, CS330` and `One of CS320/CS340/CS370`.
2. **"What is actually in the way"** lists the courses you could actually take now — CS201 (in progress), ENGL210, MATH171 — rather than the ten unmet courses above them.
3. **"Simulate a pass"** on `CS330`. The panel answers with how many courses would open and whether CS410 would then be clear, then notes the transaction was rolled back.
4. **"Earliest feasible term"** plans the terms: CS310/CS210/CS220 in Spring 2027, … CS410 in Fall 2028.
5. **Change the term selector to Spring 2027** — nodes that are eligible but not offered (`ART120`) turn amber. Then run *"Which single course unlocks the most doors"* in the Cypher console at the bottom.

## Where the data lives

| Path | What it is |
| --- | --- |
| **`data/unblock.rl`** | **The persistent Relate store.** A single-file `.rl` bundle, built by `tools/build-store.mjs`, committed to the repository. 232 nodes, 545 relationships. Open it read-only: `npm run inspect`, or `relate -d data/unblock.rl "MATCH (p:Course)-[:PREREQ_OF*1..3]->() RETURN count(p)"`. |
| `data/seed.cypher` | The generated, idempotent seed script (795 statements) that produces the store. Committed so the graph can be read as text. |
| `data/curriculum.json` | The authored dataset: a fictional university's catalogue, requirement rules, terms and one student's transcript. |
| `web/data/seed.cypher`, `web/data/meta.json` | What the browser loads. `meta.json` carries the dataset's version hash; a browser store holding an older hash re-seeds itself. |
| `web/vendor/relate-wasm/` | `@relate/relate-wasm` 1.6.0, vendored (Apache-2.0) so the page needs no bundler and no CDN. |
| `docs/screenshot-*.png` | Screenshots of the running demo. |

The browser's own store is `opfs://unblock` (OPFS, durable per browser). Click the store chip in the header to re-seed it; if OPFS is unavailable (some private windows) the page falls back to an in-memory store seeded from `web/data/seed.cypher` and says so in the header.

## How it works

| Statement | Question it answers | Technique |
| --- | --- | --- |
| `READINESS` | Can I take this course, and which requirement groups fail? | `sum(CASE …)` per group, `all(CASE …)` for the verdict |
| `BLOCKER_PATHS` | What is underneath this locked course? | `[:PREREQ_OF*1..8]` with a pattern predicate on the transcript |
| `SHORTEST_CHAINS` | What is the shortest chain from something I passed? | `shortestPath()` over the derived edge |
| `IMPACT` | Which single course unlocks the most doors? | every `(x, y)` pair, group arithmetic with and without `x` |
| `CONCEPT_PATH` | Which concepts on this path have I never been taught? | `(:Course)<-[:PREREQ_OF*0..8]-(:Course)-[:TEACHES]->(:Concept)` |
| `DEGREE` | How far through the programme am I, group by group? | aggregation over `(:Program)-[:HAS_REQUIREMENT]->(:Requirement)` |
| `SIM_PASS` | What if I pass this course? | `MERGE` inside an explicit transaction, then `ROLLBACK` |
| `CATALOGUE`, `EDGES`, `TERMS`, … | The map itself | projection of course, term and edge data |

The UI is plain ES modules — no framework, no build step: `web/js/app.js` (panels), `graph.js` (deterministic layered layout, one column per course level, barycentre ordering), `queries.js` (statements + rule arithmetic), `engine.js` / `db.worker.js` (the Relate worker).

**Two honest design notes.**

1. *The planner is a heuristic.* "Earliest feasible term" is a greedy forward simulation: each term it takes on-path courses it can take, up to 12 credits, and assumes they are passed. It is not an optimiser, and the UI says "greedy".
2. *Why the browser seeds from Cypher instead of opening `data/unblock.rl`.* The published `@relate/relate-wasm` 1.6.0 does not ship the bundle-bytes entry point (`RelateDb.openBundle`), so the page replays the committed seed into an OPFS store instead of opening the committed bundle. The bundle itself is real and is what `npm run inspect` and the tests open. The graph is identical either way: `tests/seed.test.mjs` compares the two.

## Tests

```bash
npm test    # node --test tests/*.test.mjs
```

30 tests, all against the real engine (`@relate/relate` native module, and the WASM build for the page):

- `tests/seed.test.mjs` — the seed parses, seeds 232 nodes / 545 relationships, is idempotent, and **matches the committed `.rl` store**; the store opens read-only and refuses writes.
- `tests/rules.test.mjs` — the verdicts: a course is `open` only when every group is satisfied and it runs that term; the capstone is blocked by exactly two groups; a credit-floor course is blocked on credits; a hypothetical pass satisfies only the groups it belongs to; blockers reach four levels deep; the impact ranking puts CS201 first (+4 courses); the planner reaches CS410 in Fall 2028 and respects Spring-only/Fall-only offering windows.
- `tests/transactions.test.mjs` — a simulated pass changes answers inside a transaction and vanishes on rollback; a committed pass survives a close/reopen; a failed statement leaves the store untouched; every console example runs.
- `tests/ui.test.mjs` — renders `web/index.html` in jsdom with a Worker shim running the real WASM engine: 50 nodes drawn, 78 edges, the verdict panel fills, the term selector changes verdicts, the console prints 42 rows, and the what-if round trip answers.

`tools/wasm-check.mjs` (`node tools/wasm-check.mjs`) runs the browser engine path in Node — the same seed, in one transaction, then all fourteen statements — so a difference between the Node client and the browser build shows up before the page does.

CI: `.github/workflows/ci.yml` lives in `docs/github-workflows/ci.yml` in this repository, because the GitHub connection used to push could not create workflow files. To turn it on, copy it to `.github/workflows/ci.yml` (it runs `npm ci`, a full rebuild, `npm run inspect`, and `npm test` on Ubuntu with Node 22). The same commands run locally in the order above.

## AI-assisted development

This project was built during the Relate by Neo4j Hackathon (Nov 11 – Dec 12, 2026) with an **AI coding assistant** (Pickle, driving Claude): it drafted the curriculum dataset, the Cypher statements, the UI and the test suite alongside the author, who directed the design, ran every command, and reviewed the result. No code was copied from other projects; the only third-party code is `@relate/relate` and `@relate/relate-wasm` (Apache-2.0, vendored), and `jsdom` (MIT, test-only). The dataset is fictional: "Northgate University" and its catalogue do not exist, and no real student data is used. All code is MIT-licensed (`LICENSE`).

## Limitations

- Fictional catalogue and a single demo student; the rules engine is general, the data is not.
- The term planner is greedy (above), and knows only the five terms in the store.
- Seats and capacity are not modelled; a course that runs is assumed to have room.
- The browser store is per-browser. Nothing about it is shared, and clearing site data removes it — the repository's `data/unblock.rl` is the source of truth.

## License

MIT — see [`LICENSE`](LICENSE). Relate itself is Apache-2.0, © Neo4j, Inc.
