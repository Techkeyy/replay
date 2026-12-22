import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { resolveCommand } from './config.mjs';
import { childEnv } from './proc.mjs';

const execFileAsync = promisify(execFile);

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const TARBALL_VERSION_RE = /\.(?:tgz|tar(?:\.gz)?)$/i;

function stripTrailingVersionPunctuation(text) {
  let end = text.length;
  while (end > 0) {
    const ch = text[end - 1];
    if (ch !== '.' && ch !== ',' && ch !== ';' && ch !== ':') break;
    end -= 1;
  }
  return text.slice(0, end);
}

const REPORTER_VERSION_RE = /(?:^|[^A-Za-z0-9])Prettier\s+v?([0-9][0-9A-Za-z.+-]*)/i;

const loadedModules = new Map();

/**
 * Parse the reporter's Prettier version from an issue body.
 * Finds "Prettier" followed by an optional "v" and a semver on a bold header
 * or plain line. Returns null when there is none or it is not plain semver.
 * @param {string} body
 * @returns {string|null}
 */
export function parseReporterVersion(body) {
  if (typeof body !== 'string' || body.length === 0) return null;
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    const m = REPORTER_VERSION_RE.exec(line);
    if (!m) continue;
    const candidate = stripTrailingVersionPunctuation(m[1]);
    if (TARBALL_VERSION_RE.test(candidate)) return null;
    return SEMVER_RE.test(candidate) ? candidate : null;
  }
  return null;
}

async function defaultRun(cmd, args) {
  const options = { windowsHide: true, maxBuffer: 10 * 1024 * 1024, env: childEnv() };
  if (process.platform === 'win32') {
    const isNode = cmd.toLowerCase() === process.execPath.toLowerCase();
    // npm and .cmd shims need the shell on Windows; node itself does not.
    if (!isNode && (!path.isAbsolute(cmd) || /\.(?:cmd|bat)$/i.test(cmd))) {
      options.shell = true;
    }
  }
  await execFileAsync(cmd, args, options);
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function installedVersion(prefixDir) {
  const pkgPath = path.join(prefixDir, 'node_modules', 'prettier', 'package.json');
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

async function loadVersion(version, cacheDir, npmCommand, run) {
  const prefixDir = path.join(cacheDir, version);
  if (installedVersion(prefixDir) !== version) {
    const args = [
      'install',
      `prettier@${version}`,
      '--prefix',
      prefixDir,
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
    ];
    const fullArgs = [...npmCommand.prefixArgs, ...args];
    try {
      if (typeof run === 'function') {
        await run(npmCommand.cmd, fullArgs);
      } else {
        await defaultRun(npmCommand.cmd, fullArgs);
      }
    } catch (err) {
      throw new Error(`failed to install prettier@${version}: ${errorMessage(err)}`);
    }
  }

  const indexPath = path.join(prefixDir, 'node_modules', 'prettier', 'index.mjs');
  let mod;
  try {
    mod = await import(pathToFileURL(indexPath).href);
  } catch (err) {
    throw new Error(`failed to load prettier@${version}: ${errorMessage(err)}`);
  }
  if (mod && typeof mod.format === 'function') return mod;
  if (mod && mod.default && typeof mod.default.format === 'function') return mod.default;
  return mod && mod.default ? mod.default : mod;
}

/**
 * Load a specific Prettier version, installing it on demand into a cache
 * directory. Installed modules are memoized per version in this process.
 * @param {string} version
 * @param {{cacheDir?: string, npmBin?: string, run?: (cmd: string, args: string[]) => Promise<void>}} [options]
 * @returns {Promise<object>} the imported prettier module
 */
export async function loadPrettierVersion(version, options = {}) {
  if (typeof version === 'string' && TARBALL_VERSION_RE.test(version)) {
    throw new Error(`invalid prettier version: ${version}`);
  }
  const cacheDir =
    options.cacheDir ||
    process.env.REPLAY_PRETTIER_CACHE ||
    path.join(process.env.REPLAY_STATE_DIR || 'state', 'prettier-cache');
  const npmBin = options.npmBin || process.env.REPLAY_NPM_BIN || 'npm';
  const npmCommand = resolveCommand(npmBin);
  const run = options.run;

  if (loadedModules.has(version)) return loadedModules.get(version);

  const pending = loadVersion(version, cacheDir, npmCommand, run);
  loadedModules.set(version, pending);
  try {
    return await pending;
  } catch (err) {
    loadedModules.delete(version);
    throw err;
  }
}
