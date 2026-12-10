/**
 * app.js — the page.
 *
 * State is tiny on purpose: one store, one transcript, one selected course and
 * the term you are planning. Everything shown is a query result; nothing is
 * invented in the UI.
 */
import { Engine } from './engine.js';
import * as Q from './queries.js';
import { createGraph } from './graph.js';

const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STATUS_LABEL = {
  open: 'Open',
  blocked: 'Locked',
  closed: 'Not offered',
  current: 'In progress',
  passed: 'Passed',
  unknown: '—',
};

const state = {
  engine: null,
  meta: null,
  term: null,
  selected: 'CS410',
  hovered: null,
  detail: new Map(),
  whatIf: null,
  data: {},
  ctx: null,
  filter: '',
  consoleExample: Q.EXAMPLES[0].id,
};

const dom = {
  boot: $('#boot'),
  bootText: $('#boot-text'),
  engineChip: $('#engine-chip'),
  storeChip: $('#store-chip'),
  studentName: $('#student-name'),
  studentProgram: $('#student-program'),
  studentCredits: $('#student-credits'),
  studentCreditsTotal: $('#student-credits-total'),
  creditsBar: $('#credits-bar'),
  studentTerms: $('#student-terms'),
  targets: $('#targets'),
  degreeList: $('#degree-list'),
  search: $('#search'),
  termSelect: $('#term-select'),
  courseList: $('#course-list'),
  graph: $('#graph'),
  graphSub: $('#graph-sub'),
  stageFoot: $('#stage-foot'),
  detail: $('#detail'),
  examples: $('#examples'),
  cypher: $('#cypher'),
  params: $('#params'),
  run: $('#run'),
  result: $('#result'),
  console: $('#console'),
  consoleToggle: $('#console-toggle'),
  clearSelection: $('#clear-selection'),
};

// The worker resolves a relative fetch against its own URL, so the seed is
// handed over as an absolute URL computed by the page.
const SEED_URL = new URL('data/seed.cypher', document.baseURI).href;

const graph = createGraph({
  svg: dom.graph,
  onSelect: (code) => selectCourse(code),
  onHover: (code) => {
    if (code === state.hovered) return;
    state.hovered = code;
    drawGraph();
  },
});

// --------------------------------------------------------------------- boot
async function boot() {
  try {
    state.meta = await fetch('data/meta.json', { cache: 'no-store' }).then((r) => r.json());
    dom.bootText.textContent = 'Loading Relate (WebAssembly)…';
    state.engine = new Engine();
    const info = await state.engine.open(SEED_URL, state.meta.version);
    dom.engineChip.classList.add('chip-live');
    dom.storeChip.textContent = `${info.mode === 'opfs' ? 'OPFS store' : 'in-memory store'} · ${info.nodes} nodes`;
    dom.storeChip.title =
      info.mode === 'opfs'
        ? 'A durable store kept in this browser (OPFS), seeded from data/seed.cypher. Click to re-seed.'
        : 'OPFS is unavailable in this browser, so the graph is in memory and rebuilt on every load.';
    dom.storeChip.classList.toggle('chip-warn', info.mode !== 'opfs');

    dom.bootText.textContent = 'Seeding the graph…';
    await loadBase();
    renderAll();
    dom.boot.classList.add('hidden');
  } catch (error) {
    dom.boot.classList.add('error');
    dom.bootText.textContent = 'The graph could not start.';
    $('#boot-sub').textContent = error.message;
    console.error(error);
  }
}

async function loadBase() {
  const engine = state.engine;
  const sid = Q.SID;
  const [student, targets, credits, terms, catalogue, edges, transcript, enrolled, degree] = await Promise.all(
    [
      engine.query(Q.STUDENT, { sid }),
      engine.query(Q.TARGETS, { sid }),
      engine.query(Q.CREDITS, { sid }),
      engine.query(Q.TERMS),
      engine.query(Q.CATALOGUE),
      engine.query(Q.EDGES),
      engine.query(Q.TRANSCRIPT, { sid }),
      engine.query(Q.ENROLLED, { sid }),
      engine.query(Q.DEGREE, { sid }),
    ].map((promise) => promise)
  );

  const creditRows = credits.rows[0] ?? { credits: 0, courses: 0 };
  const readiness = await engine.query(Q.READINESS, { sid, credits: creditRows.credits });
  const impact = await engine.query(Q.IMPACT, { sid });

  const sortedTerms = terms.rows
    .slice()
    .sort((a, b) => a.year - b.year || (a.season === b.season ? 0 : a.season === 'Spring' ? -1 : 1));
  const current = sortedTerms.find((term) => term.status === 'current') ?? sortedTerms[0];

  state.data = {
    student: student.rows[0] ?? {},
    targets: targets.rows.map((row) => row.code),
    credits: creditRows,
    terms: sortedTerms,
    catalogue: catalogue.rows,
    edges: edges.rows,
    transcript: transcript.rows,
    enrolled: enrolled.rows,
    degree: degree.rows[0] ?? { groups: [] },
    readiness: readiness.rows,
    impact: impact.rows,
  };
  state.term = current.id;
  rebuildContext();
}

