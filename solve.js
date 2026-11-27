// A faster drop-in for makefun-diff 1.0.0.
//
// The same patch, the same tie-breaks, the same hunks: lines are cut after
// every "\n", the common prefix then suffix are kept, and between them
// Myers's greedy search runs with the deletion winning every tie, no edge
// diagonal pruned, and every run of equal lines followed as far as it goes.
// The speed comes from how the search is run, not from a different search:
// lines are interned to integer ids once, the search keeps its furthest
// points in flat Int32Array rows instead of allocating a path object per
// cell, and the edit script is recovered afterwards by walking that
// history back, re-applying the same tie-break at every step.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

/** Run kinds: kept, deleted, inserted. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * Myers's greedy search over the middle slices a[aOff .. aOff+n) and
 * b[bOff .. bOff+m), with the reference's tie-breaks and edge rules.
 * Returns the V history and the first cell (D, K) to reach both ends.
 * V[d] is an Int32Array over k in [-d, d] at index k + d, holding the last
 * old line consumed on that diagonal (-1 for none, -2 for no path).
 */
function myers(a, aOff, n, b, bOff, m) {
  const V = [];
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[aOff + x + 1] === b[bOff + y + 1]) { x++; y++; }
  const r0 = new Int32Array(1);
  r0[0] = x;
  V.push(r0);
  if (x + 1 >= n && y + 1 >= m) return { V, D: 0, K: 0 };
  for (let d = 1; d <= n + m; d++) {
    const prev = V[d - 1];
    const plen = prev.length;
    const row = new Int32Array(2 * d + 1);
    row.fill(-2);
    // i is k + d, so the deletion comes from prev[i - 2] (diagonal k - 1) and
    // the insertion from prev[i] (diagonal k + 1), with no index arithmetic
    // left to do per cell.
    for (let i = 0; i <= 2 * d; i += 2) {
      const k = i - d;
      let xDel = -2;
      let xIns = -2;
      const di = i - 2;
      if (di >= 0) {
        const pv = prev[di];
        if (pv !== -2 && pv + 1 < n) xDel = pv + 1;
      }
      if (i < plen) {
        const pv = prev[i];
        if (pv !== -2 && pv - k < m) xIns = pv;
      }
      if (xDel === -2 && xIns === -2) continue;
      let xx = xDel >= xIns ? xDel : xIns;
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[aOff + xx + 1] === b[bOff + yy + 1]) { xx++; yy++; }
      row[i] = xx;
      if (xx + 1 >= n && yy + 1 >= m) {
        V.push(row);
        return { V, D: d, K: k };
      }
    }
    V.push(row);
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/**
 * The edit runs of the middle slices, recovered from the V history.
 * At each step the same tie-break as the forward search decides whether
 * the step was a deletion or an insertion, and the kept run before it is
 * the gap between the current point and the point just after that step.
 */
function backtrack(n, m, V, D, K) {
  const ops = [];
  let d = D;
  let k = K;
  let x = V[d][k + d];
  while (d > 0) {
    const prev = V[d - 1];
    const pd = d - 1;
    const delIdx = k - 1 + pd;
    const insIdx = k + 1 + pd;
    let xDel = -2;
    let xIns = -2;
    if (delIdx >= 0 && delIdx < prev.length) {
      const pv = prev[delIdx];
      if (pv !== -2 && pv + 1 < n) xDel = pv + 1;
    }
    if (insIdx >= 0 && insIdx < prev.length) {
      const pv = prev[insIdx];
      if (pv !== -2 && pv - k < m) xIns = pv;
    }
    if (xDel >= xIns) {
      if (x - xDel > 0) ops.push({ kind: KEEP, count: x - xDel });
      ops.push({ kind: DELETE, count: 1 });
      x = prev[delIdx];
      k -= 1;
    } else {
      if (x - xIns > 0) ops.push({ kind: KEEP, count: x - xIns });
      ops.push({ kind: INSERT, count: 1 });
      x = prev[insIdx];
      k += 1;
    }
    d--;
  }
  if (x + 1 > 0) ops.push({ kind: KEEP, count: x + 1 });
  ops.reverse();
  const runs = [];
  for (const o of ops) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === o.kind) last.count += o.count;
    else runs.push({ kind: o.kind, count: o.count });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldLines = tokenize(input.old);
  const newLines = tokenize(input.new);
  // Intern every line once, so two lines are equal exactly when their ids are.
  const ids = new Map();
  const intern = (s) => {
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    return id;
  };
  const n = oldLines.length;
  const m = newLines.length;
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < n; i++) a[i] = intern(oldLines[i]);
  for (let i = 0; i < m; i++) b[i] = intern(newLines[i]);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const n2 = n - suffix - prefix;
  const m2 = m - suffix - prefix;
  const mid = myers(a, prefix, n2, b, prefix, m2);
  const midRuns = backtrack(n2, m2, mid.V, mid.D, mid.K);

  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  pushRun(KEEP, prefix);
  for (const r of midRuns) pushRun(r.kind, r.count);
  pushRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  // Each covered line is pushed as its op and its text in separate parts, so
  // the join builds the patch without an intermediate string per line; a
  // line with no newline gets one plus "%" on a line of its own.
  const emit = (op, line) => {
    if (line.endsWith('\n')) out.push(op, line);
    else out.push(op, line, '\n%\n');
  };
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) emit('=', oldLines[at]);
      for (let i = 0; i < c.dels; i++) emit('-', oldLines[c.o + i]);
      for (let i = 0; i < c.ins; i++) emit('+', newLines[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) emit('=', oldLines[at]);
  }
  return out.join('');
}
