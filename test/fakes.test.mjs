import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { ensureWorktree, removeWorktree, worktreePath } from '../src/gitops.mjs';
import { parseIssue } from '../src/playground.mjs';
import { replay, replayIssue } from '../src/replayer.mjs';
import { normalize } from '../src/verdict.mjs';
import { loadPrettierVersion } from '../src/versions.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { startFakeSonar } from '../src/fakes/sonar-server.mjs';

const FAKE_TIRION = fileURLToPath(new URL('../src/fakes/tirion.mjs', import.meta.url));
const FAKE_JEST = fileURLToPath(new URL('../src/fakes/jest.mjs', import.meta.url));
const FAKE_GH = fileURLToPath(new URL('../src/fakes/gh.mjs', import.meta.url));
const FAKE_NPM = fileURLToPath(new URL('../src/fakes/npm.mjs', import.meta.url));

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-fakes-'));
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

function runNode(script, args, options = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
}

test('loadConfig exposes ghCmd, tirionCmd and npmCmd with JS entry point wrapping', () => {
  const defaults = loadConfig({});
  assert.deepEqual(defaults.ghCmd, { cmd: 'gh', prefixArgs: [] });
  assert.deepEqual(defaults.tirionCmd, { cmd: 'tirion', prefixArgs: [] });
  assert.deepEqual(defaults.npmCmd, { cmd: 'npm', prefixArgs: [] });

  const custom = loadConfig({
    REPLAY_GH_BIN: '/tools/gh.mjs',
    REPLAY_TIRION_BIN: '/tools/tirion',
    REPLAY_NPM_BIN: '/tools/npm.js',
  });
  assert.deepEqual(custom.ghCmd, { cmd: process.execPath, prefixArgs: ['/tools/gh.mjs'] });
  assert.deepEqual(custom.tirionCmd, { cmd: '/tools/tirion', prefixArgs: [] });
  assert.deepEqual(custom.npmCmd, { cmd: process.execPath, prefixArgs: ['/tools/npm.js'] });
});

test('buildFakeWorld produces a still-broken issue and a fork bin that prints Expected after .fixed', async (t) => {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues: 2 });
  assert.ok(fs.existsSync(world.forkDir));
  assert.ok(fs.existsSync(world.remoteDir));
  assert.ok(fs.existsSync(world.worktreesDir));
  assert.ok(fs.existsSync(world.issuesFile));
  assert.ok(fs.existsSync(world.env.REPLAY_GH_BIN));
  assert.ok(fs.existsSync(world.env.REPLAY_TIRION_BIN));
  assert.ok(fs.existsSync(world.env.REPLAY_JEST_BIN));
  assert.ok(fs.existsSync(world.env.REPLAY_NPM_BIN));
  assert.equal(world.env.REPLAY_BASE_REF, 'main');
  assert.equal(world.env.REPLAY_FORK, 'Techkeyy/prettier');
  assert.equal(world.env.REPLAY_COOLDOWN_SEC, '0');
  assert.equal(world.env.REPLAY_STATE_DIR, path.join(world.dir, 'state'));
  assert.equal(Object.keys(world.env).some((key) => key.startsWith('SONAR_')), false);

  const issues = JSON.parse(fs.readFileSync(world.issuesFile, 'utf8'));
  assert.equal(issues.length, 2);
  assert.equal(issues[0].number, 1);
  assert.ok(issues[0].body.includes('**Prettier 3.10.3**'));
  const parsed = parseIssue(issues[0]);
  assert.ok(parsed.link);
  assert.ok(parsed.state);
  assert.equal(parsed.output, 'const v1 = { b: 1 };');
  assert.equal(parsed.expected, 'const v1 = {b:1};');

  setEnv(t, {
    REPLAY_STATE_DIR: world.env.REPLAY_STATE_DIR,
    REPLAY_NPM_BIN: world.env.REPLAY_NPM_BIN,
  });
  const outcome = await replayIssue(issues[0], { latest: {} });
  assert.equal(outcome.record.verdict, 'still-broken');
  assert.equal(normalize(outcome.record.replayOutput), normalize(outcome.record.output));
  assert.equal(normalize(outcome.record.expected), 'const v1 = {b:1};');
  assert.equal(outcome.record.reporterVersion, '3.10.3');

  const config = loadConfig(world.env);
  const ensured = await ensureWorktree(config, 1);
  assert.equal(ensured.ok, true);
  const wt = worktreePath(config, 1);
  const binPath = path.join(wt, 'bin', 'prettier.cjs');
  const before = await replay({ state: parsed.state, prettierPath: binPath });
  assert.equal(before.error, null);
  assert.equal(normalize(before.output), normalize(parsed.output));
  fs.writeFileSync(path.join(wt, '.fixed'), 'fixed\n');
  const after = await replay({ state: parsed.state, prettierPath: binPath });
  assert.equal(after.error, null);
  assert.equal(normalize(after.output), normalize(parsed.expected));
  await removeWorktree(config, 1);
});

