import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { commitAll } from '../src/gitops.mjs';
import { Ledger } from '../src/ledger.mjs';
import { run as procRun } from '../src/proc.mjs';
import { buildPrompt, buildRepro, runFixer, runTirion } from '../src/fixer.mjs';
import { getAttempts, recordAttempt } from '../src/attempts.mjs';
import { captureGiveUpPatch } from '../src/gatekeeper.mjs';

const FAKE_TIRION = fileURLToPath(new URL('../src/fakes/tirion.mjs', import.meta.url));

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-fixer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return String(result.stdout || '');
}

const envPrevious = new WeakMap();
function setEnv(t, vars) {
  let previous = envPrevious.get(t);
  if (!previous) {
    previous = {};
    envPrevious.set(t, previous);
    t.after(() => {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });
  }
  for (const [key, value] of Object.entries(vars)) {
    if (!(key in previous)) previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function makeWorktree(t) {
  const root = makeTmp(t);
  const worktree = path.join(root, 'worktree');
  fs.mkdirSync(path.join(worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'package.json'), '{"name":"tiny"}\n');
  fs.writeFileSync(path.join(worktree, 'src', 'a.js'), 'const a = 1;\n');
  git(worktree, ['init', '-b', 'main']);
  git(worktree, ['config', 'user.name', 'Replay Test']);
  git(worktree, ['config', 'user.email', 'replay@example.com']);
  git(worktree, ['add', '-A']);
  git(worktree, ['commit', '-m', 'initial']);
  const stateDir = path.join(root, 'state');
  return { root, worktree, stateDir };
}

function makeLog() {
  const lines = [];
  return {
    lines,
    log: {
      agent(name, message) {
        lines.push({ name, message });
      },
    },
  };
}

function seedIssue(ledger, n, overrides = {}) {
  ledger.upsert(n, {
    number: n,
    title: `fake issue ${n}`,
    verdict: 'still-broken',
    expected: 'const a=1;',
    options: { parser: 'babel' },
    ...overrides,
  });
}

test('buildRepro quotes single quotes and builds CLI flags via the replayer builder', () => {
  const command = buildRepro('babel', "const a = 'x'", { semi: false, printWidth: 40 });
  assert.equal(
    command,
    "printf '%s' 'const a = '\\''x'\\''' | node bin/prettier.cjs '--parser' 'babel' '--no-semi' '--print-width' '40'",
  );
  assert.equal(
    buildRepro(undefined, 'const x=1', {}),
    "printf '%s' 'const x=1' | node bin/prettier.cjs '--stdin-filepath' 'file.js'",
  );
  assert.equal(
    buildRepro(null, 'x', { filepath: 'file.ts' }),
    "printf '%s' 'x' | node bin/prettier.cjs '--stdin-filepath' 'file.js'",
  );
});

test('buildRepro fully quotes hostile input, parser and CLI options', () => {
  const command = buildRepro('babel', 'hello $(touch /tmp/pwned); rm -rf /', {
    semi: false,
    printWidth: 40,
    singleQuote: true,
  });
  assert.equal(
    command,
    "printf '%s' 'hello $(touch /tmp/pwned); rm -rf /' | node bin/prettier.cjs '--parser' 'babel' '--no-semi' '--print-width' '40' '--single-quote'",
  );
  const hostileParser = buildRepro("babel'; touch /tmp/pwned; echo '", 'x', {});
  assert.equal(
    hostileParser,
    "printf '%s' 'x' | node bin/prettier.cjs '--stdin-filepath' 'file.js'",
  );
});

test('buildPrompt builds the first, retry (tail-truncated) and SonarQube prompts', () => {
  const repro = "printf '%s' 'x' | node bin/prettier.cjs --parser babel";
  const first = buildPrompt({
    n: 42,
    title: 'why it matters',
    url: 'https://github.com/prettier/prettier/issues/42',
    link: 'https://prettier.io/playground/#abc',
    parser: 'babel',
    options: { parser: 'babel' },
    input: 'x',
    current: 'x',
    expected: 'x;',
    testDir: 'tests/format/js/replay-42',
    repro,
    attempt: 1,
  });
  assert.ok(first.includes('You are fixing a real, open Prettier bug: https://github.com/prettier/prettier/issues/42'));
  assert.ok(first.includes(`Reproduce: ${repro}`));
  assert.ok(first.includes('Current output:  x'));
  assert.ok(first.includes('Expected output: x;'));
  assert.ok(first.includes('Why it matters: why it matters'));
  assert.ok(first.includes('A failing regression test already exists: tests/format/js/replay-42'));
  assert.ok(first.includes('node node_modules/jest/bin/jest.js tests/format/js/replay-42 --maxWorkers=2'));
  assert.ok(first.includes('Do NOT commit'));
  assert.ok(first.includes('Finish with a short summary: files changed, before/after output, test results.'));

  const longFailure = `START_MARKER_${'z'.repeat(7000)}_END_MARKER`;
  const retry = buildPrompt({
    n: 42,
    title: 'why',
    url: 'https://github.com/prettier/prettier/issues/42',
    testDir: 'tests/format/js/replay-42',
    failure: longFailure,
    attempt: 2,
  });
  assert.ok(retry.startsWith('The Gatekeeper ran '));
  assert.ok(retry.includes('against your change.'));
  assert.ok(retry.includes('_END_MARKER'));
  assert.ok(!retry.includes('START_MARKER_'));
  assert.ok(retry.includes('Refine the fix so both the target test and the previously failing existing tests pass.'));
  assert.ok(retry.includes('Do not update existing snapshots; they are correct.'));
  assert.ok(retry.includes('Do not commit.'));
  assert.ok(retry.includes('Summarise what you changed.'));

  const shortRetry = buildPrompt({ failure: 'short failure', attempt: 2 });
  assert.ok(shortRetry.includes('short failure'));

  const issues = Array.from({ length: 25 }, (_, i) => ({
    rule: `rule:S${String(i).padStart(2, '0')}`,
    severity: 'MAJOR',
    message: `message-${String(i).padStart(2, '0')}`,
    component: `src/file-${i}.js`,
    line: i + 1,
  }));
  const sonar = buildPrompt({ sonarIssues: issues, attempt: 2 });
  assert.ok(sonar.includes('SonarQube'));
  assert.ok(sonar.includes('rule:S00'));
  assert.ok(sonar.includes('message-00'));
  assert.ok(sonar.includes('rule:S19'));
  assert.ok(sonar.includes('message-19'));
  assert.ok(!sonar.includes('rule:S20'));
  assert.ok(!sonar.includes('message-20'));
  assert.ok(sonar.includes('without changing behaviour'));
  assert.ok(sonar.includes('Do not commit'));
});

test('buildPrompt makes a gate B retry explicit and keeps it under the Windows command-line limit', () => {
  const cases = Array.from({ length: 25 }, (_, i) =>
    [
      `  ● tests/format/markdown/case-${i} › format`,
      '',
      '    - Snapshot  - 1',
      '    + Received  + 1',
      '',
      '    @@ -1,2 +1,2 @@',
      `    - old-${i}`,
      `    + new-${i}`,
      '',
    ].join('\n'),
  );
  const failure = [
    'Gate B failed (family markdown).',
    'Failed suites: tests/format/markdown',
    '',
    'FAIL tests/format/markdown',
    ...cases,
    'Tests:       25 failed, 0 passed, 25 total',
  ].join('\n');
  const prompt = buildPrompt({ failure, attempt: 2, n: 1 });
  assert.ok(prompt.startsWith('The Gatekeeper ran the format tests against your change.'));
  assert.ok(prompt.includes('fixes the reported issue but breaks 25 existing tests'));
  assert.ok(prompt.includes('Failing tests (25 total, showing 20):'));
  assert.ok(prompt.includes('- tests/format/markdown/case-0 › format'));
  assert.ok(prompt.includes('- tests/format/markdown/case-19 › format'));
  assert.equal(prompt.includes('tests/format/markdown/case-20 › format'), false);
  assert.ok(prompt.includes('- ... and 5 more'));
  assert.ok(
    prompt.includes(
      'Narrow the source condition so the reported case still works and those existing tests pass again, without editing tests or snapshots.',
    ),
  );
  assert.ok(prompt.includes('Representative diffs:'));
  assert.ok(prompt.includes('- old-0'));
  assert.ok(prompt.includes('+ new-0'));
  assert.ok(prompt.includes('- old-1'));
  assert.equal(prompt.includes('- old-2'), false);
  assert.ok(prompt.length < 6000);

  const huge = [
    'Gate B failed (family markdown).',
    'Failed suites: tests/format/markdown',
    ...Array.from({ length: 30 }, (_, i) => `  ● ${'tests/format/markdown/'.repeat(4)}case-${i} › format`),
    '    - Snapshot  - 1',
    '    + Received  + 1',
    '    @@ -1,2 +1,2 @@',
    `    - ${'x'.repeat(20000)}`,
    `    + ${'y'.repeat(20000)}`,
    'Tests:       30 failed, 0 passed, 30 total',
  ].join('\n');
  const capped = buildPrompt({ failure: huge, attempt: 2, n: 1 });
  assert.ok(capped.length < 6000);
  assert.ok(capped.includes('breaks 30 existing tests'));
  assert.ok(capped.includes('Failing tests (30 total, showing 20):'));
  assert.ok(capped.includes('Representative diffs:'));
});

test('buildPrompt carries the changed-files Gate B retry text with restore instructions', () => {
  const failure = [
    'Gate B failed (changed files outside src/).',
    'changed files outside src/: package.json, tests/format/js/existing/__snapshots__/format.test.js.snap',
    'Restore those files with git checkout (for example: git checkout -- package.json) and fix the bug in src/ without changing existing expected output.',
  ].join('\n');
  const prompt = buildPrompt({ failure, attempt: 2, n: 1 });
  assert.ok(prompt.startsWith('Gate B failed'));
  assert.ok(prompt.includes('package.json'));
  assert.ok(prompt.includes('tests/format/js/existing/__snapshots__/format.test.js.snap'));
  assert.ok(prompt.includes('git checkout'));
  assert.ok(prompt.includes('fix the bug in src/ without changing existing expected output'));
  assert.ok(prompt.length < 6000);
});

test('runTirion parses fake JSON, cost, resume id and computes the hard timeout', async (t) => {
  const dir = makeTmp(t);
  const stateDir = path.join(dir, 'fake-tirion');
  setEnv(t, { FAKE_TIRION_DIR: stateDir, FAKE_TIRION_MODE: 'fix', FAKE_TIRION_SLEEP_MS_FIRST: '0' });
  const config = loadConfig({ REPLAY_TIRION_BIN: FAKE_TIRION, REPLAY_TIRION_TIMEOUT: '5' });

  const first = await runTirion({ config, cwd: dir, prompt: 'hello', timeoutSec: 5 });
  assert.equal(first.sessionId, 'sess_fake_1');
  assert.equal(first.exitClassification, 'success');
  assert.equal(first.exitCode, 0);
  assert.equal(first.costUsd, 0.001);
  assert.ok(first.finalText.includes('fake tirion fix'));
  assert.equal(first.timedOut, false);
  assert.equal(first.stderrTail, '');

  const resumed = await runTirion({
    config,
    cwd: dir,
    prompt: 'again',
    resumeSession: 'sess_keep_me',
    timeoutSec: 5,
  });
  assert.equal(resumed.sessionId, 'sess_keep_me');
  assert.equal(resumed.exitClassification, 'success');

  let seen = null;
  const stubRun = async (cmd, args, options) => {
    seen = { cmd, args, options };
    return {
      code: 1,
      stdout: JSON.stringify({
        session_id: 'sess_x',
        exit_classification: 'error',
        final_text: 'nope',
        usage: { turn: { estimated_usd_micros: 2500 } },
      }),
      stderr: 'some stderr',
      timedOut: false,
    };
  };
  const errorConfig = loadConfig({ REPLAY_TIRION_BIN: 'tirion-test-bin' });
  const failed = await runTirion({
    config: errorConfig,
    cwd: dir,
    prompt: 'p',
    resumeSession: 'sess_prev',
    timeoutSec: 7,
    run: stubRun,
  });
  assert.equal(seen.cmd, 'tirion-test-bin');
  assert.deepEqual(seen.args, [
    '--prompt',
    'p',
    '--mode',
    'build',
    '--format',
    'result-json',
    '--timeout',
    '7',
    '--resume',
    'sess_prev',
  ]);
  assert.equal(seen.options.cwd, dir);
  assert.equal(seen.options.timeoutMs, (7 + 120) * 1000);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.exitClassification, 'error');
  assert.equal(failed.costUsd, 0.0025);
  assert.equal(failed.stderrTail, 'some stderr');
});

test('runTirion returns unparseable for non-JSON stdout and kills a timed-out fake', async (t) => {
  const dir = makeTmp(t);
  setEnv(t, { FAKE_TIRION_DIR: path.join(dir, 'fake-tirion') });
  const config = loadConfig({ REPLAY_TIRION_BIN: FAKE_TIRION });
  const unparseable = await runTirion({
    config,
    cwd: dir,
    prompt: 'p',
    timeoutSec: 5,
    run: async () => ({ code: 0, stdout: 'not json at all', stderr: 'stderr here', timedOut: false }),
  });
  assert.equal(unparseable.exitClassification, 'unparseable');
  assert.equal(unparseable.sessionId, null);
  assert.equal(unparseable.costUsd, 0);
  assert.equal(unparseable.finalText, 'not json at all');
  assert.equal(unparseable.stderrTail, 'stderr here');

  const sleepDir = path.join(dir, 'slow');
  fs.mkdirSync(sleepDir, { recursive: true });
  setEnv(t, {
    FAKE_TIRION_DIR: path.join(dir, 'slow-tirion'),
    FAKE_TIRION_SLEEP_MS_FIRST: '5000',
  });
  const started = Date.now();
  const timedOut = await runTirion({
    config,
    cwd: sleepDir,
    prompt: 'p',
    timeoutSec: 5,
    run: (cmd, args, options) => procRun(cmd, args, { ...options, timeoutMs: 300 }),
  });
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.exitClassification, 'unparseable');
  assert.equal(timedOut.sessionId, null);
  assert.ok(Date.now() - started < 4000);
});

