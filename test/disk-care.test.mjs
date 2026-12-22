import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { ensureWorktree, worktreePath } from '../src/gitops.mjs';
import { Ledger } from '../src/ledger.mjs';
import { runNight } from '../src/night.mjs';
import { cleanFinishedIssue, ensureDiskSpace, freeDiskMb } from '../src/disk-care.mjs';

const MIB = 1024 * 1024;

function makeTmp(t, prefix = 'replay-disk-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeHome(t, root) {
  const home = path.join(root, 'home');
  const workspaces = path.join(home, '.tirion', 'workspaces');
  fs.mkdirSync(workspaces, { recursive: true });
  return { home, workspaces };
}

function makeWorkspaceCache(workspaces, folder, content = 'cached') {
  const workspace = path.join(workspaces, folder);
  const cache = path.join(workspace, 'cache');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'blob.bin'), content);
  fs.writeFileSync(path.join(workspace, 'keep.txt'), 'keep');
  return { workspace, cache };
}

function makeConfig(root, extraEnv = {}) {
  const forkDir = path.join(root, 'fork');
  const worktreesDir = path.join(root, 'worktrees');
  const stateDir = path.join(root, 'state');
  const runsDir = path.join(root, 'runs');
  fs.mkdirSync(forkDir, { recursive: true });
  fs.mkdirSync(worktreesDir, { recursive: true });
  return loadConfig({
    REPLAY_FORK_DIR: forkDir,
    REPLAY_WORKTREES_DIR: worktreesDir,
    REPLAY_STATE_DIR: stateDir,
    REPLAY_RUNS_DIR: runsDir,
    ...extraEnv,
  });
}

function captureLog() {
  const infos = [];
  const warns = [];
  return {
    infos,
    warns,
    info(msg) {
      infos.push(msg);
    },
    warn(msg) {
      warns.push(msg);
    },
  };
}

function statfsOf(mb) {
  return async () => ({ bsize: MIB, bavail: mb });
}

function setFinal(config, n, patch = {}) {
  Ledger.load(config.stateDir).upsert(n, { number: n, final: true, ...patch });
}

test('freeDiskMb reports statfs free space and returns null when unavailable', async (t) => {
  const dir = makeTmp(t);
  assert.equal(await freeDiskMb(dir, statfsOf(1234)), 1234);
  assert.equal(
    await freeDiskMb(dir, async () => {
      throw new Error('statfs unavailable');
    }),
    null,
  );
  assert.equal(await freeDiskMb(dir, async () => null), null);
});

test('cleanFinishedIssue cleans only matching workspace folders and logs freed space', async (t) => {
  const root = makeTmp(t);
  const { home, workspaces } = makeHome(t, root);
  const config = makeConfig(root);
  const caches = {
    exact: makeWorkspaceCache(workspaces, 'replay-12'),
    dashed: makeWorkspaceCache(workspaces, 'replay-12-deadbeef'),
    otherNumber: makeWorkspaceCache(workspaces, 'replay-123'),
    otherSuffix: makeWorkspaceCache(workspaces, 'replay-12x'),
  };
  setFinal(config, 12);
  const log = captureLog();

  const processed = await cleanFinishedIssue({
    config,
    n: 12,
    log,
    home,
    statfs: statfsOf(1240),
  });

  assert.equal(processed, true);
  assert.equal(fs.existsSync(caches.exact.cache), false);
  assert.equal(fs.existsSync(caches.dashed.cache), false);
  assert.equal(fs.existsSync(path.join(caches.exact.workspace, 'keep.txt')), true);
  assert.equal(fs.existsSync(caches.otherNumber.cache), true);
  assert.equal(fs.existsSync(caches.otherSuffix.cache), true);
  assert.deepEqual(log.infos, ['disk: cleaned #12, 1240 MB free']);
  assert.equal(log.warns.length, 0);
});

