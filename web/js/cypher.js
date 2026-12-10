/**
 * cypher.js — small helpers shared by the Node tools and the browser app.
 * No DOM and no engine access, so both can import it as-is.
 */

/**
 * Split a Cypher script into single statements.
 *
 * Relate's JavaScript surfaces take one statement per call (`query` on the
 * Node client, `execute` in the browser), so the seed script is split here.
 * Semicolons inside string literals, `//` comments and `/* *\/` blocks are not
 * separators; a trailing statement without a semicolon is still returned.
 *
 * @param {string} script
 * @returns {string[]}
 */
export function splitStatements(script) {
  const out = [];
  let current = '';
  let i = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  while (i < script.length) {
    const ch = script[i];
    const next = script[i + 1];

    if (lineComment) {
      current += ch;
      if (ch === '\n') lineComment = false;
      i += 1;
      continue;
    }
    if (blockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        i += 2;
        blockComment = false;
        continue;
      }
      i += 1;
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < script.length) {
        current += script[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      lineComment = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockComment = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) out.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/**
 * A statement is a read when it starts with a read clause. Used only for
 * diagnostics in the console; the engine is the authority.
 */
export function looksLikeWrite(statement) {
  return /^\s*(CREATE|MERGE|SET|DELETE|DETACH|REMOVE|DROP|INSERT|ALTER)\b/i.test(statement);
}