test('runFixer marks in-flight in the ledger before spawning Tirion', async (t) => {
  const { root, worktree, stateDir } = makeWorktree(t);
  const ledger = Ledger.load(stateDir);
  seedIssue(ledger, 1);
  const observer = path.join(root, 'observe.mjs');
  const observedFile = path.join(root, 'observed.json');
  fs.writeFileSync(
    observer,
    [
      "import fs from 'node:fs';",
      "const ledger = JSON.parse(fs.readFileSync(process.env.FAKE_TEST_LEDGER, 'utf8'));",
      "const attempt = ledger.issues['1'].fixer.attempts[0];",
      'fs.writeFileSync(process.env.FAKE_TEST_OBSERVED, JSON.stringify(attempt));',
      "fs.mkdirSync('src', { recursive: true });",
      "fs.writeFileSync('src/fake-fix.txt', 'x');",
      "fs.writeFileSync('.fixed', 'x');",
      "process.stdout.write(JSON.stringify({ schema_version: 1, session_id: 'sess_live', exit_classification: 'success', final_text: 'ok', usage: { turn: { estimated_usd_micros: 2000 } } }) + '\\n');",
      '',
    ].join('\n'),
  );
  setEnv(t, {
    FAKE_TEST_LEDGER: ledger.path,
    FAKE_TEST_OBSERVED: observedFile,
  });
  const config = loadConfig({
    REPLAY_TIRION_BIN: observer,
    REPLAY_STATE_DIR: stateDir,
    REPLAY_TIRION_TIMEOUT: '5',
  });
  const { lines, log } = makeLog();
  const result = await runFixer({
    config,
    n: 1,
    issue: { title: 'fake issue 1' },
    worktree,
    testDir: path.join(worktree, 'tests', 'format', 'js', 'replay-1'),
    input: 'const  a=1',
    parser: 'babel',
    options: { parser: 'babel' },
    current: 'const a = 1;',
    expected: 'const a=1;',
    attempt: 1,
    ledger,
    log,
  });

  const observed = JSON.parse(fs.readFileSync(observedFile, 'utf8'));
  assert.equal(observed.status, 'in-flight');
  assert.equal(typeof observed.startedAt, 'string');
  assert.equal(result.status, 'done');
  assert.equal(result.sessionId, 'sess_live');
  assert.equal(result.costUsd, 0.002);
  assert.ok(result.changedFiles.includes('src/fake-fix.txt'));
  assert.ok(lines.some((line) => line.name === 'fixer' && line.message.includes('attempt 1 started')));
});