test('cleanFinishedIssue never follows symlinks out of a workspace folder', async (t) => {
  const root = makeTmp(t);
  const { home, workspaces } = makeHome(t, root);
  const config = makeConfig(root);

  const outsideA = path.join(root, 'outside-a');
  const outsideB = path.join(root, 'outside-b');
  const outsideC = path.join(root, 'outside-c');
  fs.mkdirSync(outsideA, { recursive: true });
  fs.mkdirSync(path.join(outsideB, 'cache'), { recursive: true });
  fs.mkdirSync(path.join(outsideC, 'cache'), { recursive: true });
  fs.writeFileSync(path.join(outsideA, 'secret.txt'), 'keep');
  fs.writeFileSync(path.join(outsideB, 'secret.txt'), 'keep');
  fs.writeFileSync(path.join(outsideC, 'cache', 'secret.txt'), 'keep');

  const nested = path.join(workspaces, 'replay-12-a', 'cache');
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(nested, 'blob.bin'), 'cached');
  const cacheLink = path.join(workspaces, 'replay-12-b', 'cache');
  fs.mkdirSync(path.dirname(cacheLink), { recursive: true });
  const workspaceLink = path.join(workspaces, 'replay-12-c');
  const type = process.platform === 'win32' ? 'junction' : 'dir';

  try {
    fs.symlinkSync(outsideA, path.join(nested, 'escape'), type);
    fs.symlinkSync(outsideB, cacheLink, type);
    fs.symlinkSync(outsideC, workspaceLink, type);
  } catch {
    t.skip('symlinks are not permitted on this system');
    return;
  }

  setFinal(config, 12);
  const log = captureLog();
  await cleanFinishedIssue({ config, n: 12, log, home, statfs: statfsOf(800) });

  assert.equal(fs.existsSync(path.join(outsideA, 'secret.txt')), true);
  assert.equal(fs.existsSync(path.join(outsideB, 'secret.txt')), true);
  assert.equal(fs.existsSync(path.join(outsideC, 'cache', 'secret.txt')), true);
  assert.equal(fs.existsSync(nested), false);
  assert.equal(fs.existsSync(cacheLink), false);
  assert.equal(fs.existsSync(workspaceLink), true);
  assert.equal(log.warns.length, 0);
});

test('cleanFinishedIssue skips issues that are not final or have a pending checkpoint', async (t) => {
  const root = makeTmp(t);
  const { home, workspaces } = makeHome(t, root);
  const config = makeConfig(root);
  const pending = makeWorkspaceCache(workspaces, 'replay-12');
  const notFinal = makeWorkspaceCache(workspaces, 'replay-13');
  const completed = makeWorkspaceCache(workspaces, 'replay-14');

  setFinal(config, 12);
  Ledger.load(config.stateDir).upsert(13, { number: 13, final: false });
  setFinal(config, 14);
  const checkpointDir = path.join(config.stateDir, 'checkpoints');
  fs.mkdirSync(checkpointDir, { recursive: true });
  fs.writeFileSync(
    path.join(checkpointDir, '12.json'),
    JSON.stringify({ checkpoint: { phase: 'running', nextNodeIds: ['fixer'] } }),
  );
  fs.writeFileSync(path.join(checkpointDir, '14.json'), JSON.stringify({ completed: true }));

  const log = captureLog();
  assert.equal(
    await cleanFinishedIssue({ config, n: 12, log, home, statfs: statfsOf(900) }),
    false,
  );
  assert.equal(
    await cleanFinishedIssue({ config, n: 13, log, home, statfs: statfsOf(900) }),
    false,
  );
  assert.equal(fs.existsSync(pending.cache), true);
  assert.equal(fs.existsSync(notFinal.cache), true);

  assert.equal(
    await cleanFinishedIssue({ config, n: 14, log, home, statfs: statfsOf(900) }),
    true,
  );
  assert.equal(fs.existsSync(completed.cache), false);
});

test('cleanFinishedIssue removes the worktree and keeps the branch only when a PR is open', async (t) => {
  const root = makeTmp(t);
  const world = buildFakeWorld(root, { issues: 2 });
  const { home } = makeHome(t, root);
  const config = loadConfig({
    ...world.env,
    REPLAY_STATE_DIR: path.join(root, 'state'),
    REPLAY_RUNS_DIR: path.join(root, 'runs'),
  });
  await ensureWorktree(config, 1, { fetch: false });
  await ensureWorktree(config, 2, { fetch: false });
  const firstPath = worktreePath(config, 1);
  const secondPath = worktreePath(config, 2);
  assert.equal(fs.existsSync(firstPath), true);
  assert.equal(fs.existsSync(secondPath), true);

  setFinal(config, 1, {
    outcome: 'pr-opened',
    gatekeeper: { outcome: 'pr-opened', prUrl: 'https://github.com/Techkeyy/prettier/pull/1' },
  });
  setFinal(config, 2, { outcome: 'gave-up', gatekeeper: { outcome: 'gave-up', prUrl: null } });
  const log = captureLog();
  await cleanFinishedIssue({ config, n: 1, log, home, statfs: statfsOf(2000) });
  await cleanFinishedIssue({ config, n: 2, log, home, statfs: statfsOf(2000) });

  assert.equal(fs.existsSync(firstPath), false);
  assert.equal(fs.existsSync(secondPath), false);
  const branch1 = spawnSync('git', ['-C', config.forkDir, 'branch', '--list', 'replay/1'], {
    encoding: 'utf8',
  });
  const branch2 = spawnSync('git', ['-C', config.forkDir, 'branch', '--list', 'replay/2'], {
    encoding: 'utf8',
  });
  assert.match(branch1.stdout, /replay\/1/);
  assert.equal(branch2.stdout.trim(), '');
});