function rebuildContext() {
  state.ctx = Q.buildContext({
    readiness: state.data.readiness,
    catalogue: state.data.catalogue,
    edges: state.data.edges,
    transcript: state.data.transcript,
    enrolled: state.data.enrolled,
    credits: state.data.credits.credits,
    term: state.term,
    terms: state.data.terms,
  });
}

/** Live verdict for a course, or null when it is not in the graph. */
function verdictOf(code) {
  if (!state.ctx.courseByCode.has(code)) return null;
  // Passed courses have no readiness row: the transcript answers for them.
  return Q.verdictFor(code, state.ctx.rows.get(code) ?? null, state.ctx);
}

function statusOf(code) {
  const course = state.ctx.courseByCode.get(code);
  if (!course) return { status: 'unknown', label: '—' };
  const verdict = verdictOf(code);
  const status = verdict?.status ?? 'unknown';
  return { status, label: STATUS_LABEL[status] ?? status, verdict, course };
}

// ------------------------------------------------------------------- render
function renderAll() {
  renderStudent();
  renderDegree();
  renderTerms();
  renderList();
  drawGraph();
  renderDetail();
  renderExamples();
  renderStageFoot();
  if (!dom.cypher.value) loadExample(Q.EXAMPLES[0].id);
}

function renderStudent() {
  const { student, credits, enrolled } = state.data;
  dom.studentName.textContent = student.name ?? 'Student';
  dom.studentProgram.textContent = student.programName ? `${student.programName} · ${student.program}` : '—';
  dom.studentCredits.textContent = credits.credits ?? 0;
  dom.studentCreditsTotal.textContent = student.creditsRequired ?? 120;
  const ratio = Math.min(1, (credits.credits ?? 0) / (student.creditsRequired ?? 120));
  dom.creditsBar.style.width = `${(ratio * 100).toFixed(1)}%`;
  dom.studentTerms.innerHTML = enrolled
    .map((row) => `<span class="term-chip" title="In progress">${esc(row.code)}</span>`)
    .join('');
  dom.targets.innerHTML = state.data.targets
    .map((code) => `<button class="target-chip" type="button" data-code="${esc(code)}">Goal · ${esc(code)}</button>`)
    .join('');
  dom.targets.querySelectorAll('.target-chip').forEach((button) => {
    button.addEventListener('click', () => selectCourse(button.dataset.code));
  });
}

function renderDegree() {
  const { degree } = state.data;
  const rows = (degree.groups ?? []).map((group) => {
    const required = group.kind === 'ALL' ? group.optionCount : group.kind === 'ANY' ? 1 : group.min;
    const met = Math.min(group.met, required);
    return { label: group.label || group.id, met, required, done: met >= required };
  });
  dom.degreeList.innerHTML =
    rows
      .map(
        (row) => `<div class="degree-row ${row.done ? 'done' : ''}">
          <span class="degree-label">${esc(row.label)}</span>
          <span class="degree-value">${row.met}/${row.required}</span>
          <span class="bar"><i style="width:${Math.min(100, (row.met / row.required) * 100).toFixed(0)}%"></i></span>
        </div>`
      )
      .join('') || '<div class="empty">No programme requirements in the store.</div>';
}

function renderTerms() {
  dom.termSelect.innerHTML = state.data.terms
    .map(
      (term) =>
        `<option value="${esc(term.id)}" ${term.id === state.term ? 'selected' : ''}>${esc(term.label)}${
          term.status === 'current' ? ' · now' : ''
        }</option>`
    )
    .join('');
}