test('runFixer records done, ignores test folder/.tirion/.agents/.claude, and is idempotent', async (t) => {
  const { root, worktree, stateDir } = makeWorktree(t);
  const ledger = Ledger.load(stateDir);
  seedIssue(ledger, 1);
  const testDir = path.join(worktree, 'tests', 'format', 'js', 'replay-1');
  fs.mkdirSync(testDir, { recursive: true });
  fs.writeFileSync(path.join(testDir, 'input.js'), 'const a=1');
  setEnv(t, {
    FAKE_TIRION_DIR: path.join(root, 'fake-tirion'),
    FAKE_TIRION_MODE: 'fix',
    FAKE_TIRION_FIX_AT: '1',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
  });
  const config = loadConfig({ REPLAY_TIRION_BIN: FAKE_TIRION, REPLAY_STATE_DIR: stateDir });
  const { lines, log } = makeLog();
  const params = {
    config,
    n: 1,
    issue: { title: 'fake issue 1' },
    worktree,
    testDir,
    input: 'const  a=1',
    parser: 'babel',
    options: { parser: 'babel' },
    current: 'const a = 1;',
    expected: 'const a=1;',
    attempt: 1,
    ledger,
    log,
  };

  const result = await runFixer(params);
  assert.equal(result.status, 'done');
  assert.equal(result.sessionId, 'sess_fake_1');
  assert.equal(result.costUsd, 0.001);
  assert.ok(result.changedFiles.includes('src/fake-fix.txt'));
  assert.ok(result.changedFiles.includes('src/.fixed'));
  assert.ok(!result.changedFiles.some((file) => file.startsWith('tests/format/js/replay-1')));
  assert.ok(!result.changedFiles.some((file) => file.includes('node_modules')));

  const attempts = getAttempts(ledger, 1);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].key, '1#1');
  assert.equal(attempts[0].attempt, 1);
  assert.equal(attempts[0].status, 'done');
  assert.equal(attempts[0].sessionId, 'sess_fake_1');
  assert.equal(attempts[0].exitClassification, 'success');
  assert.equal(attempts[0].costUsd, 0.001);
  assert.equal(attempts[0].reruns, 0);
  assert.equal(typeof attempts[0].startedAt, 'string');
  assert.equal(typeof attempts[0].endedAt, 'string');
  assert.deepEqual(attempts[0].changedFiles, result.changedFiles);
  assert.equal(ledger.get(1).stages.fixer.status, 'done');
  assert.ok(
    lines.some((line) =>
      line.message.includes(
        `#1 attempt 1 done (tirion sess_fake_1, $0.001, ${result.changedFiles.length} files changed)`,
      ),
    ),
  );

  const counterFile = path.join(root, 'fake-tirion', 'counter.txt');
  const counterBefore = fs.readFileSync(counterFile, 'utf8');
  const repeated = await runFixer(params);
  assert.equal(repeated.status, 'done');
  assert.equal(repeated.sessionId, 'sess_fake_1');
  assert.equal(repeated.costUsd, 0.001);
  assert.deepEqual(repeated.changedFiles, result.changedFiles);
  assert.equal(fs.readFileSync(counterFile, 'utf8'), counterBefore);
});

