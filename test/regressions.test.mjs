import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseIssue } from '../src/playground.mjs';
import { replay } from '../src/replayer.mjs';
import { computeVerdict } from '../src/verdict.mjs';

const FIXTURE_DIR = new URL('./fixtures/issues/', import.meta.url);
const loadFixture = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, FIXTURE_DIR), 'utf8'));

test('issue 20164 keeps range options on replay and is not fixed', async () => {
  const parsed = parseIssue(loadFixture(20164));
  assert.ok(parsed.state);
  assert.equal(parsed.state.options.rangeStart, 19);
  assert.equal(parsed.state.options.rangeEnd, 42);

  const result = await replay({ state: parsed.state });
  const verdict = computeVerdict({
    output: parsed.output,
    expected: parsed.expected,
    secondOutput: parsed.secondOutput,
    replay: result,
  });

  assert.notEqual(verdict.verdict, 'fixed');
  assert.ok(
    ['still-broken', 'unclear'].includes(verdict.verdict),
    `unexpected verdict ${verdict.verdict}: ${verdict.reason}`,
  );
});

test('issue 20378 extracts the Output block after prose between heading and fence', () => {
  const parsed = parseIssue(loadFixture(20378));
  assert.ok(parsed.output !== null, 'Output block should be extracted');
  assert.ok(parsed.output.includes(';async'));
  assert.ok(parsed.expected !== null);
  assert.ok(parsed.expected.includes('async () =>'));
});

test('missing Output block plus Expected matching replay is unclear, not fixed', () => {
  const verdict = computeVerdict({
    output: null,
    expected: 'const x = 1;',
    secondOutput: null,
    replay: { output: 'const x = 1;', secondOutput: 'const x = 1;' },
  });
  assert.equal(verdict.verdict, 'unclear');
  assert.equal(verdict.reason, 'no reported output to compare');
});

test('replay equal to Output and Expected is not fixed', () => {
  const verdict = computeVerdict({
    output: 'const x = 1;',
    expected: 'const x = 1;',
    secondOutput: null,
    replay: { output: 'const x = 1;', secondOutput: 'const x = 1;' },
  });
  assert.notEqual(verdict.verdict, 'fixed');
  assert.equal(verdict.verdict, 'still-broken');
});
