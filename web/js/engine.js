/**
 * engine.js — a promise-shaped handle on the Relate worker.
 * Every call has a timeout so a wedged statement cannot freeze the UI.
 */
export class Engine {
  constructor() {
    this.nextId = 1;
    this.pending = new Map();
    this.logs = [];
    this.worker = new Worker(new URL('./db.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event) => this.onMessage(event.data);
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'worker failed');
      for (const [, pending] of this.pending) pending.reject(error);
      this.pending.clear();
    };
  }

  onMessage({ id, ok, result, error, type, message }) {
    if (type === 'log') {
      this.logs.push(message);
      return;
    }
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (ok) pending.resolve(result);
    else pending.reject(new Error(error));
  }

  call(op, payload = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${op} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.worker.postMessage({ id, op, ...payload });
    });
  }

  open(seedUrl, seedVersion) {
    return this.call('open', { seedUrl, seedVersion }, 120000);
  }

  query(sql, params = null, timeoutMs = 30000) {
    return this.call('query', { sql, params }, timeoutMs);
  }

  begin() {
    return this.call('begin');
  }

  commit() {
    return this.call('commit');
  }

  rollback() {
    return this.call('rollback');
  }

  reset(seedUrl, seedVersion) {
    return this.call('reset', { seedUrl, seedVersion }, 120000);
  }
}
