// Tiny hermetic fake Jest used by test/triager.test.mjs.
// - with -u it writes a sample-layout snapshot whose output is input.toUpperCase()
// - without -u it fails when the snapshot output differs from input.toUpperCase()
// - for a plain (non-runFormatTest) test it simulates a scaffold crash with -u and
//   always reports one failed test without -u.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const update = args.includes('-u');
const testArg = args.find((arg) => !arg.startsWith('-'));
const testDir = path.resolve(process.cwd(), testArg || '');
const testFile = path.join(testDir, 'format.test.js');
const testSource = fs.existsSync(testFile) ? fs.readFileSync(testFile, 'utf8') : '';
const isPlain = !testSource.includes('runFormatTest');

if (isPlain) {
  if (update) {
    console.log('Test suite failed to run');
    console.log('Error: simulated formatter crash');
    process.exit(1);
  }
  console.log(`FAIL ${testArg}/format.test.js`);
  console.log('Tests: 1 failed, 1 total');
  process.exit(1);
}

let entries = [];
try {
  entries = fs.readdirSync(testDir);
} catch {
  entries = [];
}
const inputName = entries.find((name) => name.startsWith('input.')) || 'input.ts';
const input = fs.readFileSync(path.join(testDir, inputName), 'utf8');
const wrongOutput = input.toUpperCase();
const snapshotDir = path.join(testDir, '__snapshots__');
const snapshotFile = path.join(snapshotDir, 'format.test.js.snap');

function snapshotLayout(name, inputText, outputText) {
  return [
    '// Jest Snapshot v1, https://jestjs.io/docs/snapshot-testing',
    '',
    'exports[`' + name + ' format 1`] = `',
    '====================================options=====================================',
    'parsers: ["typescript"]',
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

if (update) {
  if (process.env.REPLAY_FAKE_JEST_SCAFFOLD_FAIL === '1') {
    console.log('Test suite failed to run');
    console.log('Error: simulated formatter crash while writing snapshot');
    process.exit(1);
  }
  fs.mkdirSync(snapshotDir, { recursive: true });
  fs.writeFileSync(snapshotFile, snapshotLayout(inputName, input, wrongOutput), 'utf8');
  console.log('Tests: 1 passed, 1 total');
  process.exit(0);
}

if (!fs.existsSync(snapshotFile)) {
  console.log(`FAIL ${testArg}/format.test.js`);
  console.log('Tests: 0 total');
  process.exit(1);
}

const lines = fs.readFileSync(snapshotFile, 'utf8').replace(/\r\n/g, '\n').split('\n');
const outputIndex = lines.findIndex((line) => /^=+output=+$/.test(line));
let closingIndex = -1;
for (let i = outputIndex + 1; i < lines.length; i++) {
  if (/^={80}$/.test(lines[i])) {
    closingIndex = i;
    break;
  }
}
let snapshotOutput = '';
if (outputIndex >= 0 && closingIndex > outputIndex) {
  const inner = lines.slice(outputIndex + 1, closingIndex);
  while (inner.length > 0 && inner[inner.length - 1] === '') inner.pop();
  snapshotOutput = inner.join('\n');
}
let actualEnd = wrongOutput.length;
while (actualEnd > 0 && wrongOutput[actualEnd - 1] === '\n') actualEnd -= 1;
const actual = wrongOutput.slice(0, actualEnd);
if (snapshotOutput === actual) {
  console.log('Tests: 1 passed, 1 total');
  process.exit(0);
}
console.log(`FAIL ${testArg}/format.test.js`);
console.log('Tests: 1 failed, 1 total');
process.exit(1);