test('runFixer detects no-change, failure and resume on later attempts', async (t) => {
  const { root, worktree, stateDir } = makeWorktree(t);
  const ledger = Ledger.load(stateDir);
  seedIssue(ledger, 1);
  setEnv(t, {
    FAKE_TIRION_DIR: path.join(root, 'fake-tirion'),
    FAKE_TIRION_MODE: 'nochange',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
  });
  const config = loadConfig({ REPLAY_TIRION_BIN: FAKE_TIRION, REPLAY_STATE_DIR: stateDir });
  const base = {
    config,
    n: 1,
    issue: { title: 'fake issue 1' },
    worktree,
    testDir: path.join(worktree, 'tests', 'format', 'js', 'replay-1'),
    input: 'const  a=1',
    parser: 'babel',
    options: { parser: 'babel' },
    current: 'const a = 1;',
    expected: 'const a=1;',
  };

  const noChange = await runFixer({ ...base, attempt: 1, ledger, log: makeLog().log });
  assert.equal(noChange.status, 'no-change');
  assert.deepEqual(noChange.changedFiles, []);
  assert.equal(getAttempts(ledger, 1)[0].status, 'no-change');
  assert.equal(ledger.get(1).stages.fixer.status, 'failed');

  setEnv(t, { FAKE_TIRION_MODE: 'fail' });
  const failed = await runFixer({ ...base, attempt: 2, ledger, log: makeLog().log });
  assert.equal(failed.status, 'failed');
  assert.equal(getAttempts(ledger, 1).find((a) => a.attempt === 2).status, 'failed');
  assert.equal(ledger.get(1).stages.fixer.status, 'failed');

  // Attempt 3 resumes the last known session id from attempt 2 (or earlier).
  recordAttempt(ledger, 1, 2, { sessionId: 'sess_prev_good' });
  setEnv(t, { FAKE_TIRION_MODE: 'fix' });
  const { lines, log } = makeLog();
  const resumed = await runFixer({ ...base, attempt: 3, ledger, log });
  assert.equal(resumed.status, 'done');
  assert.equal(resumed.sessionId, 'sess_prev_good');
  assert.ok(
    lines.some((line) => line.message.includes('#1 attempt 3 started (tirion, resume)')),
  );
});

