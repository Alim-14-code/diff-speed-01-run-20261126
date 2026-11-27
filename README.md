# diff-speed — a faster drop-in for makefun-diff 1.0.0

[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Alim-14-code/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Alim-14-code/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0: `solve.js` answers
every case with exactly the patch `makefun-diff` returns, and `main.ts`
(the harness driver) reads every case from `/input/cases.json` and writes
`/output/answers.json`.

## How it is faster

The same patch, the same tie-breaks, the same hunks — the speed comes from
how the search is run, not from a different search:

- Lines are interned to integer ids once, so two lines are equal exactly
  when their ids are.
- Myers's greedy search keeps its furthest points in flat `Int32Array`
  rows instead of allocating a path object per cell, with the deletion
  winning every tie and no edge diagonal pruned, exactly as the reference.
- The edit script is recovered afterwards by walking that history back,
  re-applying the same tie-break at every step.
- The patch is built without an intermediate string per covered line.

## Local check

Practice set, 4/4 answers byte-identical to the reference, median ~0.60s
for the set against the house baseline's ~1.46s on the same machine
(~2.4x faster).
