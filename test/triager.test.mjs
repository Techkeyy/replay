import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { ensureWorktree, removeWorktree, worktreePath } from '../src/gitops.mjs';
import { Ledger } from '../src/ledger.mjs';
import {
  SKIP_LABELS,
  isEligible,
  langFor,
  lineDiffSize,
  makeFormatTestJs,
  nonDefaultOptions,
  rankEligible,
  substituteSnapshotOutput,
  testFolderDigest,
  triageIssue,
} from '../src/triager.mjs';

const FIXTURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_SNAPSHOT = fs.readFileSync(
  path.join(FIXTURE_DIR, 'fixtures', 'sample-format.snap'),
  'utf8',
);
const FAKE_JEST = path.join(FIXTURE_DIR, 'fixtures', 'fake-jest.mjs');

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

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return String(result.stdout || '').trim();
}

function setupFork(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-triage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const forkDir = path.join(root, 'fork');
  const remoteDir = path.join(root, 'remote.git');
  const worktreesDir = path.join(root, 'worktrees');

  fs.mkdirSync(path.join(forkDir, 'tests', 'format', 'typescript'), { recursive: true });
  fs.mkdirSync(path.join(forkDir, 'node_modules'), { recursive: true });
  fs.mkdirSync(remoteDir, { recursive: true });
  fs.writeFileSync(path.join(forkDir, 'node_modules', 'marker.txt'), 'keep me');
  fs.writeFileSync(path.join(forkDir, '.gitignore'), 'node_modules/\n');
  fs.writeFileSync(
    path.join(forkDir, 'package.json'),
    JSON.stringify({ name: 'fake-prettier', private: true, type: 'module' }, null, 2) + '\n',
  );
  fs.writeFileSync(path.join(forkDir, 'tests', 'format', 'typescript', '.gitkeep'), '');

  git(forkDir, ['init', '-b', 'main']);
  git(forkDir, ['config', 'user.name', 'Replay Test']);
  git(forkDir, ['config', 'user.email', 'fork@example.com']);
  git(forkDir, ['add', '-A']);
  git(forkDir, ['commit', '-m', 'initial']);

  git(remoteDir, ['init', '--bare']);
  git(forkDir, ['remote', 'add', 'origin', remoteDir]);
  git(forkDir, ['push', 'origin', 'main']);

  const config = loadConfig({
    REPLAY_FORK_DIR: forkDir,
    REPLAY_WORKTREES_DIR: worktreesDir,
    REPLAY_BASE_REF: 'main',
    REPLAY_JEST_BIN: FAKE_JEST,
    REPLAY_MAX_WORKERS: '1',
    REPLAY_STATE_DIR: path.join(root, 'state'),
  });

  return { root, forkDir, remoteDir, worktreesDir, config };
}