test('runFixer re-runs an in-flight attempt once after resetting src, then fails crashed twice', async (t) => {
  const { root, worktree, stateDir } = makeWorktree(t);
  const ledger = Ledger.load(stateDir);
  seedIssue(ledger, 1, {
    fixer: {
      other: 'keep',
      attempts: [
        {
          key: '1#1',
          attempt: 1,
          status: 'in-flight',
          startedAt: '2026-01-01T00:00:00.000Z',
          reruns: 0,
        },
      ],
    },
  });
  fs.writeFileSync(path.join(worktree, 'src', 'fake-wip.txt'), 'crashed wip');
  setEnv(t, {
    FAKE_TIRION_DIR: path.join(root, 'fake-tirion'),
    FAKE_TIRION_MODE: 'fix',
    FAKE_TIRION_FIX_AT: '1',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
  });
  const config = loadConfig({ REPLAY_TIRION_BIN: FAKE_TIRION, REPLAY_STATE_DIR: stateDir });
  const { lines, log } = makeLog();
  const result = await runFixer({
    config,
    n: 1,
    issue: { title: 'fake issue 1' },
    worktree,
    testDir: path.join(worktree, 'tests', 'format', 'js', 'replay-1'),
    input: 'const  a=1',
    parser: 'babel',
    options: { parser: 'babel' },
    current: 'const a = 1;',
    expected: 'const a=1;',
    attempt: 1,
    ledger,
    log,
  });
  assert.equal(result.status, 'done');
  assert.ok(
    lines.some((line) => line.message === '#1 re-running attempt 1 (was in flight at crash)'),
  );
  assert.equal(fs.existsSync(path.join(worktree, 'src', 'fake-wip.txt')), false);
  const record = ledger.get(1);
  assert.equal(record.fixer.other, 'keep');
  const attempt1 = getAttempts(ledger, 1).find((a) => a.attempt === 1);
  assert.equal(attempt1.status, 'done');
  assert.equal(attempt1.reruns, 1);

  // Simulate a second crash: the attempt is in-flight with reruns=1.
  const ledger2 = Ledger.load(path.join(root, 'state2'));
  seedIssue(ledger2, 1, {
    fixer: {
      attempts: [
        {
          key: '1#1',
          attempt: 1,
          status: 'in-flight',
          startedAt: '2026-01-01T00:00:00.000Z',
          reruns: 1,
        },
      ],
    },
  });
  const crashCounter = path.join(root, 'fake-tirion-crash', 'counter.txt');
  setEnv(t, { FAKE_TIRION_DIR: path.join(root, 'fake-tirion-crash') });
  const crashed = await runFixer({
    config,
    n: 1,
    issue: { title: 'fake issue 1' },
    worktree,
    testDir: path.join(worktree, 'tests', 'format', 'js', 'replay-1'),
    input: 'const  a=1',
    parser: 'babel',
    options: { parser: 'babel' },
    current: 'const a = 1;',
    expected: 'const a=1;',
    attempt: 1,
    ledger: ledger2,
    log: makeLog().log,
  });
  assert.deepEqual(crashed, { status: 'failed', reason: 'crashed twice' });
  const failedRecord = getAttempts(ledger2, 1)[0];
  assert.equal(failedRecord.status, 'failed');
  assert.equal(failedRecord.note, 'crashed twice');
  assert.equal(ledger2.get(1).stages.fixer.status, 'failed');
  assert.equal(fs.existsSync(crashCounter), false);
});

