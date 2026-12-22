import fs from 'node:fs';
import path from 'node:path';
import { assertForkRemote } from './config.mjs';
import { run } from './proc.mjs';

const GIT_TIMEOUT_MS = 120000;
const IGNORED_WORKTREE_NAMES = ['node_modules', '.tirion', '.agents', '.claude'];

/**
 * Whether a worktree-relative path is one of the shared ignored names.
 * @param {string} relPath
 * @returns {boolean}
 */
export function isIgnoredWorktreePath(relPath) {
  const norm = String(relPath ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
  if (!norm) return true;
  for (const name of IGNORED_WORKTREE_NAMES) {
    if (norm === name || norm.startsWith(`${name}/`)) return true;
  }
  return false;
}

export function worktreePath(config, n) {
  return path.join(config.worktreesDir, `replay-${n}`);
}

export function branchName(n) {
  return `replay/${n}`;
}

async function git(args, { cwd, allowFailure = false, env } = {}) {
  const result = await run('git', args, { cwd, timeoutMs: GIT_TIMEOUT_MS, env });
  if (!allowFailure && result.code !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} failed (code ${result.code})${detail ? `: ${detail}` : ''}`);
  }
  return result;
}

function samePath(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

function parseWorktreeList(text) {
  const entries = [];
  let current = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (current) {
        entries.push(current);
        current = null;
      }
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current);
      current = { path: line.slice('worktree '.length), branch: null };
    } else if (current && line.startsWith('branch ')) {
      const ref = line.slice('branch '.length);
      current.branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
    }
  }
  if (current) entries.push(current);
  return entries;
}

function ensureNodeModulesLink(config, worktree) {
  if (!config.forkDir) return;
  const target = path.resolve(config.forkDir, 'node_modules');
  if (!fs.existsSync(target)) return;
  const link = path.join(worktree, 'node_modules');
  let exists = false;
  try {
    fs.lstatSync(link);
    exists = true;
  } catch {
    exists = false;
  }
  if (exists) return;
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    fs.symlinkSync(target, link, type);
  } catch {
    // Linking is best effort; tests can still run with NODE_PATH or a pre-linked dir.
  }
}

function removeNodeModulesLink(worktree) {
  const link = path.join(worktree, 'node_modules');
  let stat;
  try {
    stat = fs.lstatSync(link);
  } catch {
    return;
  }
  if (!stat.isSymbolicLink()) return;
  try {
    fs.unlinkSync(link);
  } catch {
    try {
      fs.rmdirSync(link);
    } catch {
      // ignore; never recurse into a shared node_modules target
    }
  }
}

export async function ensureWorktree(config, n, { fetch = true } = {}) {
  if (!config.forkDir) {
    throw new Error('REPLAY_FORK_DIR is required for worktree operations');
  }
  const branch = branchName(n);
  const expectedPath = worktreePath(config, n);

  const refResult = await git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
    cwd: config.forkDir,
    allowFailure: true,
  });
  const branchExists = refResult.code === 0;

  const listResult = await git(['worktree', 'list', '--porcelain'], { cwd: config.forkDir });
  const entries = parseWorktreeList(listResult.stdout);
  const registered = entries.find((entry) => entry.branch === branch);
  if (registered) {
    if (samePath(registered.path, expectedPath) && fs.existsSync(expectedPath)) {
      return { ok: true, reused: true };
    }
    return { ok: false, reason: 'branch-exists' };
  }
  if (branchExists) {
    return { ok: false, reason: 'branch-exists' };
  }

  if (fetch) {
    const remotes = await git(['remote'], { cwd: config.forkDir, allowFailure: true });
    const hasOrigin = String(remotes.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .includes('origin');
    if (hasOrigin) {
      await git(['fetch', 'origin', 'main'], {
        cwd: config.forkDir,
        allowFailure: true,
        env: process.env,
      });
    }
  }

  fs.mkdirSync(config.worktreesDir, { recursive: true });
  await git(['worktree', 'add', '-b', branch, expectedPath, config.baseRef], { cwd: config.forkDir });
  ensureNodeModulesLink(config, expectedPath);
  return { ok: true, reused: false };
}

export async function removeWorktree(config, n, { deleteLocalBranch = true } = {}) {
  const branch = branchName(n);
  const wt = worktreePath(config, n);
  removeNodeModulesLink(wt);
  if (!config.forkDir) return;
  await git(['worktree', 'remove', '--force', wt], { cwd: config.forkDir, allowFailure: true });
  await git(['worktree', 'prune'], { cwd: config.forkDir, allowFailure: true });
  if (deleteLocalBranch) {
    await git(['branch', '-D', branch], { cwd: config.forkDir, allowFailure: true });
  }
}

export async function commitAll(config, n, message, { cwd } = {}) {
  const workdir = cwd || worktreePath(config, n);
  // A bare `git add -A` never fails on ignored paths; exclude-by-pathspec does.
  await git(['add', '-A'], { cwd: workdir });
  for (const ignored of ['.tirion', '.agents', '.claude', 'node_modules']) {
    if (fs.existsSync(path.join(workdir, ignored))) {
      await git(['reset', '-q', '--', ignored], { cwd: workdir, allowFailure: true });
    }
  }
  // Idempotent retry: if everything was already committed (for example a
  // previous gatekeeper run failed after commitAll), return the current HEAD.
  const staged = await git(['diff', '--cached', '--quiet'], { cwd: workdir, allowFailure: true });
  if (staged.code === 0) {
    const head = await git(['rev-parse', 'HEAD'], { cwd: workdir, allowFailure: true });
    if (head.code === 0) return String(head.stdout || '').trim();
  }

  let email = '';
  if (config.forkDir) {
    const emailResult = await git(['config', 'user.email'], {
      cwd: config.forkDir,
      allowFailure: true,
    });
    if (emailResult.code === 0) email = String(emailResult.stdout || '').trim();
  }
  if (!email) email = 'techkeyy@users.noreply.github.com';

  await git(
    [
      '-c',
      'user.name=Techkeyy',
      '-c',
      `user.email=${email}`,
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      message,
    ],
    { cwd: workdir },
  );
  const shaResult = await git(['rev-parse', 'HEAD'], { cwd: workdir });
  return String(shaResult.stdout || '').trim();
}

function gitCwd(config, n, cwd) {
  if (cwd) return cwd;
  const wt = worktreePath(config, n);
  return fs.existsSync(wt) ? wt : config.forkDir;
}

async function assertPushUrls(config, workdir) {
  const result = await git(['remote', 'get-url', '--push', '--all', 'origin'], {
    cwd: workdir,
    allowFailure: true,
  });
  if (!result || result.code !== 0) {
    const detail = (result && (result.stderr || result.stdout) || '').trim();
    throw new Error(`could not read push URLs for origin${detail ? `: ${detail}` : ''}`);
  }
  const urls = String(result.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (urls.length === 0) {
    throw new Error('could not read push URLs for origin: no push URL configured');
  }
  for (const url of urls) {
    assertForkRemote(url, config);
  }
}

function compareCodeUnits(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * List every path the worktree changes relative to the merge base of HEAD and
 * the configured base ref: committed, staged, unstaged, untracked, deletions
 * and both sides of renames, excluding the shared ignored names.
 * @param {string} worktree
 * @param {string} baseRef
 * @returns {Promise<string[]>}
 */
export async function changedPathsSinceBase(worktree, baseRef) {
  const cwd = worktree;
  const base = String(baseRef ?? '').trim();
  if (!base) throw new Error('baseRef is required to list changed files');
  const baseResult = await git(['merge-base', 'HEAD', base], { cwd, allowFailure: true });
  if (!baseResult || baseResult.code !== 0) {
    const detail = (baseResult && (baseResult.stderr || baseResult.stdout) || '').trim();
    throw new Error(`git merge-base HEAD ${base} failed${detail ? `: ${detail}` : ''}`);
  }
  const mergeBase = String(baseResult.stdout || '').trim();
  if (!mergeBase) throw new Error(`git merge-base HEAD ${base} returned no commit`);
  const diff = await git(['diff', '--name-status', '-z', '-M', mergeBase, '--'], {
    cwd,
    allowFailure: true,
  });
  if (!diff || diff.code !== 0) {
    const detail = (diff && (diff.stderr || diff.stdout) || '').trim();
    throw new Error(`git diff against ${mergeBase} failed${detail ? `: ${detail}` : ''}`);
  }
  const paths = new Set();
  const tokens = String(diff.stdout || '').split('\0');
  for (let i = 0; i < tokens.length; ) {
    const status = tokens[i];
    if (!status) {
      i += 1;
      continue;
    }
    if (status[0] === 'R' || status[0] === 'C') {
      if (tokens[i + 1]) paths.add(tokens[i + 1]);
      if (tokens[i + 2]) paths.add(tokens[i + 2]);
      i += 3;
    } else {
      if (tokens[i + 1]) paths.add(tokens[i + 1]);
      i += 2;
    }
  }
  const others = await git(['ls-files', '--others', '--exclude-standard', '-z'], {
    cwd,
    allowFailure: true,
  });
  if (!others || others.code !== 0) {
    const detail = (others && (others.stderr || others.stdout) || '').trim();
    throw new Error(`git ls-files failed${detail ? `: ${detail}` : ''}`);
  }
  for (const rel of String(others.stdout || '').split('\0')) {
    if (rel) paths.add(rel);
  }
  return [...paths]
    .map((rel) => rel.replace(/\\/g, '/'))
    .filter((rel) => !isIgnoredWorktreePath(rel))
    .sort(compareCodeUnits);
}

export async function pushBranch(config, n, { cwd } = {}) {
  const workdir = gitCwd(config, n, cwd);
  await assertPushUrls(config, workdir);
  const branch = branchName(n);
  const result = await git(['push', 'origin', branch], { cwd: workdir, env: process.env });
  return result;
}

export async function deleteRemoteBranch(config, n, { cwd } = {}) {
  const workdir = gitCwd(config, n, cwd);
  await assertPushUrls(config, workdir);
  const branch = branchName(n);
  const result = await git(['push', 'origin', '--delete', branch], {
    cwd: workdir,
    allowFailure: true,
    env: process.env,
  });
  if (result.code !== 0) {
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (!/remote ref does not exist/i.test(output)) {
      const detail = (result.stderr || result.stdout || '').trim();
      throw new Error(`git push origin --delete ${branch} failed (code ${result.code}): ${detail}`);
    }
  }
  return result;
}

export async function remoteBranchExists(config, n, { cwd } = {}) {
  const workdir = gitCwd(config, n, cwd);
  const branch = branchName(n);
  const result = await git(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`], { cwd: workdir });
  return String(result.stdout || '').trim().length > 0;
}
