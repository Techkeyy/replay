import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveCommand } from './config.mjs';
import { parseIssue } from './playground.mjs';

const execFileAsync = promisify(execFile);

/**
 * Error raised when issues could not be fetched or parsed.
 */
export class NotCheckedError extends Error {
  /**
   * @param {string} message
   * @param {{cause?: unknown}|unknown} [options]
   */
  constructor(message, options) {
    if (options !== undefined && options !== null && typeof options === 'object' && 'cause' in options) {
      super(message, { cause: options.cause });
    } else {
      super(message);
      if (options !== undefined && options !== null) this.cause = options;
    }
    this.name = 'NotCheckedError';
  }
}

async function defaultRunner(args, env = process.env) {
  // REPLAY_GH_BIN allows tests and deployments to point at a different gh binary.
  const sourceEnv = env && typeof env === 'object' ? env : process.env;
  const mergedEnv = { ...process.env, ...sourceEnv };
  const ghBin =
    (Object.prototype.hasOwnProperty.call(sourceEnv, 'REPLAY_GH_BIN')
      ? sourceEnv.REPLAY_GH_BIN
      : process.env.REPLAY_GH_BIN) || 'gh';
  const ghCmd = resolveCommand(ghBin);
  const { stdout } = await execFileAsync(ghCmd.cmd, [...ghCmd.prefixArgs, ...args], {
    maxBuffer: 50 * 1024 * 1024,
    windowsHide: true,
    env: mergedEnv,
  });
  return stdout;
}

/**
 * Fetch open issues from GitHub through the `gh` CLI.
 * @param {{repo?: string, limit?: number, labels?: string|string[], runner?: (args: string[]) => Promise<string>}} [options]
 * @returns {Promise<object[]>}
 */
export async function fetchOpenIssues({
  repo,
  limit,
  labels,
  runner,
  env = process.env,
} = {}) {
  const sourceEnv = env && typeof env === 'object' ? env : process.env;
  const resolvedRepo =
    repo || sourceEnv.REPLAY_UPSTREAM || process.env.REPLAY_UPSTREAM || 'prettier/prettier';
  const args = ['issue', 'list', '--repo', resolvedRepo, '--state', 'open'];
  if (typeof labels === 'string' && labels.length > 0) {
    args.push('--label', labels);
  } else if (Array.isArray(labels)) {
    for (const label of labels) {
      if (typeof label === 'string' && label.length > 0) args.push('--label', label);
    }
  }
  const max = limit === undefined || limit === null ? 1500 : limit;
  args.push('--json', 'number,title,body,labels,createdAt', '--limit', String(max));

  const run = typeof runner === 'function' ? runner : (listArgs) => defaultRunner(listArgs, sourceEnv);
  let stdout;
  try {
    stdout = await run(args);
  } catch (err) {
    throw new NotCheckedError(`gh issue list failed: ${err && err.message ? err.message : String(err)}`, {
      cause: err,
    });
  }

  if (typeof stdout !== 'string') {
    throw new NotCheckedError('gh issue list returned no output');
  }

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (err) {
    throw new NotCheckedError(`gh issue list returned invalid JSON: ${err.message}`, { cause: err });
  }

  if (!Array.isArray(parsed)) {
    throw new NotCheckedError('gh issue list returned non-array JSON');
  }
  return parsed;
}

/**
 * Parse issues and keep only those that contain a playground link.
 * @param {object[]} issues
 * @returns {object[]}
 */
export function keepWithPlaygroundLink(issues) {
  if (!Array.isArray(issues)) return [];
  const result = [];
  for (const issue of issues) {
    const parsed = parseIssue(issue);
    if (parsed.link) result.push(parsed);
  }
  return result;
}