function renderList() {
  const filter = state.filter.trim().toLowerCase();
  const courses = state.data.catalogue
    .filter((course) => {
      if (!filter) return true;
      return course.code.toLowerCase().includes(filter) || course.title.toLowerCase().includes(filter);
    })
    .sort((a, b) => a.level - b.level || a.code.localeCompare(b.code));

  dom.courseList.innerHTML = courses
    .map((course) => {
      const { status, label } = statusOf(course.code);
      return `<li class="course-row s-${status} ${course.code === state.selected ? 'selected' : ''}" data-code="${esc(
        course.code
      )}" tabindex="0" role="button">
        <i class="dot dot-${status}"></i>
        <span class="code">${esc(course.code)}</span>
        <span class="title">${esc(course.title)}</span>
        <span class="state">${esc(label)}</span>
      </li>`;
    })
    .join('');

  dom.courseList.querySelectorAll('.course-row').forEach((row) => {
    const pick = () => selectCourse(row.dataset.code);
    row.addEventListener('click', pick);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pick();
      }
    });
  });
}

function drawGraph() {
  graph.render({
    courses: state.data.catalogue,
    edges: state.data.edges,
    statusOf: (code) => statusOf(code),
    selected: state.selected,
    hovered: state.hovered,
  });
}

function renderStageFoot() {
  const counts = state.data.catalogue.reduce((acc, course) => {
    const { status } = statusOf(course.code);
    acc[status] = (acc[status] ?? 0) + 1;
    return acc;
  }, {});
  const target = state.selected && state.ctx.courseByCode.get(state.selected);
  dom.graphSub.textContent = `${state.data.catalogue.length} courses · ${state.data.edges.length} prerequisite edges · planning for ${
    state.data.terms.find((term) => term.id === state.term)?.label ?? state.term
  }`;
  dom.stageFoot.innerHTML = `
    <span><b>${counts.open ?? 0}</b> open</span>
    <span><b>${counts.blocked ?? 0}</b> locked</span>
    <span><b>${counts.closed ?? 0}</b> not offered this term</span>
    <span><b>${counts.passed ?? 0}</b> passed</span>
    <span><b>${counts.current ?? 0}</b> in progress</span>
    ${target ? `<span class="muted">Selected: <b>${esc(target.code)}</b></span>` : ''}`;
}

// ------------------------------------------------------------------- select
async function selectCourse(code) {
  state.selected = code;
  state.whatIf = null;
  renderList();
  drawGraph();
  renderDetail();
  graph.reveal(code);
}

