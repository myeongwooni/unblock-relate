# Devpost submission — Relate by Neo4j Hackathon

Everything below is ready to paste into the Devpost form. Nothing here is a placeholder except the screenshot paths, which are filled once the hosted demo has been captured.

---

## Project name

**Unblock**

## One-line summary (elevator pitch, 200 characters)

A prerequisite graph that explains every locked course — the root cause under it, the single course that opens the most doors, and the term it actually becomes reachable. Relate runs in the browser.

## Short description (what it does, ~2 sentences)

Unblock is a degree-planning demo built on Relate by Neo4j. Pick any course and it tells you, from the graph, why it is locked (which requirement group fails and which courses underneath are the real root cause), what passing one course would unlock, and the earliest term that course can actually be taken given offering windows — then lets you audit or rewrite the Cypher that produced the answer.

## "Try it out" instructions (paste into the Try it out field)

Open **https://myeongwooni.github.io/unblock-relate/** — it runs entirely in the browser (Relate compiled to WebAssembly): no install, no account, no API key. Relate creates a durable store in your browser (OPFS) and seeds it from the committed seed script on first load; the header chip tells you which store you got.

A five-click tour:

1. Click **CS410** (Capstone I). The panel says *Locked*, and lists two unmet requirement groups — `All 2 of CS310, CS330` and `One of CS320/CS340/CS370`.
2. Read **"What is actually in the way"**: it shows the courses you can start on now (CS201 in progress, ENGL210, MATH171), not the ten unmet courses above them.
3. Press **Simulate a pass** — the shelf is ordered by impact and starts on `CS201 · opens 4`. It reports the courses that would open, whether CS410 would then clear, and that the transaction was rolled back (you can commit it instead with one more click).
4. Read **"Earliest feasible term"** — CS310/CS210/CS220 in Spring 2027 → … → CS410 in Fall 2028 — then move the **term selector** to Spring 2027 and watch ART120 turn amber ("not offered").
5. In the **Cypher console** at the bottom, run *"Which single course unlocks the most doors"* (CS201, +4) or edit any statement and run it against the same graph.

From the command line: `npm ci && npm run inspect` opens the committed store `data/unblock.rl` read-only and prints the graph, and `npm test` runs 31 tests against the real engine.

## Built with

`Relate` · `@relate/relate` · `@relate/relate-wasm` · Cypher 25 · WebAssembly · OPFS · JavaScript (ES modules, no framework, no build step) · Node.js · `node:test` · jsdom · GitHub Pages

## Inspiration

Every university publishes prerequisites as prose — *"CS 310 or consent; one of CS 320/340/370; 90 credits"* — and every registration system collapses that into one line: **prerequisite not met**. A student is then left to reconstruct a five-course chain by hand from a PDF, and to discover on their own that a course offered only in Spring that requires a course offered only in Fall has quietly cost them a year.

We wanted a tool that answers the question students actually ask — *"why can't I take this, and what is the one thing I should do about it?"* — and we wanted the answer to be a **traversal**, not a lookup. That is exactly the shape of Relate's problem: a small graph that belongs to one application, where the interesting part is the relationships between a handful of node types, and where running a server to answer it would be absurd.

## What it does

For any course, against a student's transcript and a chosen term, Unblock answers:

- **Can I take it, and why not?** The verdict comes from one Cypher statement that evaluates every requirement group — `ALL`, `ANY`, `N_OF`, corequisite, credit floor — against the transcript, and returns `open` / `locked` / `not offered this term` / `passed` / `in progress`.
- **What is actually blocking me?** A variable-length traversal (`[:PREREQ_OF*1..8]`) walks down every prerequisite path, and the UI surfaces the **root causes** — the unmet courses that are themselves takeable now — instead of a list of symptoms.
- **What one course should I take next?** A single statement evaluates every (course, course) pair in the graph and counts, for each candidate, how many courses would become ready if you passed it. (CS201 opens four.)
- **What is the shortest chain from something I already passed?** `shortestPath()` over the derived prerequisite edge, from any passed course to the target.
- **When could I actually take it?** A term-by-term plan that respects both prerequisites and **offering windows**, so a Spring-only course behind a Fall-only course shows up as the year it really costs.
- **What if I pass this?** The what-if panel opens a real transaction, `MERGE`s the hypothetical pass, re-runs the same readiness statement, and rolls back — or commits it to the browser store if you want to keep it.
- **Which concepts have I never been taught?** Target ← prerequisite chain ← teaching course → concept, so a student can see the vocabulary they are missing, not just the course codes.

Everything is inspectable: each panel has a "Cypher behind this panel" disclosure, and the console runs the same statements, editable, against the same graph.

## How we built it

