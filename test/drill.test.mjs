import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDrill, computeVerdict } from '../src/drill.mjs';

test('replay drill kills the last in-flight fixer attempt, restarts the same night, and does not redo finished issues', async () => {
  const lines = [];
  const { ok, report } = await runDrill({
    issues: 2,
    sleepMs: 20000,
    timeoutSec: 600,
    log: (line) => lines.push(String(line)),
  });
  const output = lines.join('\n');

  assert.equal(ok, true, `${output}\n${JSON.stringify(report, null, 2)}`);
  assert.equal(report.redone, 0);
  assert.deepEqual(report.finishedBefore, [1]);
  assert.equal(report.rerunLines, 1);
  assert.equal(report.rerunOnce, true);
  assert.equal(report.resumeEvents, 1);
  assert.equal(report.prCounts['1'], 1);
  assert.equal(report.prCounts['2'], 1);
  assert.equal(report.prReadyCounts['1'], 1);
  assert.equal(report.prReadyCounts['2'], 1);
  assert.equal(report.allPrsReady, true);
  assert.equal(report.prTotal, 2);
  assert.equal(report.killedIssue, 2);
  assert.equal(report.worldDir, null);

  assert.match(output, /scripted fake fixer/);
  assert.match(output, /plug pulled \(pid \d+\)/);
  assert.match(
    output,
    /issues finished before the kill: 1 \(#1\); redone after restart: 0; attempt 1 re-run once/,
  );
  assert.match(output, /log excerpt around the kill:/);
});

test('computeVerdict reports redone > 0 and ok=false when a finished issue gains replayer lines', () => {
  const issues = [1, 2];
  const finishedBefore = [1];
  const beforeCounts = {
    1: { replayer: 1, triager: 1, fixer: 2, gatekeeper: 2 },
    2: { replayer: 1, triager: 1, fixer: 1, gatekeeper: 0 },
  };
  const afterCounts = {
    1: { replayer: 2, triager: 1, fixer: 2, gatekeeper: 2 },
    2: { replayer: 1, triager: 1, fixer: 3, gatekeeper: 2 },
  };
  const ledgerIssues = {
    1: { final: true, outcome: 'pr-opened' },
    2: { final: true, outcome: 'pr-opened' },
  };
  const prCounts = { 1: 1, 2: 1 };
  const verdict = computeVerdict({
    issues,
    finishedBefore,
    beforeCounts,
    afterCounts,
    rerunLines: 1,
    killedIssue: 2,
    resumeEvents: 1,
    ledgerIssues,
    prCounts,
    prReadyCounts: { 1: 1, 2: 1 },
  });

  assert.ok(verdict.redone > 0);
  assert.deepEqual(verdict.redoneIssues, [1]);
  assert.equal(verdict.ok, false);

  // Baseline: no extra replayer line on the finished issue -> pass.
  const clean = computeVerdict({
    issues,
    finishedBefore,
    beforeCounts,
    afterCounts: {
      1: { ...beforeCounts[1] },
      2: { replayer: 1, triager: 1, fixer: 3, gatekeeper: 2 },
    },
    rerunLines: 1,
    killedIssue: 2,
    resumeEvents: 1,
    ledgerIssues,
    prCounts,
    prReadyCounts: { 1: 1, 2: 1 },
  });
  assert.equal(clean.redone, 0);
  assert.equal(clean.ok, true);
  assert.equal(clean.allPrsReady, true);

  const notReady = computeVerdict({
    issues,
    finishedBefore,
    beforeCounts,
    afterCounts: {
      1: { ...beforeCounts[1] },
      2: { replayer: 1, triager: 1, fixer: 3, gatekeeper: 2 },
    },
    rerunLines: 1,
    killedIssue: 2,
    resumeEvents: 1,
    ledgerIssues,
    prCounts,
    prReadyCounts: { 1: 1, 2: 0 },
  });
  assert.equal(notReady.allPrsReady, false);
  assert.equal(notReady.onePrPerIssue, false);
  assert.equal(notReady.ok, false);
});
