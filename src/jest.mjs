import fs from 'node:fs';
import path from 'node:path';
import { childEnv, run } from './proc.mjs';
import { lastTestsSummary, parseMarkerName, summaryCount } from './text.mjs';

const ANSI_RE = /\u001B\[[0-?]*[ -/]*[@-~]/g;
const TAIL_CHARS = 6000;
const FAMILY_LANGS = new Set(['js', 'typescript', 'jsx', 'flow']);

function stripAnsi(text) {
  return String(text || '').replace(ANSI_RE, '');
}

function parseTestsSummary(output) {
  const summary = lastTestsSummary(output);
  const failedCount = summary === null ? null : summaryCount(summary, 'failed');
  const passedCount = summary === null ? null : summaryCount(summary, 'passed');
  const totalCount = summary === null ? null : summaryCount(summary, 'total');
  const failed = failedCount === null ? 0 : failedCount;
  const passed = passedCount === null ? 0 : passedCount;
  const total = totalCount === null ? failed + passed : totalCount;
  return { passed, failed, total };
}

function parseFailedSuites(output) {
  const suites = [];
  const seen = new Set();
  for (const line of output.split(/\r?\n/)) {
    const captured = parseMarkerName(line, 'FAIL');
    if (captured === null) continue;
    let name = captured;
    name = name.replace(/ \(\d+(?:\.\d+)?\s*m?s\)$/, '');
    if (!seen.has(name)) {
      seen.add(name);
      suites.push(name);
    }
  }
  return suites;
}

/**
 * Run Jest in a fork worktree on the given paths.
 * @param {{cwd: string, paths: string[], workers?: number, update?: boolean, config?: object, extraArgs?: string[]}} params
 * @returns {Promise<{code: number|null, passed: boolean, tests: {passed: number, failed: number, total: number}, failedSuites: string[], tail: string, timedOut: boolean}>}
 */
export async function runJest({ cwd, paths = [], workers, update = false, config, extraArgs = [] }) {
  const maxWorkers = workers ?? config?.maxWorkers ?? 1;
  const script = config?.jestBin
    ? path.isAbsolute(config.jestBin)
      ? config.jestBin
      : path.resolve(config.jestBin)
    : path.join(cwd || '.', 'node_modules', 'jest', 'bin', 'jest.js');

  const jestArgs = [script, ...paths, `--maxWorkers=${maxWorkers}`];
  if (update) jestArgs.push('-u');
  if (Array.isArray(extraArgs) && extraArgs.length > 0) jestArgs.push(...extraArgs);

  let cmd = 'node';
  let args = jestArgs;
  if (process.platform === 'linux') {
    cmd = 'nice';
    args = ['-n', '10', 'node', ...jestArgs];
  }

  const timeoutMs = (config?.jestTimeoutSec || 2400) * 1000;
  const result = await run(cmd, args, { cwd, timeoutMs, env: childEnv() });
  const combined = `${result.stdout || ''}\n${result.stderr || ''}`;
  const clean = stripAnsi(combined).replace(/\r\n?/g, '\n');
  const tests = parseTestsSummary(clean);
  const failedSuites = parseFailedSuites(clean);
  const tail = clean.slice(-TAIL_CHARS);
  const passed = result.code === 0 && !result.timedOut && tests.failed === 0;

  return {
    code: result.code,
    passed,
    tests,
    failedSuites,
    tail,
    timedOut: result.timedOut,
  };
}

/**
 * Paths whose full test suite must stay green for a language family.
 * Only paths that exist in the worktree are returned.
 * @param {string} lang
 * @param {string|{worktree?: string, root?: string}} [worktree]
 * @returns {string[]}
 */
export function familyPaths(lang, worktree = '.') {
  const root =
    worktree && typeof worktree === 'object'
      ? worktree.worktree ?? worktree.root ?? '.'
      : worktree || '.';
  const candidates = FAMILY_LANGS.has(lang)
    ? ['tests/format/js', 'tests/format/typescript', 'tests/format/jsx', 'tests/format/flow']
    : [`tests/format/${lang}`, 'tests/format/misc'];
  return candidates.filter((rel) => fs.existsSync(path.resolve(root, rel)));
}
