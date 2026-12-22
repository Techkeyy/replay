import { test } from 'node:test';
import assert from 'node:assert/strict';
import prettier from 'prettier';
import { replay } from '../src/replayer.mjs';

test('replay uses the injected prettier module and returns output/secondOutput/version', async () => {
  let calls = 0;
  const seenOptions = [];
  const fake = {
    version: '9.9.9',
    format(text, options) {
      calls += 1;
      seenOptions.push(options);
      return text.trim().toUpperCase();
    },
  };
  const result = await replay({
    state: { content: '  hello  ', options: { parser: 'babel', singleQuote: true } },
    prettier: fake,
  });
  assert.deepEqual(result, {
    output: 'HELLO',
    secondOutput: 'HELLO',
    version: '9.9.9',
    error: null,
  });
  assert.equal(calls, 2);
  assert.equal(seenOptions[0].parser, 'babel');
  assert.equal(seenOptions[0].singleQuote, true);
});

test('replay catches a throwing fake prettier and never throws', async () => {
  const fake = {
    version: '9.9.9',
    format() {
      throw new Error('kaboom');
    },
  };
  const result = await replay({
    state: { content: 'x', options: { parser: 'babel' } },
    prettier: fake,
  });
  assert.equal(result.error, 'kaboom');
  assert.equal(result.output, null);
  assert.equal(result.secondOutput, null);
  assert.equal(result.version, '9.9.9');

  let calls = 0;
  const secondThrows = {
    version: '9.9.9',
    format(text) {
      calls += 1;
      if (calls === 2) throw new Error('second pass failed');
      return text;
    },
  };
  const partial = await replay({
    state: { content: 'x', options: { parser: 'babel' } },
    prettier: secondThrows,
  });
  assert.equal(partial.output, 'x');
  assert.equal(partial.secondOutput, null);
  assert.equal(partial.error, 'second pass failed');
});

test('replay with installed prettier formats a tiny JS snippet idempotently', async () => {
  const result = await replay({
    state: { content: 'const x=1', options: { parser: 'babel' } },
  });
  assert.equal(result.error, null);
  assert.equal(result.output, 'const x = 1;\n');
  assert.equal(result.secondOutput, result.output);
  assert.equal(result.version, prettier.version);
});