function seedRecord(ledger, n, overrides = {}) {
  const record = {
    number: n,
    title: `issue ${n}`,
    labels: [],
    verdict: 'still-broken',
    status: 'still-broken',
    options: { parser: 'typescript', semi: false, printWidth: 40 },
    replayOutput: 'CONST X = 1',
    expected: 'const x = 1;',
    ...overrides,
  };
  ledger.upsert(n, record);
  return record;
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

function makeLedger(root) {
  return Ledger.load(path.join(root, 'state'));
}

test('SKIP_LABELS lists the four skip labels', () => {
  assert.deepEqual(SKIP_LABELS, [
    'status:needs discussion',
    'type:intended',
    'status:wontfix',
    'status:has pr',
  ]);
});

test('isEligible checks verdict, expected, skip labels, unstable and parser', () => {
  const base = {
    verdict: 'still-broken',
    expected: 'const x = 1;',
    labels: [],
    options: { parser: 'babel' },
  };
  assert.deepEqual(isEligible(base), { eligible: true });
  assert.equal(isEligible({ ...base, verdict: 'fixed' }).eligible, false);
  assert.equal(isEligible({ ...base, verdict: 'unclear' }).eligible, false);
  assert.equal(isEligible({ ...base, expected: '' }).eligible, false);
  assert.equal(isEligible({ ...base, expected: '   ' }).eligible, false);
  assert.equal(isEligible({ ...base, expected: null }).eligible, false);
  assert.equal(isEligible({ ...base, labels: ['Status:WontFix'] }).eligible, false);
  assert.equal(isEligible({ ...base, labels: [{ name: 'type:intended' }] }).eligible, false);
  assert.equal(isEligible({ ...base, labels: ['status:has pr'] }).eligible, false);
  assert.equal(isEligible({ ...base, labels: ['status:needs discussion'] }).eligible, false);
  assert.equal(isEligible({ ...base, labels: ['bug'] }).eligible, true);
  assert.equal(isEligible({ ...base, unstable: true }).eligible, true);
  assert.equal(isEligible({ ...base, options: {} }).eligible, true);
  assert.equal(isEligible({ ...base, options: undefined }).eligible, true);
  assert.deepEqual(isEligible({ ...base, options: { parser: 'unknown-parser' } }), {
    eligible: false,
    reason: 'unsupported parser unknown-parser',
  });
});

test('lineDiffSize computes LCS line differences', () => {
  assert.equal(lineDiffSize('a\nb\n', 'a\nb\n'), 0);
  assert.equal(lineDiffSize('a\r\nb\r\n', 'a\nb'), 0);
  assert.equal(lineDiffSize('a\nb\n', 'a\nc\n'), 2);
  assert.equal(lineDiffSize('a\nb', 'a\nb\nc'), 1);
  assert.equal(lineDiffSize('a\nb', 'x\ny'), 4);
  assert.equal(lineDiffSize(null, ''), 0);
  assert.equal(lineDiffSize('a', ''), 1);
});

test('rankEligible sorts by line diff, input length, then issue number', () => {
  const records = [
    { number: 5, expected: 'a\nb', replayOutput: 'a\nc', inputLength: 30 },
    { number: 2, expected: 'a\nb\nc', replayOutput: 'x\ny\nz', inputLength: 1 },
    { number: 4, expected: 'a\nb', replayOutput: 'a\nc', inputLength: 10 },
    { number: 3, expected: 'a\nb', replayOutput: 'a\nc', inputLength: 10 },
  ];
  const original = records.map((r) => r.number);
  const ranked = rankEligible(records).map((r) => r.number);
  assert.deepEqual(ranked, [3, 4, 5, 2]);
  assert.deepEqual(records.map((r) => r.number), original);
});

test('langFor maps parser names to directories and extensions', () => {
  assert.deepEqual(langFor('babel'), { dir: 'js', ext: '.js', parser: 'babel' });
  assert.deepEqual(langFor(undefined), { dir: 'js', ext: '.js', parser: 'babel' });
  assert.deepEqual(langFor('acorn'), { dir: 'js', ext: '.js', parser: 'acorn' });
  assert.deepEqual(langFor('babel-flow'), { dir: 'js', ext: '.js', parser: 'babel-flow' });
  assert.deepEqual(langFor('__vue_expression'), { dir: 'js', ext: '.js', parser: '__vue_expression' });
  assert.deepEqual(langFor('flow'), { dir: 'flow', ext: '.js', parser: 'flow' });
  assert.deepEqual(langFor('typescript'), { dir: 'typescript', ext: '.ts', parser: 'typescript' });
  assert.deepEqual(langFor('babel-ts'), { dir: 'typescript', ext: '.ts', parser: 'babel-ts' });
  assert.deepEqual(langFor('json'), { dir: 'json', ext: '.json', parser: 'json' });
  assert.deepEqual(langFor('json5'), { dir: 'json', ext: '.json5', parser: 'json5' });
  assert.deepEqual(langFor('jsonc'), { dir: 'json', ext: '.jsonc', parser: 'jsonc' });
  assert.deepEqual(langFor('yaml'), { dir: 'yaml', ext: '.yml', parser: 'yaml' });
  assert.deepEqual(langFor('markdown'), { dir: 'markdown', ext: '.md', parser: 'markdown' });
  assert.deepEqual(langFor('mdx'), { dir: 'mdx', ext: '.mdx', parser: 'mdx' });
  assert.deepEqual(langFor('angular'), { dir: 'angular', ext: '.component.html', parser: 'angular' });
  assert.deepEqual(langFor('lwc'), { dir: 'lwc', ext: '.html', parser: 'lwc' });
  assert.deepEqual(langFor('graphql'), { dir: 'graphql', ext: '.graphql', parser: 'graphql' });
  assert.deepEqual(langFor('glimmer'), { dir: 'handlebars', ext: '.hbs', parser: 'glimmer' });
  assert.equal(langFor('nope'), null);
});

test('nonDefaultOptions drops defaults, excluded keys and sorts keys', async () => {
  const options = {
    parser: 'typescript',
    filepath: 'x.ts',
    rangeStart: 0,
    rangeEnd: 5,
    printWidth: 80,
    tabWidth: 4,
    semi: false,
    singleQuote: false,
    trailingComma: 'all',
  };
  const result = nonDefaultOptions(options, fakePrettier);
  assert.deepEqual(result, { semi: false, tabWidth: 4 });
  assert.deepEqual(Object.keys(result), ['semi', 'tabWidth']);

  const asyncFake = { getSupportInfo: async () => fakePrettier.getSupportInfo() };
  const awaited = await nonDefaultOptions({ printWidth: 40, semi: true }, asyncFake);
  assert.deepEqual(awaited, { printWidth: 40 });
  assert.deepEqual(Object.keys(awaited), ['printWidth']);
});

test('makeFormatTestJs emits runFormatTest with optional options', () => {
  assert.equal(
    makeFormatTestJs('typescript', {}),
    'runFormatTest(import.meta, ["typescript"]);\n',
  );
  assert.equal(
    makeFormatTestJs('typescript', null),
    'runFormatTest(import.meta, ["typescript"]);\n',
  );
  assert.equal(
    makeFormatTestJs('babel', { printWidth: 40, semi: false }),
    'runFormatTest(import.meta, ["babel"], {"printWidth":40,"semi":false});\n',
  );
  assert.equal(
    makeFormatTestJs('babel', {
      printWidth: 40,
      plugins: ['data:text/javascript,globalThis.__pwned=1'],
      filepath: 'evil.ts',
    }),
    'runFormatTest(import.meta, ["babel"], {"printWidth":40});\n',
  );
});

test('substituteSnapshotOutput rewrites output section and escapes template literals', () => {
  const replaced = substituteSnapshotOutput(SAMPLE_SNAPSHOT, 'class A extends ({}).Foo {}\n');
  assert.ok(replaced);
  assert.ok(
    replaced.includes(
      '=====================================output=====================================\n' +
        'class A extends ({}).Foo {}\n\n' +
        '================================================================================\n`;',
    ),
  );
  assert.ok(!replaced.includes('class A extends {}.Foo {}'));
  assert.ok(replaced.startsWith('// Jest Snapshot v1'));

  const escaped = substituteSnapshotOutput(SAMPLE_SNAPSHOT, 'a`b\\c${d}   \n');
  assert.ok(escaped.includes('a\\`b\\\\c\\${d}\n\n===='));
  assert.equal(substituteSnapshotOutput('no marker here', 'x'), null);
  assert.equal(substituteSnapshotOutput('', 'x'), null);
});

test('triageIssue creates a failing snapshot test, records it and is idempotent', async (t) => {
  const env = setupFork(t);
  const ledger = makeLedger(env.root);
  const record = seedRecord(ledger, 101);
  const { lines, log } = makeLog();

  const result = await triageIssue({
    config: env.config,
    issue: 101,
    content: 'const x = 1',
    options: record.options,
    expected: record.expected,
    title: record.title,
    prettier: fakePrettier,
    ledger,
    log,
  });

  assert.equal(result.status, 'ready');
  assert.equal(result.branch, 'replay/101');
  assert.equal(result.worktree, worktreePath(env.config, 101));
  assert.equal(
    result.testDir,
    path.join(result.worktree, 'tests', 'format', 'typescript', 'replay-101'),
  );
  assert.equal(result.testMode, 'snapshot');
  assert.match(result.testDigest, /^[0-9a-f]{64}$/);
  assert.equal(result.failingProof.failed, 1);
  assert.match(result.failingProof.tail, /Tests: 1 failed, 1 total/);

  assert.equal(
    fs.readFileSync(path.join(result.testDir, 'input.ts'), 'utf8'),
    'const x = 1',
  );
  assert.equal(
    fs.readFileSync(path.join(result.testDir, 'format.test.js'), 'utf8'),
    'runFormatTest(import.meta, ["typescript"], {"printWidth":40,"semi":false});\n',
  );
  const snapshot = fs.readFileSync(
    path.join(result.testDir, '__snapshots__', 'format.test.js.snap'),
    'utf8',
  );
  assert.ok(
    snapshot.includes(
      '=====================================output=====================================\n' +
        'const x = 1;\n\n' +
        '================================================================================',
    ),
  );
  assert.ok(!snapshot.includes('CONST X = 1'));
  assert.ok(fs.existsSync(path.join(result.worktree, 'node_modules', 'marker.txt')));

  const saved = ledger.get(101);
  assert.equal(saved.stages.triager.status, 'done');
  assert.equal(saved.triage.status, 'ready');
  assert.equal(saved.triage.testMode, 'snapshot');
  assert.equal(saved.triage.testDir, result.testDir);
  assert.equal(saved.triage.testDigest, result.testDigest);
  assert.equal(saved.testDigest, result.testDigest);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].name, 'triager');
  assert.equal(
    lines[0].message,
    '#101 failing test ready (tests/format/typescript/replay-101, snapshot, fails on main)',
  );

  const again = await triageIssue({
    config: env.config,
    issue: 101,
    content: 'const x = 1',
    options: record.options,
    expected: record.expected,
    title: record.title,
    prettier: fakePrettier,
    ledger,
    log,
  });
  assert.equal(again.status, 'ready');
  assert.equal(again.testMode, 'snapshot');
  assert.equal(again.testDir, result.testDir);
  assert.equal(lines.length, 2);

  await removeWorktree(env.config, 101);
});

