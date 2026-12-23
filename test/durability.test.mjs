import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { startFakeSonar } from '../src/fakes/sonar-server.mjs';
import { Ledger } from '../src/ledger.mjs';
import { createLogger } from '../src/log.mjs';
import { createCrew } from '../src/night.mjs';
import { killTree } from '../src/proc.mjs';

const NIGHT = '2026-12-22';
const CHILD = fileURLToPath(new URL('./helpers/crew-child.mjs', import.meta.url));

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-durability-'));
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

async function setupWorld(t) {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues: 2 });
  const sonar = await startFakeSonar({
    pullRequests: { '1': ['OK'], '2': ['OK'] },
    ghDir: world.env.FAKE_GH_DIR,
    remoteDir: world.remoteDir,
  });
  t.after(() => sonar.close());
  const env = {
    ...world.env,
    SONAR_HOST_URL: sonar.url,
    SONAR_TOKEN: 'test-token',
    SONAR_FORK_PROJECT: 'Techkeyy_prettier',
    REPLAY_SONAR_POLL: '1',
    REPLAY_SONAR_TIMEOUT: '5',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
  };
  setEnv(t, env);
  const config = loadConfig(env);
  const runsDir = path.join(world.dir, 'runs');
  const log = createLogger({ dir: runsDir, night: NIGHT, quiet: true });
  const issues = JSON.parse(fs.readFileSync(world.issuesFile, 'utf8'));
  return { dir, world, sonar, env, config, runsDir, log, issues };
}

function childEnv(ctx, extra = {}) {
  return {
    ...process.env,
    ...ctx.env,
    REPLAY_TEST_RUNS_DIR: ctx.runsDir,
    REPLAY_TEST_NIGHT: NIGHT,
    REPLAY_TEST_ISSUE: '1',
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
    ...extra,
  };
}

function spawnChild(ctx, extraEnv = {}) {
  const child = spawn(process.execPath, [CHILD], {
    cwd: ctx.dir,
    env: childEnv(ctx, extraEnv),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, exited, getStdout: () => stdout, getStderr: () => stderr };
}

function makeCrew(ctx) {
  const ledger = Ledger.load(ctx.config.stateDir);
  const crew = createCrew({
    config: ctx.config,
    ledger,
    log: ctx.log,
    env: ctx.env,
    ghIssues: ctx.issues,
    latestPrettier: {},
    night: NIGHT,
    runsDir: ctx.runsDir,
  });
  return { ledger, crew };
}

async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${label}`);
}

test('crash at fixer resumes from the checkpoint without redoing replayer/triager, opens the PR once, and skips finished issues', async (t) => {
  const ctx = await setupWorld(t);
  const child = spawnChild(ctx, { REPLAY_TEST_CRASH_AT: 'fixer' });
  const exit = await child.exited;
  assert.notEqual(exit.code, 0, `child should have been killed: ${exit.stderr}`);

  const checkpointPath = path.join(ctx.config.stateDir, 'checkpoints', '1.json');
  assert.ok(fs.existsSync(checkpointPath));
  const saved = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
  assert.deepEqual(saved.checkpoint.nextNodeIds, ['fixer']);

  const before = Ledger.load(ctx.config.stateDir);
  assert.equal(before.stageDone(1, 'replayer'), true);
  assert.equal(before.stageDone(1, 'triager'), true);
  assert.equal(before.stageDone(1, 'fixer'), false);

  const { ledger, crew } = makeCrew(ctx);
  const result = await crew.processIssue(ctx.issues[0]);
  assert.equal(result.skipped, undefined);
  assert.equal(result.outcome, 'pr-opened');

  const logText = fs.readFileSync(ctx.log.path, 'utf8');
  assert.equal(countMatches(logText, /replayer #1 /g), 1);
  assert.equal(countMatches(logText, /triager #1 /g), 1);
  assert.match(logText, /fixer #1 attempt 1 done/);
  assert.match(logText, /gatekeeper #1 PASS/);

  const prs = readPrs(ctx.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].head, 'replay/1');

  const record = ledger.get(1);
  assert.equal(record.final, true);
  assert.equal(record.outcome, 'pr-opened');
  for (const stage of ['replayer', 'triager', 'fixer', 'gatekeeper']) {
    assert.equal(record.stages[stage].status, 'done');
  }

  // A finished issue is skipped by processIssue without running any role.
  const fixedLog = fs.readFileSync(ctx.log.path, 'utf8');
  const second = await crew.processIssue(ctx.issues[0]);
  assert.deepEqual(second.skipped, true);
  const logAfter = fs.readFileSync(ctx.log.path, 'utf8');
  assert.ok(logAfter.includes('#1 skipped (already final)'));
  assert.equal(countMatches(logAfter, /replayer #1 /g), countMatches(fixedLog, /replayer #1 /g));
  assert.equal(countMatches(logAfter, /triager #1 /g), countMatches(fixedLog, /triager #1 /g));
  assert.equal(countMatches(logAfter, /fixer #1 /g), countMatches(fixedLog, /fixer #1 /g));
  assert.equal(countMatches(logAfter, /gatekeeper #1 /g), countMatches(fixedLog, /gatekeeper #1 /g));
  assert.equal(readPrs(ctx.world).length, 1);
});

test('crash at an in-flight Tirion attempt re-runs attempt 1 once on resume and lands the fix', async (t) => {
  const ctx = await setupWorld(t);
  const child = spawnChild(ctx, { FAKE_TIRION_SLEEP_MS_FIRST: '60000' });

  const ledgerPath = path.join(ctx.config.stateDir, 'ledger.json');
  try {
    await waitFor(
      () => {
        try {
          const raw = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
          const attempts = raw.issues && raw.issues['1'] && raw.issues['1'].fixer
            ? raw.issues['1'].fixer.attempts || []
            : [];
          return attempts.some((attempt) => attempt && attempt.status === 'in-flight');
        } catch {
          return false;
        }
      },
      180_000,
      'in-flight attempt 1 in the ledger',
    );
  } catch (err) {
    // Never leave the child running: its open pipes would keep the test process alive.
    killTree(child.child.pid);
    await child.exited;
    throw err;
  }

  killTree(child.child.pid);
  const exit = await child.exited;
  assert.ok(exit.code !== 0 || exit.signal, 'child should have been killed while Tirion was in flight');

  setEnv(t, { FAKE_TIRION_SLEEP_MS_FIRST: '0' });
  const { ledger, crew } = makeCrew(ctx);
  const result = await crew.processIssue(ctx.issues[0]);
  assert.equal(result.outcome, 'pr-opened');

  const logText = fs.readFileSync(ctx.log.path, 'utf8');
  assert.equal(countMatches(logText, /re-running attempt 1 \(was in flight at crash\)/g), 1);
  assert.match(logText, /resuming #1 from checkpoint \(next: fixer\)/);

  const record = ledger.get(1);
  assert.equal(record.final, true);
  assert.equal(record.outcome, 'pr-opened');
  const attempts = record.fixer.attempts;
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].status, 'done');
  assert.equal(attempts[0].reruns, 1);
  assert.equal(readPrs(ctx.world).length, 1);
});
