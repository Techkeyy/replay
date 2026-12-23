import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { startFakeSonar } from '../src/fakes/sonar-server.mjs';
import { Ledger } from '../src/ledger.mjs';
import { runNight } from '../src/night.mjs';
import { writeReports } from '../src/reporter.mjs';

const BIN = fileURLToPath(new URL('../bin/replay.mjs', import.meta.url));
const REAL_GH = fileURLToPath(new URL('../src/fakes/gh.mjs', import.meta.url));
const NIGHT = '2026-12-22';
const FIXED_MS = Date.parse('2026-12-22T02:14:07.000Z');

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-night-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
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

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readPrs(world) {
  const file = path.join(world.dir, 'fake-gh', 'gh.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

function countMatches(text, re) {
  return [...text.matchAll(re)].length;
}

async function setup(t, { issues = 3, envExtra = {}, sonar = true } = {}) {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues });
  let sonarServer = null;
  let sonarEnv = {};
  if (sonar) {
    const pullRequests = {};
    for (let i = 1; i <= issues; i += 1) pullRequests[String(i)] = ['OK'];
    sonarServer = await startFakeSonar({
      pullRequests,
      ghDir: world.env.FAKE_GH_DIR,
      remoteDir: world.remoteDir,
    });
    t.after(() => sonarServer.close());
    sonarEnv = {
      SONAR_HOST_URL: sonarServer.url,
      SONAR_TOKEN: 'test-token',
      SONAR_FORK_PROJECT: 'Techkeyy_prettier',
      REPLAY_SONAR_POLL: '1',
      REPLAY_SONAR_TIMEOUT: '5',
    };
  }
  const runsDir = path.join(dir, 'runs');
  const env = {
    ...world.env,
    ...sonarEnv,
    REPLAY_RUNS_DIR: runsDir,
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
    ...envExtra,
  };
  setEnv(t, env);
  const config = loadConfig(env);
  const rawIssues = JSON.parse(fs.readFileSync(world.issuesFile, 'utf8'));
  return { dir, world, sonarServer, runsDir, env, config, rawIssues };
}

function sleepAdvancing(clock) {
  return async (ms) => {
    clock.value += Number(ms) || 0;
  };
}

