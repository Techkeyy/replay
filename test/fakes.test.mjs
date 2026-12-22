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

test('buildFakeWorld produces a still-broken issue and a fork bin that prints Expected after src/.fixed', async (t) => {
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
  assert.ok(fs.existsSync(path.join(world.forkDir, 'tests', 'format', 'misc')));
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
  fs.mkdirSync(path.join(wt, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'src', '.fixed'), 'fixed\n');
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

test('fake gh handles draft PRs, list state, edit, ready, close, numbers and refuses other repos', (t) => {
  const dir = makeTmp(t);
  const ghDir = path.join(dir, 'gh-state');
  const issuesFile = path.join(dir, 'issues.json');
  fs.writeFileSync(issuesFile, '[{"number":1,"title":"x"}]\n');
  const env = { ...process.env, FAKE_GH_DIR: ghDir, REPLAY_ISSUES_FILE: issuesFile };
  const readRecords = () =>
    fs
      .readFileSync(path.join(ghDir, 'gh.jsonl'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));

  const first = runNode(
    FAKE_GH,
    ['pr', 'create', '--repo', 'Techkeyy/prettier', '--base', 'main', '--head', 'replay/1', '--title', 'T', '--body', 'B', '--draft'],
    { cwd: dir, env },
  );
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'https://github.com/Techkeyy/prettier/pull/1');
  const second = runNode(
    FAKE_GH,
    ['pr', 'create', '-R', 'Techkeyy/prettier', '--base', 'main', '--head', 'replay/1', '--title', 'T2', '--body', 'B2'],
    { cwd: dir, env },
  );
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), 'https://github.com/Techkeyy/prettier/pull/2');

  let lines = readRecords();
  assert.equal(lines.length, 2);
  assert.equal(lines[0].head, 'replay/1');
  assert.equal(lines[0].title, 'T');
  assert.equal(lines[0].number, 1);
  assert.equal(lines[0].state, 'open');
  assert.equal(lines[0].draft, true);
  assert.equal(lines[0].isDraft, true);
  assert.equal(lines[0].createdDraft, true);
  assert.equal(lines[0].ready, false);
  assert.equal(lines[1].number, 2);
  assert.equal(lines[1].draft, false);
  assert.equal(lines[1].ready, true);

  const listOpen = runNode(
    FAKE_GH,
    ['pr', 'list', '--repo', 'Techkeyy/prettier', '--head', 'replay/1', '--state', 'open', '--json', 'url,number'],
    { cwd: dir, env },
  );
  assert.equal(listOpen.status, 0, listOpen.stderr);
  assert.deepEqual(JSON.parse(listOpen.stdout), [
    { url: 'https://github.com/Techkeyy/prettier/pull/1', number: 1 },
    { url: 'https://github.com/Techkeyy/prettier/pull/2', number: 2 },
  ]);

  const edit = runNode(FAKE_GH, ['pr', 'edit', '1', '--repo', 'Techkeyy/prettier', '--body', 'B3'], {
    cwd: dir,
    env,
  });
  assert.equal(edit.status, 0, edit.stderr);
  const ready = runNode(FAKE_GH, ['pr', 'ready', '1', '--repo', 'Techkeyy/prettier'], {
    cwd: dir,
    env,
  });
  assert.equal(ready.status, 0, ready.stderr);
  const close = runNode(
    FAKE_GH,
    ['pr', 'close', '2', '--repo', 'Techkeyy/prettier', '--comment', 'closed for test'],
    { cwd: dir, env },
  );
  assert.equal(close.status, 0, close.stderr);

  lines = readRecords();
  assert.equal(lines[0].body, 'B3');
  assert.equal(lines[0].draft, false);
  assert.equal(lines[0].isDraft, false);
  assert.equal(lines[0].ready, true);
  assert.equal(lines[0].state, 'open');
  assert.equal(lines[1].state, 'closed');
  assert.equal(lines[1].closeComment, 'closed for test');

  const listOpenAfter = runNode(
    FAKE_GH,
    ['pr', 'list', '--repo', 'Techkeyy/prettier', '--state', 'open', '--json', 'number,state'],
    { cwd: dir, env },
  );
  assert.equal(listOpenAfter.status, 0);
  assert.deepEqual(JSON.parse(listOpenAfter.stdout), [{ number: 1, state: 'open' }]);
  const listClosedAfter = runNode(
    FAKE_GH,
    ['pr', 'list', '-R', 'Techkeyy/prettier', '--state', 'closed', '--json', 'number,state'],
    { cwd: dir, env },
  );
  assert.equal(listClosedAfter.status, 0);
  assert.deepEqual(JSON.parse(listClosedAfter.stdout), [{ number: 2, state: 'closed' }]);
  const listAllAfter = runNode(
    FAKE_GH,
    ['pr', 'list', '--repo', 'Techkeyy/prettier', '--state', 'all', '--json', 'number'],
    { cwd: dir, env },
  );
  assert.equal(listAllAfter.status, 0);
  assert.deepEqual(JSON.parse(listAllAfter.stdout), [{ number: 1 }, { number: 2 }]);

  const issues = runNode(FAKE_GH, ['issue', 'list', '--repo', 'prettier/prettier', '--json', 'number'], {
    cwd: dir,
    env,
  });
  assert.equal(issues.status, 0, issues.stderr);
  assert.deepEqual(JSON.parse(issues.stdout), [{ number: 1, title: 'x' }]);

  for (const flag of ['-R', '--repo']) {
    const refused = runNode(FAKE_GH, ['pr', 'create', flag, 'prettier/prettier'], { cwd: dir, env });
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /refusing to touch prettier\/prettier/);
  }
});

