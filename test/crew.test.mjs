import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { buildFakeWorld } from '../src/fakeworld.mjs';
import { startFakeSonar } from '../src/fakes/sonar-server.mjs';
import { Ledger } from '../src/ledger.mjs';
import { createLogger } from '../src/log.mjs';
import {
  TOOL_JOURNAL_STATUS,
  createCrew,
  groundedNote,
  guardNotesProvider,
  issueWorkflow,
  notesAgentSpec,
  notesModel,
  getNotesSource,
} from '../src/night.mjs';
import { ROLE_TOOL_NAMES, buildFacts, cooldownIfNeeded, createRoleTools } from '../src/roles.mjs';

const NIGHT = '2026-12-22';

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-crew-'));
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

async function setup(t, { issues = 2, sonar = true, hooks, model, envExtra = {}, prepare } = {}) {
  const dir = makeTmp(t);
  const world = buildFakeWorld(dir, { issues });
  const preparedEnv = typeof prepare === 'function' ? prepare(world, dir) || {} : {};
  let sonarServer = null;
  const sonarPullRequests = {};
  for (let i = 1; i <= issues; i += 1) sonarPullRequests[String(i)] = ['OK'];
  if (sonar) {
    sonarServer = await startFakeSonar({
      pullRequests: sonarPullRequests,
      ghDir: world.env.FAKE_GH_DIR,
      remoteDir: world.remoteDir,
    });
    t.after(() => sonarServer.close());
  }
  const sonarEnv = sonar
    ? {
        SONAR_HOST_URL: sonarServer.url,
        SONAR_TOKEN: 'test-token',
        SONAR_FORK_PROJECT: 'Techkeyy_prettier',
        REPLAY_SONAR_POLL: '1',
        REPLAY_SONAR_TIMEOUT: '5',
      }
    : {};
  const env = {
    ...world.env,
    ...sonarEnv,
    FAKE_TIRION_SLEEP_MS_FIRST: '0',
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
    ...preparedEnv,
    ...envExtra,
  };
  setEnv(t, env);
  const config = loadConfig(env);
  const ledger = Ledger.load(config.stateDir);
  const runsDir = path.join(world.dir, 'runs');
  const log = createLogger({ dir: runsDir, night: NIGHT, quiet: true });
  const rawIssues = JSON.parse(fs.readFileSync(world.issuesFile, 'utf8'));
  const crew = createCrew({
    config,
    ledger,
    log,
    env,
    model,
    ghIssues: rawIssues,
    latestPrettier: {},
    night: NIGHT,
    runsDir,
    hooks,
  });
  return { dir, world, sonarServer, env, config, ledger, runsDir, log, rawIssues, crew };
}