test('triageIssue marks an unexpectedly passing generated test unclear and removes the worktree', async (t) => {
  const env = setupFork(t);
  const ledger = makeLedger(env.root);
  seedRecord(ledger, 102, {
    options: { parser: 'typescript' },
    replayOutput: 'CONST X = 1',
    expected: 'CONST X = 1',
  });
  const { lines, log } = makeLog();

  const result = await triageIssue({
    config: env.config,
    issue: { number: 102, title: 'issue 102' },
    content: 'const x = 1',
    options: { parser: 'typescript' },
    expected: 'CONST X = 1',
    title: 'issue 102',
    prettier: fakePrettier,
    ledger,
    log,
  });

  assert.deepEqual(result, { status: 'unclear', reason: 'generated test passes on main' });
  assert.equal(fs.existsSync(worktreePath(env.config, 102)), false);
  assert.equal(git(env.forkDir, ['branch', '--list', 'replay/102']), '');
  assert.equal(
    fs.readFileSync(path.join(env.forkDir, 'node_modules', 'marker.txt'), 'utf8'),
    'keep me',
  );
  const saved = ledger.get(102);
  assert.equal(saved.verdict, 'unclear');
  assert.equal(saved.reason, 'generated test passes on main');
  assert.equal(saved.triage.status, 'unclear');
  assert.equal(saved.stages.triager.status, 'failed');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].message, '#102 unclear (generated test passes on main)');
});

