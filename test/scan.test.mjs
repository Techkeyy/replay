import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/replay.mjs', import.meta.url));
const REAL_PRETTIER_PACKAGE = fileURLToPath(new URL('../node_modules/prettier/package.json', import.meta.url));
const REAL_PRETTIER_INDEX_URL = pathToFileURL(
  fileURLToPath(new URL('../node_modules/prettier/index.mjs', import.meta.url)),
).href;
const FIXTURE_DIR = new URL('./fixtures/issues/', import.meta.url);

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-scan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function loadFixtures() {
  return fs
    .readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(new URL(f, FIXTURE_DIR), 'utf8')));
}

function writeFakeNpm(dir) {
  const scriptPath = path.join(dir, 'fake-npm.mjs');
  const script = `import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const spec = args.find((a) => a.startsWith('prettier@'));
if (!spec) {
  console.error('missing prettier@ spec');
  process.exit(1);
}
const version = spec.slice('prettier@'.length);
const prefixIndex = args.indexOf('--prefix');
const prefix = prefixIndex === -1 ? null : args[prefixIndex + 1];
if (!prefix) {
  console.error('missing --prefix');
  process.exit(1);
}
const target = path.join(prefix, 'node_modules', 'prettier');
fs.mkdirSync(target, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(${JSON.stringify(REAL_PRETTIER_PACKAGE)}, 'utf8'));
pkg.version = version;
fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(pkg, null, 2));
const lines = [
  'import real from ' + JSON.stringify(${JSON.stringify(REAL_PRETTIER_INDEX_URL)}) + ';',
  'export const version = ' + JSON.stringify(version) + ';',
  'export function format(text, options) { return real.format(text, options); }',
  'export default { version, format };',
  '',
];
fs.writeFileSync(path.join(target, 'index.mjs'), lines.join('\\n'));
`;
  fs.writeFileSync(scriptPath, script);
  if (process.platform === 'win32') {
    const wrapper = path.join(dir, 'fake-npm.cmd');
    fs.writeFileSync(wrapper, `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`);
    return wrapper;
  }
  const wrapper = path.join(dir, 'fake-npm');
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`);
  fs.chmodSync(wrapper, 0o755);
  return wrapper;
}

function parseCounts(stdout) {
  const pick = (label) => {
    const m = new RegExp(`^\\s*${label}:\\s+(\\d+)`, 'm').exec(stdout);
    assert.ok(m, `missing "${label}" in scan output:\n${stdout}`);
    return Number(m[1]);
  };
  return {
    fixed: pick('fixed'),
    stillBroken: pick('still-broken'),
    unclear: pick('unclear'),
    notReplayable: pick('not-replayable'),
    notChecked: pick('not-checked'),
  };
}

function runScan(cwd, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  if (!('REPLAY_ISSUES_FILE' in extraEnv)) delete env.REPLAY_ISSUES_FILE;
  if (!('REPLAY_GH_BIN' in extraEnv)) delete env.REPLAY_GH_BIN;
  return spawnSync(process.execPath, [BIN, 'scan'], { cwd, env, encoding: 'utf8' });
}

test('scan replays fixtures, writes ledger, and second run skips finished issues', (t) => {
  const dir = makeTmp(t);
  const stateDir = path.join(dir, 'state');
  const issues = loadFixtures();
  assert.equal(issues.length, 10);
  const issuesFile = path.join(dir, 'issues.json');
  fs.writeFileSync(issuesFile, JSON.stringify(issues));
  const env = {
    REPLAY_ISSUES_FILE: issuesFile,
    REPLAY_STATE_DIR: stateDir,
    REPLAY_NPM_BIN: writeFakeNpm(dir),
  };

  const first = runScan(dir, env);
  assert.equal(
    first.status,
    0,
    `first scan failed\nstdout:\n${first.stdout}\nstderr:\n${first.stderr}`,
  );
  const counts = parseCounts(first.stdout);
  const total =
    counts.fixed + counts.stillBroken + counts.unclear + counts.notReplayable + counts.notChecked;
  assert.equal(total, issues.length);
  assert.equal(counts.notChecked, 0);
  assert.ok(counts.notReplayable >= 1);

  const ledgerPath = path.join(stateDir, 'ledger.json');
  assert.ok(fs.existsSync(ledgerPath));
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.equal(ledger.version, 1);
  assert.equal(Object.keys(ledger.issues).length, issues.length);
  assert.equal(ledger.issues['20825'].status, 'not-replayable');
  assert.equal(ledger.issues['20825'].stages.replayer.status, 'skipped');
  for (const n of [17353, 18653, 20164, 20378, 20591, 20608, 20674, 20691, 20705]) {
    const record = ledger.issues[String(n)];
    assert.ok(record, `ledger missing issue ${n}`);
    assert.ok(
      ['fixed', 'still-broken', 'unclear'].includes(record.verdict),
      `issue ${n} verdict=${record.verdict} reason=${record.reason}`,
    );
    assert.equal(record.stages.replayer.status, 'done');
    assert.equal(typeof record.inputHash, 'string');
    assert.equal(record.inputHash.length, 64);
  }

  // 20378 is fixed on latest but the fake offline npm shim uses the latest
  // formatter for 3.9.10, which does not reproduce the reporter's Output.
  const issue20378 = ledger.issues['20378'];
  assert.equal(issue20378.verdict, 'unclear');
  assert.equal(issue20378.reason, "did not reproduce on reporter's version 3.9.10");
  assert.equal(issue20378.reporterVersion, '3.9.10');
  assert.equal(issue20378.reporterReproduced, false);
  assert.equal(issue20378.fixedOnLatest, null);
  assert.equal(issue20378.body, undefined);

  const logMatch = /^\s*log:\s+(.+)$/m.exec(first.stdout);
  assert.ok(logMatch, `missing log path in output:\n${first.stdout}`);
  const logPath = path.resolve(dir, logMatch[1].trim());
  assert.ok(fs.existsSync(logPath));
  const logBefore = fs.readFileSync(logPath, 'utf8');
  assert.equal(/replayer #\d+ skipped/.test(logBefore), false);

  const second = runScan(dir, env);
  assert.equal(
    second.status,
    0,
    `second scan failed\nstdout:\n${second.stdout}\nstderr:\n${second.stderr}`,
  );
  assert.deepEqual(parseCounts(second.stdout), counts);
  const logText = fs.readFileSync(logPath, 'utf8');
  const skippedLines = logText
    .split(/\r?\n/)
    .filter((line) => /replayer #\d+ skipped/.test(line));
  assert.equal(skippedLines.length, issues.length);
  for (const line of skippedLines) {
    assert.match(
      line,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z replayer #\d+ skipped/,
    );
  }
});

test('scan exits 3 with not-checked and writes no ledger when gh is unavailable', (t) => {
  const dir = makeTmp(t);
  const stateDir = path.join(dir, 'state');
  const result = runScan(dir, {
    REPLAY_GH_BIN: 'nonexistent-gh-binary-for-replay-test',
    REPLAY_STATE_DIR: stateDir,
  });
  assert.equal(
    result.status,
    3,
    `expected exit 3\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output, /not-checked/);
  assert.equal(fs.existsSync(path.join(stateDir, 'ledger.json')), false);
});