test('fake npm installs a prettier shim usable through loadPrettierVersion', async (t) => {
  const dir = makeTmp(t);
  setEnv(t, { REPLAY_NPM_BIN: FAKE_NPM });
  const cacheDir = path.join(dir, 'cache');
  const version = '9.9.77';
  const mod = await loadPrettierVersion(version, { cacheDir });
  assert.equal(mod.version, version);
  const formatted = await mod.format('const  x=1', { parser: 'babel' });
  assert.equal(formatted, 'const x = 1;\n');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(cacheDir, version, 'node_modules', 'prettier', 'package.json'), 'utf8'),
  );
  assert.equal(pkg.version, version);
  assert.ok(
    fs.existsSync(path.join(cacheDir, version, 'node_modules', 'prettier', 'index.mjs')),
  );
});

test('fake gh handles pr create (counter), pr list, issue list and refuses other repos', (t) => {
  const dir = makeTmp(t);
  const ghDir = path.join(dir, 'gh-state');
  const issuesFile = path.join(dir, 'issues.json');
  fs.writeFileSync(issuesFile, '[{"number":1,"title":"x"}]\n');
  const env = { ...process.env, FAKE_GH_DIR: ghDir, REPLAY_ISSUES_FILE: issuesFile };
  const prArgs = ['pr', 'create', '-R', 'Techkeyy/prettier', '--base', 'main', '--head', 'replay/1', '--title', 'T', '--body', 'B'];

  const first = runNode(FAKE_GH, prArgs, { cwd: dir, env });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'https://github.com/Techkeyy/prettier/pull/1');
  const second = runNode(FAKE_GH, prArgs, { cwd: dir, env });
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), 'https://github.com/Techkeyy/prettier/pull/2');

  const lines = fs
    .readFileSync(path.join(ghDir, 'gh.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].head, 'replay/1');
  assert.equal(lines[0].title, 'T');
  assert.equal(lines[1].number, 2);

  const list = runNode(FAKE_GH, ['pr', 'list', '-R', 'Techkeyy/prettier'], { cwd: dir, env });
  assert.equal(list.status, 0);
  assert.equal(list.stdout.trim(), '[]');

  const issues = runNode(FAKE_GH, ['issue', 'list', '--repo', 'prettier/prettier', '--json', 'number'], {
    cwd: dir,
    env,
  });
  assert.equal(issues.status, 0, issues.stderr);
  assert.deepEqual(JSON.parse(issues.stdout), [{ number: 1, title: 'x' }]);

  const refused = runNode(FAKE_GH, ['pr', 'create', '-R', 'prettier/prettier'], { cwd: dir, env });
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /refusing to touch prettier\/prettier/);
});

test('fake jest scaffolds snapshots and checks replay-/.fixed and family modes', (t) => {
  const dir = makeTmp(t);
  const replayDir = path.join(dir, 'tests', 'format', 'js', 'replay-1');
  fs.mkdirSync(replayDir, { recursive: true });
  fs.writeFileSync(path.join(replayDir, 'input.js'), 'const x=1');
  const env = { ...process.env };
  delete env.FAKE_JEST_FAMILY;
  env.FAKE_JEST_DIR = path.join(dir, 'jest-state');

  const scaffold = runNode(FAKE_JEST, ['tests/format/js/replay-1', '--maxWorkers=1', '-u'], {
    cwd: dir,
    env,
  });
  assert.equal(scaffold.status, 0, scaffold.stderr);
  const snapshot = fs.readFileSync(
    path.join(replayDir, '__snapshots__', 'format.test.js.snap'),
    'utf8',
  );
  assert.ok(snapshot.startsWith('// Jest Snapshot v1'));
  assert.ok(snapshot.includes('=====================================output====================================='));
  assert.ok(snapshot.includes('CONST X=1'));

  const fail = runNode(FAKE_JEST, ['tests/format/js/replay-1', '--maxWorkers=1'], { cwd: dir, env });
  assert.equal(fail.status, 1);
  assert.ok(fail.stdout.includes('FAIL tests/format/js/replay-1/format.test.js'));
  assert.match(fail.stdout, /Tests:\s+1 failed, 0 passed, 1 total/);

  fs.writeFileSync(path.join(dir, '.fixed'), 'fixed\n');
  const pass = runNode(FAKE_JEST, ['tests/format/js/replay-1', '--maxWorkers=1'], { cwd: dir, env });
  assert.equal(pass.status, 0);
  assert.match(pass.stdout, /Tests:\s+1 passed, 1 total/);

  const familyFail = runNode(FAKE_JEST, ['tests/format/typescript', '--maxWorkers=1'], {
    cwd: dir,
    env: { ...env, FAKE_JEST_FAMILY: 'fail' },
  });
  assert.equal(familyFail.status, 1);
  assert.ok(familyFail.stdout.includes('FAIL tests/format/typescript/non-null/format.test.js'));

  const firstFamily = runNode(FAKE_JEST, ['tests/format/typescript', '--maxWorkers=1'], {
    cwd: dir,
    env: { ...env, FAKE_JEST_FAMILY: 'fail-once' },
  });
  assert.equal(firstFamily.status, 1);
  const secondFamily = runNode(FAKE_JEST, ['tests/format/typescript', '--maxWorkers=1'], {
    cwd: dir,
    env: { ...env, FAKE_JEST_FAMILY: 'fail-once' },
  });
  assert.equal(secondFamily.status, 0);
  assert.match(secondFamily.stdout, /Tests:\s+1 passed, 1 total/);
});