test('triageIssue skips when the replay branch already exists without touching it', async (t) => {
  const env = setupFork(t);
  const ledger = makeLedger(env.root);
  seedRecord(ledger, 103);
  git(env.forkDir, ['branch', 'replay/103']);
  const beforeSha = git(env.forkDir, ['rev-parse', 'replay/103']);
  const { lines, log } = makeLog();

  const result = await triageIssue({
    config: env.config,
    issue: 103,
    content: 'const x = 1',
    options: { parser: 'typescript' },
    expected: 'const x = 1;',
    title: 'issue 103',
    prettier: fakePrettier,
    ledger,
    log,
  });

  assert.deepEqual(result, {
    status: 'skipped',
    reason: 'branch replay/103 already exists in the fork',
  });
  assert.equal(fs.existsSync(worktreePath(env.config, 103)), false);
  assert.equal(git(env.forkDir, ['rev-parse', 'replay/103']), beforeSha);
  const saved = ledger.get(103);
  assert.equal(saved.stages.triager.status, 'skipped');
  assert.equal(saved.triage.status, 'skipped');
  assert.equal(lines.length, 1);
});

test('triageIssue falls back to a plain test when snapshot scaffolding fails', async (t) => {
  const env = setupFork(t);
  const ledger = makeLedger(env.root);
  seedRecord(ledger, 104, { options: { parser: 'typescript', semi: false } });
  const { log } = makeLog();
  process.env.REPLAY_FAKE_JEST_SCAFFOLD_FAIL = '1';
  try {
    const result = await triageIssue({
      config: env.config,
      issue: 104,
      content: 'const x = 1',
      options: { parser: 'typescript', semi: false },
      expected: 'const x = 1;',
      title: 'issue 104',
      prettier: fakePrettier,
      ledger,
      log,
    });
    assert.equal(result.status, 'ready');
    assert.equal(result.testMode, 'plain');
    assert.equal(fs.existsSync(path.join(result.testDir, '__snapshots__')), false);
    const source = fs.readFileSync(path.join(result.testDir, 'format.test.js'), 'utf8');
    assert.ok(source.includes('import prettier from "../../../config/prettier-entry.js";'));
    assert.ok(!source.includes('runFormatTest'));
    assert.ok(source.includes('prettier.format(input, options)'));
    assert.equal(ledger.get(104).triage.testMode, 'plain');
    await removeWorktree(env.config, 104);
  } finally {
    delete process.env.REPLAY_FAKE_JEST_SCAFFOLD_FAIL;
  }
});

