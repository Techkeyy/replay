import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { removeWorktree, worktreePath } from './gitops.mjs';
import { Ledger } from './ledger.mjs';

const MIB = 1024 * 1024;

function errorMessage(err) {
  return err && err.message ? String(err.message) : String(err);
}

function defaultStatfs(dir) {
  return fsp.statfs(dir);
}

function resolveStatfs(value) {
  if (typeof value === 'function') return value;
  if (value && typeof value.statfs === 'function') return value.statfs.bind(value);
  return defaultStatfs;
}

function warn(log, message, fields) {
  if (!log || typeof log.warn !== 'function') return;
  try {
    log.warn(`disk: ${message}`, fields);
  } catch {
    // logging must never break the night
  }
}

function info(log, message, fields) {
  if (!log || typeof log.info !== 'function') return;
  try {
    log.info(message, fields);
  } catch {
    // logging must never break the night
  }
}

function pendingCheckpoint(stateDir, n) {
  const checkpointPath = path.join(stateDir, 'checkpoints', `${n}.json`);
  let raw;
  try {
    raw = fs.readFileSync(checkpointPath, 'utf8');
  } catch {
    return false;
  }
  try {
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object' && saved.completed === true) return false;
    const checkpoint =
      saved && typeof saved === 'object' && saved.checkpoint && typeof saved.checkpoint === 'object'
        ? saved.checkpoint
        : saved;
    if (
      checkpoint &&
      typeof checkpoint === 'object' &&
      (checkpoint.phase === 'finished' || checkpoint.completed === true || checkpoint.finished === true)
    ) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function hasOpenPr(record) {
  if (!record || typeof record !== 'object') return false;
  const gatekeeper =
    record.gatekeeper && typeof record.gatekeeper === 'object' ? record.gatekeeper : null;
  if (record.prUrl) return true;
  if (gatekeeper && gatekeeper.prUrl) return true;
  return record.outcome === 'pr-opened';
}

async function removeNoFollow(target) {
  let stat;
  try {
    stat = await fsp.lstat(target);
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    await fsp.unlink(target);
    return true;
  }
  const entries = await fsp.readdir(target);
  for (const name of entries) {
    await removeNoFollow(path.join(target, name));
  }
  await fsp.rmdir(target);
  return true;
}

async function removeCacheFolder(cachePath) {
  let stat;
  try {
    stat = await fsp.lstat(cachePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
  if (stat.isSymbolicLink()) {
    await fsp.unlink(cachePath);
    return true;
  }
  if (!stat.isDirectory()) return false;
  return removeNoFollow(cachePath);
}

async function cleanWorkspaceCaches({ n, home, log }) {
  const workspacesDir = path.join(home, '.tirion', 'workspaces');
  let entries;
  try {
    entries = await fsp.readdir(workspacesDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    warn(log, `warning: could not scan ${workspacesDir}: ${errorMessage(err)}`, {
      event: 'disk-warn',
      n,
      error: errorMessage(err),
    });
    return false;
  }

  const exact = `replay-${n}`;
  const prefix = `replay-${n}-`;
  let removed = false;
  for (const name of entries) {
    if (name !== exact && !name.startsWith(prefix)) continue;
    const workspaceDir = path.join(workspacesDir, name);
    const cachePath = path.join(workspaceDir, 'cache');
    try {
      const stat = await fsp.lstat(workspaceDir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
      if (await removeCacheFolder(cachePath)) removed = true;
    } catch (err) {
      warn(log, `warning: could not clean ${cachePath}: ${errorMessage(err)}`, {
        event: 'disk-warn',
        n,
        error: errorMessage(err),
      });
    }
  }
  return removed;
}

/**
 * Free space in MiB on the filesystem containing dir, or null when unavailable.
 * @param {string} dir
 * @param {Function|{statfs?: Function}|{statfs: Function}} [statfs]
 * @returns {Promise<number|null>}
 */
export async function freeDiskMb(dir, statfs) {
  if (typeof dir !== 'string' || dir === '') return null;
  try {
    const info = await resolveStatfs(statfs)(dir);
    if (!info || typeof info !== 'object') return null;
    const bsize = Number(info.bsize);
    const bavail = Number(info.bavail);
    if (!Number.isFinite(bsize) || !Number.isFinite(bavail) || bsize <= 0 || bavail < 0) {
      return null;
    }
    return (bsize * bavail) / MIB;
  } catch {
    return null;
  }
}

/**
 * Clean a finished issue's fork worktree (keeping its branch when a PR is open)
 * and the cache folder inside its Tirion workspace folders. Never throws.
 * @param {{config: object, n: number|string, log?: object, home?: string, statfs?: Function, ledger?: object}} params
 * @returns {Promise<boolean>} true when the issue was eligible and processed
 */
export async function cleanFinishedIssue({ config, n, log, home, statfs, ledger } = {}) {
  if (n === undefined || n === null) return false;
  try {
    const cfg = config && typeof config === 'object' ? config : {};
    const stateDir = cfg.stateDir || process.env.REPLAY_STATE_DIR || 'state';
    let activeLedger = ledger;
    if (!activeLedger || typeof activeLedger.get !== 'function') {
      activeLedger = Ledger.load(stateDir);
    }
    const record = activeLedger.get(n) || null;
    if (!record || record.final !== true) return false;
    if (pendingCheckpoint(stateDir, n)) return false;

    let freed = false;
    let worktree = null;
    try {
      worktree = worktreePath(cfg, n);
    } catch (err) {
      warn(log, `warning: could not locate worktree for #${n}: ${errorMessage(err)}`, {
        event: 'disk-warn',
        n,
        error: errorMessage(err),
      });
    }
    if (worktree) {
      let existed = false;
      try {
        existed = fs.existsSync(worktree);
      } catch {
        existed = false;
      }
      try {
        await removeWorktree(cfg, n, { deleteLocalBranch: !hasOpenPr(record) });
        if (existed && !fs.existsSync(worktree)) freed = true;
      } catch (err) {
        warn(log, `warning: could not remove worktree for #${n}: ${errorMessage(err)}`, {
          event: 'disk-warn',
          n,
          error: errorMessage(err),
        });
      }
    }

    const homeDir = home || cfg.home || os.homedir();
    try {
      if (await cleanWorkspaceCaches({ n, home: homeDir, log })) freed = true;
    } catch (err) {
      warn(log, `warning: could not clean cache for #${n}: ${errorMessage(err)}`, {
        event: 'disk-warn',
        n,
        error: errorMessage(err),
      });
    }

    if (freed) {
      const measureDir = cfg.forkDir || cfg.worktreesDir || homeDir;
      const freeAfter = await freeDiskMb(measureDir, statfs);
      if (freeAfter !== null) {
        const freeMb = Math.round(freeAfter);
        info(log, `disk: cleaned #${n}, ${freeMb} MB free`, {
          event: 'disk-clean',
          n,
          freeMb,
        });
      }
    }
    return true;
  } catch (err) {
    warn(log, `warning: clean #${n} failed: ${errorMessage(err)}`, {
      event: 'disk-warn',
      n,
      error: errorMessage(err),
    });
    return false;
  }
}

/**
 * Before a queued issue: when free space on the fork folder's disk is below
 * config.minFreeMb, clean every finished issue once, measure again, and return
 * false when still low. Never throws.
 * @param {{config: object, finishedIssues?: Iterable<number|string|object>, log?: object, home?: string, statfs?: Function, ledger?: object, cleanedIssues?: Set<string>}} params
 * @returns {Promise<boolean>}
 */
export async function ensureDiskSpace({
  config,
  finishedIssues,
  log,
  home,
  statfs,
  ledger,
  cleanedIssues,
} = {}) {
  try {
    const cfg = config && typeof config === 'object' ? config : {};
    const minFreeMb = Number(cfg.minFreeMb);
    if (!Number.isFinite(minFreeMb) || minFreeMb <= 0) return true;
    const dir = cfg.forkDir;
    if (!dir) return true;
    const before = await freeDiskMb(dir, statfs);
    if (before === null || before >= minFreeMb) return true;

    const seen = cleanedIssues instanceof Set ? cleanedIssues : new Set();
    const list =
      finishedIssues && typeof finishedIssues[Symbol.iterator] === 'function'
        ? [...finishedIssues]
        : [];
    for (const item of list) {
      const num = item && typeof item === 'object' ? item.number : item;
      if (num === undefined || num === null) continue;
      const key = String(num);
      if (seen.has(key)) continue;
      try {
        const processed = await cleanFinishedIssue({
          config: cfg,
          n: num,
          log,
          home,
          statfs,
          ledger,
        });
        if (processed) seen.add(key);
      } catch (err) {
        warn(log, `warning: clean #${key} failed: ${errorMessage(err)}`, {
          event: 'disk-warn',
          n: num,
          error: errorMessage(err),
        });
      }
    }

    const after = await freeDiskMb(dir, statfs);
    if (after === null) return true;
    return after >= minFreeMb;
  } catch (err) {
    warn(log, `warning: disk space check failed: ${errorMessage(err)}`, {
      event: 'disk-warn',
      error: errorMessage(err),
    });
    return true;
  }
}
