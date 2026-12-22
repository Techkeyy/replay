import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import lzString from 'lz-string';
import prettier from 'prettier';
import { decodePlaygroundLink } from '../src/playground.mjs';
import { replay, replayIssue } from '../src/replayer.mjs';

const FIXTURE_DIR = new URL('./fixtures/issues/', import.meta.url);
const loadFixture = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, FIXTURE_DIR), 'utf8'));

function fenced(text) {
  return `\`\`\`js\n${text}\n\`\`\``;
}

function makeIssueBody({
  version,
  stateContent = 'const x=1',
  inputContent = stateContent,
  output = 'const x=1',
  expected = 'const x = 1;',
  includeInput = true,
} = {}) {
  const payload = JSON.stringify({ content: stateContent, options: { parser: 'babel' } });
  const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  const header = version ? `**Prettier ${version}**\n` : '';
  const input = includeInput ? `**Input:**\n${fenced(inputContent)}\n\n` : '';
  return `${header}${link}\n\n${input}**Output:**\n${fenced(output)}\n\n**Expected output:**\n${fenced(expected)}\n`;
}

const fixedLatest = {
  version: '9.9.9',
  format() {
    return 'const x = 1;';
  },
};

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

test('replay of a hostile playground link never imports plugins or sets __pwned', async (t) => {
  delete globalThis.__pwned;
  t.after(() => {
    delete globalThis.__pwned;
  });
  const payload = JSON.stringify({
    content: 'const x=1',
    options: JSON.parse(
      '{"parser":"babel;globalThis.__pwned=1","plugins":["data:text/javascript,globalThis.__pwned=1"],"plugin":"evil","config":"evil","filepath":"file.ts","__proto__":{"polluted":true}}',
    ),
  });
  const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  const state = decodePlaygroundLink(link);
  assert.ok(state);

  const seen = [];
  await replay({
    state,
    prettier: {
      version: '9.9.9',
      format(text, options) {
        seen.push(options);
        return text;
      },
    },
  });
  assert.equal(seen.length, 2);
  for (const key of ['parser', 'plugins', 'plugin', 'config', '__proto__']) {
    assert.equal(Object.hasOwn(seen[0], key), false);
  }
  assert.equal(seen[0].filepath, 'file.js');
  assert.equal(globalThis.__pwned, undefined);

  const real = await replay({ state });
  assert.equal(real.error, null);
  assert.equal(globalThis.__pwned, undefined);
});