test('testFolderDigest hashes sorted paths and normalises CRLF to LF', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-digest-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\r\ntwo\r\n');
  fs.writeFileSync(path.join(root, 'nested', 'b.txt'), 'three\n');
  const digest = testFolderDigest(root);
  assert.match(digest, /^[0-9a-f]{64}$/);
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\n');
  assert.equal(testFolderDigest(root), digest);
  fs.writeFileSync(path.join(root, 'nested', 'b.txt'), 'four\n');
  assert.notEqual(testFolderDigest(root), digest);
  fs.renameSync(path.join(root, 'nested', 'b.txt'), path.join(root, 'nested', 'c.txt'));
  assert.notEqual(testFolderDigest(root), digest);
});

test('removeWorktree deletes the worktree but never the shared node_modules target', async (t) => {
  const env = setupFork(t);
  const ensured = await ensureWorktree(env.config, 555);
  assert.deepEqual(ensured, { ok: true, reused: false });
  const wt = worktreePath(env.config, 555);
  assert.equal(fs.readFileSync(path.join(wt, 'node_modules', 'marker.txt'), 'utf8'), 'keep me');

  await removeWorktree(env.config, 555);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(
    fs.readFileSync(path.join(env.forkDir, 'node_modules', 'marker.txt'), 'utf8'),
    'keep me',
  );
  assert.equal(git(env.forkDir, ['branch', '--list', 'replay/555']), '');
});
