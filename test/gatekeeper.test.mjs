import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertForkRepo, loadConfig } from '../src/config.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { startFakeSonar } from '../src/fakes/sonar-server.mjs';
import { parseIssue } from '../src/playground.mjs';
import { triageIssue } from '../src/triager.mjs';
import { buildPrompt, runFixer } from '../src/fixer.mjs';
import { runGatekeeper } from '../src/gatekeeper.mjs';
import { familyPaths } from '../src/jest.mjs';
import { Ledger } from '../src/ledger.mjs';
import { changedPathsSinceBase, deleteRemoteBranch, pushBranch } from '../src/gitops.mjs';

const BIN = fileURLToPath(new URL('../bin/replay.mjs', import.meta.url));

const fakePrettier = {
  getSupportInfo: () => ({
    options: [
      { name: 'printWidth', default: 80 },
      { name: 'tabWidth', default: 2 },
      { name: 'semi', default: true },
      { name: 'singleQuote', default: false },
      { name: 'trailingComma', default: [{ value: 'all' }, { value: 'es5' }] },
      { name: 'parser', default: 'babel' },
      { name: 'filepath', default: undefined },
      { name: 'rangeStart', default: 0 },
      { name: 'rangeEnd', default: Infinity },
    ],
  }),
};

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-gatekeeper-'));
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

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return String(result.stdout || '');
}

function gitMaybe(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
}

function remoteHeads(remoteDir) {
  const out = git(remoteDir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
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

function gatekeeperLines(run) {
  return run.lines.filter((entry) => entry.name === 'gatekeeper').map((entry) => entry.message);
}

async function setupWorld(t, options = {}) {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues: 2 });
  if (typeof options.prepareFork === 'function') {
    await options.prepareFork(world);
  }
  let sonar = null;
  if (options.sonar !== false) {
    const sonarOptions = {
      pullRequests: options.sonarPullRequests || { '1': ['OK'] },
      issues: options.sonarIssues || [],
      ghDir: world.env.FAKE_GH_DIR,
      remoteDir: world.remoteDir,
    };
    if (options.sonarHeadShas) sonarOptions.headShas = options.sonarHeadShas;
    if (options.sonarDefaultStatus !== undefined) {
      sonarOptions.defaultStatus = options.sonarDefaultStatus;
    }
    if (options.sonarConditions) sonarOptions.conditions = options.sonarConditions;
    if (options.sonarConditionsByPr) sonarOptions.conditionsByPr = options.sonarConditionsByPr;
    if (options.sonarComponentTree) sonarOptions.componentTree = options.sonarComponentTree;
    if (options.sonarDuplications) sonarOptions.duplications = options.sonarDuplications;
    sonar = await startFakeSonar(sonarOptions);
    t.after(() => sonar.close());
  }
  const env = { ...world.env };
  env.FAKE_TIRION_SLEEP_MS_FIRST = '0';
  if (options.tirionMode) env.FAKE_TIRION_MODE = options.tirionMode;
  if (options.fixAt !== undefined) env.FAKE_TIRION_FIX_AT = String(options.fixAt);
  if (options.tirionNoChangeFrom !== undefined) {
    env.FAKE_TIRION_NOCHANGE_FROM = String(options.tirionNoChangeFrom);
  }
  if (options.jestFamily) env.FAKE_JEST_FAMILY = options.jestFamily;
  if (options.fork) env.REPLAY_FORK = options.fork;
  const extraEnv =
    typeof options.envExtra === 'function' ? options.envExtra(world) : options.envExtra;
  if (extraEnv) Object.assign(env, extraEnv);
  setEnv(t, env);

  const configEnv = { ...env };
  if (sonar) {
    configEnv.SONAR_HOST_URL = sonar.url;
    configEnv.SONAR_TOKEN = 'test-token';
    configEnv.SONAR_FORK_PROJECT = 'Techkeyy_prettier';
    configEnv.REPLAY_SONAR_POLL = String(options.sonarPoll ?? 1);
    configEnv.REPLAY_SONAR_TIMEOUT = String(options.sonarTimeout ?? 5);
  } else {
    delete configEnv.SONAR_HOST_URL;
    delete configEnv.SONAR_TOKEN;
    delete configEnv.SONAR_FORK_PROJECT;
  }
  if (options.config) Object.assign(configEnv, options.config);
  const config = loadConfig(configEnv);

  const issues = JSON.parse(fs.readFileSync(world.issuesFile, 'utf8'));
  const raw = issues[0];
  const parsed = parseIssue(raw);
  const ledger = Ledger.load(path.join(world.dir, 'state'));
  ledger.upsert(1, {
    number: 1,
    title: raw.title,
    labels: raw.labels || [],
    verdict: 'still-broken',
    status: 'still-broken',
    options: parsed.state.options,
    expected: parsed.expected,
    replayOutput: parsed.output,
    playgroundLink: parsed.link,
  });

  return { dir, world, sonar, config, ledger, raw, parsed };
}

async function runPipeline(t, options = {}) {
  const setup = await setupWorld(t, options);
  const { world, config, ledger, raw, parsed, sonar } = setup;
  const { lines, log } = makeLog();
  const issueObj = {
    title: options.issueTitle !== undefined ? options.issueTitle : raw.title,
    url: 'https://github.com/prettier/prettier/issues/1',
    link: parsed.link,
  };

  const triage = await triageIssue({
    config,
    issue: 1,
    content: parsed.state.content,
    options: parsed.state.options,
    expected: parsed.expected,
    title: raw.title,
    prettier: fakePrettier,
    ledger,
    log,
  });
  assert.equal(triage.status, 'ready', `triage failed: ${JSON.stringify(triage)}`);
  if (typeof options.afterTriage === 'function') {
    await options.afterTriage(setup, triage);
  }

  const fixerResult = await runFixer({
    config,
    n: 1,
    issue: issueObj,
    worktree: triage.worktree,
    testDir: triage.testDir,
    input: parsed.state.content,
    parser: 'babel',
    options: parsed.state.options,
    current: parsed.output,
    expected: parsed.expected,
    attempt: 1,
    ledger,
    log,
  });

  const fixCalls = [];
  const fix = async (params) => {
    fixCalls.push({ ...params });
    if (typeof options.onFix === 'function') await options.onFix(params, setup);
    return runFixer({
      config,
      n: 1,
      issue: issueObj,
      worktree: triage.worktree,
      testDir: triage.testDir,
      input: parsed.state.content,
      parser: 'babel',
      options: parsed.state.options,
      current: parsed.output,
      expected: parsed.expected,
      attempt: params.attempt,
      failure: params.failure,
      sonarIssues: params.sonarIssues,
      sonarGate: params.sonarGate,
      resumeSession: params.resumeSession,
      ledger,
      log,
    });
  };

  const verdictInfo = {
    prettierVersion: '3.10.3',
    reporterVersion: parsed.reporterVersion || '3.10.3',
    brokenOn: parsed.reporterVersion || '3.10.3',
    fineOn: '3.10.3',
  };
  const patchDir =
    options.patchDir === true ? path.join(world.dir, 'patches') : options.patchDir || null;

  const result = await runGatekeeper({
    config,
    n: 1,
    issue: issueObj,
    triage: {
      worktree: triage.worktree,
      testDir: triage.testDir,
      branch: triage.branch,
      ...(options.omitTestDigest ? {} : { testDigest: triage.testDigest }),
    },
    fixerResult,
    input: parsed.state.content,
    parser: 'babel',
    options: parsed.state.options,
    current: parsed.output,
    expected: parsed.expected,
    verdictInfo,
    ledger,
    log,
    fix,
    patchDir,
    fetchImpl: options.fetchImpl,
  });

  return {
    ...setup,
    sonar,
    lines,
    log,
    triage,
    fixerResult,
    fixCalls,
    result,
    issueObj,
    verdictInfo,
  };
}

