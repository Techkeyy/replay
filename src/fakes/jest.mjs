// Fake Jest CLI shared by tests and the drill.
// Usage: node src/fakes/jest.mjs <paths...> --maxWorkers=N [-u]
// Run with cwd = the fork worktree.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const update = args.includes('-u') || args.includes('--updateSnapshot');
const paths = args.filter((arg) => !arg.startsWith('-'));
const cwd = process.cwd();
const callLog = process.env.FAKE_JEST_CALL_LOG;
if (typeof callLog === 'string' && callLog.trim() !== '') {
  fs.mkdirSync(path.dirname(callLog), { recursive: true });
  fs.appendFileSync(callLog, `${process.argv.slice(2).join(' ')}\n`, 'utf8');
}

function snapshotLayout(inputName, inputText, outputText) {
  return [
    '// Jest Snapshot v1, https://jestjs.io/docs/snapshot-testing',
    '',
    `exports[\`${inputName} format 1\`] = \``,
    '====================================options=====================================',
    'parsers: ["babel"]',
    '=====================================input======================================',
    inputText,
    '',
    '=====================================output=====================================',
    outputText,
    '',
    '================================================================================',
    '`;',
    '',
  ].join('\n');
}

function readInput(dir) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    entries = [];
  }
  const inputName = entries.find((name) => name.startsWith('input.')) || 'input.js';
  const inputPath = path.join(dir, inputName);
  const inputText = fs.existsSync(inputPath) ? fs.readFileSync(inputPath, 'utf8') : '';
  return { inputName, inputText };
}

if (update) {
  for (const rel of paths) {
    const dir = path.resolve(cwd, rel);
    const { inputName, inputText } = readInput(dir);
    const snapshotDir = path.join(dir, '__snapshots__');
    fs.mkdirSync(snapshotDir, { recursive: true });
    fs.writeFileSync(
      path.join(snapshotDir, 'format.test.js.snap'),
      snapshotLayout(inputName, inputText, inputText.toUpperCase()),
      'utf8',
    );
  }
  const total = paths.length;
  console.log(`Tests:       ${total} passed, ${total} total`);
  process.exit(0);
}

// FAKE_JEST_FAMILY=fail makes every language-family run fail;
// fail-once fails the first family run only, tracked in FAKE_JEST_DIR.
let familyFailedOnce = false;
const familyMode = process.env.FAKE_JEST_FAMILY || '';
const hasFamilyPaths = paths.some(
  (rel) => !path.basename(path.normalize(rel)).startsWith('replay-'),
);
if (familyMode === 'fail-once' && hasFamilyPaths) {
  const stateDir = process.env.FAKE_JEST_DIR || path.join(os.tmpdir(), 'replay-fake-jest');
  fs.mkdirSync(stateDir, { recursive: true });
  const counterFile = path.join(stateDir, 'family-count.txt');
  let count = 0;
  try {
    count = Number(fs.readFileSync(counterFile, 'utf8')) || 0;
  } catch {
    count = 0;
  }
  if (count < 1) {
    familyFailedOnce = true;
    fs.writeFileSync(counterFile, '1', 'utf8');
  }
}

const failedPaths = [];
let familyFailPrinted = false;
for (const rel of paths) {
  const base = path.basename(path.normalize(rel));
  if (base.startsWith('replay-')) {
    if (!fs.existsSync(path.join(cwd, 'src', '.fixed'))) {
      let end = rel.length;
      while (end > 0 && rel[end - 1] === '/') end -= 1;
      failedPaths.push(`${rel.slice(0, end)}/format.test.js`);
    }
    continue;
  }
  if (familyMode === 'fail' || familyFailedOnce) {
    if (!familyFailPrinted) {
      failedPaths.push('tests/format/typescript/non-null/format.test.js');
      familyFailPrinted = true;
    }
  }
}

const total = paths.length;
const failed = failedPaths.length;
const passed = Math.max(0, total - failed);
for (const failedPath of failedPaths) console.log(`FAIL ${failedPath}`);
if (failed > 0) {
  console.log(`Tests:       ${failed} failed, ${passed} passed, ${total} total`);
  process.exit(1);
}
console.log(`Tests:       ${total} passed, ${total} total`);
process.exit(0);
