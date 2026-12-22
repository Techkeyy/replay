import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fetchOpenIssues, keepWithPlaygroundLink, NotCheckedError } from '../src/clerk.mjs';

const FIXTURE_DIR = new URL('./fixtures/issues/', import.meta.url);
const loadFixture = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, FIXTURE_DIR), 'utf8'));
const fixtureNumbers = () =>
  fs
    .readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => Number(f.replace('.json', '')))
    .sort((a, b) => a - b);

test('fetchOpenIssues wraps a rejecting runner in NotCheckedError, never []', async () => {
  await assert.rejects(
    () =>
      fetchOpenIssues({
        runner: async () => {
          throw new Error('gh unavailable');
        },
      }),
    (err) => {
      assert.ok(err instanceof NotCheckedError);
      assert.equal(err.name, 'NotCheckedError');
      assert.match(err.message, /gh issue list failed/);
      assert.match(err.message, /gh unavailable/);
      return true;
    },
  );
});

test('fetchOpenIssues throws NotCheckedError on invalid JSON', async () => {
  await assert.rejects(
    () => fetchOpenIssues({ runner: async () => 'not-json' }),
    (err) => {
      assert.ok(err instanceof NotCheckedError);
      assert.match(err.message, /invalid JSON/);
      return true;
    },
  );
  await assert.rejects(
    () => fetchOpenIssues({ runner: async () => '{"not":"array"}' }),
    (err) => err instanceof NotCheckedError && /non-array/.test(err.message),
  );
});

test('fetchOpenIssues returns parsed issues and passes arguments to the runner', async () => {
  const issues = [loadFixture(18653), loadFixture(20825)];
  let seenArgs;
  const result = await fetchOpenIssues({
    repo: 'prettier/prettier',
    limit: 5,
    labels: ['lang:javascript', 'bug'],
    runner: async (args) => {
      seenArgs = args;
      return JSON.stringify(issues);
    },
  });
  assert.equal(result.length, 2);
  assert.equal(result[0].number, 18653);
  assert.equal(result[1].number, 20825);
  assert.ok(seenArgs.includes('--repo'));
  assert.equal(seenArgs[seenArgs.indexOf('--repo') + 1], 'prettier/prettier');
  assert.equal(seenArgs[seenArgs.indexOf('--limit') + 1], '5');
  assert.equal(seenArgs.filter((a) => a === '--label').length, 2);
  assert.ok(seenArgs.includes('number,title,body,labels,createdAt'));
});

test('keepWithPlaygroundLink drops issues with no link (fixture 20825)', () => {
  const issues = fixtureNumbers().map((n) => loadFixture(n));
  const kept = keepWithPlaygroundLink(issues);
  const keptNumbers = kept.map((issue) => issue.number);
  assert.equal(keptNumbers.includes(20825), false);
  assert.deepEqual(keptNumbers, [17353, 18653, 20164, 20378, 20591, 20608, 20674, 20691, 20705]);
  for (const issue of kept) {
    assert.ok(issue.link);
    assert.ok(issue.state);
  }
  assert.deepEqual(keepWithPlaygroundLink([loadFixture(20825)]), []);
  assert.deepEqual(keepWithPlaygroundLink(null), []);
});