const EXISTING_SNAPSHOT_REL =
  'tests/format/js/existing/__snapshots__/format.test.js.snap';

function addExistingSnapshot(world) {
  const target = path.join(world.forkDir, ...EXISTING_SNAPSHOT_REL.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '// Jest Snapshot v1, existing snapshot\n', 'utf8');
  git(world.forkDir, ['add', '-A']);
  git(world.forkDir, ['commit', '-m', 'add existing snapshot']);
}

test('familyPaths keeps JS families together and gives other languages their family plus existing misc', (t) => {
  const dir = makeTmp(t);
  for (const rel of [
    'tests/format/js',
    'tests/format/typescript',
    'tests/format/flow',
    'tests/format/css',
    'tests/format/scss',
    'tests/format/less',
    'tests/format/markdown',
    'tests/format/misc',
  ]) {
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
  }
  assert.deepEqual(familyPaths('js', dir), [
    'tests/format/js',
    'tests/format/typescript',
    'tests/format/flow',
  ]);
  assert.deepEqual(familyPaths('typescript', dir), [
    'tests/format/js',
    'tests/format/typescript',
    'tests/format/flow',
  ]);
  assert.deepEqual(familyPaths('markdown', dir), [
    'tests/format/markdown',
    'tests/format/misc',
  ]);
  assert.deepEqual(familyPaths('css', dir), ['tests/format/css', 'tests/format/misc']);
  assert.deepEqual(familyPaths('scss', dir), ['tests/format/scss', 'tests/format/misc']);
  assert.deepEqual(familyPaths('less', dir), ['tests/format/less', 'tests/format/misc']);

  const withoutMisc = makeTmp(t);
  fs.mkdirSync(path.join(withoutMisc, 'tests', 'format', 'markdown'), { recursive: true });
  assert.deepEqual(familyPaths('markdown', withoutMisc), ['tests/format/markdown']);
  assert.deepEqual(familyPaths('css', withoutMisc), []);
});

test('gatekeeper opens exactly one PR when all gates pass and is idempotent', async (t) => {
  const run = await runPipeline(t);
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 1);
  assert.equal(run.result.gateA.ok, true);
  assert.equal(run.result.gateA.detail, 'formatted output matches expected and is stable');
  assert.equal(run.result.gateB.ok, true);
  assert.equal(run.result.gateC.status, 'OK');
  assert.equal(run.result.reason, null);

  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].head, 'replay/1');
  assert.equal(prs[0].base, 'main');
  assert.equal(prs[0].title, '[replay] fix prettier#1: fake issue 1');
  assert.ok(prs[0].body.includes('fork-only'));
  assert.equal(prs[0].body.includes('fine on'), false);
  assert.equal(prs[0].body.includes('Broken on '), false);
  assert.equal(prs[0].url, 'https://github.com/Techkeyy/prettier/pull/1');
  assert.equal(prs[0].number, 1);
  assert.equal(prs[0].state, 'open');
  assert.equal(prs[0].createdDraft, true);
  assert.equal(prs[0].draft, false);
  assert.equal(prs[0].ready, true);
  assert.equal(run.result.prUrl, prs[0].url);
  assert.equal(run.result.gateC.prNumber, 1);
  assert.equal(run.result.gateC.url, `${run.sonar.url}/dashboard?id=Techkeyy_prettier&pullRequest=1`);

  assert.ok(remoteHeads(run.world.remoteDir).includes('replay/1'));
  const messages = gatekeeperLines(run);
  assert.ok(
    messages.includes(
      `#1 PASS tests ${run.result.gateB.tests.passed}/${run.result.gateB.tests.total}, sonar OK, PR Techkeyy/prettier#1`,
    ),
    `missing PASS line in ${JSON.stringify(messages)}`,
  );

  const saved = run.ledger.get(1);
  assert.equal(saved.final, true);
  assert.equal(saved.outcome, 'pr-opened');
  assert.equal(saved.gatekeeper.outcome, 'pr-opened');
  assert.equal(saved.gatekeeper.prUrl, prs[0].url);
  assert.deepEqual(saved.gatekeeper.gateB.tests, run.result.gateB.tests);
  assert.equal(saved.stages.gatekeeper.status, 'done');
  assert.equal(saved.stages.gatekeeper.detail, 'PR Techkeyy/prettier#1');

  // fake gh pr list returns the created PR for the head
  const listResult = spawnSync(
    process.execPath,
    [
      run.world.env.REPLAY_GH_BIN,
      'pr',
      'list',
      '-R',
      'Techkeyy/prettier',
      '--head',
      'replay/1',
      '--state',
      'all',
      '--json',
      'url',
    ],
    { cwd: run.dir, env: process.env, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(listResult.status, 0, listResult.stderr);
  assert.deepEqual(JSON.parse(listResult.stdout), [{ url: prs[0].url }]);

  const second = await runGatekeeper({
    config: run.config,
    n: 1,
    issue: run.issueObj,
    triage: { worktree: run.triage.worktree, testDir: run.triage.testDir, branch: run.triage.branch },
    fixerResult: run.fixerResult,
    input: run.parsed.state.content,
    parser: 'babel',
    options: run.parsed.state.options,
    current: run.parsed.output,
    expected: run.parsed.expected,
    verdictInfo: run.verdictInfo,
    ledger: run.ledger,
    log: run.log,
    fix: async () => {
      throw new Error('should not retry');
    },
  });
  assert.equal(second.outcome, 'pr-opened');
  assert.equal(second.prUrl, prs[0].url);
  assert.equal(readPrs(run.world).length, 1);
});

test('gate a failure at attempt 1 retries through the fixer with a resume session before any push', async (t) => {
  const run = await runPipeline(t, {
    fixAt: 2,
    onFix: (params, setup) => {
      assert.deepEqual(remoteHeads(setup.world.remoteDir), ['main']);
      assert.equal(readPrs(setup.world).length, 0);
    },
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.fixCalls.length, 1);
  assert.equal(run.fixCalls[0].attempt, 2);
  assert.equal(run.fixCalls[0].resumeSession, 'sess_fake_1');
  assert.ok(run.fixCalls[0].failure.includes('node bin/prettier.cjs'));
  assert.ok(run.fixCalls[0].failure.includes('Expected:'));

  const attempts = run.ledger.get(1).fixer.attempts;
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].sessionId, 'sess_fake_1');
  assert.equal(attempts[1].status, 'done');
  assert.equal(run.result.sessions.length, 2);
  assert.equal(run.result.sessions[0].sessionId, 'sess_fake_1');
  assert.equal(run.result.sessions[1].sessionId, 'sess_fake_1');

  const messages = gatekeeperLines(run);
  assert.ok(messages.includes('#1 -> fixer: gate a failed, sending back for attempt 2'));
  assert.ok(messages.some((line) => line.startsWith('#1 PASS')));
  assert.ok(remoteHeads(run.world.remoteDir).includes('replay/1'));
  assert.equal(readPrs(run.world).length, 1);
});

test('gate a never passing gives up after 3 attempts with no push and removes the worktree', async (t) => {
  const run = await runPipeline(t, { tirionMode: 'nochange' });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.attempts, 3);
  assert.equal(run.result.gateA.ok, false);
  assert.equal(run.result.gateA.detail, 'no source change was made');
  assert.equal(run.result.prUrl, null);
  assert.equal(run.fixCalls.length, 2);
  assert.deepEqual(
    run.fixCalls.map((call) => call.attempt),
    [2, 3],
  );

  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(readPrs(run.world).length, 0);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  assert.equal(gitMaybe(run.world.forkDir, ['branch', '--list', 'replay/1']).stdout.trim(), '');

  const saved = run.ledger.get(1);
  assert.equal(saved.final, true);
  assert.equal(saved.outcome, 'gave-up');
  assert.equal(run.result.gateC.status, 'not-reached');
  assert.equal(saved.gatekeeper.gateC.status, 'not-reached');
  assert.equal(saved.gatekeeper.reason, 'gate a failed after 3 attempts');
  assert.equal(saved.stages.gatekeeper.status, 'failed');
  assert.ok(gatekeeperLines(run).includes('#1 GAVE UP gate a failed after 3 attempts'));
});