1. **The model first.** Requirement *groups* are nodes, not properties: `(:Course)-[:HAS_REQUIREMENT]->(:Requirement {kind, min, minScore})-[:OPTION]->(:Course)`. That single decision is what makes the answers traversals — and what lets the same group semantics serve both course prerequisites and the degree audit (`(:Program)-[:HAS_REQUIREMENT]->(:Requirement)`).
2. **A derived edge, on purpose.** `(:Course)-[:PREREQ_OF]->(:Course)` is materialised from the rulebook by the seed builder so that path queries are a single relationship type instead of an alternating walk through `Requirement` nodes. The rulebook stays the source of truth; the projection is rebuilt by `tools/build-seed.mjs`.
3. **A dataset worth reasoning about.** A fictional university (*Northgate*) with 50 courses across eight departments, 52 requirement groups, real prerequisite chains four levels deep, deliberate Spring-only/Fall-only offering windows, a 90-credit research course, a capstone that needs two core courses *and* one of three options, and one student's transcript (8 passed, 3 in progress).
4. **The engine.** The seed is idempotent Cypher (`MERGE` throughout, 795 statements) that builds `data/unblock.rl` — one `.rl` bundle — through the Node client. The same seed runs inside the page through `@relate/relate-wasm`, in a durable OPFS store, so the demo and the repository cannot drift: a test compares them.
5. **The page.** Plain ES modules: a deterministic layered graph layout (one column per course level, barycentre ordering — the same graph always looks the same), a verdict/requirements/blockers panel, a what-if that is a real transaction, and a Cypher console.
6. **The tests.** 31 tests against the real engine, including a jsdom harness that renders the actual page with the actual WebAssembly engine behind a Worker shim, so the UI is tested in CI without a browser.

## Challenges we ran into

- **Evaluating a rulebook inside the database.** Requirement groups need "all", "any" and "n of" semantics with a per-option minimum grade. The first attempts nested subqueries inside list comprehensions; the version that works (and is in the repo) aggregates `sum(CASE …)` per group and then applies `all(CASE …)` over the groups — one statement, 42 rows, ~11 ms.
- **Direction matters.** The blocker traversal initially ran *forward* along `PREREQ_OF` and returned a single hop (the course that depends on the target) instead of the tree underneath it. The fix is one arrow, and a test that asserts the deepest chain is four hops.
- **The browser has no filesystem.** The published `@relate/relate-wasm` 1.6.0 does not include the bundle-bytes entry point, so the page cannot open `data/unblock.rl` directly. Instead it replays the committed seed into an OPFS store, guarded by a dataset version hash so a stale store re-seeds itself, and falls back to an in-memory store where OPFS is unavailable. The `.rl` bundle remains what the CLI, the Node client and the tests open — and a test keeps the two identical.
- **A worker resolves relative URLs against itself.** The seed fetch 404'd (and the engine reported a parse error on the HTML 404 page) until the page started handing the worker an absolute URL. The failure mode is worth keeping: the boot overlay shows the engine's own error text instead of a blank screen.

## Accomplishments we are proud of

- The verdict, the blockers, the chains, the concept gaps, the degree audit and the impact ranking are all **Cypher statements a judge can read and re-run**, not JavaScript rules pretending to be a graph.
- The what-if is honest: it is a transaction with a rollback, and the UI says so.
- 31 tests, including the page itself, and a store-vs-seed consistency test that would catch any drift between the demo and the repository.
- It runs with no install, no key, no account — the demo link works in the judging browser, and `npm run inspect` shows the same graph locally.

## What we learned

- A requirement *group* as a node is the difference between "which course is missing" and "which rule is missing". Modelling the rule, not just the data, is what made the UI possible.
- Materialising one derived edge is a fair trade: it costs a rebuild step and buys path queries that read like the domain.
- Relate's embedded model fits this problem exactly. A per-student graph does not need a server; it needs a file you can hand over, and an engine that runs where the page runs.

## What's next

- Real catalogue import (`LOAD CSV` / extension) and multiple students, so an advisor can compare plans.
- Seats and capacity as properties on `OFFERED_IN`, turning "could be taken" into "could actually get in".
- A proper optimiser behind the greedy planner — and using Relate's `EXPLAIN`/`PROFILE` to show the cost of each plan query in the UI.
- `relate push` to a Neo4j/Aura instance so a department can see every student's plan as one graph.

## AI disclosure

Built during the hackathon with an **AI coding assistant** (Pickle): it drafted the curriculum dataset, the Cypher statements, the UI and the test suite alongside the author, who set the design, ran every command, and reviewed the result. No code was copied from another project; the only third-party code is `@relate/relate` and `@relate/relate-wasm` (Apache-2.0, vendored in `web/vendor/relate-wasm`) and `jsdom` (MIT, test-only). The university, its catalogue and the student are fictional. All original code is MIT-licensed.

## Links

- **GitHub repository:** https://github.com/myeongwooni/unblock-relate (topics: `relate`, `relate-neo4j-hackathon`)
- **Live demo:** https://myeongwooni.github.io/unblock-relate/
- **Persistent store in the repo:** `data/unblock.rl` (232 nodes, 545 relationships) — open it read-only with `npm run inspect`
- **Screenshots:** `docs/screenshot-map.png`, `docs/screenshot-verdict.png`, `docs/screenshot-whatif.png`, `docs/screenshot-console.png`

## Product capabilities used (submission requirement)

- Relate embedded engine (single-file `.rl` store) via the **Node.js client** (`@relate/relate` 1.6.0) and the **browser WebAssembly build** (`@relate/relate-wasm` 1.6.0, vendored).
- Cypher 25: pattern predicates, list comprehensions, quantified path patterns, `shortestPath`, `MERGE`, aggregation, schema constraints; explicit **transactions**; **read-only** opens; OPFS durable browser store.
- No LLM and no paid service: no API key is needed to run or judge this project.
