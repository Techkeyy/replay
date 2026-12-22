import fs from 'node:fs';
import path from 'node:path';

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_RETRY_BUDGET_MS = 3000;
const RENAME_RETRY_INITIAL_MS = 25;
const RENAME_RETRY_MAX_MS = 400;

function syncSleep(ms) {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Rename a file, retrying transient Windows sharing/access errors with a short
 * growing back-off for up to about 3 seconds, then rethrowing the original error.
 * @param {string} from
 * @param {string} to
 * @param {object} [options]
 */
export function renameSyncWithRetry(from, to, options = {}) {
  const rename = options.rename || fs.renameSync;
  const sleep = options.sleep || syncSleep;
  const now = options.now || Date.now;
  const budgetMs = options.budgetMs ?? RENAME_RETRY_BUDGET_MS;
  const initialDelayMs = options.initialDelayMs ?? RENAME_RETRY_INITIAL_MS;
  const maxDelayMs = options.maxDelayMs ?? RENAME_RETRY_MAX_MS;
  const startedAt = now();
  let delayMs = initialDelayMs;
  for (;;) {
    try {
      return rename(from, to);
    } catch (err) {
      if (!err || !RETRYABLE_RENAME_CODES.has(err.code)) throw err;
      const elapsed = now() - startedAt;
      if (elapsed >= budgetMs) throw err;
      const waitMs = Math.min(delayMs, budgetMs - elapsed);
      if (waitMs > 0) sleep(waitMs);
      delayMs = Math.min(Math.max(delayMs * 2, 1), maxDelayMs);
    }
  }
}

/**
 * Atomically write a file: temp file in the same directory, fsync, and a
 * retrying rename over the destination. On failure the temp file is removed
 * and the original error is rethrown.
 * @param {string} filePath
 * @param {string|Buffer} content
 * @param {object} [options]
 */
export function writeFileAtomicSync(filePath, content, options = {}) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`,
  );
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    renameSyncWithRetry(tmp, filePath, options);
  } catch (err) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}