test('fake jest scaffolds snapshots and checks replay- and src/.fixed in family modes', (t) => {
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

  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', '.fixed'), 'fixed\n');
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
  assert.equal(fs.existsSync(path.join(work, 'src', '.fixed')), false);

  const second = runNode(
    FAKE_TIRION,
    ['--prompt', 'p', '--mode', 'build', '--format', 'result-json', '--timeout', '5', '--resume', 'sess_keep'],
    { cwd: work, env },
  );
  assert.equal(second.status, 0, second.stderr);
  const json2 = JSON.parse(second.stdout);
  assert.equal(json2.session_id, 'sess_keep');
  assert.ok(fs.existsSync(path.join(work, 'src', 'fake-fix.txt')));
  assert.ok(fs.existsSync(path.join(work, 'src', '.fixed')));

  const fail = runNode(FAKE_TIRION, ['--prompt', 'p'], {
    cwd: work,
    env: { ...env, FAKE_TIRION_MODE: 'fail' },
  });
  assert.equal(fail.status, 1);
  assert.equal(JSON.parse(fail.stdout).exit_classification, 'error');
});

test('fake sonar serves pull request analysis, pullRequest statuses and issues', async (t) => {
  const server = await startFakeSonar({
    pullRequests: { '1': { shas: ['sha1'], statuses: ['ERROR', 'OK'] } },
    issues: [{ rule: 'S1', severity: 'MAJOR', message: 'm', component: 'src/a.js', line: 1 }],
  });
  t.after(() => server.close());
  const auth = { Authorization: 'Bearer tok' };
  const listUrl = `${server.url}/api/project_pull_requests/list?project=Techkeyy_prettier`;
  const gateUrl = `${server.url}/api/qualitygates/project_status?projectKey=Techkeyy_prettier&pullRequest=1`;

  const unauthList = await fetch(listUrl);
  assert.equal(unauthList.status, 401);
  const listRes = await fetch(listUrl, { headers: auth });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.pullRequests.length, 1);
  assert.equal(listBody.pullRequests[0].key, '1');
  assert.equal(listBody.pullRequests[0].commit.sha, 'sha1');
  assert.equal(listBody.pullRequests[0].status.qualityGateStatus, 'ERROR');

  const unauth = await fetch(gateUrl);
  assert.equal(unauth.status, 401);
  const basic = Buffer.from('token:').toString('base64');
  const first = await fetch(gateUrl, { headers: { Authorization: `Basic ${basic}` } });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).projectStatus.status, 'ERROR');
  const second = await fetch(gateUrl, { headers: auth });
  assert.equal((await second.json()).projectStatus.status, 'OK');
  const third = await fetch(gateUrl, { headers: auth });
  assert.equal((await third.json()).projectStatus.status, 'OK');

  const missing = await fetch(
    `${server.url}/api/qualitygates/project_status?projectKey=Techkeyy_prettier&pullRequest=99`,
    { headers: auth },
  );
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).errors[0].msg, 'Component not found');

  const issuesRes = await fetch(
    `${server.url}/api/issues/search?componentKeys=Techkeyy_prettier&pullRequest=1&resolved=false&ps=50`,
    { headers: auth },
  );
  assert.equal(issuesRes.status, 200);
  assert.equal((await issuesRes.json()).issues[0].rule, 'S1');
  assert.ok(
    server.calls.some(
      (call) =>
        call.pathname === '/api/issues/search' && call.query.pullRequest === '1',
    ),
  );
  assert.ok(
    server.calls.some(
      (call) =>
        call.pathname === '/api/project_pull_requests/list' &&
        call.query.project === 'Techkeyy_prettier',
    ),
  );

  const scoped = await startFakeSonar({
    issuesByPr: {
      '1': [{ rule: 'javascript:S2187', severity: 'MAJOR', message: 'known', component: 'p:tests/format/js/a/format.test.js', line: 1 }],
      '2': [{ rule: 'S2', severity: 'MINOR', message: 'other', component: 'p:src/a.js', line: 2 }],
    },
  });
  t.after(() => scoped.close());
  const pr1Issues = await (
    await fetch(`${scoped.url}/api/issues/search?componentKeys=p&pullRequest=1&resolved=false&ps=50`, {
      headers: auth,
    })
  ).json();
  assert.equal(pr1Issues.issues[0].rule, 'javascript:S2187');
  const pr2Issues = await (
    await fetch(`${scoped.url}/api/issues/search?componentKeys=p&pullRequest=2&resolved=false&ps=50`, {
      headers: auth,
    })
  ).json();
  assert.equal(pr2Issues.issues[0].rule, 'S2');

  const scripted = await startFakeSonar({
    pullRequests: {
      '5': [
        { sha: 'old', status: 'ERROR' },
        { sha: 'new', status: 'OK' },
      ],
    },
  });
  t.after(() => scripted.close());
  const scriptedListUrl = `${scripted.url}/api/project_pull_requests/list?project=Techkeyy_prettier`;
  const firstList = await (await fetch(scriptedListUrl, { headers: auth })).json();
  assert.equal(firstList.pullRequests[0].commit.sha, 'old');
  assert.equal(firstList.pullRequests[0].status.qualityGateStatus, 'ERROR');
  const secondList = await (await fetch(scriptedListUrl, { headers: auth })).json();
  assert.equal(secondList.pullRequests[0].commit.sha, 'new');
  assert.equal(secondList.pullRequests[0].status.qualityGateStatus, 'OK');
  const scriptedGate = await fetch(
    `${scripted.url}/api/qualitygates/project_status?projectKey=Techkeyy_prettier&pullRequest=5`,
    { headers: auth },
  );
  assert.equal((await scriptedGate.json()).projectStatus.status, 'OK');
});