test('commitAll excludes node_modules, .tirion, .agents and .claude', async (t) => {
  const root = makeTmp(t);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'node_modules'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.tirion'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.agents'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'real.js'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep.js'), 'ignored\n');
  fs.writeFileSync(path.join(repo, '.tirion', 'state.json'), '{}\n');
  fs.writeFileSync(path.join(repo, '.agents', 'agent.md'), 'ignored\n');
  fs.writeFileSync(path.join(repo, '.claude', 'settings.json'), '{}\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Replay Test']);
  git(repo, ['config', 'user.email', 'replay@example.com']);

  const config = loadConfig({});
  const sha = await commitAll(config, 9, 'record fix', { cwd: repo });
  assert.match(sha, /^[0-9a-f]{40}$/);
  const files = git(repo, ['ls-tree', '-r', '--name-only', 'HEAD'])
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
  assert.deepEqual(files, ['src/real.js']);
  for (const ignored of ['node_modules', '.tirion', '.agents', '.claude']) {
    assert.equal(fs.existsSync(path.join(repo, ignored)), true);
  }
});

test('commitAll works with ignored node_modules, unstages .tirion, and retries when already staged', async (t) => {
  const root = makeTmp(t);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'node_modules', 'dep'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.tirion'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.gitignore'), '/node_modules\n');
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'x.js'), 'ignored\n');
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'package.json'), '{}\n');
  fs.writeFileSync(path.join(repo, '.tirion', 'state.json'), '{}\n');
  fs.mkdirSync(path.join(repo, 'node_modules', '.cache'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'node_modules', '.cache', 'y'), 'ignored\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Replay Test']);
  git(repo, ['config', 'user.email', 'replay@example.com']);

  const config = loadConfig({});
  const firstSha = await commitAll(config, 11, 'first commit', { cwd: repo });
  assert.match(firstSha, /^[0-9a-f]{40}$/);
  const firstFiles = git(repo, ['ls-tree', '-r', '--name-only', 'HEAD'])
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
  assert.deepEqual(firstFiles, ['.gitignore', 'src/a.js']);
  assert.equal(fs.existsSync(path.join(repo, 'node_modules', 'dep', 'x.js')), true);
  assert.equal(fs.existsSync(path.join(repo, '.tirion', 'state.json')), true);

  // Simulate a failed earlier run that already staged everything.
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'export const a = 2;\n');
  fs.writeFileSync(path.join(repo, '.tirion', 'state.json'), '{"staged":true}\n');
  git(repo, ['add', '-A']);
  const secondSha = await commitAll(config, 11, 'retry commit', { cwd: repo });
  assert.match(secondSha, /^[0-9a-f]{40}$/);
  assert.notEqual(secondSha, firstSha);
  const secondFiles = git(repo, ['ls-tree', '-r', '--name-only', 'HEAD'])
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
  assert.deepEqual(secondFiles, ['.gitignore', 'src/a.js']);
  assert.equal(fs.readFileSync(path.join(repo, 'src', 'a.js'), 'utf8'), 'export const a = 2;\n');
  assert.equal(fs.existsSync(path.join(repo, '.tirion', 'state.json')), true);

  // Nothing changed: commitAll is an idempotent retry and returns HEAD.
  const thirdSha = await commitAll(config, 11, 'no changes', { cwd: repo });
  assert.equal(thirdSha, secondSha);
});