test('processIssue runs the whole crew for two issues, checkpoints before each role, and opens both PRs', async (t) => {
  const roleStarts = [];
  let setupRef = null;
  const hooks = {
    onRoleStart({ n, role }) {
      const checkpointPath = path.join(setupRef.config.stateDir, 'checkpoints', `${n}.json`);
      let parsed = null;
      if (fs.existsSync(checkpointPath)) {
        parsed = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
      }
      roleStarts.push({
        n,
        role,
        exists: fs.existsSync(checkpointPath),
        next: parsed && parsed.checkpoint ? parsed.checkpoint.nextNodeIds : null,
        phase: parsed && parsed.checkpoint ? parsed.checkpoint.phase : null,
      });
    },
  };
  const ctx = await setup(t, { issues: 2, hooks });
  setupRef = ctx;

  for (const issue of ctx.rawIssues) {
    const result = await ctx.crew.processIssue(issue);
    assert.equal(result.n, issue.number);
    assert.equal(result.outcome, 'pr-opened');
  }

  assert.equal(getNotesSource(), 'template');
  assert.equal(ctx.crew.notesSource, 'template');
  assert.equal(ctx.crew.toolJournal, 'file');
  assert.match(TOOL_JOURNAL_STATUS, /file/);
  assert.ok(fs.existsSync(ctx.crew.journalPath));

  const prs = readPrs(ctx.world);
  assert.equal(prs.length, 2);
  assert.ok(prs.some((pr) => pr.head === 'replay/1' && pr.url.includes('/pull/')));
  assert.ok(prs.some((pr) => pr.head === 'replay/2' && pr.url.includes('/pull/')));

  const ledger = Ledger.load(ctx.config.stateDir);
  for (const issue of ctx.rawIssues) {
    const record = ledger.get(issue.number);
    assert.equal(record.final, true);
    assert.equal(record.outcome, 'pr-opened');
    assert.equal(record.verdict, 'still-broken');
    for (const stage of ['replayer', 'triager', 'fixer', 'gatekeeper']) {
      assert.equal(record.stages[stage].status, 'done', `${stage} for #${issue.number}`);
    }
    assert.equal(record.gatekeeper.gateA.ok, true);
    assert.equal(record.gatekeeper.gateC.status, 'OK');
    assert.match(record.note, /\(template note: no model key\)/);
    assert.match(
      record.facts,
      new RegExp(
        `Issue ${issue.number}: gate a \\(reporter's expected output\\): passed\\. gate b \\(existing tests\\): \\d+/\\d+ passed\\. gate c \\(SonarQube\\): OK\\.`,
      ),
    );
    assert.match(record.facts, /PR Techkeyy\/prettier#\d+/);
    assert.match(record.facts, /Tirion sessions sess_fake_/);
    assert.match(record.facts, /Sonar issues on this PR/);
    for (const role of ROLE_TOOL_NAMES) {
      assert.ok(record.summaries[role], `missing summary ${role}`);
      assert.equal(typeof record.summaries[role].facts, 'string');
      assert.ok(record.summaries[role].facts.trim().length > 0, `${role} facts empty`);
    }

    const checkpointPath = path.join(ctx.config.stateDir, 'checkpoints', `${issue.number}.json`);
    assert.ok(fs.existsSync(checkpointPath));
    const saved = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
    assert.equal(saved.n, issue.number);
    assert.equal(typeof saved.workflowRunId, 'string');
    assert.equal(typeof saved.savedAt, 'string');
    assert.equal(typeof saved.checkpoint, 'object');
    assert.equal(saved.checkpoint.phase, 'finished');
  }

  // Every role saw a checkpoint on disk, and that checkpoint was the one that
  // scheduled the role that is about to start (input -> replayer, ...).
  for (const issue of ctx.rawIssues) {
    for (const role of ROLE_TOOL_NAMES) {
      const entry = roleStarts.find((item) => item.n === issue.number && item.role === role);
      assert.ok(entry, `missing role start ${role} #${issue.number}`);
      assert.equal(entry.exists, true, `no checkpoint before ${role} #${issue.number}`);
      assert.ok(
        Array.isArray(entry.next) && entry.next.includes(role),
        `checkpoint before ${role} #${issue.number} next=${JSON.stringify(entry.next)}`,
      );
    }
  }

  const logText = fs.readFileSync(ctx.log.path, 'utf8');
  assert.ok(logText.includes('notes: DeepSeek not configured (no DEEPSEEK_API_KEY) or disabled, using the scripted template model'));
  assert.match(logText, /replayer #1 still-broken \(prettier \d/);
  assert.match(logText, /triager #1 failing test ready/);
  assert.match(logText, /gatekeeper #1 PASS tests \d+\/\d+, sonar OK, PR Techkeyy\/prettier#\d+/);
  assert.match(logText, /notes #1 Issue 1: gate a \(reporter's expected output\): passed/);
  assert.match(logText, /notes #2 Issue 2: gate a \(reporter's expected output\): passed/);
});

test('role tools are exactly the four roles with clear descriptions', (t) => {
  const dir = makeTmp(t);
  const ctx = {
    config: loadConfig({ REPLAY_STATE_DIR: path.join(dir, 'state') }),
    ledger: Ledger.load(path.join(dir, 'state')),
    log: {},
    progress: { n: null, role: null, attempt: null, since: null },
    loadIssue() {
      throw new Error('not called');
    },
  };
  const tools = createRoleTools(ctx);
  assert.equal(tools.length, 4);
  assert.deepEqual(
    tools.map((item) => item.name),
    ['replayer', 'triager', 'fixer', 'gatekeeper'],
  );
  for (const definition of tools) {
    assert.ok(definition.description.length > 30);
    assert.ok(
      definition.description.toLowerCase().includes(definition.name),
      `${definition.name} description should mention the role`,
    );
    assert.equal(definition.inputSchema.type, 'object');
    assert.ok(definition.inputSchema.properties.n);
    assert.deepEqual(definition.inputSchema.required, ['n']);
    assert.equal(typeof definition.execute, 'function');
  }
  assert.equal(ROLE_TOOL_NAMES.length, 4);
  assert.equal(issueWorkflow({ id: 'template' }).id, 'replay-issue');
});

test('a non-still-broken issue ends final with fixer and gatekeeper skipped', async (t) => {
  const ctx = await setup(t, { issues: 1, sonar: false });
  const issue = { ...ctx.rawIssues[0] };
  issue.body = issue.body.replace(
    '**Output:**\n```babel\nconst v1 = { b: 1 };',
    '**Output:**\n```babel\nconst v1 = { NOT_WHAT_PRETTIER_PRINTS };',
  );
  const result = await ctx.crew.processIssue(issue);
  assert.notEqual(result.outcome, 'pr-opened');
  assert.ok(['unclear', 'fixed'].includes(result.status) || ['unclear', 'fixed'].includes(result.outcome));

  const record = Ledger.load(ctx.config.stateDir).get(1);
  assert.equal(record.final, true);
  assert.notEqual(record.verdict, 'still-broken');
  assert.equal(record.stages.replayer.status, 'done');
  assert.equal(record.stages.triager.status, 'skipped');
  assert.equal(record.stages.fixer.status, 'skipped');
  assert.equal(record.stages.gatekeeper.status, 'skipped');
  assert.equal(record.fixer, undefined);
  assert.equal(readPrs(ctx.world).length, 0);
  assert.equal(typeof record.note, 'string');
  assert.ok(record.note.length > 0);

  const logText = fs.readFileSync(ctx.log.path, 'utf8');
  assert.match(logText, /replayer #1 (unclear|fixed) \(prettier /);
  assert.match(logText, /triager #1 skipped /);
  assert.match(logText, /fixer #1 skipped /);
  assert.match(logText, /gatekeeper #1 skipped /);
  assert.match(logText, /notes #1 /);
});

test('groundedNote rejects invented numbers and ids, and accepts facts-backed notes', () => {
  const facts =
    "Issue 18653: gate a (reporter's expected output): passed. gate b (existing tests): 26392/26392 passed. gate c (SonarQube): OK. PR Techkeyy/prettier#3. Tirion sessions sess_a, sess_b.\nSonar issues on this PR:\n- none";
  const good =
    'Issue 18653: gate a (reporter\'s expected output): passed; gate b (existing tests): 26392/26392 passed; PR Techkeyy/prettier#3 (sess_a).';
  assert.equal(groundedNote(good, facts), good);
  assert.equal(groundedNote('It fixed 999 issues.', facts), facts);
  assert.equal(groundedNote('Sessions sess_invented passed.', facts), facts);
  assert.equal(groundedNote('See #42 for details.', facts), facts);
  assert.equal(groundedNote('', facts), facts);
  assert.equal(groundedNote(null, facts), facts);
});

test('notesAgentSpec, notesModel and template replies follow the no-key contract', () => {
  const spec = notesAgentSpec({ id: 'deepseek' });
  assert.equal(spec.id, 'gatekeepers-note');
  assert.equal(spec.name, "Gatekeeper's note");
  assert.equal(
    spec.instructions,
    'Write one or two plain sentences saying what happened to this issue. Copy every number and id exactly from the facts; do not add any number that is not in the facts.',
  );
  assert.equal(spec.model, 'deepseek');
  assert.deepEqual(spec.tools, []);

  const template = notesModel({}, { REPLAY_NO_LLM: '1', DEEPSEEK_API_KEY: 'sk-fake' });
  assert.equal(template.id, 'template');
  assert.equal(getNotesSource(), 'template');

  const deepseek = notesModel({}, { DEEPSEEK_API_KEY: 'sk-fake-not-real' });
  assert.equal(deepseek.id, 'deepseek');
  assert.equal(getNotesSource(), 'deepseek');
  // Reset the module-level binding for other readers in this process.
  notesModel({}, {});
  assert.equal(getNotesSource(), 'template');
});

test('template model writes a fact-backed sentence tagged as a template note', async () => {
  const model = notesModel({}, { REPLAY_NO_LLM: '1' });
  const facts =
    "Issue 7: gate a (reporter's expected output): passed. gate b (existing tests): 3/3 passed. gate c (SonarQube): OK.\nSonar issues on this PR:\n- none";
  const reply = await model.generate({
    agent: notesAgentSpec(model),
    messages: [
      { role: 'system', content: 'instructions' },
      { role: 'user', content: `Facts: ${facts}` },
    ],
    tools: [],
    modalities: ['text'],
  });
  assert.equal(reply.content, `${facts} (template note: no model key)`);
  assert.ok(reply.content.includes("gate a (reporter's expected output): passed"));
  assert.ok(reply.content.includes('gate b (existing tests): 3/3 passed'));
  assert.ok(reply.content.includes('gate c (SonarQube): OK'));
});

test('buildFacts labels each gate and lists Sonar issues with the known snapshot-test tag', () => {
  const facts = buildFacts(18653, {
    outcome: 'pr-opened',
    gateA: { ok: true, detail: 'matched' },
    gateB: { ok: true, tests: { passed: 1514, total: 1514 }, suites: ['tests/format/js'] },
    gateC: {
      status: 'OK',
      issues: [
        {
          rule: 'javascript:S2187',
          severity: 'MAJOR',
          message: 'Add at least one test',
          file: 'tests/format/js/replay-18653/format.test.js',
          line: 1,
        },
        {
          rule: 'typescript:S1481',
          severity: 'MINOR',
          message: 'Remove unused variable',
          file: 'src/a.ts',
          line: 7,
        },
      ],
    },
    prUrl: 'https://github.com/Techkeyy/prettier/pull/3',
    sessions: [{ attempt: 1, sessionId: 'sess_a' }],
  });
  assert.ok(facts.includes("gate a (reporter's expected output): passed. gate b (existing tests): 1514/1514 passed. gate c (SonarQube): OK."));
  assert.ok(facts.includes('Sonar issues on this PR'));
  assert.ok(facts.includes("known: Prettier's snapshot-test convention, not a real smell"));
  const untaggedLine = facts.split('\n').find((line) => line.includes('Remove unused variable'));
  assert.ok(untaggedLine);
  assert.equal(untaggedLine.includes('known:'), false);
});

test('buildFacts renders gate c not-reached when gate a or b failed', () => {
  const facts = buildFacts(18654, {
    outcome: 'gave-up',
    attempts: 2,
    gateA: { ok: true, detail: 'matched' },
    gateB: { ok: false, tests: { passed: 2611, total: 2619 }, suites: ['tests/format/markdown'] },
    gateC: { status: 'not-reached', url: null },
    reason: 'gate b failed after 2 attempts (retry made no source change): tests/format/markdown',
  });
  assert.ok(
    facts.includes(
      "gate a (reporter's expected output): passed. gate b (existing tests): 2611/2619 passed. gate c (SonarQube): not-reached.",
    ),
  );
  assert.ok(facts.includes('Outcome: gave-up'));
  assert.ok(facts.includes('retry made no source change'));
});

test('cooldownIfNeeded waits only after the first attempt and logs the wait', async () => {
  const slept = [];
  const lines = [];
  const nowValue = 1_000_000;
  const state = {
    attempts: 1,
    lastEndedAt: nowValue - 59_000,
    now: () => nowValue,
    sleep: async (ms) => slept.push(ms),
    log: { info: (message, fields) => lines.push({ message, fields }) },
  };
  const waited = await cooldownIfNeeded({ cooldownSec: 60 }, state);
  assert.equal(waited, 1000);
  assert.deepEqual(slept, [1000]);
  assert.equal(lines[0].message, 'cooldown 1s before next attempt');

  const firstSleeps = [];
  const first = await cooldownIfNeeded(
    { cooldownSec: 60 },
    { attempts: 0, lastEndedAt: null, sleep: async (ms) => firstSleeps.push(ms) },
  );
  assert.equal(first, 0);
  assert.deepEqual(firstSleeps, []);

  const zeroSleeps = [];
  const zero = await cooldownIfNeeded(
    { cooldownSec: 0 },
    {
      attempts: 3,
      lastEndedAt: nowValue,
      now: () => nowValue,
      sleep: async (ms) => zeroSleeps.push(ms),
    },
  );
  assert.equal(zero, 0);
  assert.deepEqual(zeroSleeps, []);
});

test('a DeepSeek note failure falls back to ledger facts with a WARN and never logs the key', async (t) => {
  const secret = 'fake-deepseek-key-value';
  const failingModel = {
    id: 'deepseek',
    supports: ['text'],
    async generate() {
      throw new Error(`401 unauthorized for ${secret}`);
    },
  };
  const ctx = await setup(t, {
    issues: 1,
    sonar: false,
    model: failingModel,
    envExtra: { DEEPSEEK_API_KEY: secret, REPLAY_NO_LLM: '0' },
  });
  const issue = { ...ctx.rawIssues[0] };
  issue.body = issue.body.replace(
    '**Output:**\n```babel\nconst v1 = { b: 1 };',
    '**Output:**\n```babel\nconst v1 = { NOT_WHAT_PRETTIER_PRINTS };',
  );
  const result = await ctx.crew.processIssue(issue);
  assert.notEqual(result.outcome, 'pr-opened');
  const record = Ledger.load(ctx.config.stateDir).get(1);
  assert.equal(record.final, true);
  assert.equal(record.note, record.facts);

  const logText = fs.readFileSync(ctx.log.path, 'utf8');
  const jsonl = fs.readFileSync(ctx.log.jsonlPath, 'utf8');
  assert.ok(logText.includes('notes: using DeepSeek deepseek-chat'));
  assert.match(logText, /WARN notes: DeepSeek call failed, using ledger facts instead: 401 unauthorized for \[redacted\]/);
  assert.equal(logText.includes(secret), false);
  assert.equal(jsonl.includes(secret), false);
  const warnEntries = jsonl
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.level === 'warn');
  assert.equal(warnEntries.length, 1);
  assert.equal(warnEntries[0].event, 'notes-warn');
});

test('every skip summary carries non-empty facts and empty facts never call the notes model', async (t) => {
  const ctx = await setup(t, { issues: 1, sonar: false });
  const issue = { ...ctx.rawIssues[0] };
  issue.body = issue.body.replace(
    '**Output:**\n```babel\nconst v1 = { b: 1 };',
    '**Output:**\n```babel\nconst v1 = { NOT_WHAT_PRETTIER_PRINTS };',
  );
  await ctx.crew.processIssue(issue);
  const record = Ledger.load(ctx.config.stateDir).get(1);
  for (const role of ROLE_TOOL_NAMES) {
    assert.ok(record.summaries[role], `missing summary ${role}`);
    assert.equal(typeof record.summaries[role].facts, 'string');
    assert.ok(record.summaries[role].facts.trim().length > 0, `${role} facts empty`);
  }
  assert.match(record.summaries.gatekeeper.facts, /Issue 1:/);

  let calls = 0;
  const provider = {
    id: 'spy',
    supports: ['text'],
    async generate() {
      calls += 1;
      return { content: 'called model' };
    },
  };
  const guarded = guardNotesProvider(provider, {
    getFallback: () => 'Issue 1: ledger-derived sentence',
  });
  const emptyReply = await guarded.generate({
    messages: [{ role: 'user', content: 'Facts: ' }],
  });
  assert.equal(emptyReply.content, 'Issue 1: ledger-derived sentence');
  assert.equal(calls, 0);
  const normalReply = await guarded.generate({
    messages: [{ role: 'user', content: 'Facts: Issue 1: tests 1/1' }],
  });
  assert.equal(normalReply.content, 'called model');
  assert.equal(calls, 1);
});

test('a gatekeeper error is not replayed by the Omega tool journal on the next processIssue', async (t) => {
  const roleCounts = {};
  const hooks = {
    onRoleStart({ role }) {
      roleCounts[role] = (roleCounts[role] || 0) + 1;
    },
  };
  const ctx = await setup(t, {
    issues: 1,
    hooks,
    prepare(world, dir) {
      const wrapper = path.join(dir, 'gh-wrapper.mjs');
      const counterFile = path.join(dir, 'gh-wrapper-count.txt');
      const source = [
        "import { spawnSync } from 'node:child_process';",
        "import fs from 'node:fs';",
        'const args = process.argv.slice(2);',
        'const counterFile = process.env.TEST_GH_WRAPPER_STATE;',
        "if (args[0] === 'pr' && args[1] === 'create') {",
        '  let count = 0;',
        "  try { count = Number(fs.readFileSync(counterFile, 'utf8')) || 0; } catch { count = 0; }",
        '  count += 1;',
        "  fs.writeFileSync(counterFile, String(count), 'utf8');",
        '  if (count === 1) {',
        "    process.stderr.write('simulated pr create failure\\n');",
        '    process.exit(1);',
        '  }',
        '}',
        'const result = spawnSync(process.execPath, [process.env.TEST_REAL_GH, ...args], {',
        '  stdio: "inherit", env: process.env, windowsHide: true,',
        '});',
        'process.exit(result.status ?? 1);',
        '',
      ].join('\n');
      fs.writeFileSync(wrapper, source, 'utf8');
      return {
        REPLAY_GH_BIN: wrapper,
        TEST_GH_WRAPPER_STATE: counterFile,
        TEST_REAL_GH: world.env.REPLAY_GH_BIN,
      };
    },
  });

  const first = await ctx.crew.processIssue(ctx.rawIssues[0]);
  assert.equal(first.outcome, 'error');
  const afterFirst = Ledger.load(ctx.config.stateDir).get(1);
  assert.equal(afterFirst.final, false);
  assert.equal(afterFirst.stages.gatekeeper.status, 'failed');
  assert.match(afterFirst.facts, /the gatekeeper stopped with an error: /);
  assert.ok(afterFirst.note.includes('the gatekeeper stopped with an error'));
  assert.equal(roleCounts.gatekeeper, 1);
  const tirionCounterFile = path.join(ctx.env.FAKE_TIRION_DIR, 'counter.txt');
  assert.equal(fs.readFileSync(tirionCounterFile, 'utf8'), '1');
  const checkpointPath = path.join(ctx.config.stateDir, 'checkpoints', '1.json');
  const firstCheckpoint = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
  assert.equal(typeof firstCheckpoint.journalRunId, 'string');

  const second = await ctx.crew.processIssue(ctx.rawIssues[0]);
  assert.equal(second.outcome, 'pr-opened');
  assert.equal(roleCounts.gatekeeper, 2);
  assert.equal(fs.readFileSync(tirionCounterFile, 'utf8'), '1');
  assert.equal(readPrs(ctx.world).length, 1);
  const afterSecond = Ledger.load(ctx.config.stateDir).get(1);
  assert.equal(afterSecond.final, true);
  assert.equal(afterSecond.outcome, 'pr-opened');
  assert.equal(afterSecond.stages.gatekeeper.status, 'done');
  const secondCheckpoint = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
  assert.notEqual(secondCheckpoint.journalRunId, firstCheckpoint.journalRunId);
});
