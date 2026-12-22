import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';

const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const SECRET_ENV_RE = /(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE_?KEY)/i;

/**
 * Copy an environment without variables that look like credentials.
 * @param {object} [source]
 * @returns {object}
 */
export function childEnv(source = process.env) {
  const env = {};
  if (!source || typeof source !== 'object') return env;
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (SECRET_ENV_RE.test(key)) continue;
    env[key] = value;
  }
  return env;
}

function collector(limit) {
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  return {
    push(chunk) {
      if (bytes >= limit) {
        truncated = true;
        return;
      }
      let buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      if (bytes + buf.length > limit) {
        buf = buf.subarray(0, limit - bytes);
        truncated = true;
      }
      if (buf.length > 0) {
        chunks.push(buf);
        bytes += buf.length;
      }
    },
    text() {
      return Buffer.concat(chunks).toString('utf8');
    },
    get truncated() {
      return truncated;
    },
  };
}

/**
 * Kill a process and its children.
 * @param {number} pid
 */
function envWithoutPath() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.toUpperCase() === 'PATH') continue;
    env[key] = value;
  }
  return env;
}

function taskkillPath() {
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(systemRoot, 'System32', 'taskkill.exe');
}

export function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      // taskkill is spawned by its fixed system path, so PATH is dropped from the explicit env.
      spawnSync(taskkillPath(), ['/F', '/T', '/PID', String(pid)], {
        windowsHide: true,
        stdio: 'ignore',
        env: envWithoutPath(),
      });
    } catch {
      // ignore kill failures
    }
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
}

/**
 * Spawn a child process and collect its output. Never rejects on non-zero exit;
 * rejects only when spawning itself fails.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{cwd?: string, env?: object, input?: string|Buffer, timeoutMs?: number, shell?: boolean}} [options]
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, timedOut: boolean}>}
 */
export function run(cmd, args = [], options = {}) {
  const { cwd, env, input, timeoutMs, shell } = options;
  return new Promise((resolve, reject) => {
    const detached = process.platform !== 'win32';
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env: env === undefined ? childEnv() : env,
        shell,
        windowsHide: true,
        detached,
      });
    } catch (err) {
      reject(err);
      return;
    }

    const stdout = collector(MAX_OUTPUT_BYTES);
    const stderr = collector(MAX_OUTPUT_BYTES);
    let settled = false;
    let timedOut = false;
    let timeoutTimer;
    let fallbackTimer;

    function cleanup() {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
    }

    function finish(code) {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ code, stdout: stdout.text(), stderr: stderr.text(), timedOut });
    }

    if (timeoutMs !== undefined && timeoutMs !== null && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        if (settled) return;
        timedOut = true;
        killTree(child.pid);
        fallbackTimer = setTimeout(() => {
          try {
            child.stdout && child.stdout.destroy();
          } catch {
            // ignore
          }
          try {
            child.stderr && child.stderr.destroy();
          } catch {
            // ignore
          }
          finish(null);
        }, 2000);
      }, timeoutMs);
    }

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    if (child.stdout) {
      child.stdout.on('data', (chunk) => stdout.push(chunk));
      child.stdout.on('error', () => {});
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => stderr.push(chunk));
      child.stderr.on('error', () => {});
    }

    child.on('close', (code) => {
      finish(code);
    });

    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (input !== undefined && input !== null) {
        try {
          child.stdin.end(input);
        } catch {
          // ignore stdin write failure
        }
      } else {
        try {
          child.stdin.end();
        } catch {
          // ignore stdin close failure
        }
      }
    }
  });
}