test('gate b family failure fails once then passes on retry', async (t) => {
  const run = await runPipeline(t, { jestFamily: 'fail-once' });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.fixCalls.length, 1);
  assert.equal(run.fixCalls[0].attempt, 2);
  assert.ok(run.fixCalls[0].failure.includes('tests/format/typescript/non-null'));
  assert.ok(run.fixCalls[0].failure.includes('Tests:'));
  assert.equal(run.result.gateB.ok, true);
  assert.equal(readPrs(run.world).length, 1);
  assert.ok(remoteHeads(run.world.remoteDir).includes('replay/1'));
});

test('gate b failing forever gives up after 3 attempts with no push and no PR', async (t) => {
  const run = await runPipeline(t, { jestFamily: 'fail' });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.attempts, 3);
  assert.equal(run.result.gateA.ok, true);
  assert.equal(run.result.gateB.ok, false);
  assert.equal(run.fixCalls.length, 2);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(readPrs(run.world).length, 0);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  const saved = run.ledger.get(1);
  assert.equal(run.result.gateC.status, 'not-reached');
  assert.equal(saved.gatekeeper.gateC.status, 'not-reached');
  assert.equal(
    saved.gatekeeper.reason,
    'gate b failed after 3 attempts (tests/format/typescript/non-null)',
  );
  assert.equal(saved.stages.gatekeeper.status, 'failed');
  assert.ok(
    gatekeeperLines(run).includes(
      '#1 GAVE UP gate b failed after 3 attempts (tests/format/typescript/non-null)',
    ),
  );
});

test('a gate b failure followed by a no-change retry records gate b without rerunning Jest', async (t) => {
  const run = await runPipeline(t, { jestFamily: 'fail-once', tirionNoChangeFrom: 2 });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.result.gateA.ok, true);
  assert.equal(run.result.gateB.ok, false);
  assert.ok(run.result.gateB.tests.total > 0);
  assert.equal(run.result.gateC.status, 'not-reached');
  assert.equal(run.fixCalls.length, 1);
  assert.deepEqual(
    run.fixCalls.map((call) => call.attempt),
    [2],
  );
  const reason =
    'gate b failed after 2 attempts (retry made no source change): tests/format/typescript/non-null';
  assert.equal(run.result.reason, reason);
  const saved = run.ledger.get(1);
  assert.equal(saved.final, true);
  assert.equal(saved.outcome, 'gave-up');
  assert.equal(saved.gatekeeper.reason, reason);
  assert.equal(saved.gatekeeper.gateA.ok, true);
  assert.equal(saved.gatekeeper.gateB.ok, false);
  assert.equal(saved.gatekeeper.gateC.status, 'not-reached');
  assert.ok(gatekeeperLines(run).includes(`#1 GAVE UP ${reason}`));
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(readPrs(run.world).length, 0);
  assert.equal(fs.existsSync(run.triage.worktree), false);
});