function renderDetail() {
  const code = state.selected;
  const course = state.ctx.courseByCode.get(code);
  if (!course) {
    dom.detail.innerHTML = '<div class="empty">Select a course on the map.</div>';
    return;
  }
  const { status, verdict } = statusOf(code);
  const term = state.data.terms.find((item) => item.id === state.term);
  const row = state.ctx.rows.get(code);
  const groups = verdict?.groups ?? [];
  const isPassed = status === 'passed';
  const isCurrent = status === 'current';

  const lines = [];
  if (isPassed) lines.push(`You passed this in ${esc(state.data.transcript.find((t) => t.code === code)?.term ?? 'a past term')} with ${verdict.score}.`);
  else if (isCurrent) lines.push(`You are enrolled in this for ${esc(term?.label ?? state.term)}.`);
  else if (status === 'blocked') {
    lines.push(
      `${verdict.blockingCount} requirement ${verdict.blockingCount === 1 ? 'group is' : 'groups are'} unmet — ${verdict.missing} course${
        verdict.missing === 1 ? '' : 's'
      } short.`
    );
  } else if (status === 'closed') {
    lines.push(`The requirements are met, but this course is not offered in ${esc(term?.label ?? state.term)}.`);
  } else {
    lines.push(`Every requirement is met and it runs in ${esc(term?.label ?? state.term)}.`);
  }

  const requirementGroups = groups
    .map((group) => {
      const required = group.kind === 'ALL' ? group.optionCount : group.kind === 'ANY' ? 1 : group.min;
      const count = group.kind === 'ALL' ? group.optionCount : required;
      const options = (group.options ?? [])
        .map((option) => {
          const passedScore = state.ctx.passed.get(option);
          const met = passedScore !== undefined && passedScore >= (group.minScore ?? 60);
          const enrolled = state.ctx.enrolled.get(option) === state.term;
          const note = met ? String(passedScore) : enrolled ? 'in progress' : '';
          return `<div class="option ${met || enrolled ? 'met' : ''}">
            <span class="tick">${met ? '✓' : enrolled ? '•' : ''}</span>
            <span class="opt-code" data-code="${esc(option)}">${esc(option)}</span>
            <span class="opt-note">${esc(note)}</span>
          </div>`;
        })
        .join('');
      return `<div class="group ${group.satisfied ? 'ok' : 'no'}">
        <div class="group-head">
          <span class="group-kind">${esc(Q.describeGroup(group))} ${group.kind === 'CREDITS' ? '' : ''}</span>
          <span class="group-count">${group.kind === 'CREDITS' ? (group.satisfied ? 'met' : 'short') : `${group.met}/${count}`}</span>
        </div>
        ${options || `<div class="option"><span></span><span class="opt-note">${group.min} credits</span><span></span></div>`}
      </div>`;
    })
    .join('');

  const cached = state.detail.get(code);
  // The what-if shelf: the courses that are open right now, plus the options
  // this course is missing, ordered by how many doors each one opens.
  const impact = new Map(state.data.impact.map((row) => [row.code, row.unlocked]));
  const openNow = [
    ...state.data.readiness.filter((row) => row.ready).map((row) => row.code),
    ...state.ctx.enrolled.keys(),
  ].filter((item) => !state.ctx.passed.has(item));
  const unmetOptions = groups
    .filter((group) => !group.satisfied)
    .flatMap((group) => group.options ?? [])
    .filter((option) => !state.ctx.passed.has(option) && !state.ctx.enrolled.has(option));
  const whatIfOptions = [...new Set([...openNow, ...unmetOptions])]
    .sort((a, b) => (impact.get(b) ?? 0) - (impact.get(a) ?? 0) || a.localeCompare(b))
    .slice(0, 12);

  dom.detail.innerHTML = `
    <div class="detail-head">
      <div class="detail-eyebrow">
        <span class="detail-code">${esc(course.code)}</span>
        <span class="pill pill-${status}">${esc(STATUS_LABEL[status])}</span>
      </div>
      <h2 class="detail-title">${esc(course.title)}</h2>
      <div class="detail-meta">${course.credits} credits · level ${course.level} · ${
        course.terms.length ? esc(course.terms.join(' · ')) : 'no offering'
      }</div>
      <p class="detail-summary">${esc(course.summary)}</p>
      <div class="verdict-line"><span class="icon">•</span><span>${lines.join(' ')}</span></div>
    </div>

    ${
      groups.length
        ? `<div class="detail-section">
             <div class="section-head"><span class="section-title">Requirements</span>
               <span class="section-note">${esc(term?.label ?? state.term)}</span></div>
             ${requirementGroups}
           </div>`
        : ''
    }

    <div class="detail-section" id="blocker-section">
      <div class="section-head"><span class="section-title">What is actually in the way</span></div>
      <div class="muted small">${cached ? '' : 'Traversing the prerequisite graph…'}</div>
    </div>

    ${
      !isPassed
        ? `<div class="detail-section">
             <div class="section-head"><span class="section-title">Shortest chain from your transcript</span></div>
             <div id="chain-list" class="muted small">…</div>
           </div>`
        : ''
    }

    ${
      !isPassed && whatIfOptions.length
        ? `<div class="detail-section">
             <div class="section-head"><span class="section-title">What if</span>
               <span class="section-note">a transaction, then a rollback</span></div>
             <div class="whatif">
               <div class="whatif-row">
                 <select id="whatif-select">${whatIfOptions
                   .map(
                     (option) =>
                       `<option value="${esc(option)}">${esc(option)} · opens ${impact.get(option) ?? 0}</option>`
                   )
                   .join('')}</select>
                 <button class="primary" id="whatif-run" type="button">Simulate a pass</button>
               </div>
               <div id="whatif-result"></div>
             </div>
           </div>`
        : ''
    }

    <div class="detail-section">
      <div class="section-head"><span class="section-title">Earliest feasible term</span>
        <span class="section-note">greedy plan, 12 credits a term</span></div>
      <div id="plan-box" class="muted small">…</div>
    </div>

    <div class="detail-section">
      <div class="section-head"><span class="section-title">Concepts on this path you have not met</span></div>
      <div id="concept-box" class="muted small">…</div>
    </div>

    <details class="cypher-details">
      <summary>Cypher behind this panel</summary>
      <div class="stmt-label">readiness (shared by every verdict)</div>
      <pre>${esc(Q.READINESS.trim())}</pre>
      <div class="stmt-label">paths that block it</div>
      <pre>${esc(Q.BLOCKER_PATHS.trim())}</pre>
    </details>`;

  dom.detail.querySelectorAll('.opt-code').forEach((node) => {
    node.addEventListener('click', () => selectCourse(node.dataset.code));
  });

  const simulateButton = $('#whatif-run');
  if (simulateButton) {
    simulateButton.addEventListener('click', () => simulatePass($('#whatif-select').value));
  }

  loadDetailQueries(code);
  renderPlan(code);
  if (state.whatIf && state.whatIf.code === code) renderWhatIf();
}

