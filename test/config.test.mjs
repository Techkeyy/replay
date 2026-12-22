import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { assertForkRemote, assertForkRepo, loadConfig } from '../src/config.mjs';

test('loadConfig returns defaults and is frozen', () => {
  const config = loadConfig({});
  assert.equal(Object.isFrozen(config), true);
  assert.equal(config.forkDir, undefined);
  assert.equal(config.fork, 'Techkeyy/prettier');
  assert.equal(config.worktreesDir, 'worktrees');
  assert.equal(config.baseRef, 'origin/main');
  assert.equal(config.maxWorkers, 1);
  assert.equal(config.cooldownSec, 60);
  assert.equal(config.tirionBin, 'tirion');
  assert.equal(config.tirionTimeoutSec, 1200);
  assert.equal(config.jestBin, undefined);
  assert.equal(config.gh, 'gh');
  assert.equal(config.sonarHost, 'https://sonarcloud.io');
  assert.equal(config.sonarToken, undefined);
  assert.equal(config.sonarProject, undefined);
  assert.equal(config.sonarTimeoutSec, 1200);
  assert.equal(config.sonarPollSec, 15);
  assert.equal(config.jestTimeoutSec, 2400);
  assert.equal(config.stateDir, 'state');
  assert.equal(config.runsDir, 'runs');
});

test('loadConfig reads environment overrides and derives worktreesDir', () => {
  const forkDir = path.join('/tmp', 'replay-test', 'prettier');
  const config = loadConfig({
    REPLAY_FORK_DIR: forkDir,
    REPLAY_FORK: 'Other/fork',
    REPLAY_BASE_REF: 'upstream/main',
    REPLAY_MAX_WORKERS: '4',
    REPLAY_COOLDOWN_SEC: '0',
    REPLAY_TIRION_BIN: '/bin/tirion',
    REPLAY_TIRION_TIMEOUT: '30',
    REPLAY_JEST_BIN: '/bin/jest.mjs',
    REPLAY_GH_BIN: '/bin/gh',
    SONAR_HOST_URL: 'https://sonar.example',
    SONAR_TOKEN: 'token',
    SONAR_FORK_PROJECT: 'fork-key',
    REPLAY_SONAR_TIMEOUT: '90',
    REPLAY_SONAR_POLL: '5',
    REPLAY_JEST_TIMEOUT: '300',
    REPLAY_STATE_DIR: 'custom-state',
  });
  assert.equal(config.forkDir, forkDir);
  assert.equal(config.fork, 'Other/fork');
  assert.equal(config.worktreesDir, path.resolve(forkDir, '..', 'worktrees'));
  assert.equal(config.baseRef, 'upstream/main');
  assert.equal(config.maxWorkers, 4);
  assert.equal(config.cooldownSec, 0);
  assert.equal(config.tirionBin, '/bin/tirion');
  assert.equal(config.tirionTimeoutSec, 30);
  assert.equal(config.jestBin, '/bin/jest.mjs');
  assert.equal(config.gh, '/bin/gh');
  assert.equal(config.sonarHost, 'https://sonar.example');
  assert.equal(config.sonarToken, 'token');
  assert.equal(config.sonarProject, 'fork-key');
  assert.equal(config.sonarTimeoutSec, 90);
  assert.equal(config.sonarPollSec, 5);
  assert.equal(config.jestTimeoutSec, 300);
  assert.equal(config.stateDir, 'custom-state');
});

test('loadConfig respects REPLAY_WORKTREES_DIR and ignores invalid numbers', () => {
  const config = loadConfig({
    REPLAY_WORKTREES_DIR: '/custom/worktrees',
    REPLAY_MAX_WORKERS: 'nope',
    REPLAY_JEST_TIMEOUT: '-1',
  });
  assert.equal(config.worktreesDir, '/custom/worktrees');
  assert.equal(config.maxWorkers, 1);
  assert.equal(config.jestTimeoutSec, 2400);
});

test('assertForkRepo allows only the exact fork, case-insensitively', () => {
  const config = { fork: 'Techkeyy/prettier' };
  assert.equal(assertForkRepo('Techkeyy/prettier', config), true);
  assert.equal(assertForkRepo('techkeyy/PRETTIER', config), true);
  assert.throws(
    () => assertForkRepo('prettier/prettier', config),
    /refusing to touch prettier\/prettier: only the fork Techkeyy\/prettier is allowed/,
  );
  assert.throws(
    () => assertForkRepo('someone/else', config),
    /refusing to touch someone\/else: only the fork Techkeyy\/prettier is allowed/,
  );
  assert.throws(() => assertForkRepo('', config), /refusing to touch/);
  assert.throws(
    () => assertForkRepo('prettier/prettier', { fork: 'prettier/prettier' }),
    /refusing to touch prettier\/prettier/,
  );
});

test('assertForkRemote rejects upstream URLs and allows fork URLs', () => {
  assert.equal(assertForkRemote('https://github.com/Techkeyy/prettier.git'), true);
  assert.equal(assertForkRemote('git@github.com:Techkeyy/prettier.git'), true);
  assert.equal(assertForkRemote('/tmp/remote.git'), true);
  for (const url of [
    'https://github.com/prettier/prettier',
    'https://github.com/prettier/prettier.git',
    'git@github.com:prettier/prettier.git',
    'https://github.com/Prettier/Prettier.git',
  ]) {
    assert.throws(() => assertForkRemote(url), /prettier\/prettier/);
  }
});