test('cleanFinishedIssue and ensureDiskSpace log warnings and never throw on errors', async (t) => {
  const root = makeTmp(t);
  const { home, workspaces } = makeHome(t, root);
  const config = makeConfig(root);
  makeWorkspaceCache(workspaces, 'replay-12');
  fs.mkdirSync(config.stateDir, { recursive: true });
  fs.writeFileSync(path.join(config.stateDir, 'ledger.json'), '{not valid json');

  const log = captureLog();
  const result = await cleanFinishedIssue({
    config,
    n: 12,
    log,
    home,
    statfs: statfsOf(100),
  });
  assert.equal(result, false);
  assert.ok(log.warns.length > 0);

  const low = await ensureDiskSpace({
    config: { ...config, minFreeMb: 500 },
    finishedIssues: [12],
    log,
    home,
    statfs: statfsOf(100),
  });
  assert.equal(low, false);
  assert.ok(log.warns.length > 0);
});

test('ensureDiskSpace cleans finished issues once and reports whether space is still low', async (t) => {
  const root = makeTmp(t);
  const { home, workspaces } = makeHome(t, root);
  const config = makeConfig(root, { REPLAY_MIN_FREE_MB: '500' });
  const first = makeWorkspaceCache(workspaces, 'replay-12');
  const second = makeWorkspaceCache(workspaces, 'replay-12-abc');
  setFinal(config, 12);

  const log = captureLog();
  let free = 100;
  const statfs = async () => ({ bsize: MIB, bavail: free });
  const cleaned = new Set();

  assert.equal(
    await ensureDiskSpace({
      config,
      finishedIssues: [12, 12],
      log,
      home,
      statfs,
      cleanedIssues: cleaned,
    }),
    false,
  );
  assert.equal(fs.existsSync(first.cache), false);
  assert.equal(fs.existsSync(second.cache), false);
  assert.equal(log.infos.length, 1);

  assert.equal(
    await ensureDiskSpace({
      config,
      finishedIssues: [12],
      log,
      home,
      statfs,
      cleanedIssues: cleaned,
    }),
    false,
  );
  assert.equal(log.infos.length, 1);

  free = 600;
  assert.equal(
    await ensureDiskSpace({ config, finishedIssues: [12], log, home, statfs }),
    true,
  );
});

test('low disk ends the night cleanly with reason "low disk" and a final report', async (t) => {
  const root = makeTmp(t);
  const config = makeConfig(root, { REPLAY_MIN_FREE_MB: '500' });
  const ledger = Ledger.load(config.stateDir);
  ledger.upsert(1, {
    number: 1,
    verdict: 'still-broken',
    expected: 'const x = 1;',
    labels: [],
    options: { parser: 'babel' },
    final: false,
    stages: { replayer: { status: 'done' } },
  });

  let processed = 0;
  const fixedNow = Date.parse('2026-12-22T02:00:00.000Z');
  const result = await runNight({
    config,
    env: { REPLAY_NO_LLM: '1' },
    hours: 1,
    cooldownSec: 0,
    now: () => fixedNow,
    fetchIssues: async () => [{ number: 1, title: 'one', body: '' }],
    deps: {
      statfs: statfsOf(1),
      createCrew: () => ({
        tools: [],
        ctx: {},
        notesSource: 'template',
        processIssue: async () => {
          processed += 1;
        },
      }),
    },
  });

  assert.equal(result.exitCode, 0);
  assert.equal(processed, 0);
  const logText = fs.readFileSync(
    path.join(config.runsDir, '2026-12-22', 'shift.log'),
    'utf8',
  );
  assert.match(logText, /night ended \(low disk\)/);
  assert.ok(
    fs.existsSync(path.join(config.runsDir, '2026-12-22', 'morning-report.md')),
    'final morning report should be written',
  );
});