async function loadDetailQueries(code) {
  const engine = state.engine;
  const params = { code, sid: Q.SID };
  try {
    const [blockers, chains, concepts] = await Promise.all([
      engine.query(Q.BLOCKER_PATHS, params),
      engine.query(Q.SHORTEST_CHAINS, { sid: Q.SID, target: code }),
      engine.query(Q.CONCEPT_PATH, params),
    ]);
    const entry = { blockers: blockers.rows, chains: chains.rows, concepts: concepts.rows };
    state.detail.set(code, entry);
    if (state.selected === code) paintDetailQueries(entry);
  } catch (error) {
    const box = document.getElementById('blocker-section');
    if (box) box.innerHTML = `<div class="result-error">${esc(error.message)}</div>`;
  }
}

function paintDetailQueries(entry) {
  const blockerSection = document.getElementById('blocker-section');
  if (blockerSection) {
    const byCode = new Map();
    for (const row of entry.blockers) {
      const leaf = row.path[row.path.length - 1];
      const hops = row.hops;
      if (!byCode.has(leaf) || byCode.get(leaf) > hops) byCode.set(leaf, hops);
    }
    const unmet = [...byCode.entries()]
      .filter(([leaf]) => !state.ctx.passed.has(leaf))
      .map(([leaf, hops]) => ({ code: leaf, hops, status: statusOf(leaf).status }))
      .sort((a, b) => a.hops - b.hops);
    const startable = unmet.filter((item) => item.status === 'open' || item.status === 'current');
    const list = startable.length ? startable : unmet.slice(0, 4);
    blockerSection.innerHTML = `<div class="section-head"><span class="section-title">What is actually in the way</span>
        <span class="section-note">${unmet.length} unmet courses below it</span></div>
      ${
        list.length
          ? `<div class="start-here">${list
              .map(
                (item) => `<span class="start-chip" data-code="${esc(item.code)}">
                  ${esc(item.code)} <span class="muted">${item.status === 'open' ? 'open now' : item.status === 'current' ? 'in progress' : item.hops + ' hops deep'}</span>
                </span>`
              )
              .join('')}</div>
             <div class="muted small" style="margin-top:7px">${
               startable.length ? 'Take one of these and the tree above it moves.' : 'Nothing here is takeable yet — start at the roots.'
             }</div>`
          : '<div class="empty">No unmet prerequisites below this course.</div>'
      }`;
    blockerSection.querySelectorAll('.start-chip').forEach((chip) => {
      chip.addEventListener('click', () => selectCourse(chip.dataset.code));
    });
  }

  const chainList = document.getElementById('chain-list');
  if (chainList) {
    chainList.className = '';
    chainList.innerHTML = entry.chains.length
      ? entry.chains
          .slice(0, 3)
          .map(
            (row) =>
              `<div class="chain">${row.chain
                .map(
                  (code, index) =>
                    `<span class="code ${index === row.chain.length - 1 ? 'end' : ''}" data-code="${esc(code)}">${esc(
                      code
                    )}</span>`
                )
                .join('<span class="arrow">→</span>')}</div>`
          )
          .join('')
      : '<div class="empty">No chain from a passed course to this one — pick it as a goal from the start.</div>';
    chainList.querySelectorAll('.code').forEach((node) => {
      node.addEventListener('click', () => selectCourse(node.dataset.code));
    });
  }

  const conceptBox = document.getElementById('concept-box');
  if (conceptBox) {
    conceptBox.className = '';
    conceptBox.innerHTML = entry.concepts.length
      ? `<div class="chips">${entry.concepts
          .slice(0, 14)
          .map(
            (row) =>
              `<span class="concept-chip" title="taught by ${esc(row.taughtBy.join(', '))}">${esc(row.concept)}</span>`
          )
          .join('')}</div>`
      : '<div class="empty">Every concept on this path is already covered by something you passed.</div>';
  }
}

