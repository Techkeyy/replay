import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VERDICTS,
  STATUSES,
  normalize,
  computeVerdict,
  applyReporterVersionRule,
  notReplayable,
  notChecked,
} from '../src/verdict.mjs';

test('verdict row: error -> unclear with reason starting error:', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: null,
    replay: { output: null, secondOutput: null, error: 'boom' },
  });
  assert.equal(v.verdict, 'unclear');
  assert.ok(v.reason.startsWith('error:'));
  assert.equal(v.reason, 'error: boom');
  assert.equal(v.message, 'boom');

  const precedence = computeVerdict({
    output: 'same',
    expected: 'same',
    secondOutput: null,
    replay: { output: 'same', secondOutput: 'same', error: 'nope' },
  });
  assert.equal(precedence.verdict, 'unclear');
  assert.ok(precedence.reason.startsWith('error:'));
});

test('verdict row: fixed when R == E and R2 == R', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: null,
    replay: { output: 'new', secondOutput: 'new' },
  });
  assert.equal(v.verdict, 'fixed');
  assert.match(v.reason, /matches expected/);

  const noSecond = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: null,
    replay: { output: 'new' },
  });
  assert.equal(noSecond.verdict, 'fixed');

  const withSecond = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: 'sec',
    replay: { output: 'new', secondOutput: 'new' },
  });
  assert.equal(withSecond.verdict, 'fixed');
});

test('verdict row: still-broken when R == O', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: null,
    replay: { output: 'old', secondOutput: 'old' },
  });
  assert.equal(v.verdict, 'still-broken');
  assert.equal(v.unstable, undefined);
  assert.match(v.reason, /still matches original/);

  const stableWithSecond = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: 'sec',
    replay: { output: 'old', secondOutput: 'old' },
  });
  assert.equal(stableWithSecond.verdict, 'still-broken');
  assert.equal(stableWithSecond.unstable, undefined);
});

test('verdict row: still-broken unstable when R == O and S present and R2 != R', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: 'second',
    replay: { output: 'old', secondOutput: 'different' },
  });
  assert.equal(v.verdict, 'still-broken');
  assert.equal(v.unstable, true);
  assert.match(v.reason, /not idempotent/);
});

test('verdict row: still-broken unstable when only the S rule matches', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'expected',
    secondOutput: 'second',
    replay: { output: 'changed-output', secondOutput: 'changed-output-2' },
  });
  assert.equal(v.verdict, 'still-broken');
  assert.equal(v.unstable, true);
  assert.equal(v.reason, 'formatting is not idempotent');
});

test('verdict row: unclear/changed otherwise', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'expected',
    secondOutput: null,
    replay: { output: 'other', secondOutput: 'other' },
  });
  assert.equal(v.verdict, 'unclear');
  assert.equal(v.reason, 'changed');
});

test('verdict row: missing replay output is an error verdict', () => {
  const v = computeVerdict({
    output: 'old',
    expected: 'expected',
    secondOutput: null,
    replay: { output: null, secondOutput: null, error: null },
  });
  assert.equal(v.verdict, 'unclear');
  assert.ok(v.reason.startsWith('error:'));
});

test('verdict comparisons trim ends and normalise CRLF', () => {
  assert.equal(normalize('  a\r\nb\r  '), 'a\nb');
  assert.equal(normalize(null), '');
  assert.equal(normalize(undefined), '');

  const fixed = computeVerdict({
    output: 'x',
    expected: 'const x = 1;\r\n',
    secondOutput: null,
    replay: { output: '  const x = 1;\n  ', secondOutput: 'const x = 1;\r\n' },
  });
  assert.equal(fixed.verdict, 'fixed');

  const broken = computeVerdict({
    output: 'a\r\nb\r\n',
    expected: 'c',
    secondOutput: null,
    replay: { output: 'a\nb', secondOutput: 'a\nb' },
  });
  assert.equal(broken.verdict, 'still-broken');

  const stableSecond = computeVerdict({
    output: 'old',
    expected: 'new',
    secondOutput: 'sec',
    replay: { output: 'old', secondOutput: 'old\r\n' },
  });
  assert.equal(stableSecond.verdict, 'still-broken');
  assert.equal(stableSecond.unstable, undefined);
});

