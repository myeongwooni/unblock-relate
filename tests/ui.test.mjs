/**
 * ui.test.mjs — renders the real page in jsdom, with a Worker shim that runs the
 * same Relate WebAssembly engine the browser uses.
 *
 * It is not a pixel test. It catches what a browser-only test would catch too
 * late: a missing element id, a template that throws, a panel that never fills,
 * a console statement that fails, the what-if round trip.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import init, { RelateDb } from '@relate/relate-wasm';
import { splitStatements } from '../web/js/cypher.js';
import { root } from './helpers.mjs';

const webRoot = join(root, 'web');
let dom;
let db;

/** The worker protocol, executed against the WebAssembly engine in this process. */
function workerShim() {
  let handle = null;
  const delivered = [];
  class FakeWorker {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
      setTimeout(() => {
        while (delivered.length) this.onmessage?.(delivered.shift());
      }, 0);
    }
    postMessage({ id, op, sql, params, seedUrl, seedVersion }) {
      const send = (ok, payload) => {
        delivered.push({ data: { id, ok, ...payload } });
        setTimeout(() => {
          while (delivered.length) this.onmessage?.(delivered.shift());
        }, 0);
      };
      try {
        switch (op) {
          case 'open': {
            handle = new RelateDb();
            const statements = splitStatements(readFileSync(join(webRoot, 'data/seed.cypher'), 'utf8'));
            handle.begin();
            for (let i = 0; i < statements.length; i += 100) {
              for (const raw of handle.executeScript(statements.slice(i, i + 100).join(';\n'))) {
                const parsed = JSON.parse(raw);
                if (parsed.error) throw new Error(parsed.error);
              }
            }
            handle.commit();
            const nodes = JSON.parse(handle.execute('MATCH (n) RETURN count(n) AS n')).rows[0].n;
            send(true, {
              result: { mode: 'memory', version: seedVersion, nodes, relationships: 0, seeded: statements.length },
            });
            break;
          }
          case 'query': {
            const parsed = JSON.parse(handle.execute(sql, params ? JSON.stringify(params) : null));
            if (parsed.error) throw new Error(parsed.error);
            send(true, {
              result: {
                columns: parsed.columns,
                rows: parsed.rows,
                elapsed: parsed.elapsed_ms,
                stats: parsed.stats,
              },
            });
            break;
          }
          case 'begin':
            handle.begin();
            send(true, { result: true });
            break;
          case 'commit':
            send(true, { result: handle.commit() });
            break;
          case 'rollback':
            handle.rollback();
            send(true, { result: true });
            break;
          default:
            send(false, { error: `unsupported op ${op}` });
        }
      } catch (error) {
        send(false, { error: error.message });
      }
    }
    terminate() {}
  }
  return FakeWorker;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(predicate, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (predicate()) return true;
    await wait(50);
  }
  return false;
}

test.before(async () => {
  await init({ module_or_path: readFileSync(join(root, 'node_modules/@relate/relate-wasm/relate_bg.wasm')) });
  const html = readFileSync(join(webRoot, 'index.html'), 'utf8');
  dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true });
  const { window } = dom;

  window.Worker = workerShim();
  globalThis.Worker = window.Worker;
  const localFetch = async (url) => {
    const path = join(webRoot, String(url).replace(/^\.?\//, ''));
    const text = readFileSync(path, 'utf8');
    return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
  };
  window.fetch = localFetch;
  globalThis.fetch = localFetch;
  window.confirm = () => false;
  globalThis.confirm = () => false;

  globalThis.window = window;
  globalThis.document = window.document;
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);

  await import('../web/js/app.js');
  const rendered = await until(() => window.document.querySelectorAll('#course-list .course-row').length > 0);
  assert.ok(rendered, 'the course list rendered');
});

after(() => {
  dom?.window?.close();
});

test('the header says which store the demo is using', () => {
  const chip = dom.window.document.querySelector('#store-chip').textContent;
  assert.match(chip, /store/);
  assert.match(chip, /232 nodes/);
});