test('gate b refuses an existing snapshot edit before Jest and passes after the fixer restores it', async (t) => {
  let jestLog = null;
  const run = await runPipeline(t, {
    prepareFork: (world) => addExistingSnapshot(world),
    envExtra: (world) => {
      jestLog = path.join(world.dir, 'jest-calls.log');
      return {
        FAKE_JEST_CALL_LOG: jestLog,
        FAKE_TIRION_EDIT_FILE: EXISTING_SNAPSHOT_REL,
      };
    },
    afterTriage: () => {
      fs.rmSync(jestLog, { force: true });
    },
    onFix: (params) => {
      if (params.attempt === 2) {
        assert.equal(fs.existsSync(jestLog), false, 'Jest ran before the changed-files check');
      }
    },
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.fixCalls.length, 1);
  const failure = run.fixCalls[0].failure;
  assert.ok(failure.startsWith('Gate B failed'));
  assert.ok(failure.includes(EXISTING_SNAPSHOT_REL));
  assert.ok(failure.includes('git checkout'));
  assert.ok(failure.includes('fix the bug in src/ without changing existing expected output'));
  assert.equal(failure.includes('Tests:'), false);
  assert.equal(fs.existsSync(jestLog), true);
});

test('gate b refuses an existing snapshot edit that is already committed', async (t) => {
  let jestLog = null;
  const run = await runPipeline(t, {
    prepareFork: (world) => addExistingSnapshot(world),
    tirionNoChangeFrom: 2,
    envExtra: (world) => {
      jestLog = path.join(world.dir, 'jest-calls.log');
      return { FAKE_JEST_CALL_LOG: jestLog };
    },
    afterTriage: (setup, triage) => {
      fs.rmSync(jestLog, { force: true });
      const target = path.join(triage.worktree, ...EXISTING_SNAPSHOT_REL.split('/'));
      fs.appendFileSync(target, '// committed snapshot edit\n');
      git(triage.worktree, ['add', EXISTING_SNAPSHOT_REL]);
      git(triage.worktree, ['commit', '-m', 'edit existing snapshot']);
    },
    onFix: (params) => {
      if (params.attempt === 2) {
        assert.equal(fs.existsSync(jestLog), false, 'Jest ran before the changed-files check');
      }
    },
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.gateB.ok, false);
  assert.equal(run.result.gateB.detail, `changed files outside src/: ${EXISTING_SNAPSHOT_REL}`);
  assert.deepEqual(run.result.gateB.tests, { passed: 0, total: 0 });
  assert.deepEqual(run.result.gateB.suites, []);
  assert.ok(run.fixCalls[0].failure.includes(EXISTING_SNAPSHOT_REL));
  assert.ok(run.fixCalls[0].failure.includes('git checkout'));
  assert.equal(fs.existsSync(jestLog), false);
});

test('gate b refuses a package.json edit before Jest', async (t) => {
  let jestLog = null;
  const run = await runPipeline(t, {
    tirionNoChangeFrom: 2,
    envExtra: (world) => {
      jestLog = path.join(world.dir, 'jest-calls.log');
      return { FAKE_JEST_CALL_LOG: jestLog };
    },
    afterTriage: (setup, triage) => {
      fs.rmSync(jestLog, { force: true });
      fs.appendFileSync(path.join(triage.worktree, 'package.json'), '\n');
    },
    onFix: (params) => {
      if (params.attempt === 2) {
        assert.equal(fs.existsSync(jestLog), false, 'Jest ran before the changed-files check');
      }
    },
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.gateB.ok, false);
  assert.equal(run.result.gateB.detail, 'changed files outside src/: package.json');
  assert.deepEqual(run.result.gateB.tests, { passed: 0, total: 0 });
  assert.deepEqual(run.result.gateB.suites, []);
  assert.ok(run.fixCalls[0].failure.includes('package.json'));
  assert.equal(fs.existsSync(jestLog), false);
});

test('gate b allows src-only changes', async (t) => {
  const run = await runPipeline(t, {
    prepareFork: (world) => addExistingSnapshot(world),
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.gateB.ok, true);
  assert.equal(run.fixCalls.length, 0);
});

test('gate b fails when the generated test was modified', async (t) => {
  let jestLog = null;
  const run = await runPipeline(t, {
    tirionNoChangeFrom: 2,
    envExtra: (world) => {
      jestLog = path.join(world.dir, 'jest-calls.log');
      return { FAKE_JEST_CALL_LOG: jestLog };
    },
    afterTriage: (setup, triage) => {
      fs.rmSync(jestLog, { force: true });
      fs.appendFileSync(path.join(triage.testDir, 'format.test.js'), '// edited generated test\n');
    },
    onFix: (params) => {
      if (params.attempt === 2) {
        assert.equal(fs.existsSync(jestLog), false, 'Jest ran before the digest check');
      }
    },
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.gateB.ok, false);
  assert.equal(run.result.gateB.detail, 'the generated test was modified');
  assert.deepEqual(run.result.gateB.tests, { passed: 0, total: 0 });
  assert.ok(run.fixCalls[0].failure.startsWith('Gate B failed'));
  assert.ok(run.fixCalls[0].failure.includes('the generated test was modified'));
  assert.equal(fs.existsSync(jestLog), false);
});

test('gate b skips the generated test digest when older state has no testDigest', async (t) => {
  const run = await runPipeline(t, {
    omitTestDigest: true,
    afterTriage: (setup, triage) => {
      const record = setup.ledger.get(1);
      const triageRecord = { ...(record.triage || {}) };
      delete triageRecord.testDigest;
      setup.ledger.upsert(1, { triage: triageRecord, testDigest: undefined });
      fs.appendFileSync(path.join(triage.testDir, 'format.test.js'), '// edited generated test\n');
    },
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.gateB.ok, true);
});

test('PR title and commit message neutralise hostile issue titles', async (t) => {
  const hostile = `@user see prettier/prettier#1 and github.com/prettier/prettier/issues/1\n\`code\`\u0007 end`;
  const run = await runPipeline(t, { issueTitle: hostile });
  assert.equal(run.result.outcome, 'pr-opened');
  const [pr] = readPrs(run.world);
  assert.ok(pr.title.startsWith('[replay] fix prettier#1: @\u200Buser'));
  assert.equal(pr.title.includes('\n'), false);
  assert.equal(pr.title.includes('\u0007'), false);
  assert.equal(pr.title.includes('`'), false);
  assert.equal(pr.title.includes('prettier/prettier#1'), false);
  assert.equal(pr.title.includes('github.com/prettier/prettier'), false);
  assert.equal(/github\.com\/[^/\s]+\/[^/\s]+\/(?:issues|pull)\/\d+/.test(pr.title), false);
  assert.ok(pr.title.includes('#\u200B1'));
  assert.equal(pr.title.length <= 200 + '[replay] fix prettier#1: '.length, true);
  const commitMessage = git(run.world.forkDir, ['log', '-1', '--format=%B', 'replay/1']).trim();
  assert.equal(commitMessage.includes('@user'), false);
  assert.equal(commitMessage.includes('\n'), false);
  assert.equal(commitMessage.includes('prettier/prettier#1'), false);
  assert.equal(commitMessage.includes('github.com/prettier/prettier'), false);
});

test('sonar ERROR sends issues back once and opens the PR when the retry passes', async (t) => {
  const sonarIssues = [
    {
      rule: 'typescript:S1481',
      severity: 'MAJOR',
      message: 'Remove the unused variable',
      component: 'src/fake-fix.txt',
      line: 1,
    },
  ];
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR', 'OK'] },
    sonarIssues,
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.fixCalls.length, 1);
  assert.equal(run.fixCalls[0].attempt, 2);
  assert.deepEqual(run.fixCalls[0].sonarIssues, sonarIssues);
  assert.equal(run.fixCalls[0].resumeSession, 'sess_fake_1');
  assert.equal(run.fixCalls[0].failure, undefined);

  const messages = gatekeeperLines(run);
  assert.ok(
    messages.includes('gatekeeper -> fixer #1: sonar ERROR, sending 1 issues back (once)'),
  );
  assert.ok(messages.some((line) => line.startsWith('#1 PASS')));
  assert.ok(
    run.sonar.calls.some(
      (call) =>
        call.pathname === '/api/issues/search' &&
        call.query.componentKeys === 'Techkeyy_prettier' &&
        call.query.pullRequest === '1' &&
        call.query.resolved === 'false' &&
        call.query.ps === '50',
    ),
  );
  assert.ok(
    run.sonar.calls.some(
      (call) =>
        call.pathname === '/api/project_pull_requests/list' &&
        call.query.project === 'Techkeyy_prettier',
    ),
  );
  assert.ok(
    run.sonar.calls.some(
      (call) =>
        call.pathname === '/api/qualitygates/project_status' &&
        call.query.projectKey === 'Techkeyy_prettier' &&
        call.query.pullRequest === '1',
    ),
  );
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.ok(prs[0].body.includes('Status: OK'));
  assert.ok(prs[0].body.includes('attempt 2: sess_fake_1'));
  assert.ok(
    prs[0].body.includes(`${run.sonar.url}/dashboard?id=Techkeyy_prettier&pullRequest=1`),
  );
});

test('sonar ERROR forever retries once only, then gives up and deletes the remote branch', async (t) => {
  const sonarIssues = [
    { rule: 'S1', severity: 'MAJOR', message: 'm', component: 'src/a.js', line: 1 },
  ];
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR'] },
    sonarIssues,
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.result.gateC.status, 'ERROR');
  assert.equal(run.result.gateC.prNumber, 1);
  assert.equal(run.result.prUrl, null);
  assert.equal(run.fixCalls.length, 1);
  assert.equal(run.fixCalls[0].attempt, 2);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].number, 1);
  assert.equal(prs[0].state, 'closed');
  assert.ok(prs[0].closeComment);
  assert.equal(/[\w.-]+\/[\w.-]+#\d+|#\d+/.test(prs[0].closeComment), false);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  const saved = run.ledger.get(1);
  assert.equal(saved.gatekeeper.reason, 'sonar ERROR after retry');
  assert.equal(saved.gatekeeper.gateC.status, 'ERROR');
  assert.equal(saved.gatekeeper.gateC.prNumber, 1);
  assert.equal(saved.gatekeeper.prUrl, null);
  assert.equal(saved.stages.gatekeeper.status, 'failed');
  assert.ok(gatekeeperLines(run).includes('#1 GAVE UP sonar ERROR after retry'));
});

test('sonar timeout gives up without a fixer retry, deletes the branch and saves a patch', async (t) => {
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['NONE'] },
    sonarTimeout: 2,
    sonarPoll: 1,
    patchDir: true,
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.gateC.status, 'timeout');
  assert.equal(run.result.gateC.prNumber, 1);
  assert.equal(run.result.prUrl, null);
  assert.equal(run.result.reason, 'sonar timeout');
  assert.equal(run.fixCalls.length, 0);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].state, 'closed');
  assert.ok(prs[0].closeComment);
  assert.equal(/[\w.-]+\/[\w.-]+#\d+|#\d+/.test(prs[0].closeComment), false);
  assert.equal(fs.existsSync(run.triage.worktree), false);

  assert.equal(run.result.patch, path.join(run.dir, 'patches', '1.patch'));
  assert.equal(fs.existsSync(run.result.patch), true);
  const patchText = fs.readFileSync(run.result.patch, 'utf8');
  assert.ok(patchText.includes('diff --git'));
  assert.ok(patchText.includes('fake-attempt-1'));
  assert.equal(run.ledger.get(1).gatekeeper.patch, run.result.patch);
  assert.equal(run.ledger.get(1).gatekeeper.reason, 'sonar timeout');

  const messages = gatekeeperLines(run);
  assert.ok(
    messages.some((line) =>
      line.startsWith(
        '#1 gates a+b passed, pushed replay/1 to the fork, waiting for SonarQube (up to ',
      ),
    ),
  );
  assert.ok(messages.includes('#1 GAVE UP sonar timeout'));
});