test('replay sanitizes options from older state records and never takes filepath', async () => {
  const seen = [];
  await replay({
    state: {
      content: 'const x=1',
      options: JSON.parse(
        '{"parser":"babel","plugins":["data:text/javascript,globalThis.__pwned=1"],"config":"evil","filepath":"evil.ts","printWidth":40}',
      ),
    },
    prettier: {
      version: '9.9.9',
      format(text, options) {
        seen.push(options);
        return text;
      },
    },
  });
  assert.equal(seen.length, 2);
  assert.equal(Object.hasOwn(seen[0], 'plugins'), false);
  assert.equal(Object.hasOwn(seen[0], 'config'), false);
  assert.equal(Object.hasOwn(seen[0], 'filepath'), false);
  assert.equal(seen[0].parser, 'babel');
  assert.equal(seen[0].printWidth, 40);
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

test('replayIssue is fixed only when the reporter version reproduces Output', async () => {
  const requested = [];
  const rawIssue = {
    number: 42,
    title: 'a fix',
    labels: ['bug', { name: 'lang:javascript' }],
    body: makeIssueBody({ version: '3.9.0' }),
  };
  const outcome = await replayIssue(rawIssue, {
    latest: { prettier: fixedLatest },
    loadVersion: async (version) => {
      requested.push(version);
      return {
        version,
        format() {
          return 'const x=1';
        },
      };
    },
  });

  assert.deepEqual(requested, ['3.9.0']);
  assert.equal(outcome.label, 'fixed');
  assert.equal(outcome.version, '9.9.9');
  const { record } = outcome;
  assert.equal(record.number, 42);
  assert.equal(record.title, 'a fix');
  assert.deepEqual(record.labels, ['bug', 'lang:javascript']);
  assert.equal(record.status, 'fixed');
  assert.equal(record.verdict, 'fixed');
  assert.equal(record.prettierVersion, '9.9.9');
  assert.equal(record.reporterVersion, '3.9.0');
  assert.equal(record.reporterReplayOutput, 'const x=1');
  assert.equal(record.reporterReproduced, true);
  assert.deepEqual(record.fixedOnLatest, { brokenOn: '3.9.0', fineOn: '9.9.9' });
  assert.equal(record.inputMismatch, false);
  assert.equal(record.replayOutput, 'const x = 1;');
  assert.equal(record.replaySecond, 'const x = 1;');
  assert.equal(record.inputHash.length, 64);
  assert.equal(record.body, undefined);
});

test('replayIssue turns fixed into unclear when reporter version reproduces differently', async () => {
  const outcome = await replayIssue(
    { number: 43, title: 't', labels: [], body: makeIssueBody({ version: '3.9.0' }) },
    {
      latest: { prettier: fixedLatest },
      loadVersion: async (version) => ({
        version,
        format() {
          return 'const x = 2;';
        },
      }),
    },
  );
  const { record } = outcome;
  assert.equal(record.verdict, 'unclear');
  assert.equal(record.reason, "did not reproduce on reporter's version 3.9.0");
  assert.equal(record.reporterReplayOutput, 'const x = 2;');
  assert.equal(record.reporterReproduced, false);
  assert.equal(record.fixedOnLatest, null);
});

test('replayIssue turns fixed into unclear when installing the reporter version fails', async () => {
  const outcome = await replayIssue(
    { number: 44, title: 't', labels: [], body: makeIssueBody({ version: '3.9.0' }) },
    {
      latest: { prettier: fixedLatest },
      loadVersion: async () => {
        throw new Error('npm boom');
      },
    },
  );
  const { record } = outcome;
  assert.equal(record.verdict, 'unclear');
  assert.equal(record.reason, 'could not install reporter version 3.9.0: npm boom');
  assert.equal(record.reporterVersion, '3.9.0');
  assert.equal(record.reporterReplayOutput, null);
  assert.equal(record.reporterReproduced, null);
  assert.equal(record.fixedOnLatest, null);
});

test('replayIssue turns fixed into unclear when the reporter version is unknown', async () => {
  let calls = 0;
  const outcome = await replayIssue(
    { number: 45, title: 't', labels: [], body: makeIssueBody({ version: null }) },
    {
      latest: { prettier: fixedLatest },
      loadVersion: async () => {
        calls += 1;
        return fixedLatest;
      },
    },
  );
  const { record } = outcome;
  assert.equal(calls, 0);
  assert.equal(record.verdict, 'unclear');
  assert.equal(record.reason, 'reporter version unknown');
  assert.equal(record.reporterVersion, null);
  assert.equal(record.reporterReplayOutput, null);
  assert.equal(record.reporterReproduced, null);
  assert.equal(record.fixedOnLatest, null);
});

test('replayIssue leaves non-fixed verdicts alone and does not load reporter version', async () => {
  let calls = 0;
  const outcome = await replayIssue(
    {
      number: 46,
      title: 't',
      labels: [],
      body: makeIssueBody({ version: '3.9.0', output: 'const x=1', expected: 'const y=2;' }),
    },
    {
      latest: {
        prettier: {
          version: '9.9.9',
          format() {
            return 'const x=1';
          },
        },
      },
      loadVersion: async () => {
        calls += 1;
        return fixedLatest;
      },
    },
  );
  const { record } = outcome;
  assert.equal(calls, 0);
  assert.equal(record.verdict, 'still-broken');
  assert.equal(record.reporterVersion, '3.9.0');
  assert.equal(record.reporterReplayOutput, null);
  assert.equal(record.reporterReproduced, null);
  assert.equal(record.fixedOnLatest, null);
});

test('replayIssue flags inputMismatch true and false', async () => {
  const loadVersion = async (version) => ({
    version,
    format() {
      return 'const x=1';
    },
  });
  const matching = await replayIssue(
    { number: 47, title: 't', labels: [], body: makeIssueBody({ version: '3.9.0' }) },
    { latest: { prettier: fixedLatest }, loadVersion },
  );
  assert.equal(matching.record.inputMismatch, false);

  const mismatching = await replayIssue(
    {
      number: 48,
      title: 't',
      labels: [],
      body: makeIssueBody({ version: '3.9.0', inputContent: 'const x = 1' }),
    },
    { latest: { prettier: fixedLatest }, loadVersion },
  );
  assert.equal(mismatching.record.inputMismatch, true);

  const noInput = await replayIssue(
    {
      number: 49,
      title: 't',
      labels: [],
      body: makeIssueBody({ version: '3.9.0', includeInput: false }),
    },
    { latest: { prettier: fixedLatest }, loadVersion },
  );
  assert.equal(noInput.record.inputMismatch, false);
});

test('replayIssue inputMismatch on real fixtures: 20378 matches, 20705 differs', async () => {
  const latest = {
    prettier: {
      version: '9.9.9',
      format(text) {
        return text;
      },
    },
  };
  const issue20378 = await replayIssue(loadFixture(20378), {
    latest,
    loadVersion: async (version) => ({ version, format: (text) => text }),
  });
  assert.equal(issue20378.record.inputMismatch, false);
  assert.equal(issue20378.record.reporterVersion, '3.9.10');

  const issue20705 = await replayIssue(loadFixture(20705), { latest });
  assert.equal(issue20705.record.inputMismatch, true);
});

test('replayIssue returns not-replayable records for unlinked issues', async () => {
  const outcome = await replayIssue(loadFixture(20825), { latest: { prettier: fixedLatest } });
  assert.equal(outcome.notReplayable, true);
  assert.equal(outcome.label, 'not-replayable (no playground link)');
  assert.equal(outcome.record.status, 'not-replayable');
  assert.equal(outcome.record.reason, 'no playground link');
  assert.deepEqual(outcome.record.labels, []);
  assert.equal(outcome.record.title, null);
});