test('the student card and degree progress come from the graph', () => {
  const doc = dom.window.document;
  assert.equal(doc.querySelector('#student-name').textContent, 'Alex Rivera');
  assert.equal(doc.querySelector('#student-credits').textContent, '27');
  assert.match(doc.querySelector('#student-terms').textContent, /CS201/);
  assert.match(doc.querySelector('#targets').textContent, /CS410/);
  const degree = doc.querySelector('#degree-list').textContent;
  assert.match(degree, /Core computer science/);
  assert.match(degree, /3\/12/);
});

test('every course is drawn once on the map and once in the list', () => {
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll('#course-list .course-row').length, 50);
  assert.equal(doc.querySelectorAll('#graph .node').length, 50);
  assert.equal(doc.querySelectorAll('#graph .edge').length, 78);
  assert.match(doc.querySelector('#graph-sub').textContent, /50 courses/);
});

test('passed courses show as passed, not as unknown', () => {
  const doc = dom.window.document;
  const passedRow = [...doc.querySelectorAll('#course-list .course-row')].find((el) => el.textContent.includes('CS101'));
  assert.equal(passedRow.querySelector('.state').textContent, 'Passed');
  assert.match(doc.querySelector('#stage-foot').textContent, /8 passed/);
  const node = doc.querySelector('#graph .node-passed');
  assert.ok(node, 'at least one node is drawn as passed');
});

test('the selected course gets a verdict, requirements and the paths that block it', async () => {
  const doc = dom.window.document;
  const painted = await until(() => doc.querySelector('#blocker-section .start-chip'));
  assert.ok(painted, 'the blocker section filled');
  assert.match(doc.querySelector('.detail-code').textContent, /CS410/);
  assert.match(doc.querySelector('.pill').textContent, /Locked/i);
  const groups = doc.querySelectorAll('.group');
  assert.ok(groups.length >= 2, 'two requirement groups are shown');
  assert.match(doc.querySelector('#detail').textContent, /CS370/);
  assert.match(doc.querySelector('#blocker-section').textContent, /in progress|open now/);
  assert.ok(doc.querySelector('#chain-list .chain'), 'a shortest chain is listed');
  assert.ok(doc.querySelector('#concept-box .concept-chip'), 'concepts are listed');
});

test('the term selector changes the verdicts', async () => {
  const doc = dom.window.document;
  const row = [...doc.querySelectorAll('#course-list .course-row')].find((el) =>
    el.textContent.includes('ART120')
  );
  assert.equal(row.querySelector('.state').textContent, 'Not offered');

  const select = doc.querySelector('#term-select');
  select.value = '2027SP';
  select.dispatchEvent(new dom.window.Event('change'));
  await until(() => {
    const updated = [...doc.querySelectorAll('#course-list .course-row')].find((el) =>
      el.textContent.includes('ART120')
    );
    return updated.querySelector('.state').textContent === 'Open';
  });
  const updated = [...doc.querySelectorAll('#course-list .course-row')].find((el) =>
    el.textContent.includes('ART120')
  );
  assert.equal(updated.querySelector('.state').textContent, 'Open', 'ART120 runs in Spring 2027');
});

test('the console runs a statement and prints rows', async () => {
  const doc = dom.window.document;
  doc.querySelector('#run').click();
  const printed = await until(() => doc.querySelector('#result table.rows'));
  assert.ok(printed, 'a result table appeared');
  assert.match(doc.querySelector('#result .result-meta').textContent, /42 rows/);
});

test('the what-if simulates a pass and rolls it back', async () => {
  const doc = dom.window.document;
  const select = doc.querySelector('#whatif-select');
  assert.ok(select, 'the what-if control exists');
  select.value = 'CS370';
  doc.querySelector('#whatif-run').click();
  const answered = await until(() => doc.querySelector('#whatif-result .result-note'));
  assert.ok(answered, 'the simulation answered');
  assert.match(doc.querySelector('#whatif-result').textContent, /would open|still locked/);
  assert.match(doc.querySelector('#whatif-result').textContent, /rolled back/);
});
