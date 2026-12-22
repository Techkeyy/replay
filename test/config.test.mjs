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
  assert.equal(config.sonarTimeoutSec, 900);
  assert.equal(config.sonarPollSec, 30);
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

test('assertForkRepo rejects invalid or upstream fork configs', () => {
  const config = { fork: 'Techkeyy/prettier' };
  assert.equal(assertForkRepo('Techkeyy/prettier', config), true);
  for (const fork of [
    'prettier/prettier',
    'Prettier/Prettier',
    'Techkeyy/prettier.git',
    'bad',
    'owner/repo/extra',
    'bad_owner/repo',
    'owner/rep o',
    'owner/repo.git',
  ]) {
    assert.throws(
      () => assertForkRepo(fork, { fork }),
      /refusing to touch/,
      `expected ${fork} to be refused`,
    );
  }
});

test('assertForkRemote accepts only allowlisted fork URLs and local paths', () => {
  const config = { fork: 'Techkeyy/prettier' };
  for (const url of [
    'https://github.com/Techkeyy/prettier',
    'https://github.com/Techkeyy/prettier.git',
    'https://github.com/Techkeyy/prettier/',
    'https://github.com/Techkeyy/prettier.git/',
    'HTTPS://GITHUB.COM/TECHKEYY/PRETTIER.GIT',
    'https://user:tok@github.com/Techkeyy/prettier.git',
    'git@github.com:Techkeyy/prettier',
    'git@github.com:Techkeyy/prettier.git',
    'GIT@GITHUB.COM:techkeyy/PRETTIER.GIT',
    'ssh://git@github.com/Techkeyy/prettier',
    'ssh://git@github.com/Techkeyy/prettier.git',
    'SSH://GIT@GITHUB.COM/TECHKEYY/PRETTIER.GIT',
    '/tmp/remote.git',
    'C:\\tmp\\remote.git',
    'file:///tmp/remote.git',
  ]) {
    assert.equal(assertForkRemote(url, config), true, `expected ${url} to be allowed`);
  }
  for (const url of [
    'https://github.com/prettier/prettier',
    'https://github.com/prettier/prettier.git',
    'git@github.com:prettier/prettier.git',
    'https://github.com/Prettier/Prettier.git',
    'https://user:tok@github.com/prettier/prettier.git',
  ]) {
    assert.throws(
      () => assertForkRemote(url, config),
      (err) => /prettier\/prettier/.test(err.message) && !String(err.message).includes('tok'),
      `expected ${url} to be refused as upstream without leaking credentials`,
    );
  }
  for (const url of [
    'https://github.com/someone/else.git',
    'https://user:tok@github.com/someone/else.git',
    'https://evil.com/Techkeyy/prettier.git',
    'http://github.com/Techkeyy/prettier.git',
    'https://github.com/Techkeyy/prettier/extra',
    'git@github.com:Techkeyy/prettier/extra',
    'ssh://git@github.com/Techkeyy/prettier/',
    'git@gitlab.com:Techkeyy/prettier.git',
    'https://user:tok@github.com/Techkeyy/prettier.evil',
  ]) {
    assert.throws(
      () => assertForkRemote(url, config),
      (err) => !String(err.message).includes('tok'),
      `expected ${url} to be refused without leaking credentials`,
    );
  }
});
