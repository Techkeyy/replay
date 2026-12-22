import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childEnv, run } from '../src/proc.mjs';

test('childEnv drops secret-like variables and keeps PATH, HOME and REPLAY_* names', () => {
  const source = {
    PATH: '/usr/bin',
    HOME: '/home/tester',
    SONAR_TOKEN: 'sonar-secret',
    DEEPSEEK_API_KEY: 'deepseek-secret',
    GH_TOKEN: 'gh-secret',
    GITHUB_TOKEN: 'github-secret',
    MY_SECRET: 'secret',
    DB_PASSWORD: 'password',
    PRIVATE_KEY: 'key',
    REPLAY_FORK_DIR: '/tmp/fork',
    REPLAY_STATE_DIR: '/tmp/state',
  };
  const env = childEnv(source);
  assert.deepEqual(env, {
    PATH: '/usr/bin',
    HOME: '/home/tester',
    REPLAY_FORK_DIR: '/tmp/fork',
    REPLAY_STATE_DIR: '/tmp/state',
  });
  assert.equal(source.SONAR_TOKEN, 'sonar-secret');
});

test('run() without env does not pass SONAR_TOKEN to a child node process', async (t) => {
  const previous = process.env.SONAR_TOKEN;
  process.env.SONAR_TOKEN = 'secret-should-not-leak';
  t.after(() => {
    if (previous === undefined) delete process.env.SONAR_TOKEN;
    else process.env.SONAR_TOKEN = previous;
  });
  const result = await run(process.execPath, [
    '-e',
    'process.stdout.write(String(process.env.SONAR_TOKEN))',
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'undefined');
  assert.equal(result.timedOut, false);
});