function renderPlan(code) {
  const box = document.getElementById('plan-box');
  if (!box) return;
  if (state.ctx.passed.get(code) >= 60) {
    box.className = '';
    box.innerHTML = '<div class="empty">Already passed.</div>';
    return;
  }
  const currentIndex = state.data.terms.findIndex((term) => term.id === state.term);
  const terms = state.data.terms.slice(Math.max(0, currentIndex) + 1);
  if (!terms.length) {
    box.className = '';
    box.innerHTML = '<div class="empty">No terms after this one in the store.</div>';
    return;
  }
  const result = Q.planToTarget({
    courses: state.data.catalogue,
    edges: state.data.edges,
    terms,
    ctx: state.ctx,
    target: code,
    maxCredits: 12,
  });
  const targetTerm = result.firstTerm
    ? state.data.terms.find((term) => term.id === result.firstTerm)?.label
    : null;
  box.className = '';
  box.innerHTML = `
    <div class="result-note">${
      targetTerm
        ? `Could be taken in <b>${esc(targetTerm)}</b>`
        : 'Not reachable inside the terms this store knows about'
    }</div>
    <table class="plan-table">
      ${result.plan
        .map(
          (term) => `<tr class="${term.courses.includes(code) ? 'target' : ''}">
            <td>${esc(term.label)}</td>
            <td><div class="code-list">${
              term.courses.length
                ? term.courses.map((item) => `<span>${esc(item)}</span>`).join('')
                : '<span class="muted">—</span>'
            }</div></td>
          </tr>`
        )
        .join('')}
    </table>
    <div class="rolled-back">Assumes every planned course is passed. Move the term selector to re-plan from another term.</div>`;
}

// ------------------------------------------------------------------ what if
async function simulatePass(code) {
  const engine = state.engine;
  const course = state.ctx.courseByCode.get(code);
  const credits = (state.data.credits.credits ?? 0) + (course?.credits ?? 0);
  const before = new Map(state.data.readiness.map((row) => [row.code, row]));
  try {
    await engine.begin();
    try {
      await engine.query(Q.SIM_PASS, { sid: Q.SID, code, score: 70, term: state.term });
      const after = await engine.query(Q.READINESS, { sid: Q.SID, credits });
      const target = state.selected;
      const afterTarget = after.rows.find((row) => row.code === target);
      const unlocked = after.rows
        .filter((row) => row.ready && !(before.get(row.code)?.ready ?? false))
        .map((row) => row.code)
        .filter((item) => item !== target);
      state.whatIf = {
        code,
        credits,
        unlocked,
        target,
        targetReady: Boolean(afterTarget?.ready),
        targetMissing: (afterTarget?.groups ?? []).filter(
          (group) => group.kind !== 'CREDITS'
        ).length,
      };
    } finally {
      await engine.rollback();
    }
    renderWhatIf();
  } catch (error) {
    const box = document.getElementById('whatif-result');
    if (box) box.innerHTML = `<div class="result-error">${esc(error.message)}</div>`;
  }
}

function renderWhatIf() {
  const box = document.getElementById('whatif-result');
  if (!box || !state.whatIf) return;
  const { code, unlocked, target, targetReady } = state.whatIf;
  box.innerHTML = `
    <div class="result-note">
      Passing <b>${esc(code)}</b> would open <b class="ok">${unlocked.length}</b> course${unlocked.length === 1 ? '' : 's'}${
        unlocked.length ? ':' : '.'
      }
    </div>
    ${
      unlocked.length
        ? `<ul class="result-list">${unlocked
            .slice(0, 8)
            .map((item) => `<li>${esc(item)} · ${esc(state.ctx.courseByCode.get(item)?.title ?? '')}</li>`)
            .join('')}</ul>`
        : ''
    }
    <div class="result-note">${esc(target)}: ${
      targetReady ? '<span class="ok">would be open</span>' : '<span class="no">still locked</span>'
    }</div>
    <div class="rolled-back">↺ Simulated inside a transaction, then rolled back. The store is unchanged.</div>
    <button class="ghost" id="whatif-commit" type="button">Commit this pass to the store</button>`;
  $('#whatif-commit').addEventListener('click', () => commitPass(code));
}