test('captureGiveUpPatch tolerates ignored directories and excludes them from the patch', async (t) => {
  const root = makeTmp(t);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'node_modules', 'dep'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.tirion'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.gitignore'), '/node_modules\n');
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repo, 'tests', '.gitkeep'), '');
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'x.js'), 'ignored\n');
  fs.writeFileSync(path.join(repo, '.tirion', 'state.json'), '{}\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Replay Test']);
  git(repo, ['config', 'user.email', 'replay@example.com']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'initial']);

  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'export const a = 2;\n');
  fs.mkdirSync(path.join(repo, 'tests', 'format'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tests', 'format', 'x.js'), 'test\n');
  const patchDir = path.join(root, 'patches');
  const config = loadConfig({ REPLAY_BASE_REF: 'main' });
  const patchPath = await captureGiveUpPatch({
    config,
    n: 12,
    worktree: repo,
    patchDir,
    run: procRun,
  });
  assert.ok(patchPath);
  assert.equal(patchPath, path.join(patchDir, '12.patch'));
  const patchText = fs.readFileSync(patchPath, 'utf8');
  assert.ok(patchText.includes('diff --git a/src/a.js b/src/a.js'));
  assert.ok(patchText.includes('tests/format/x.js'));
  assert.equal(patchText.includes('node_modules'), false);
  assert.equal(patchText.includes('.tirion'), false);
});