test('applyReporterVersionRule leaves non-fixed verdicts unchanged', () => {
  const broken = { verdict: 'still-broken', reason: 'output still matches original' };
  assert.deepEqual(
    applyReporterVersionRule({
      verdict: broken,
      output: 'old',
      reporterVersion: '3.9.10',
      reporterReplay: { output: 'old', error: null },
    }),
    broken,
  );
  const unclear = { verdict: 'unclear', reason: 'changed' };
  assert.equal(
    applyReporterVersionRule({
      verdict: unclear,
      output: 'old',
      reporterVersion: null,
    }),
    unclear,
  );
});

test('applyReporterVersionRule requires the reporter version to be known', () => {
  const v = applyReporterVersionRule({
    verdict: { verdict: 'fixed', reason: 'replay matches expected and is stable' },
    output: 'old',
    reporterVersion: null,
    reporterReplay: { output: 'old', error: null },
  });
  assert.equal(v.verdict, 'unclear');
  assert.equal(v.reason, 'reporter version unknown');
});

test('applyReporterVersionRule turns install errors into unclear', () => {
  const v = applyReporterVersionRule({
    verdict: { verdict: 'fixed', reason: 'replay matches expected and is stable' },
    output: 'old',
    reporterVersion: '3.9.10',
    installError: new Error('npm EAI_AGAIN'),
  });
  assert.equal(v.verdict, 'unclear');
  assert.equal(v.reason, 'could not install reporter version 3.9.10: npm EAI_AGAIN');
});

test('applyReporterVersionRule requires the reporter version to reproduce Output', () => {
  const fixed = { verdict: 'fixed', reason: 'replay matches expected and is stable' };
  const missing = applyReporterVersionRule({
    verdict: fixed,
    output: 'old',
    reporterVersion: '3.9.10',
    reporterReplay: null,
  });
  assert.equal(missing.verdict, 'unclear');
  assert.equal(missing.reason, "did not reproduce on reporter's version 3.9.10");

  const errored = applyReporterVersionRule({
    verdict: fixed,
    output: 'old',
    reporterVersion: '3.9.10',
    reporterReplay: { output: 'old', error: 'syntax error' },
  });
  assert.equal(errored.verdict, 'unclear');
  assert.equal(errored.reason, "did not reproduce on reporter's version 3.9.10");

  const different = applyReporterVersionRule({
    verdict: fixed,
    output: 'old',
    reporterVersion: '3.9.10',
    reporterReplay: { output: 'other', error: null },
  });
  assert.equal(different.verdict, 'unclear');
  assert.equal(different.reason, "did not reproduce on reporter's version 3.9.10");
});

test('applyReporterVersionRule keeps fixed and records reporterVersion when Output reproduces', () => {
  const v = applyReporterVersionRule({
    verdict: { verdict: 'fixed', reason: 'replay matches expected and is stable' },
    output: 'old\r\n',
    reporterVersion: '3.9.10',
    reporterReplay: { output: '  old\n', error: null },
  });
  assert.equal(v.verdict, 'fixed');
  assert.equal(v.reporterVersion, '3.9.10');
  assert.equal(v.reason, 'replay matches expected and is stable');
});

test('notReplayable and notChecked are statuses, not in VERDICTS', () => {
  assert.deepEqual(VERDICTS, ['fixed', 'still-broken', 'unclear']);
  assert.ok(STATUSES.includes('not-replayable'));
  assert.ok(STATUSES.includes('not-checked'));

  const nr = notReplayable('no link');
  const nc = notChecked('gh down');
  assert.deepEqual(nr, { status: 'not-replayable', reason: 'no link' });
  assert.deepEqual(nc, { status: 'not-checked', reason: 'gh down' });
  assert.equal(VERDICTS.includes(nr.status), false);
  assert.equal(VERDICTS.includes(nc.status), false);

  const noBlocks = computeVerdict({
    output: null,
    expected: null,
    secondOutput: null,
    replay: { output: 'x' },
  });
  assert.equal(noBlocks.status, 'not-replayable');
  assert.equal(VERDICTS.includes(noBlocks.status), false);

  const noReplay = computeVerdict({ output: 'x', expected: 'y', secondOutput: null, replay: null });
  assert.equal(noReplay.status, 'not-replayable');
  assert.equal(VERDICTS.includes(noReplay.status), false);
});
