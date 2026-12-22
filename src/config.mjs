import path from 'node:path';

function numberFrom(env, name, fallback, { min = 0 } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min) return fallback;
  return value;
}

const UPSTREAM_REPO_RE = /^prettier\/prettier$/i;
const UPSTREAM_REMOTE_RE = /github\.com[:/]prettier\/prettier(\.git)?\/?$/i;
const FORK_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const DEFAULT_FORK = 'Techkeyy/prettier';

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function allowedForkName(fork) {
  if (typeof fork !== 'string' || !FORK_RE.test(fork)) return false;
  if (/\.git$/i.test(fork)) return false;
  const slash = fork.indexOf('/');
  const owner = fork.slice(0, slash);
  if (owner.toLowerCase() === 'prettier') return false;
  return true;
}

function redactCredentials(url) {
  return String(url).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, '$1');
}

function isLocalRemote(value) {
  if (/^file:\/\//i.test(value)) return true;
  if (/^\//.test(value)) return true;
  if (/^[A-Za-z]:[\\/]/.test(value)) return true;
  if (/^\\\\/.test(value)) return true;
  if (/^\.\.?[\\/]/.test(value)) return true;
  return false;
}

/**
 * Turn a command path into { cmd, prefixArgs }. JavaScript entry points
 * (ending in .mjs or .js) are run through the current Node binary; other
 * values are run directly.
 * @param {string} value
 * @returns {{cmd: string, prefixArgs: string[]}}
 */
export function resolveCommand(value) {
  const bin = typeof value === 'string' ? value : '';
  if (/\.(?:mjs|js)$/i.test(bin)) {
    return { cmd: process.execPath, prefixArgs: [bin] };
  }
  return { cmd: bin, prefixArgs: [] };
}

/**
 * Load runtime configuration from environment variables.
 * @param {Record<string, string|undefined>} [env]
 * @returns {Readonly<object>}
 */
export function loadConfig(env = process.env) {
  const forkDir = env.REPLAY_FORK_DIR || undefined;
  const worktreesDir =
    env.REPLAY_WORKTREES_DIR || (forkDir ? path.resolve(forkDir, '..', 'worktrees') : 'worktrees');
  const tirionBin = env.REPLAY_TIRION_BIN || 'tirion';
  const ghBin = env.REPLAY_GH_BIN || 'gh';
  const npmBin = env.REPLAY_NPM_BIN || 'npm';

  const config = {
    forkDir,
    fork: env.REPLAY_FORK || 'Techkeyy/prettier',
    worktreesDir,
    baseRef: env.REPLAY_BASE_REF || 'origin/main',
    maxWorkers: numberFrom(env, 'REPLAY_MAX_WORKERS', 1, { min: 1 }),
    cooldownSec: numberFrom(env, 'REPLAY_COOLDOWN_SEC', 60),
    tirionBin,
    tirionCmd: resolveCommand(tirionBin),
    tirionTimeoutSec: numberFrom(env, 'REPLAY_TIRION_TIMEOUT', 1200, { min: 1 }),
    jestBin: env.REPLAY_JEST_BIN || undefined,
    gh: ghBin,
    ghCmd: resolveCommand(ghBin),
    npmBin,
    npmCmd: resolveCommand(npmBin),
    sonarHost: env.SONAR_HOST_URL || 'https://sonarcloud.io',
    sonarToken: env.SONAR_TOKEN || undefined,
    sonarProject: env.SONAR_FORK_PROJECT || undefined,
    sonarTimeoutSec: numberFrom(env, 'REPLAY_SONAR_TIMEOUT', 900, { min: 1 }),
    sonarPollSec: numberFrom(env, 'REPLAY_SONAR_POLL', 30, { min: 1 }),
    jestTimeoutSec: numberFrom(env, 'REPLAY_JEST_TIMEOUT', 2400, { min: 1 }),
    heartbeatSec: numberFrom(env, 'REPLAY_HEARTBEAT_SEC', 600, { min: 1 }),
    minFreeMb: numberFrom(env, 'REPLAY_MIN_FREE_MB', 500),
    stateDir: env.REPLAY_STATE_DIR || 'state',
    runsDir: env.REPLAY_RUNS_DIR || 'runs',
  };

  return Object.freeze(config);
}

/**
 * Refuse any repository other than the configured fork.
 * @param {string} repo
 * @param {{fork: string}} config
 * @returns {true}
 */
export function assertForkRepo(repo, config) {
  const candidate = typeof repo === 'string' ? repo.trim() : repo;
  const fork = config && typeof config.fork === 'string' ? config.fork.trim() : '';
  if (
    typeof candidate !== 'string' ||
    !allowedForkName(fork) ||
    candidate.toLowerCase() !== fork.toLowerCase() ||
    UPSTREAM_REPO_RE.test(candidate)
  ) {
    throw new Error(`refusing to touch ${repo}: only the fork ${config && config.fork} is allowed`);
  }
  return true;
}

/**
 * Refuse any git remote URL that does not push to the configured fork.
 * @param {string} url
 * @param {{fork: string}} [config]
 * @returns {true}
 */
export function assertForkRemote(url, config) {
  const candidate = typeof url === 'string' ? url.trim() : '';
  const safeUrl = redactCredentials(url);
  if (UPSTREAM_REMOTE_RE.test(candidate)) {
    throw new Error(`refusing to push to ${safeUrl}: upstream prettier/prettier is not allowed`);
  }
  if (isLocalRemote(candidate)) return true;

  const forkRaw = config && typeof config.fork === 'string' ? config.fork.trim() : DEFAULT_FORK;
  const forkAllowed = allowedForkName(forkRaw);
  const fork = escapeRegExp(forkRaw);
  const patterns = forkAllowed
    ? [
        new RegExp(`^https://(?:[^/\\s@]+@)?github\\.com/${fork}(?:\\.git)?/?$`, 'i'),
        new RegExp(`^git@github\\.com:${fork}(?:\\.git)?$`, 'i'),
        new RegExp(`^ssh://git@github\\.com/${fork}(?:\\.git)?$`, 'i'),
      ]
    : [];
  if (patterns.some((pattern) => pattern.test(candidate))) return true;
  throw new Error(
    `refusing to push to ${safeUrl}: only the fork ${config && config.fork ? config.fork : DEFAULT_FORK} is allowed`,
  );
}