async function commitPass(code) {
  const button = $('#whatif-commit');
  if (button) button.disabled = true;
  try {
    await state.engine.query(Q.SIM_PASS, { sid: Q.SID, code, score: 70, term: state.term });
    state.detail.clear();
    state.whatIf = null;
    await loadBase();
    renderAll();
  } catch (error) {
    const box = document.getElementById('whatif-result');
    if (box) box.insertAdjacentHTML('beforeend', `<div class="result-error">${esc(error.message)}</div>`);
  }
}

// ----------------------------------------------------------------- console
function renderExamples() {
  dom.examples.innerHTML = Q.EXAMPLES.map(
    (example) =>
      `<button class="example ${example.id === state.consoleExample ? 'active' : ''}" type="button" data-id="${example.id}">${esc(
        example.title
      )}</button>`
  ).join('');
  dom.examples.querySelectorAll('.example').forEach((button) => {
    button.addEventListener('click', () => loadExample(button.dataset.id));
  });
}

function loadExample(id) {
  const example = Q.EXAMPLES.find((item) => item.id === id);
  if (!example) return;
  state.consoleExample = id;
  dom.cypher.value = example.cypher.trim();
  dom.params.value = JSON.stringify(example.params ?? {}, null, 0);
  renderExamples();
  runConsole();
}

async function runConsole() {
  const sql = dom.cypher.value.trim();
  if (!sql) return;
  let params = null;
  try {
    params = dom.params.value.trim() ? JSON.parse(dom.params.value) : null;
  } catch (error) {
    dom.result.innerHTML = `<div class="result-error">params is not valid JSON: ${esc(error.message)}</div>`;
    return;
  }
  dom.run.disabled = true;
  const started = performance.now();
  try {
    const result = await state.engine.query(sql, params, 45000);
    const wall = performance.now() - started;
    const rows = result.rows.slice(0, 100);
    const columns = result.columns.length ? result.columns : Object.keys(rows[0] ?? {});
    dom.result.innerHTML = `
      <div class="result-meta">
        <span><b>${result.rows.length}</b> rows</span>
        <span>engine <b>${(result.elapsed ?? 0).toFixed(1)} ms</b></span>
        <span>round trip <b>${wall.toFixed(0)} ms</b></span>
        ${result.stats?.nodes_created ? `<span>nodes created <b>${result.stats.nodes_created}</b></span>` : ''}
      </div>
      ${
        rows.length
          ? `<table class="rows"><thead><tr>${columns
              .map((column) => `<th>${esc(column)}</th>`)
              .join('')}</tr></thead><tbody>${rows
              .map(
                (row) =>
                  `<tr>${columns
                    .map((column) => `<td title="${esc(formatCell(row[column]))}">${esc(formatCell(row[column]))}</td>`)
                    .join('')}</tr>`
              )
              .join('')}</tbody></table>`
          : '<div class="muted small">Statement ran; no rows returned (write or schema statement).</div>'
      }`;
  } catch (error) {
    dom.result.innerHTML = `<div class="result-error">${esc(error.message)}</div>`;
  } finally {
    dom.run.disabled = false;
  }
}

function formatCell(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

// -------------------------------------------------------------- event wiring
dom.search.addEventListener('input', () => {
  state.filter = dom.search.value;
  renderList();
});
dom.termSelect.addEventListener('change', () => {
  state.term = dom.termSelect.value;
  state.whatIf = null;
  rebuildContext();
  renderList();
  drawGraph();
  renderDetail();
  renderStageFoot();
});
dom.clearSelection.addEventListener('click', () => {
  state.hovered = null;
  drawGraph();
});
dom.run.addEventListener('click', runConsole);
dom.cypher.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    runConsole();
  }
});
dom.consoleToggle.addEventListener('click', () => {
  const collapsed = dom.console.classList.toggle('collapsed');
  dom.consoleToggle.textContent = collapsed ? 'Show' : 'Hide';
});
dom.storeChip.addEventListener('click', async () => {
  if (!confirm('Re-seed the in-browser store from data/seed.cypher? Anything you committed is discarded.')) return;
  dom.storeChip.textContent = 're-seeding…';
  try {
    const info = await state.engine.reset(SEED_URL, state.meta.version);
    dom.storeChip.textContent = `${info.mode === 'opfs' ? 'OPFS store' : 'in-memory store'} · ${info.nodes} nodes`;
    state.detail.clear();
    state.whatIf = null;
    await loadBase();
    renderAll();
  } catch (error) {
    dom.storeChip.textContent = 're-seed failed';
    console.error(error);
  }
});

boot();