test('sonar ERROR with no open issues gives up without a fixer retry', async (t) => {
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR'] },
    sonarIssues: [],
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.gateC.status, 'ERROR');
  assert.equal(run.result.gateC.prNumber, 1);
  assert.equal(run.result.prUrl, null);
  assert.equal(run.result.reason, 'sonar ERROR with no open issues to send back');
  assert.equal(run.fixCalls.length, 0);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].state, 'closed');
  assert.ok(prs[0].closeComment);
  assert.equal(/[\w.-]+\/[\w.-]+#\d+|#\d+/.test(prs[0].closeComment), false);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  assert.equal(
    run.ledger.get(1).gatekeeper.reason,
    'sonar ERROR with no open issues to send back',
  );
  assert.ok(
    gatekeeperLines(run).includes(
      '#1 GAVE UP sonar ERROR with no open issues to send back',
    ),
  );
});

test('sonar not configured holds without commit, push, PR or worktree removal', async (t) => {
  const run = await runPipeline(t, { sonar: false });
  assert.equal(run.result.outcome, 'held-sonar-not-configured');
  assert.equal(run.result.attempts, 1);
  assert.equal(run.result.gateA.ok, true);
  assert.equal(run.result.gateB.ok, true);
  assert.equal(run.result.gateC.status, 'not-configured');
  assert.equal(run.result.prUrl, null);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(readPrs(run.world).length, 0);
  assert.equal(fs.existsSync(run.triage.worktree), true);
  assert.equal(
    git(run.world.forkDir, ['branch', '--list', '--format=%(refname:short)', 'replay/1']).trim(),
    'replay/1',
  );
  assert.equal(
    git(run.world.forkDir, ['rev-parse', 'replay/1']).trim(),
    git(run.world.forkDir, ['rev-parse', 'main']).trim(),
  );
  const saved = run.ledger.get(1);
  assert.equal(saved.final, true);
  assert.equal(saved.outcome, 'held-sonar-not-configured');
  assert.equal(saved.stages.gatekeeper.status, 'skipped');
  const messages = gatekeeperLines(run);
  assert.ok(
    messages.includes(
      `#1 HOLD tests ${run.result.gateB.tests.passed}/${run.result.gateB.tests.total}, sonar not-configured, no push, no PR`,
    ),
  );
});

test('gate C stores compact Sonar issues and the PR body tags the known snapshot-test convention', async (t) => {
  const sonarIssues = [
    {
      rule: 'javascript:S2187',
      severity: 'MAJOR',
      message: 'Add at least one test',
      component: 'Techkeyy_prettier:tests/format/js/replay-1/format.test.js',
      line: 1,
    },
    {
      rule: 'typescript:S1481',
      severity: 'MINOR',
      message: 'Remove unused variable',
      component: 'Techkeyy_prettier:src/a.js',
      line: 7,
    },
  ];
  const run = await runPipeline(t, { sonarIssues });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.gateC.status, 'OK');
  assert.deepEqual(run.result.gateC.issues, [
    {
      rule: 'javascript:S2187',
      severity: 'MAJOR',
      message: 'Add at least one test',
      file: 'tests/format/js/replay-1/format.test.js',
      line: 1,
    },
    {
      rule: 'typescript:S1481',
      severity: 'MINOR',
      message: 'Remove unused variable',
      file: 'src/a.js',
      line: 7,
    },
  ]);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  const bodyLines = prs[0].body.split('\n');
  assert.ok(prs[0].body.includes('### Sonar issues on this PR'));
  const knownLine = bodyLines.find((line) => line.includes('Add at least one test'));
  assert.ok(knownLine);
  assert.ok(
    knownLine.includes("known: Prettier's snapshot-test convention, not a real smell"),
  );
  const otherLine = bodyLines.find((line) => line.includes('Remove unused variable'));
  assert.ok(otherLine);
  assert.equal(otherLine.includes('known:'), false);
  const saved = run.ledger.get(1);
  assert.deepEqual(saved.gatekeeper.gateC.issues, run.result.gateC.issues);
});

test('a failed Sonar issues fetch does not change the gate outcome', async (t) => {
  const fetchImpl = async (url, options) => {
    if (String(url).includes('/api/issues/search')) {
      throw new Error('issues fetch failed');
    }
    return fetch(url, options);
  };
  const run = await runPipeline(t, { fetchImpl });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.gateC.status, 'OK');
  assert.deepEqual(run.result.gateC.issues, []);
  assert.equal(readPrs(run.world)[0].state, 'open');
});

test('the PR is created as a draft and marked ready with the final body when sonar is OK', async (t) => {
  const run = await runPipeline(t);
  assert.equal(run.result.outcome, 'pr-opened');
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].createdDraft, true);
  assert.equal(prs[0].draft, false);
  assert.equal(prs[0].ready, true);
  assert.equal(prs[0].state, 'open');
  assert.ok(prs[0].body.includes('Status: OK'));
  assert.ok(prs[0].body.includes('pullRequest=1'));
  assert.ok(
    run.sonar.calls.some((call) => call.pathname === '/api/project_pull_requests/list'),
  );
});

test('a stale head sha is ignored until Sonar analyses the current commit', async (t) => {
  const sonarIssues = [
    { rule: 'S1', severity: 'MAJOR', message: 'm', component: 'src/a.js', line: 1 },
  ];
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR', 'OK'] },
    sonarIssues,
    onFix: (_params, setup) => {
      const oldSha = git(setup.world.remoteDir, ['rev-parse', 'refs/heads/replay/1']).trim();
      assert.ok(oldSha);
      // The next list poll still reports the old head, then falls back to the remote ref.
      setup.sonar.setHeadSha(1, [oldSha, null]);
    },
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.result.gateC.status, 'OK');
  assert.equal(run.fixCalls.length, 1);

  const statusCalls = run.sonar.calls.filter(
    (call) => call.pathname === '/api/qualitygates/project_status',
  );
  assert.equal(statusCalls.length, 2);
  const firstStatusIndex = run.sonar.calls.findIndex(
    (call) => call.pathname === '/api/qualitygates/project_status',
  );
  assert.equal(run.sonar.calls[firstStatusIndex + 1].pathname, '/api/issues/search');
  assert.equal(run.sonar.calls[firstStatusIndex + 2].pathname, '/api/project_pull_requests/list');
  assert.equal(run.sonar.calls[firstStatusIndex + 3].pathname, '/api/project_pull_requests/list');
  assert.equal(
    run.sonar.calls[firstStatusIndex + 4].pathname,
    '/api/qualitygates/project_status',
  );
});