test('a full fast night over the fake world processes the queue, writes reports after every issue, and finishes', async (t) => {
  const ctx = await setup(t, { issues: 3 });
  const clock = { value: FIXED_MS };
  const reportWrites = [];
  const deps = {
    async writeReports(params) {
      const result = await writeReports(params);
      const ledger = Ledger.load(ctx.config.stateDir);
      reportWrites.push({
        records: ledger.all().length,
        mdLength: fs.readFileSync(result.mdPath, 'utf8').length,
        mtimeMs: fs.statSync(result.mdPath).mtimeMs,
      });
      return result;
    },
  };

  const result = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 1,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
    deps,
  });

  assert.equal(result.exitCode, 0);
  assert.equal(result.night, NIGHT);
  assert.deepEqual(result.worked, [1, 2, 3]);
  assert.equal(result.counts.prsOpened, 3);
  assert.equal(result.counts.replayed, 3);

  // Queue order: issue numbers sorted (equal line diff / input length).
  assert.deepEqual(
    readPrs(ctx.world).map((pr) => pr.head),
    ['replay/1', 'replay/2', 'replay/3'],
  );

  const recordedLedger = Ledger.load(ctx.config.stateDir);
  for (const n of [1, 2, 3]) {
    assert.match(recordedLedger.get(n).triage.testDigest, /^[0-9a-f]{64}$/);
  }

  // Reports were rewritten after every issue and once more at the end.
  assert.ok(reportWrites.length >= 4, `expected 4 report writes, got ${reportWrites.length}`);
  assert.ok(
    reportWrites[reportWrites.length - 1].mdLength >= reportWrites[0].mdLength,
    'report content should grow as issues complete',
  );
  assert.ok(
    reportWrites.some((write, index) => index > 0 && write.mtimeMs !== reportWrites[0].mtimeMs),
    'report mtime should change between writes',
  );

  const logPath = path.join(ctx.runsDir, NIGHT, 'shift.log');
  const jsonlPath = path.join(ctx.runsDir, NIGHT, 'shift.log.jsonl');
  assert.ok(fs.existsSync(logPath));
  assert.ok(fs.existsSync(jsonlPath));
  const logText = fs.readFileSync(logPath, 'utf8');
  const matching = logText
    .split(/\r?\n/)
    .filter((line) => /^\d\d:\d\d:\d\d (replayer|triager|fixer|gatekeeper|notes) #\d+ /.test(line));
  assert.ok(matching.length > 0);
  for (const line of matching) {
    assert.match(line, /^\d\d:\d\d:\d\d (replayer|triager|fixer|gatekeeper|notes) #\d+ /);
    assert.equal(/^\d{4}-/.test(line), false);
  }
  for (const role of ['replayer', 'triager', 'fixer', 'gatekeeper', 'notes']) {
    assert.ok(new RegExp(`^\\d\\d:\\d\\d:\\d\\d ${role} #\\d+ `, 'm').test(logText), `missing ${role} line`);
  }

  const jsonlLines = fs
    .readFileSync(jsonlPath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '');
  assert.ok(jsonlLines.length > 0);
  for (const line of jsonlLines) {
    const entry = JSON.parse(line);
    assert.match(entry.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  }
  const events = jsonlLines.map((line) => JSON.parse(line));
  assert.ok(events.some((entry) => entry.event === 'night-start'));
  assert.ok(events.some((entry) => entry.event === 'night-end' && entry.reason === 'queue empty'));

  const nightState = readJson(path.join(ctx.config.stateDir, 'night.json'));
  assert.equal(nightState.night, NIGHT);
  assert.equal(nightState.finished, true);

  const report = fs.readFileSync(path.join(ctx.runsDir, NIGHT, 'morning-report.md'), 'utf8');
  assert.match(report, /# Night shift handover, 2026-12-22/);
  assert.match(report, /pull requests worth your coffee/);
  assert.match(report, /Omega tool journal status: file \(state\/tool-journal\)\./);
});

test('--max-issues 1 works only the first queued issue and stops', async (t) => {
  const ctx = await setup(t, { issues: 3 });
  const clock = { value: FIXED_MS };
  const result = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 1,
    maxIssues: 1,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
  });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.worked, [1]);
  assert.equal(readPrs(ctx.world).length, 1);
  const ledger = Ledger.load(ctx.config.stateDir);
  assert.equal(ledger.get(1).final, true);
  assert.notEqual(ledger.get(2).final, true);
  const logText = fs.readFileSync(path.join(ctx.runsDir, NIGHT, 'shift.log'), 'utf8');
  assert.match(logText, /night ended \(max-issues\)/);
});

test('hours=0 runs only phase 1 and ends cleanly with time up', async (t) => {
  const ctx = await setup(t, { issues: 3 });
  const clock = { value: FIXED_MS };
  const result = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 0,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
  });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.worked, []);
  const ledger = Ledger.load(ctx.config.stateDir);
  for (const n of [1, 2, 3]) {
    assert.equal(ledger.stageDone(n, 'replayer'), true, `replayer #${n} should be done`);
    assert.equal(ledger.stageDone(n, 'triager'), false);
  }
  const logText = fs.readFileSync(path.join(ctx.runsDir, NIGHT, 'shift.log'), 'utf8');
  assert.match(logText, /replayer #1 still-broken/);
  assert.equal(/triager #\d+ /.test(logText), false);
  assert.match(logText, /night ended \(time up\)/);
  assert.equal(readPrs(ctx.world).length, 0);
});