test('fake tirion respects fix-at, wip, mode and resume echo', (t) => {
  const dir = makeTmp(t);
  const work = path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });
  const env = {
    ...process.env,
    FAKE_TIRION_DIR: path.join(dir, 'tirion-state'),
    FAKE_TIRION_MODE: 'fix',
    FAKE_TIRION_FIX_AT: '2',
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
  };
  const first = runNode(FAKE_TIRION, ['--prompt', 'p', '--mode', 'build', '--format', 'result-json', '--timeout', '5'], {
    cwd: work,
    env,
  });
  assert.equal(first.status, 0, first.stderr);
  const json1 = JSON.parse(first.stdout);
  assert.equal(json1.schema_version, 1);
  assert.equal(json1.session_id, 'sess_fake_1');
  assert.equal(json1.exit_classification, 'success');
  assert.equal(json1.usage.turn.estimated_usd_micros, 1000);
  assert.ok(fs.existsSync(path.join(work, 'src', 'fake-wip.txt')));
  assert.equal(fs.existsSync(path.join(work, '.fixed')), false);

  const second = runNode(
    FAKE_TIRION,
    ['--prompt', 'p', '--mode', 'build', '--format', 'result-json', '--timeout', '5', '--resume', 'sess_keep'],
    { cwd: work, env },
  );
  assert.equal(second.status, 0, second.stderr);
  const json2 = JSON.parse(second.stdout);
  assert.equal(json2.session_id, 'sess_keep');
  assert.ok(fs.existsSync(path.join(work, 'src', 'fake-fix.txt')));
  assert.ok(fs.existsSync(path.join(work, '.fixed')));

  const fail = runNode(FAKE_TIRION, ['--prompt', 'p'], {
    cwd: work,
    env: { ...env, FAKE_TIRION_MODE: 'fail' },
  });
  assert.equal(fail.status, 1);
  assert.equal(JSON.parse(fail.stdout).exit_classification, 'error');
});

test('fake sonar requires auth, scripts branch statuses, repeats the last and 404s unknown branches', async (t) => {
  const server = await startFakeSonar({
    branches: { 'replay/1': ['ERROR', 'OK'] },
    issues: [{ rule: 'S1', severity: 'MAJOR', message: 'm', component: 'src/a.js', line: 1 }],
  });
  t.after(() => server.close());
  const gateUrl = `${server.url}/api/qualitygates/project_status?projectKey=Techkeyy_prettier&branch=replay%2F1`;

  const unauth = await fetch(gateUrl);
  assert.equal(unauth.status, 401);

  const basic = Buffer.from('token:').toString('base64');
  const first = await fetch(gateUrl, { headers: { Authorization: `Basic ${basic}` } });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).projectStatus.status, 'ERROR');

  const second = await fetch(gateUrl, { headers: { Authorization: 'Bearer tok' } });
  assert.equal((await second.json()).projectStatus.status, 'OK');
  const third = await fetch(gateUrl, { headers: { Authorization: 'Bearer tok' } });
  assert.equal((await third.json()).projectStatus.status, 'OK');

  const missing = await fetch(
    `${server.url}/api/qualitygates/project_status?projectKey=Techkeyy_prettier&branch=replay%2F99`,
    { headers: { Authorization: 'Bearer tok' } },
  );
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).errors[0].msg, 'Component not found');

  const issuesRes = await fetch(`${server.url}/api/issues/search?projectKey=Techkeyy_prettier`);
  assert.equal(issuesRes.status, 200);
  assert.equal((await issuesRes.json()).issues[0].rule, 'S1');

  assert.ok(server.calls.length >= 6);
  assert.ok(server.calls.every((call) => typeof call.pathname === 'string'));
});