test('resume with a pending record re-polls and does not create a second PR', async (t) => {
  const run = await runPipeline(t);
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(readPrs(run.world).length, 1);

  const saved = run.ledger.get(1);
  const pending = {
    ...saved.gatekeeper,
    outcome: null,
    pending: true,
    gateC: { ...saved.gatekeeper.gateC, status: 'pending' },
  };
  run.ledger.upsert(1, { gatekeeper: pending, final: false, outcome: null });

  // Model a crash after the pending checkpoint: the PR is still a draft.
  const ghFile = path.join(run.world.dir, 'fake-gh', 'gh.jsonl');
  const records = fs
    .readFileSync(ghFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
  records[0].draft = true;
  records[0].isDraft = true;
  records[0].ready = false;
  records[0].state = 'open';
  fs.writeFileSync(ghFile, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);

  // If gates a or b were redone, they would fail against this damaged worktree.
  fs.rmSync(path.join(run.triage.worktree, 'bin', 'prettier.cjs'));
  const callsBefore = run.sonar.calls.length;
  let fixCalls = 0;
  const second = await runGatekeeper({
    config: run.config,
    n: 1,
    issue: run.issueObj,
    triage: { worktree: run.triage.worktree, testDir: run.triage.testDir, branch: run.triage.branch },
    fixerResult: run.fixerResult,
    input: run.parsed.state.content,
    parser: 'babel',
    options: run.parsed.state.options,
    current: run.parsed.output,
    expected: run.parsed.expected,
    verdictInfo: run.verdictInfo,
    ledger: run.ledger,
    log: run.log,
    fix: async () => {
      fixCalls += 1;
      throw new Error('should not retry');
    },
  });
  assert.equal(second.outcome, 'pr-opened');
  assert.equal(fixCalls, 0);
  const prsAfter = readPrs(run.world);
  assert.equal(prsAfter.length, 1);
  assert.equal(prsAfter[0].number, 1);
  assert.equal(prsAfter[0].ready, true);
  assert.equal(prsAfter[0].draft, false);
  assert.equal(prsAfter[0].state, 'open');
  const newCalls = run.sonar.calls.slice(callsBefore);
  assert.ok(newCalls.some((call) => call.pathname === '/api/project_pull_requests/list'));
  assert.ok(
    newCalls.some(
      (call) =>
        call.pathname === '/api/qualitygates/project_status' && call.query.pullRequest === '1',
    ),
  );
  const after = run.ledger.get(1);
  assert.equal(after.final, true);
  assert.equal(after.outcome, 'pr-opened');
  assert.equal(after.gatekeeper.pending, false);
  assert.equal(after.gatekeeper.prNumber, 1);
  assert.equal(after.gatekeeper.gateC.prNumber, 1);
});

test('resume after the sonar retry started does not send a second retry and gives up', async (t) => {
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['OK', 'ERROR'] },
    sonarIssues: [{ rule: 'S1', severity: 'MAJOR', message: 'm', component: 'src/a.js', line: 1 }],
    patchDir: true,
  });
  assert.equal(run.result.outcome, 'pr-opened');
  const saved = run.ledger.get(1);
  const pending = {
    ...saved.gatekeeper,
    outcome: null,
    pending: true,
    sonarRetryUsed: true,
    gateC: { ...saved.gatekeeper.gateC, status: 'pending' },
  };
  run.ledger.upsert(1, { gatekeeper: pending, final: false, outcome: null });
  let fixCalls = 0;
  const second = await runGatekeeper({
    config: run.config,
    n: 1,
    issue: run.issueObj,
    triage: { worktree: run.triage.worktree, testDir: run.triage.testDir, branch: run.triage.branch },
    fixerResult: run.fixerResult,
    input: run.parsed.state.content,
    parser: 'babel',
    options: run.parsed.state.options,
    current: run.parsed.output,
    expected: run.parsed.expected,
    verdictInfo: run.verdictInfo,
    ledger: run.ledger,
    log: run.log,
    fix: async () => {
      fixCalls += 1;
      throw new Error('should not send a second retry');
    },
    patchDir: path.join(run.world.dir, 'patches'),
  });
  assert.equal(second.outcome, 'gave-up');
  assert.equal(second.reason, 'sonar ERROR after retry');
  assert.equal(fixCalls, 0);
  assert.equal(second.prUrl, null);
  assert.equal(second.gateC.status, 'ERROR');
  assert.equal(second.gateC.prNumber, 1);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].state, 'closed');
  assert.equal(/[\w.-]+\/[\w.-]+#\d+|#\d+/.test(prs[0].closeComment), false);
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(fs.existsSync(run.triage.worktree), false);
});

function stripCode(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
}

function assertNoUpstreamReferences(text, n, label) {
  const stripped = stripCode(text);
  assert.equal(
    new RegExp(`(?<![\\w/])#${n}\\b`).test(stripped),
    false,
    `${label} contains an unquoted reference to issue ${n}:\n${stripped}`,
  );
  assert.equal(
    stripped.includes(`prettier/prettier#${n}`),
    false,
    `${label} contains prettier/prettier#${n}`,
  );
  assert.equal(
    stripped.includes('github.com/prettier/prettier'),
    false,
    `${label} contains the upstream issue URL`,
  );
}

test('runGatekeeper refuses upstream or mismatched forks before any gh call', async (t) => {
  const forks = ['prettier/prettier', 'Prettier/Prettier', 'prettier/Prettier'];
  const dirs = [];
  for (const fork of forks) {
    const dir = makeTmp(t);
    dirs.push(dir);
    const world = buildFakeWorld(dir, { issues: 1 });
    const env = { ...world.env, REPLAY_FORK: fork };
    setEnv(t, env);
    const config = loadConfig(env);
    const { log } = makeLog();
    let runCalls = 0;
    const run = async () => {
      runCalls += 1;
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };
    await assert.rejects(
      () =>
        runGatekeeper({
          config,
          n: 1,
          issue: { title: 'fake issue 1', url: 'https://github.com/prettier/prettier/issues/1', link: null },
          triage: { worktree: dir, testDir: dir, branch: 'replay/1' },
          fixerResult: { status: 'done', sessionId: null },
          input: 'x',
          parser: 'babel',
          options: { parser: 'babel' },
          current: 'x',
          expected: 'x',
          verdictInfo: {},
          ledger: undefined,
          log,
          fix: async () => {
            throw new Error('fix should not be called');
          },
          run,
        }),
      /refusing to touch/,
    );
    assert.equal(runCalls, 0);
    assert.equal(readPrs(world).length, 0);
  }

  const config = { fork: 'Techkeyy/prettier' };
  assert.equal(assertForkRepo('Techkeyy/prettier', config), true);
  assert.equal(assertForkRepo('techkeyy/PRETTIER', config), true);
  assert.throws(() => assertForkRepo('prettier/prettier', config), /refusing to touch/);
  assert.throws(() => assertForkRepo('Prettier/Prettier', config), /refusing to touch/);
  assert.throws(() => assertForkRepo('someone/else', config), /refusing to touch/);
  assert.throws(
    () => assertForkRepo('prettier/prettier', { fork: 'prettier/prettier' }),
    /refusing to touch/,
  );
});