test('an issue error does not kill the night and is listed under Crashes and resumes', async (t) => {
  const ctx = await setup(t, { issues: 2 });
  const wrapper = path.join(ctx.dir, 'gh-fail-1.mjs');
  fs.writeFileSync(
    wrapper,
    [
      "import { spawnSync } from 'node:child_process';",
      'const args = process.argv.slice(2);',
      "if (args[0] === 'pr' && args[1] === 'create') {",
      "  const index = args.indexOf('--head');",
      "  if (index >= 0 && args[index + 1] === 'replay/1') {",
      "    process.stderr.write('fake gh: forced failure for replay/1\\n');",
      '    process.exit(1);',
      '  }',
      '}',
      `const result = spawnSync(process.execPath, [${JSON.stringify(REAL_GH)}, ...args], { stdio: 'inherit', env: process.env });`,
      'process.exit(result.status ?? 1);',
      '',
    ].join('\n'),
  );
  ctx.env.REPLAY_GH_BIN = wrapper;
  Object.assign(process.env, { REPLAY_GH_BIN: wrapper });
  // Rebuild the config so ghCmd points at the failing wrapper.
  const config = loadConfig(ctx.env);
  const clock = { value: FIXED_MS };

  const result = await runNight({
    config,
    env: ctx.env,
    hours: 1,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
  });

  assert.equal(result.exitCode, 0);
  assert.ok(result.worked.includes(2), 'issue 2 should still be worked');
  const ledger = Ledger.load(config.stateDir);
  assert.equal(ledger.get(2).outcome, 'pr-opened');
  assert.ok(ledger.get(2).fixer.attempts.length > 0);
  assert.equal(ledger.get(1).errors >= 1, true);

  const jsonl = fs
    .readFileSync(path.join(ctx.runsDir, NIGHT, 'shift.log.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
  assert.ok(jsonl.some((entry) => entry.event === 'issue-error' && Number(entry.n) === 1));

  const report = fs.readFileSync(path.join(ctx.runsDir, NIGHT, 'morning-report.md'), 'utf8');
  const crashSection = report.slice(report.indexOf('## What went wrong'));
  assert.match(crashSection, /issue-error/);
});

test('restarting an unfinished night resumes the same log directory and does not redo finished issues', async (t) => {
  const ctx = await setup(t, { issues: 3 });
  const nightFile = path.join(ctx.config.stateDir, 'night.json');
  const clock = { value: FIXED_MS };

  const first = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 1,
    maxIssues: 1,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
  });
  assert.deepEqual(first.worked, [1]);
  const logPath = path.join(ctx.runsDir, NIGHT, 'shift.log');
  const afterFirst = fs.readFileSync(logPath, 'utf8');
  const replayer1First = countMatches(afterFirst, /replayer #1 /g);
  const triager1First = countMatches(afterFirst, /triager #1 /g);
  const fixer1First = countMatches(afterFirst, /fixer #1 /g);

  const saved = readJson(nightFile);
  const resumedState = {
    ...saved,
    finished: false,
    endsAt: new Date(clock.value + 3600 * 1000).toISOString(),
  };
  fs.writeFileSync(nightFile, JSON.stringify(resumedState, null, 2));

  const second = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 1,
    maxIssues: 1,
    cooldownSec: 0,
    now: () => clock.value,
    sleep: sleepAdvancing(clock),
  });
  assert.equal(second.exitCode, 0);
  assert.deepEqual(second.worked, [2]);
  assert.equal(second.night, first.night);

  const afterSecond = fs.readFileSync(logPath, 'utf8');
  assert.match(afterSecond, /night resumed after restart \(started /);
  assert.equal(countMatches(afterSecond, /replayer #1 /g), replayer1First);
  assert.equal(countMatches(afterSecond, /triager #1 /g), triager1First);
  assert.equal(countMatches(afterSecond, /fixer #1 /g), fixer1First);
  assert.equal(countMatches(afterSecond, /replayer #2 /g), 1);
  assert.equal(countMatches(afterSecond, /triager #2 /g), 1);
  assert.ok(countMatches(afterSecond, /fixer #2 /g) >= 1);

  const ledger = Ledger.load(ctx.config.stateDir);
  assert.equal(ledger.get(1).final, true);
  assert.equal(ledger.get(2).final, true);
  assert.notEqual(ledger.get(3).final, true);
});

test('heartbeat logs still working lines during a long Tirion attempt', async (t) => {
  const ctx = await setup(t, {
    issues: 1,
    envExtra: {
      REPLAY_HEARTBEAT_SEC: '1',
      FAKE_TIRION_SLEEP_MS_FIRST: '2500',
    },
  });
  const result = await runNight({
    config: ctx.config,
    env: ctx.env,
    hours: 1,
    maxIssues: 1,
    cooldownSec: 0,
  });
  assert.equal(result.exitCode, 0);
  const logText = fs.readFileSync(path.join(ctx.runsDir, result.night, 'shift.log'), 'utf8');
  assert.match(logText, /still working: issue #1/);
});

test('CLI: status without state, start/status/report in the fake world, and unknown flags exit 2', async (t) => {
  const emptyDir = makeTmp(t);
  const emptyEnv = {
    ...process.env,
    REPLAY_STATE_DIR: path.join(emptyDir, 'state'),
    REPLAY_RUNS_DIR: path.join(emptyDir, 'runs'),
    REPLAY_NO_DOTENV: '1',
    REPLAY_NO_LLM: '1',
  };
  const emptyStatus = spawnSync(process.execPath, [BIN, 'status'], {
    cwd: emptyDir,
    env: emptyEnv,
    encoding: 'utf8',
  });
  assert.equal(emptyStatus.status, 0, emptyStatus.stderr);
  assert.match(emptyStatus.stdout, /no night yet/);

  const ctx = await setup(t, { issues: 1 });
  const childEnv = {
    ...process.env,
    ...ctx.env,
    REPLAY_COOLDOWN_SEC: '0',
    REPLAY_MAX_WORKERS: '1',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
  };
  const start = spawnSync(process.execPath, [BIN, 'start', '--max-issues', '1', '--hours', '1'], {
    cwd: ctx.dir,
    env: childEnv,
    encoding: 'utf8',
  });
  assert.equal(start.status, 0, `start failed\nstdout:\n${start.stdout}\nstderr:\n${start.stderr}`);
  assert.match(start.stdout, /morning-report\.md/);

  const status = spawnSync(process.execPath, [BIN, 'status'], {
    cwd: ctx.dir,
    env: childEnv,
    encoding: 'utf8',
  });
  assert.equal(status.status, 0, status.stderr);
  // The CLI runs on the real clock, so ask the state which night it started.
  const { night } = readJson(path.join(ctx.config.stateDir, 'night.json'));
  assert.match(night, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(status.stdout, new RegExp(`night: ${night}`));
  assert.match(status.stdout, /queue: \d+/);
  assert.match(status.stdout, /running: (yes|no)/);
  assert.match(status.stdout, /report: .*morning-report\.md/);

  const report = spawnSync(process.execPath, [BIN, 'report'], {
    cwd: ctx.dir,
    env: childEnv,
    encoding: 'utf8',
  });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /morning-report\.md/);
  assert.match(report.stdout, /morning-report\.html/);
  assert.match(report.stdout, /morning-report-full\.md/);
  const reportMd = fs.readFileSync(path.join(ctx.runsDir, night, 'morning-report.md'), 'utf8');
  assert.match(reportMd, /Omega tool journal status: file \(state\/tool-journal\)\./);

  const bad = spawnSync(process.execPath, [BIN, 'start', '--bogus-flag'], {
    cwd: ctx.dir,
    env: childEnv,
    encoding: 'utf8',
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument: --bogus-flag/);
  assert.match(bad.stdout, /Usage: replay/);
});