test('changedPathsSinceBase lists committed, staged, unstaged, untracked, deletions and renames and ignores shared names', async (t) => {
  const root = makeTmp(t);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'const a = 1;\n');
  fs.writeFileSync(path.join(repo, 'old.txt'), 'old content\nsecond line\n');
  fs.writeFileSync(path.join(repo, 'delete.txt'), 'gone\n');
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Replay Test']);
  git(repo, ['config', 'user.email', 'replay@example.com']);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'initial']);

  git(repo, ['checkout', '-b', 'replay/1']);
  fs.writeFileSync(path.join(repo, 'committed.txt'), 'committed\n');
  git(repo, ['add', 'committed.txt']);
  git(repo, ['commit', '-m', 'committed change']);
  fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'const a = 2;\n');
  fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged\n');
  git(repo, ['add', 'staged.txt']);
  fs.rmSync(path.join(repo, 'delete.txt'));
  git(repo, ['mv', 'old.txt', 'renamed.txt']);
  fs.writeFileSync(path.join(repo, 'untracked.txt'), 'untracked\n');
  fs.mkdirSync(path.join(repo, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep.js'), 'ignored\n');
  fs.mkdirSync(path.join(repo, '.tirion'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.tirion', 'state.json'), '{}\n');

  const changed = await changedPathsSinceBase(repo, 'main');
  assert.deepEqual(changed, [
    'committed.txt',
    'delete.txt',
    'old.txt',
    'renamed.txt',
    'src/a.js',
    'staged.txt',
    'untracked.txt',
  ]);
});

test('pushBranch and deleteRemoteBranch check every push URL and fail closed', async (t) => {
  const root = makeTmp(t);
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-b', 'main']);
  git(repo, ['config', 'user.name', 'Replay Test']);
  git(repo, ['config', 'user.email', 'replay@example.com']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-m', 'initial']);
  const config = loadConfig({ REPLAY_FORK: 'Techkeyy/prettier' });

  await assert.rejects(() => pushBranch(config, 1, { cwd: repo }), /could not read push URLs/);
  await assert.rejects(
    () => deleteRemoteBranch(config, 1, { cwd: repo }),
    /could not read push URLs/,
  );

  const remoteA = path.join(root, 'remote-a.git');
  const remoteB = path.join(root, 'remote-b.git');
  git(repo, ['remote', 'add', 'origin', remoteA]);
  git(repo, ['remote', 'set-url', '--push', 'origin', remoteA]);
  git(repo, ['remote', 'set-url', '--add', '--push', 'origin', remoteB]);
  git(repo, ['remote', 'set-url', '--add', '--push', 'origin', 'https://github.com/prettier/prettier.git']);
  await assert.rejects(() => pushBranch(config, 1, { cwd: repo }), /prettier\/prettier/);
  await assert.rejects(() => deleteRemoteBranch(config, 1, { cwd: repo }), /prettier\/prettier/);
  assert.equal(fs.existsSync(remoteA), false);
  assert.equal(fs.existsSync(remoteB), false);
});

test('PR title, body and commit message avoid unquoted upstream references', async (t) => {
  const run = await runPipeline(t);
  assert.equal(run.result.outcome, 'pr-opened');
  const [pr] = readPrs(run.world);
  assert.equal(pr.title, '[replay] fix prettier#1: fake issue 1');
  assertNoUpstreamReferences(pr.title, 1, 'PR title');
  assertNoUpstreamReferences(pr.body, 1, 'PR body');
  assert.ok(pr.body.includes('`https://github.com/prettier/prettier/issues/1`'));
  assert.ok(pr.body.includes(`\`${run.parsed.link}\``));
  assert.ok(pr.body.includes('fork-only proposal produced by Replay'));

  const commitMessage = git(run.world.forkDir, ['log', '-1', '--format=%B', 'replay/1']).trim();
  const author = git(run.world.forkDir, ['log', '-1', '--format=%an', 'replay/1']).trim();
  assert.equal(commitMessage, 'fix: fake issue 1 (replay)');
  assert.equal(author, 'Techkeyy');
  assert.equal(/co-authored-by/i.test(commitMessage), false);
  assertNoUpstreamReferences(commitMessage, 1, 'commit message');
});

test('sonar ERROR with a failing duplication condition sends sonarGate to the retry prompt', async (t) => {
  const sonarIssues = [
    {
      rule: 'javascript:S2187',
      severity: 'MAJOR',
      message: 'Add at least one test',
      component: 'Techkeyy_prettier:tests/format/js/replay-1/format.test.js',
      line: 1,
    },
  ];
  const componentKey = 'Techkeyy_prettier:src/dup.js';
  const conditions = [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
      status: 'ERROR',
    },
  ];
  const componentTree = [
    {
      key: componentKey,
      measures: [{ metric: 'new_duplicated_lines', periods: [{ value: '12' }] }],
    },
  ];
  const duplications = {
    [componentKey]: {
      duplications: [
        { blocks: [{ from: 10, size: 5, _ref: '1' }, { from: 40, size: 5, _ref: '1' }] },
      ],
      files: { '1': { key: componentKey, name: 'src/dup.js' } },
    },
  };
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR', 'OK'] },
    sonarIssues,
    sonarConditions: conditions,
    sonarComponentTree: componentTree,
    sonarDuplications: duplications,
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.fixCalls.length, 1);
  const sonarGate = run.fixCalls[0].sonarGate;
  assert.ok(sonarGate);
  assert.deepEqual(sonarGate.conditions, [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
    },
  ]);
  assert.deepEqual(sonarGate.duplications, [
    { file: 'src/dup.js', from: 10, to: 14 },
    { file: 'src/dup.js', from: 40, to: 44 },
  ]);
  assert.ok(
    run.sonar.calls.some(
      (call) =>
        call.pathname === '/api/measures/component_tree' &&
        call.query.component === 'Techkeyy_prettier' &&
        call.query.pullRequest === '1' &&
        call.query.metricKeys === 'new_duplicated_lines' &&
        call.query.strategy === 'leaves' &&
        call.query.ps === '500',
    ),
  );
  assert.ok(
    run.sonar.calls.some(
      (call) =>
        call.pathname === '/api/duplications/show' &&
        call.query.key === componentKey &&
        call.query.pullRequest === '1',
    ),
  );
  const prompt = buildPrompt({
    sonarIssues: run.fixCalls[0].sonarIssues,
    sonarGate,
    attempt: 2,
  });
  assert.ok(prompt.includes('new_duplicated_lines_density'));
  assert.ok(prompt.includes('new_duplicated_lines_density 86.7 > 3'));
  assert.ok(prompt.includes('src/dup.js lines 10-14'));
  assert.ok(prompt.includes('src/dup.js lines 40-44'));
  assert.ok(prompt.includes('helper used by both places'));
  assert.ok(prompt.includes('known, ignore'));
  assert.ok(prompt.includes('failing gate conditions above are what must be fixed'));
  assert.ok(prompt.includes('without changing behaviour'));
  assert.ok(prompt.includes('Do not edit tests or snapshots'));
  assert.ok(prompt.includes('Do not commit'));
});

test('sonar ERROR with failing conditions and zero issues still retries once', async (t) => {
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR', 'OK'] },
    sonarIssues: [],
    sonarConditions: [
      {
        metricKey: 'new_duplicated_lines_density',
        actualValue: '10',
        comparator: 'GT',
        errorThreshold: '3',
        status: 'ERROR',
      },
    ],
  });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.equal(run.result.attempts, 2);
  assert.equal(run.fixCalls.length, 1);
  assert.equal(run.fixCalls[0].attempt, 2);
  assert.deepEqual(run.fixCalls[0].sonarIssues, []);
  assert.equal(run.fixCalls[0].sonarGate.conditions.length, 1);
  assert.equal(run.fixCalls[0].sonarGate.conditions[0].metricKey, 'new_duplicated_lines_density');
});

test('gave-up after sonar ERROR closes the draft PR with the failing metric and deletes the branch', async (t) => {
  const conditions = [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
      status: 'ERROR',
    },
  ];
  const run = await runPipeline(t, {
    sonarPullRequests: { '1': ['ERROR'] },
    sonarIssues: [],
    sonarConditions: conditions,
    patchDir: true,
  });
  assert.equal(run.result.outcome, 'gave-up');
  assert.equal(run.result.reason, 'sonar ERROR after retry');
  assert.equal(run.fixCalls.length, 1);
  assert.deepEqual(run.fixCalls[0].sonarGate.conditions, [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
    },
  ]);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].state, 'closed');
  assert.ok(prs[0].closeComment.includes('new_duplicated_lines_density'));
  assert.ok(prs[0].closeComment.includes('86.7 > 3'));
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  const saved = run.ledger.get(1);
  assert.equal(saved.final, true);
  assert.equal(saved.gatekeeper.outcome, 'gave-up');
  assert.equal(saved.gatekeeper.pending, false);
  assert.deepEqual(saved.gatekeeper.gateC.conditions, [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
    },
  ]);
  assert.ok(saved.gatekeeper.patch);
  assert.equal(fs.existsSync(saved.gatekeeper.patch), true);
});

test('resume with a closePending gave-up record closes the PR and branch without gates, sonar or fixer', async (t) => {
  const run = await runPipeline(t, { patchDir: true });
  assert.equal(run.result.outcome, 'pr-opened');
  assert.ok(remoteHeads(run.world.remoteDir).includes('replay/1'));
  const conditions = [
    {
      metricKey: 'new_duplicated_lines_density',
      actualValue: '86.7',
      comparator: 'GT',
      errorThreshold: '3',
    },
  ];
  const patchPath = path.join(run.dir, 'patches', 'saved.patch');
  fs.mkdirSync(path.dirname(patchPath), { recursive: true });
  fs.writeFileSync(patchPath, 'saved patch\n', 'utf8');
  const saved = run.ledger.get(1);
  const closePending = {
    ...saved.gatekeeper,
    outcome: null,
    pending: true,
    closePending: true,
    reason: 'sonar ERROR after retry',
    patch: patchPath,
    gateC: {
      ...saved.gatekeeper.gateC,
      status: 'ERROR',
      prNumber: 1,
      conditions,
    },
  };
  run.ledger.upsert(1, { gatekeeper: closePending, final: false, outcome: null });
  const ghFile = path.join(run.world.dir, 'fake-gh', 'gh.jsonl');
  const records = fs
    .readFileSync(ghFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
  records[0].draft = true;
  records[0].isDraft = true;
  records[0].ready = false;
  records[0].state = 'open';
  fs.writeFileSync(ghFile, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
  fs.rmSync(run.triage.worktree, { recursive: true, force: true });
  const sonarCallsBefore = run.sonar.calls.length;
  let fixCalls = 0;
  let fetchCalls = 0;
  const second = await runGatekeeper({
    config: run.config,
    n: 1,
    issue: run.issueObj,
    triage: { worktree: run.triage.worktree, testDir: run.triage.testDir, branch: run.triage.branch },
    fixerResult: run.fixerResult,
    input: run.parsed.state.content,
    parser: 'babel',
    options: run.parsed.state.options,
    current: run.parsed.output,
    expected: run.parsed.expected,
    verdictInfo: run.verdictInfo,
    ledger: run.ledger,
    log: run.log,
    fix: async () => {
      fixCalls += 1;
      throw new Error('should not fix');
    },
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error('should not fetch sonar');
    },
  });
  assert.equal(second.outcome, 'gave-up');
  assert.equal(second.reason, 'sonar ERROR after retry');
  assert.equal(fixCalls, 0);
  assert.equal(fetchCalls, 0);
  assert.equal(run.sonar.calls.length, sonarCallsBefore);
  const prs = readPrs(run.world);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].state, 'closed');
  assert.ok(prs[0].closeComment.includes('new_duplicated_lines_density'));
  assert.ok(prs[0].closeComment.includes('86.7 > 3'));
  assert.deepEqual(remoteHeads(run.world.remoteDir), ['main']);
  assert.equal(fs.existsSync(run.triage.worktree), false);
  const after = run.ledger.get(1);
  assert.equal(after.final, true);
  assert.equal(after.outcome, 'gave-up');
  assert.equal(after.gatekeeper.outcome, 'gave-up');
  assert.equal(after.gatekeeper.pending, false);
  assert.equal(after.gatekeeper.patch, patchPath);
  assert.deepEqual(after.gatekeeper.gateC.conditions, conditions);
});

test('cleanup --dry-run lists only gave-up draft PRs and does not change anything', async (t) => {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues: 1 });
  const ghDir = world.env.FAKE_GH_DIR;
  fs.mkdirSync(ghDir, { recursive: true });
  const prRecords = [
    {
      repo: 'Techkeyy/prettier',
      number: 1,
      head: 'replay/1',
      draft: true,
      state: 'open',
      url: 'https://github.com/Techkeyy/prettier/pull/1',
    },
    {
      repo: 'Techkeyy/prettier',
      number: 2,
      head: 'replay/2',
      draft: true,
      state: 'open',
      url: 'https://github.com/Techkeyy/prettier/pull/2',
    },
    {
      repo: 'Techkeyy/prettier',
      number: 3,
      head: 'replay/3',
      draft: false,
      state: 'open',
      url: 'https://github.com/Techkeyy/prettier/pull/3',
    },
    {
      repo: 'Techkeyy/prettier',
      number: 4,
      head: 'feature/other',
      draft: true,
      state: 'open',
      url: 'https://github.com/Techkeyy/prettier/pull/4',
    },
    {
      repo: 'Techkeyy/prettier',
      number: 5,
      head: 'replay/5',
      draft: true,
      state: 'open',
      url: 'https://github.com/Techkeyy/prettier/pull/5',
    },
  ];
  const ghFile = path.join(ghDir, 'gh.jsonl');
  fs.writeFileSync(
    ghFile,
    `${prRecords.map((record) => JSON.stringify(record)).join('\n')}\n`,
    'utf8',
  );
  git(world.forkDir, ['branch', 'replay/1']);
  git(world.forkDir, ['push', 'origin', 'replay/1']);
  git(world.forkDir, ['branch', 'replay/5']);
  git(world.forkDir, ['push', 'origin', 'replay/5']);
  const ledger = Ledger.load(world.env.REPLAY_STATE_DIR);
  ledger.upsert(1, {
    number: 1,
    outcome: 'gave-up',
    gatekeeper: { outcome: 'gave-up', reason: 'sonar timeout' },
  });
  ledger.upsert(2, {
    number: 2,
    outcome: 'pr-opened',
    gatekeeper: { outcome: 'pr-opened', reason: null },
  });
  ledger.upsert(3, {
    number: 3,
    outcome: 'gave-up',
    gatekeeper: { outcome: 'gave-up', reason: 'sonar timeout' },
  });
  ledger.upsert(4, {
    number: 4,
    outcome: 'gave-up',
    gatekeeper: { outcome: 'gave-up', reason: 'sonar timeout' },
  });
  ledger.upsert(5, {
    number: 5,
    gatekeeper: {
      outcome: 'gave-up',
      reason: 'gate c failed after 2 attempts (retry made no source change)',
      gateC: {
        status: 'ERROR',
        conditions: [
          {
            metricKey: 'new_duplicated_lines_density',
            actualValue: '86.7',
            comparator: 'GT',
            errorThreshold: '3',
          },
        ],
      },
    },
  });
  const childEnv = { ...process.env, ...world.env };
  const dry = spawnSync(process.execPath, [BIN, 'cleanup', '--dry-run'], {
    cwd: dir,
    env: childEnv,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(dry.status, 0, `${dry.stderr}\n${dry.stdout}`);
  const wouldLines = dry.stdout
    .split(/\r?\n/)
    .filter((line) => line.startsWith('would close '));
  assert.equal(wouldLines.length, 2, dry.stdout);
  assert.ok(wouldLines.some((line) => line.startsWith('would close #1 ')));
  assert.ok(wouldLines.some((line) => line.startsWith('would close #5 ')));
  assert.ok(wouldLines.every((line) => !line.includes('#2') && !line.includes('#3') && !line.includes('#4')));
  assert.match(dry.stdout, /cleanup: 2 draft PRs would be closed \(dry run\)/);
  const readRecords = () =>
    fs
      .readFileSync(ghFile, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line));
  assert.ok(readRecords().every((record) => record.state === 'open' && !record.closeComment));
  assert.ok(remoteHeads(world.remoteDir).includes('replay/1'));
  assert.ok(remoteHeads(world.remoteDir).includes('replay/5'));

  const real = spawnSync(process.execPath, [BIN, 'cleanup'], {
    cwd: dir,
    env: childEnv,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(real.status, 0, `${real.stderr}\n${real.stdout}`);
  assert.match(real.stdout, /^closed #1 /m);
  assert.match(real.stdout, /^closed #5 /m);
  assert.match(real.stdout, /cleanup: 2 closed, 0 failed/);
  const afterRecords = readRecords();
  const byNumber = new Map(afterRecords.map((record) => [Number(record.number), record]));
  assert.equal(byNumber.get(1).state, 'closed');
  assert.ok(byNumber.get(1).closeComment.includes('sonar timeout'));
  assert.equal(byNumber.get(5).state, 'closed');
  assert.ok(byNumber.get(5).closeComment.includes('new_duplicated_lines_density'));
  assert.ok(byNumber.get(5).closeComment.includes('86.7 > 3'));
  assert.equal(byNumber.get(2).state, 'open');
  assert.equal(byNumber.get(3).state, 'open');
  assert.equal(byNumber.get(4).state, 'open');
  const heads = remoteHeads(world.remoteDir);
  assert.equal(heads.includes('replay/1'), false);
  assert.equal(heads.includes('replay/5'), false);
  assert.ok(heads.includes('main'));
});
