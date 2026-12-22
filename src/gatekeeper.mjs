import fs from 'node:fs';
import path from 'node:path';
import { assertForkRepo, resolveCommand } from './config.mjs';
import { buildCliArgs } from './replayer.mjs';
import { buildRepro } from './fixer.mjs';
import { run as procRun } from './proc.mjs';
import { runJest, familyPaths } from './jest.mjs';
import {
  compactSonarIssues,
  formatSonarIssue,
} from './sonar-issues.mjs';
import { fetchSonarDuplications, formatGateCondition } from './sonar-gate.mjs';
import {
  commitAll,
  pushBranch,
  deleteRemoteBranch,
  removeWorktree,
  changedPathsSinceBase,
  isIgnoredWorktreePath,
} from './gitops.mjs';
import { normalize } from './verdict.mjs';
import { codeFence, sanitizeTitle } from './text.mjs';
import { testFolderDigest } from './triager.mjs';

const MAX_ATTEMPTS = 3;
const TEXT_LIMIT = 2000;
const FORMAT_TIMEOUT_MS = 60000;
const SONAR_FETCH_TIMEOUT_MS = 30000;

function truncateText(text, max = TEXT_LIMIT) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n... (truncated)`;
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function formatTimeoutMinutes(timeoutSec) {
  const seconds = Number(timeoutSec);
  const minutes = Number.isFinite(seconds) && seconds > 0 ? seconds / 60 : 15;
  return Number.isInteger(minutes) ? String(minutes) : String(Number(minutes.toFixed(2)));
}

export async function captureGiveUpPatch({ config, n, worktree, patchDir, run }) {
  if (!patchDir || !fs.existsSync(worktree)) return null;
  const paths = [];
  for (const dirName of ['src', 'tests']) {
    if (fs.existsSync(path.join(worktree, dirName))) paths.push(dirName);
  }
  if (paths.length === 0) return null;
  // No exclude pathspec: ignored directories like node_modules make git add fail.
  const addResult = await run('git', ['add', '-A'], {
    cwd: worktree,
    timeoutMs: 60000,
  });
  if (!addResult || addResult.code !== 0) return null;
  for (const ignored of ['.tirion', '.agents', '.claude', 'node_modules']) {
    if (fs.existsSync(path.join(worktree, ignored))) {
      await run('git', ['reset', '-q', '--', ignored], { cwd: worktree, timeoutMs: 60000 });
    }
  }
  const baseRef = String(config.baseRef || 'main');
  const diffResult = await run(
    'git',
    ['diff', '--cached', baseRef, '--', ...paths],
    { cwd: worktree, timeoutMs: 60000 },
  );
  if (!diffResult || diffResult.code !== 0) return null;
  const diffText = String(diffResult.stdout || '');
  if (diffText.trim() === '') return null;
  fs.mkdirSync(patchDir, { recursive: true });
  const patchPath = path.join(patchDir, `${n}.patch`);
  fs.writeFileSync(patchPath, diffText, 'utf8');
  return patchPath;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatOptions(parser, options) {
  const opts = options && typeof options === 'object' ? { ...options } : {};
  if (parser !== undefined && parser !== null && parser !== '') {
    opts.parser = String(parser);
  } else {
    delete opts.parser;
  }
  return opts;
}

function tirionFailureReason(result) {
  if (!result || typeof result !== 'object') return 'no Tirion result';
  if (result.status === 'no-change') return 'no source change was made';
  if (result.status === 'timeout') {
    const detail = result.finalText || result.reason;
    return detail && String(detail).trim() ? String(detail) : 'Tirion timed out';
  }
  if (result.status === 'failed') {
    const detail = result.finalText || result.reason;
    return detail && String(detail).trim() ? String(detail) : 'Tirion failed';
  }
  return `Tirion ${result.status ?? 'failed'}`;
}

function resultChangedWorktree(result) {
  if (!result || typeof result !== 'object') return false;
  if (result.status === 'done') return true;
  return Array.isArray(result.changedFiles) && result.changedFiles.length > 0;
}

function suiteLabelOf(failedSuites) {
  if (!Array.isArray(failedSuites) || failedSuites.length === 0) return 'tests failed';
  return failedSuites
    .map((name) => String(name).replace(/\/format\.test\.js$/, ''))
    .join(', ');
}

async function evaluateGateA({ worktree, input, parser, options, expected, tirionResult, run }) {
  if (!resultChangedWorktree(tirionResult)) {
    const failure = tirionFailureReason(tirionResult);
    return { ok: false, detail: failure, failure };
  }

  const opts = formatOptions(parser, options);
  const cliArgs = buildCliArgs(opts);
  const repro = buildRepro(parser, input, options);
  const bin = path.join(worktree, 'bin', 'prettier.cjs');
  const format = (text) =>
    run(process.execPath, [bin, ...cliArgs], {
      cwd: worktree,
      input: text,
      timeoutMs: FORMAT_TIMEOUT_MS,
    });

  let first;
  try {
    first = await format(input ?? '');
  } catch (err) {
    const msg = errorMessage(err);
    return {
      ok: false,
      detail: `prettier failed: ${msg}`,
      failure: `Repro: ${repro}\n\nPrettier failed to run: ${msg}`,
    };
  }

  if (first.timedOut) {
    return {
      ok: false,
      detail: 'prettier timed out',
      failure: `Repro: ${repro}\n\nPrettier timed out`,
    };
  }
  if (first.code !== 0) {
    const stderr = String(first.stderr || first.stdout || '').trim();
    const failure = `Repro: ${repro}\n\nPrettier failed (exit ${first.code})${stderr ? `:\n${stderr}` : ''}`;
    return {
      ok: false,
      detail: `prettier failed: ${truncateText(stderr || `exit ${first.code}`, 500)}`,
      failure,
    };
  }

  const actual = String(first.stdout ?? '');
  const expectedText = expected ?? '';
  if (normalize(actual) !== normalize(expectedText)) {
    const failure = [
      `Repro: ${repro}`,
      `Printed:\n${truncateText(actual)}`,
      `Expected:\n${truncateText(expectedText)}`,
    ].join('\n\n');
    return { ok: false, detail: 'output did not match expected', failure };
  }

  let second;
  try {
    second = await format(actual);
  } catch (err) {
    const msg = errorMessage(err);
    return {
      ok: false,
      detail: `re-format failed: ${msg}`,
      failure: `Repro: ${repro}\n\nPrettier failed while re-formatting its output: ${msg}`,
    };
  }
  if (second.timedOut || second.code !== 0) {
    const stderr = String(second.stderr || second.stdout || '').trim();
    return {
      ok: false,
      detail: 're-format failed',
      failure: `Repro: ${repro}\n\nPrettier failed while re-formatting its output${stderr ? `:\n${stderr}` : ''}`,
    };
  }
  if (normalize(second.stdout) !== normalize(actual)) {
    const failure = [
      `Repro: ${repro}`,
      `Printed:\n${truncateText(actual)}`,
      `Re-formatting that output changed it to:\n${truncateText(second.stdout)}`,
    ].join('\n\n');
    return { ok: false, detail: 'output is not stable', failure };
  }

  return { ok: true, detail: 'formatted output matches expected and is stable', failure: null };
}

function gateBFailureText(label, result, failedSuites) {
  return [
    `Gate B failed (${label}).`,
    `Failed suites: ${failedSuites.join(', ')}`,
    '',
    String(result.tail || ''),
  ].join('\n');
}

/**
 * Return changed paths that are neither under src/ nor inside the issue's own
 * generated test folder.
 * @param {string[]} changedPaths
 * @param {{worktree: string, testDir?: string}} options
 * @returns {string[]}
 */
export function changedFilesOutsideAllowed(changedPaths, { worktree, testDir } = {}) {
  const root = path.resolve(worktree || '.');
  let testRel = null;
  if (testDir) {
    const abs = path.isAbsolute(testDir) ? path.resolve(testDir) : path.resolve(root, testDir);
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (rel && !rel.startsWith('..')) testRel = rel;
  }
  const outside = [];
  for (const raw of Array.isArray(changedPaths) ? changedPaths : []) {
    const rel = String(raw ?? '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    if (!rel || isIgnoredWorktreePath(rel)) continue;
    if (rel.startsWith('src/')) continue;
    if (testRel && (rel === testRel || rel.startsWith(`${testRel}/`))) continue;
    if (!outside.includes(rel)) outside.push(rel);
  }
  return outside;
}

async function evaluateGateB({ config, worktree, testDir, testDigest }) {
  const resolvedWorktree = path.resolve(worktree);
  const resolvedTestDir = path.isAbsolute(testDir)
    ? path.resolve(testDir)
    : path.resolve(resolvedWorktree, testDir);
  const rel = path.relative(resolvedWorktree, resolvedTestDir).split(path.sep).join('/');
  const match = /^tests\/format\/([^/]+)\//.exec(rel);
  const lang = match ? match[1] : rel.split('/')[2] || 'js';

  let changedPaths;
  try {
    changedPaths = await changedPathsSinceBase(resolvedWorktree, config && config.baseRef);
  } catch (err) {
    const detail = `git change check failed: ${errorMessage(err)}`;
    return {
      ok: false,
      gateB: {
        ok: false,
        tests: { passed: 0, total: 0 },
        suites: [],
        detail,
      },
      failedSuites: [],
      failure: gateBFailureText('changed files check failed', { tail: detail }, []),
    };
  }
  const outside = changedFilesOutsideAllowed(changedPaths, {
    worktree: resolvedWorktree,
    testDir: resolvedTestDir,
  });
  if (outside.length > 0) {
    const detail = `changed files outside src/: ${outside.join(', ')}`;
    const files = outside.join(', ');
    const failure = [
      `Gate B failed (changed files outside src/).`,
      detail,
      `Restore those files with git checkout (for example: git checkout -- ${files}) and fix the bug in src/ without changing existing expected output.`,
      'Do not commit. Summarise what you changed.',
    ].join('\n');
    return {
      ok: false,
      gateB: {
        ok: false,
        tests: { passed: 0, total: 0 },
        suites: [],
        detail,
      },
      failedSuites: outside,
      failure,
    };
  }

  if (typeof testDigest === 'string' && testDigest !== '') {
    let actual = null;
    try {
      actual = testFolderDigest(resolvedTestDir);
    } catch (err) {
      actual = `error: ${errorMessage(err)}`;
    }
    if (actual !== testDigest) {
      const detail = 'the generated test was modified';
      const failure = [
        'Gate B failed (the generated test was modified).',
        detail,
        'Restore the generated test folder and do not edit the generated test; fix the bug in src/ without changing existing expected output.',
      ].join('\n');
      return {
        ok: false,
        gateB: {
          ok: false,
          tests: { passed: 0, total: 0 },
          suites: [],
          detail,
        },
        failedSuites: [rel],
        failure,
      };
    }
  }

  const target = await runJest({
    cwd: worktree,
    paths: [rel],
    workers: config.maxWorkers,
    config,
  });
  if (!target.passed) {
    const failedSuites =
      target.failedSuites && target.failedSuites.length > 0 ? target.failedSuites : [rel];
    return {
      ok: false,
      gateB: {
        ok: false,
        tests: { passed: target.tests.passed, total: target.tests.total },
        suites: [rel],
      },
      failedSuites,
      failure: gateBFailureText('generated test', target, failedSuites),
    };
  }

  const suites = familyPaths(lang, worktree);
  const family = await runJest({
    cwd: worktree,
    paths: suites,
    workers: config.maxWorkers,
    config,
  });
  const gateB = {
    ok: family.passed,
    tests: { passed: family.tests.passed, total: family.tests.total },
    suites,
  };
  if (!family.passed) {
    const failedSuites =
      family.failedSuites && family.failedSuites.length > 0 ? family.failedSuites : suites;
    return {
      ok: false,
      gateB,
      failedSuites,
      failure: gateBFailureText(`family ${lang}`, family, failedSuites),
    };
  }
  return { ok: true, gateB, failedSuites: [], failure: null };
}

function sonarBase(config) {
  const base = String(config.sonarHost || 'https://sonarcloud.io');
  let end = base.length;
  while (end > 0 && base[end - 1] === '/') end -= 1;
  return base.slice(0, end);
}

function sonarHeaders(config) {
  const token = config.sonarToken || '';
  return {
    Authorization: `Basic ${Buffer.from(`${token}:`).toString('base64')}`,
  };
}

function prNumberFromUrl(url) {
  const match = /\/pull\/(\d+)(?:[/?#]|$)/i.exec(String(url || ''));
  return match ? Number(match[1]) : null;
}

function normalizePrNumber(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text);
  return prNumberFromUrl(text);
}

function sonarDashboardUrl(config, prNumber) {
  return `${sonarBase(config)}/dashboard?id=${encodeURIComponent(config.sonarProject)}&pullRequest=${encodeURIComponent(String(prNumber))}`;
}

async function fetchPullRequestAnalysed({ config, prNumber, headSha, fetchImpl }) {
  const url = `${sonarBase(config)}/api/project_pull_requests/list?project=${encodeURIComponent(config.sonarProject)}`;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: sonarHeaders(config),
      signal: AbortSignal.timeout(SONAR_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    return { analysed: false, error: errorMessage(err) };
  }
  const ok =
    response && (response.ok === true || (response.ok === undefined && response.status === 200));
  if (!ok) return { analysed: false, httpStatus: response ? response.status : null };
  let body;
  try {
    body = await response.json();
  } catch {
    return { analysed: false };
  }
  const pullRequests = body && Array.isArray(body.pullRequests) ? body.pullRequests : [];
  const entry = pullRequests.find((item) => item && String(item.key) === String(prNumber));
  if (!entry) return { analysed: false };
  const sha =
    entry.commit && typeof entry.commit.sha === 'string' ? entry.commit.sha : null;
  if (!sha || !headSha || sha !== String(headSha)) return { analysed: false };
  return { analysed: true };
}

async function fetchSonarStatus({ config, prNumber, fetchImpl }) {
  const url = `${sonarBase(config)}/api/qualitygates/project_status?projectKey=${encodeURIComponent(config.sonarProject)}&pullRequest=${encodeURIComponent(String(prNumber))}`;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: sonarHeaders(config),
      signal: AbortSignal.timeout(SONAR_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    return { status: 'NONE', conditions: [], error: errorMessage(err) };
  }
  const ok =
    response && (response.ok === true || (response.ok === undefined && response.status === 200));
  if (!ok) return { status: 'NONE', conditions: [], httpStatus: response ? response.status : null };
  let body;
  try {
    body = await response.json();
  } catch {
    return { status: 'NONE', conditions: [] };
  }
  const status =
    body && body.projectStatus && typeof body.projectStatus.status === 'string'
      ? body.projectStatus.status
      : 'NONE';
  const rawConditions =
    body && body.projectStatus && Array.isArray(body.projectStatus.conditions)
      ? body.projectStatus.conditions
      : [];
  const conditions = rawConditions
    .filter((condition) => condition && condition.status === 'ERROR')
    .map((condition) => ({
      metricKey: condition.metricKey,
      actualValue: condition.actualValue,
      comparator: condition.comparator,
      errorThreshold: condition.errorThreshold,
    }));
  return { status, conditions };
}

async function pollSonar({ config, prNumber, headSha, fetchImpl, sleep }) {
  const timeoutMs = Math.max(0, Number(config.sonarTimeoutSec ?? 900) * 1000);
  const pollMs = Math.max(0, Number(config.sonarPollSec ?? 30) * 1000);
  const deadline = Date.now() + timeoutMs;
  const url = sonarDashboardUrl(config, prNumber);
  let lastError = null;

  for (;;) {
    const analysed = await fetchPullRequestAnalysed({
      config,
      prNumber,
      headSha,
      fetchImpl,
    });
    if (analysed.error) lastError = analysed.error;
    if (analysed.analysed) {
      const result = await fetchSonarStatus({ config, prNumber, fetchImpl });
      if (result.error) lastError = result.error;
      if (result.status === 'OK' || result.status === 'ERROR') {
        return {
          status: result.status,
          url,
          conditions: Array.isArray(result.conditions) ? result.conditions : [],
        };
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { status: 'timeout', url, error: lastError };
    }
    const waitMs = pollMs > 0 ? Math.min(pollMs, remaining) : remaining;
    await sleep(Math.max(1, waitMs));
    if (Date.now() >= deadline) {
      return { status: 'timeout', url, error: lastError };
    }
  }
}

async function fetchSonarIssues({ config, prNumber, fetchImpl }) {
  const url = `${sonarBase(config)}/api/issues/search?componentKeys=${encodeURIComponent(config.sonarProject)}&pullRequest=${encodeURIComponent(String(prNumber))}&resolved=false&ps=50`;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: sonarHeaders(config),
      signal: AbortSignal.timeout(SONAR_FETCH_TIMEOUT_MS),
    });
  } catch {
    return [];
  }
  const ok =
    response && (response.ok === true || (response.ok === undefined && response.status === 200));
  if (!ok) return [];
  let body;
  try {
    body = await response.json();
  } catch {
    return [];
  }
  return Array.isArray(body && body.issues) ? body.issues : [];
}

function prShortName(url) {
  const match = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(String(url || ''));
  return match ? `${match[1]}#${match[2]}` : String(url || 'unknown');
}

function isIssueWordChar(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function isIssueRefChar(ch) {
  return ch === '.' || ch === '-' || isIssueWordChar(ch);
}

function issueRefMatchStart(value, hashIndex, minStart) {
  if (hashIndex === 0 || !isIssueRefChar(value[hashIndex - 1])) return -1;
  let repoStart = hashIndex - 1;
  while (repoStart > 0 && isIssueRefChar(value[repoStart - 1])) repoStart -= 1;
  const slash = repoStart - 1;
  if (slash < 0 || value[slash] !== '/') return -1;
  const ownerEnd = slash - 1;
  if (ownerEnd < 0 || !isIssueRefChar(value[ownerEnd])) return -1;
  let ownerStart = ownerEnd;
  while (ownerStart > 0 && isIssueRefChar(value[ownerStart - 1])) ownerStart -= 1;
  if (ownerStart >= minStart) return ownerStart;
  if (minStart <= ownerEnd && minStart >= ownerStart && isIssueRefChar(value[minStart])) {
    return minStart;
  }
  return -1;
}

function replaceIssueRefs(text) {
  const value = String(text ?? 'gate C failed');
  let output = '';
  let cursor = 0;
  let index = 0;
  while (index < value.length) {
    if (value[index] !== '#') {
      index += 1;
      continue;
    }
    let digitsEnd = index + 1;
    while (digitsEnd < value.length) {
      const code = value.charCodeAt(digitsEnd);
      if (code < 48 || code > 57) break;
      digitsEnd += 1;
    }
    const hasDigits = digitsEnd > index + 1;
    const boundary = digitsEnd >= value.length || !isIssueWordChar(value[digitsEnd]);
    if (!hasDigits || !boundary) {
      index += 1;
      continue;
    }
    let start = issueRefMatchStart(value, index, cursor);
    if (start < 0) start = index;
    output += value.slice(cursor, start);
    output += `issue ${value.slice(index + 1, digitsEnd)}`;
    cursor = digitsEnd;
    index = digitsEnd;
  }
  return output + value.slice(cursor);
}

function safeCloseComment(reason) {
  return replaceIssueRefs(reason ?? 'gate C failed');
}

export function buildCloseComment(reason, gateC) {
  const base = String(reason ?? 'gate C failed');
  const conditions =
    gateC && gateC.status === 'ERROR' && Array.isArray(gateC.conditions)
      ? gateC.conditions
      : [];
  const metrics = conditions.map((condition) => formatGateCondition(condition)).join(', ');
  const text = metrics ? `${base}. Quality gate: ${metrics}` : base;
  return safeCloseComment(text);
}

function buildPrBody({
  n,
  issue,
  parser,
  input,
  expected,
  verdictInfo,
  gateA,
  gateB,
  gateC,
  sessions,
  testRel,
}) {
  const info = verdictInfo && typeof verdictInfo === 'object' ? verdictInfo : {};
  const upstreamUrl =
    issue && issue.url ? issue.url : `https://github.com/prettier/prettier/issues/${n}`;
  const playground = issue ? issue.link || issue.playgroundLink || null : null;
  const lang = parser || 'text';
  const suites = Array.isArray(gateB.suites) && gateB.suites.length > 0
    ? gateB.suites.join(', ')
    : 'none';
  const sessionLines =
    sessions.length > 0
      ? sessions.map((entry) => `- attempt ${entry.attempt}: ${entry.sessionId}`).join('\n')
      : '- none';

  return [
    'This is a fork-only proposal produced by Replay. Nothing is submitted to upstream.',
    '',
    `Upstream issue: \`${upstreamUrl}\``,
    playground ? `Reporter's playground: \`${playground}\`` : "Reporter's playground: none",
    '',
    "### Reporter's input",
    codeFence(String(input ?? ''), lang),
    '',
    "### Reporter's expected output",
    codeFence(String(expected ?? ''), lang),
    '',
    '### Verdicts',
    `- Still broken on latest Prettier ${info.prettierVersion ?? 'unknown'}.`,
    `- Reporter's Prettier version: ${info.reporterVersion ?? 'unknown'}.`,
    '',
    '### Gate A — expected output',
    `${gateA.ok ? 'PASS' : 'FAIL'}: ${gateA.detail}`,
    '',
    '### Gate B — existing tests',
    `${gateB.ok ? 'PASS' : 'FAIL'} — ${gateB.tests.passed}/${gateB.tests.total} tests passed.`,
    `Suites run: ${suites}`,
    testRel ? `Generated test: ${testRel}` : '',
    '',
    '### Gate C — SonarQube',
    `Status: ${gateC.status}`,
    gateC.url ? `Dashboard: ${gateC.url}` : '',
    '',
    '### Sonar issues on this PR',
    ...(Array.isArray(gateC.issues) && gateC.issues.length > 0
      ? gateC.issues.map((issue) => `- ${formatSonarIssue(issue)}`)
      : ['- none']),
    '',
    '### Tirion sessions',
    sessionLines,
    '',
    'Produced by Replay; this PR is a fork-only proposal.',
  ].join('\n');
}

async function runGh({ config, args, run, cwd }) {
  const ghCmd =
    config.ghCmd && typeof config.ghCmd === 'object' && config.ghCmd.cmd
      ? config.ghCmd
      : resolveCommand(config.gh || 'gh');
  const prefix = Array.isArray(ghCmd.prefixArgs) ? ghCmd.prefixArgs : [];
  return run(ghCmd.cmd, [...prefix, ...args], { cwd, timeoutMs: 60000, env: process.env });
}

function ghOutput(result) {
  return String((result && (result.stderr || result.stdout)) || '').trim();
}

async function listOpenPr({ config, branch, run, cwd }) {
  const listResult = await runGh({
    config,
    args: [
      'pr',
      'list',
      '--repo',
      config.fork,
      '--head',
      branch,
      '--state',
      'open',
      '--json',
      'url,number',
    ],
    run,
    cwd,
  });
  if (listResult.code !== 0 || !String(listResult.stdout || '').trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(listResult.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  for (const entry of parsed) {
    if (!entry || typeof entry.url !== 'string' || entry.url.trim() === '') continue;
    const number = normalizePrNumber(entry.number ?? entry.url);
    if (number !== null) return { url: entry.url, number };
  }
  return null;
}

async function createDraftPr({ config, branch, titleText, body, run, cwd }) {
  const createResult = await runGh({
    config,
    args: [
      'pr',
      'create',
      '--repo',
      config.fork,
      '--base',
      'main',
      '--head',
      branch,
      '--draft',
      '--title',
      titleText,
      '--body',
      body,
    ],
    run,
    cwd,
  });
  if (createResult.code !== 0) {
    const detail = ghOutput(createResult);
    throw new Error(
      `gh pr create failed (code ${createResult.code})${detail ? `: ${detail}` : ''}`,
    );
  }
  const url = String(createResult.stdout || '').trim();
  const number = prNumberFromUrl(url);
  if (number === null) {
    throw new Error(`gh pr create did not return a pull request number: ${url || '(empty)'}`);
  }
  return { url, number };
}

async function openOrFindPr({ config, branch, titleText, body, run, cwd }) {
  const existing = await listOpenPr({ config, branch, run, cwd });
  if (existing) return existing;
  return createDraftPr({ config, branch, titleText, body, run, cwd });
}

async function markPrReady({ config, prNumber, run, cwd }) {
  const result = await runGh({
    config,
    args: ['pr', 'ready', String(prNumber), '--repo', config.fork],
    run,
    cwd,
  });
  if (result.code !== 0) {
    const detail = ghOutput(result);
    throw new Error(
      `gh pr ready failed (code ${result.code})${detail ? `: ${detail}` : ''}`,
    );
  }
}

async function editPrBody({ config, prNumber, body, run, cwd }) {
  const result = await runGh({
    config,
    args: ['pr', 'edit', String(prNumber), '--repo', config.fork, '--body', body],
    run,
    cwd,
  });
  if (result.code !== 0) {
    const detail = ghOutput(result);
    throw new Error(
      `gh pr edit failed (code ${result.code})${detail ? `: ${detail}` : ''}`,
    );
  }
}

async function closePr({ config, prNumber, comment, run, cwd }) {
  const result = await runGh({
    config,
    args: [
      'pr',
      'close',
      String(prNumber),
      '--repo',
      config.fork,
      '--comment',
      comment,
    ],
    run,
    cwd,
  });
  if (result.code !== 0) {
    const detail = ghOutput(result);
    throw new Error(
      `gh pr close failed (code ${result.code})${detail ? `: ${detail}` : ''}`,
    );
  }
}

/**
 * Decide whether a Tirion fix may reach a pull request.
 * @param {object} params
 * @param {string} [params.patchDir] directory for a saved give-up patch
 * @returns {Promise<{outcome: string, attempts: number, gateA: object, gateB: object, gateC: object, prUrl: string|null, reason: string|null, sessions: object[], patch: string|null}>}
 */
export async function runGatekeeper({
  config,
  n,
  issue,
  triage,
  fixerResult,
  input,
  parser,
  options,
  current,
  expected,
  verdictInfo,
  ledger,
  log,
  fix,
  patchDir,
  fetchImpl = fetch,
  run = procRun,
} = {}) {
  assertForkRepo(config.fork, config);

  const existing = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  if (existing && existing.gatekeeper && existing.gatekeeper.outcome === 'pr-opened') {
    return { ...existing.gatekeeper };
  }
  const existingGatekeeper = existing && existing.gatekeeper ? existing.gatekeeper : null;
  const closePendingRecord = Boolean(
    existingGatekeeper &&
      existingGatekeeper.closePending === true &&
      existingGatekeeper.pending === true,
  );
  const looksPending = Boolean(
    existingGatekeeper &&
      !['pr-opened', 'gave-up', 'held-sonar-not-configured'].includes(
        existingGatekeeper.outcome,
      ) &&
      (existingGatekeeper.pending === true ||
        (existing && existing.final !== true &&
          (existingGatekeeper.prNumber ?? existingGatekeeper.gateC?.prNumber) !== undefined &&
          (existingGatekeeper.headSha ?? existingGatekeeper.pushedHeadSha) !== undefined)),
  );
  const pendingRecord = looksPending ? existingGatekeeper : null;

  const issueObj = issue && typeof issue === 'object' ? issue : {};
  const issueTitle = issueObj.title ?? `issue ${n}`;
  const safeIssueTitle = sanitizeTitle(issueTitle);
  const worktree = triage.worktree;
  const testDir = triage.testDir;
  const branch = triage.branch || `replay/${n}`;
  const resolvedTestDir = path.isAbsolute(testDir)
    ? path.resolve(testDir)
    : path.resolve(worktree, testDir);
  const testRel = path.relative(path.resolve(worktree), resolvedTestDir).split(path.sep).join('/');
  const storedTriage =
    existing && existing.triage && typeof existing.triage === 'object' ? existing.triage : null;
  const storedDigest =
    storedTriage && typeof storedTriage.testDigest === 'string' && storedTriage.testDigest !== ''
      ? storedTriage.testDigest
      : existing && typeof existing.testDigest === 'string' && existing.testDigest !== ''
        ? existing.testDigest
        : null;
  const testDigest =
    triage && typeof triage === 'object' && typeof triage.testDigest === 'string' && triage.testDigest !== ''
      ? triage.testDigest
      : storedDigest;

  function logLine(message) {
    if (log && typeof log.agent === 'function') log.agent('gatekeeper', message);
  }

  let attempt = pendingRecord ? Math.max(1, Number(pendingRecord.attempts) || 1) : 1;
  let tirionResult = fixerResult || { status: 'none', sessionId: null };
  let lastSessionId = null;
  const sessions = [];
  function noteSession(attemptNo, result) {
    const sessionId =
      result && typeof result.sessionId === 'string' && result.sessionId.length > 0
        ? result.sessionId
        : null;
    if (sessionId) {
      sessions.push({ attempt: attemptNo, sessionId });
      lastSessionId = sessionId;
    }
  }
  if (pendingRecord) {
    if (Array.isArray(pendingRecord.sessions)) {
      for (const entry of pendingRecord.sessions) {
        if (entry && typeof entry === 'object') {
          sessions.push({ ...entry });
          if (typeof entry.sessionId === 'string' && entry.sessionId.length > 0) {
            lastSessionId = entry.sessionId;
          }
        }
      }
    }
    if (!lastSessionId && fixerResult && typeof fixerResult.sessionId === 'string') {
      lastSessionId = fixerResult.sessionId;
    }
  } else {
    noteSession(attempt, tirionResult);
  }

  let gateA =
    pendingRecord && pendingRecord.gateA
      ? { ok: pendingRecord.gateA.ok === true, detail: pendingRecord.gateA.detail ?? '' }
      : { ok: false, detail: '' };
  let gateB =
    pendingRecord && pendingRecord.gateB
      ? {
          ok: pendingRecord.gateB.ok === true,
          tests: {
            passed: Number(pendingRecord.gateB.tests && pendingRecord.gateB.tests.passed) || 0,
            total: Number(pendingRecord.gateB.tests && pendingRecord.gateB.tests.total) || 0,
          },
          suites: Array.isArray(pendingRecord.gateB.suites)
            ? [...pendingRecord.gateB.suites]
            : [],
          ...(pendingRecord.gateB.detail !== undefined
            ? { detail: pendingRecord.gateB.detail }
            : {}),
        }
      : { ok: false, tests: { passed: 0, total: 0 }, suites: [] };
  let gateC =
    pendingRecord && pendingRecord.gateC
      ? {
          status: pendingRecord.gateC.status ?? 'pending',
          url: pendingRecord.gateC.url ?? null,
          prNumber: normalizePrNumber(
            pendingRecord.gateC.prNumber ?? pendingRecord.prNumber ?? pendingRecord.prUrl,
          ),
          issues: Array.isArray(pendingRecord.gateC.issues)
            ? pendingRecord.gateC.issues.map((issue) => ({ ...issue }))
            : [],
          conditions: Array.isArray(pendingRecord.gateC.conditions)
            ? pendingRecord.gateC.conditions.map((condition) => ({ ...condition }))
            : [],
        }
      : { status: 'not-reached', url: null, prNumber: null, issues: [], conditions: [] };
  let prUrl = pendingRecord ? pendingRecord.prUrl ?? null : null;
  let prNumber = pendingRecord
    ? normalizePrNumber(
        pendingRecord.prNumber ?? pendingRecord.gateC?.prNumber ?? pendingRecord.prUrl,
      )
    : null;
  let pushedHeadSha = pendingRecord
    ? pendingRecord.headSha ??
      pendingRecord.pushedHeadSha ??
      pendingRecord.pushedSha ??
      pendingRecord.sha ??
      null
    : null;
  if (pendingRecord && !prUrl && prNumber !== null) {
    prUrl = `https://github.com/${config.fork}/pull/${prNumber}`;
  }
  let reason = null;
  let pushed = Boolean(pendingRecord);
  let sonarRetryUsed = pendingRecord ? Boolean(pendingRecord.sonarRetryUsed) : false;
  let outcome = null;
  let lastFailedSuites = [];
  let lastGateFailure = null;
  let worktreeHasSourceChanges = resultChangedWorktree(fixerResult);
  let skipGates = Boolean(pendingRecord);

  function persistPending() {
    if (!ledger || typeof ledger.upsert !== 'function') return;
    const pending = {
      outcome: null,
      pending: true,
      attempts: attempt,
      attempt,
      gateA: { ok: gateA.ok, detail: gateA.detail },
      gateB: {
        ok: gateB.ok,
        tests: { passed: gateB.tests.passed, total: gateB.tests.total },
        suites: [...(gateB.suites || [])],
        ...(gateB.detail !== undefined ? { detail: gateB.detail } : {}),
      },
      gateC: {
        status: gateC.status,
        url: gateC.url,
        prNumber: prNumber ?? gateC.prNumber ?? null,
        issues: Array.isArray(gateC.issues)
          ? gateC.issues.map((issue) => ({ ...issue }))
          : [],
        conditions: Array.isArray(gateC.conditions)
          ? gateC.conditions.map((condition) => ({ ...condition }))
          : [],
      },
      prUrl,
      prNumber: prNumber ?? null,
      headSha: pushedHeadSha,
      pushedHeadSha,
      pushedSha: pushedHeadSha,
      sonarRetryUsed,
      sessions: sessions.map((entry) => ({ ...entry })),
    };
    ledger.upsert(n, { gatekeeper: pending, final: false });
  }

  if (closePendingRecord) {
    reason = pendingRecord.reason ?? 'gate c failed';
    outcome = 'gave-up';
  } else {
  for (;;) {
    if (
      !skipGates &&
      attempt > 1 &&
      lastGateFailure &&
      worktreeHasSourceChanges &&
      !resultChangedWorktree(tirionResult)
    ) {
      const retryNote = 'retry made no source change';
      if (lastGateFailure.gate === 'b') {
        reason = `gate b failed after ${attempt} attempts (${retryNote}): ${suiteLabelOf(lastGateFailure.failedSuites)}`;
      } else if (lastGateFailure.gate === 'a') {
        reason = `gate a failed after ${attempt} attempts (${retryNote})`;
      } else {
        reason = `gate c failed after ${attempt} attempts (${retryNote})`;
      }
      if (lastGateFailure.gate === 'a' || lastGateFailure.gate === 'b') {
        gateC = { status: 'not-reached', url: null, prNumber: null, issues: [], conditions: [] };
      }
      outcome = 'gave-up';
      break;
    }

    if (!skipGates) {
      const resultA = await evaluateGateA({
        worktree,
        input,
        parser,
        options,
        expected,
        tirionResult,
        run,
      });
      gateA = { ok: resultA.ok, detail: resultA.detail };

      if (!resultA.ok) {
        if (attempt < MAX_ATTEMPTS && !sonarRetryUsed) {
          const next = attempt + 1;
          lastGateFailure = { gate: 'a' };
          logLine(`#${n} -> fixer: gate a failed, sending back for attempt ${next}`);
          tirionResult = await fix({
            attempt: next,
            failure: resultA.failure,
            resumeSession: lastSessionId,
          });
          attempt = next;
          noteSession(attempt, tirionResult);
          if (resultChangedWorktree(tirionResult)) worktreeHasSourceChanges = true;
          continue;
        }
        gateC = { status: 'not-reached', url: null, prNumber: null, issues: [], conditions: [] };
        reason = `gate a failed after ${attempt} attempts`;
        outcome = 'gave-up';
        break;
      }

      const resultB = await evaluateGateB({ config, worktree, testDir, testDigest });
      gateB = resultB.gateB;
      lastFailedSuites = resultB.failedSuites || [];

      if (!resultB.ok) {
        if (attempt < MAX_ATTEMPTS && !sonarRetryUsed) {
          const next = attempt + 1;
          lastGateFailure = { gate: 'b', failedSuites: [...lastFailedSuites] };
          logLine(`#${n} -> fixer: gate b failed, sending back for attempt ${next}`);
          tirionResult = await fix({
            attempt: next,
            failure: resultB.failure,
            resumeSession: lastSessionId,
          });
          attempt = next;
          noteSession(attempt, tirionResult);
          if (resultChangedWorktree(tirionResult)) worktreeHasSourceChanges = true;
          continue;
        }
        gateC = { status: 'not-reached', url: null, prNumber: null, issues: [], conditions: [] };
        reason = `gate b failed after ${attempt} attempts (${suiteLabelOf(lastFailedSuites)})`;
        outcome = 'gave-up';
        break;
      }

      lastGateFailure = null;

      if (!config.sonarToken || !config.sonarProject) {
        gateC = { status: 'not-configured', url: null, prNumber: null, conditions: [] };
        outcome = 'held-sonar-not-configured';
        reason = 'sonar not configured';
        break;
      }

      const headSha = await commitAll(config, n, `fix: ${safeIssueTitle} (replay)`, { cwd: worktree });
      await pushBranch(config, n, { cwd: worktree });
      pushed = true;
      pushedHeadSha = String(headSha || '').trim();

      const ghCwd = config.forkDir || worktree;
      if (prNumber === null) {
        const prTitle = `[replay] fix prettier#${n}: ${safeIssueTitle}`;
        const preliminaryBody = buildPrBody({
          n,
          issue: issueObj,
          parser,
          input,
          expected,
          verdictInfo,
          gateA,
          gateB,
          gateC: { status: 'pending', url: null },
          sessions,
          testRel,
        });
        const opened = await openOrFindPr({
          config,
          branch,
          titleText: prTitle,
          body: preliminaryBody,
          run,
          cwd: ghCwd,
        });
        prUrl = opened.url;
        prNumber = opened.number;
      }

      gateC = {
        status: 'pending',
        url: sonarDashboardUrl(config, prNumber),
        prNumber,
        conditions: [],
      };
      logLine(
        `#${n} gates a+b passed, pushed replay/${n} to the fork, waiting for SonarQube (up to ${formatTimeoutMinutes(config.sonarTimeoutSec)} min)`,
      );
      persistPending();
    } else {
      skipGates = false;
      if (prNumber !== null) {
        const dashboard = sonarDashboardUrl(config, prNumber);
        gateC = {
          status: gateC.status ?? 'pending',
          url: dashboard,
          prNumber,
          issues: Array.isArray(gateC.issues) ? gateC.issues : [],
          conditions: Array.isArray(gateC.conditions) ? gateC.conditions : [],
        };
      }
    }

    const polled = await pollSonar({
      config,
      prNumber,
      headSha: pushedHeadSha,
      fetchImpl,
      sleep: delay,
    });
    let finalSonarIssues = [];
    let finalConditions = [];
    let finalDuplications = [];
    if (polled.status === 'OK' || polled.status === 'ERROR') {
      finalSonarIssues = await fetchSonarIssues({ config, prNumber, fetchImpl });
      finalConditions =
        polled.status === 'ERROR' && Array.isArray(polled.conditions) ? polled.conditions : [];
      if (
        polled.status === 'ERROR' &&
        finalConditions.some((condition) =>
          String(condition && condition.metricKey !== undefined ? condition.metricKey : '')
            .toLowerCase()
            .includes('duplicated'),
        )
      ) {
        try {
          finalDuplications = await fetchSonarDuplications({ config, prNumber, fetchImpl });
        } catch {
          finalDuplications = [];
        }
      }
      gateC = {
        status: polled.status,
        url: polled.url,
        prNumber,
        issues: compactSonarIssues(finalSonarIssues, config.sonarProject),
        conditions: finalConditions.map((condition) => ({ ...condition })),
      };
    } else {
      gateC = { status: polled.status, url: polled.url, prNumber, issues: [], conditions: [] };
    }

    if (polled.status === 'OK') {
      const ghCwd = config.forkDir || worktree;
      const body = buildPrBody({
        n,
        issue: issueObj,
        parser,
        input,
        expected,
        verdictInfo,
        gateA,
        gateB,
        gateC,
        sessions,
        testRel,
      });
      await markPrReady({ config, prNumber, run, cwd: ghCwd });
      await editPrBody({ config, prNumber, body, run, cwd: ghCwd });
      outcome = 'pr-opened';
      break;
    }

    if (polled.status === 'timeout') {
      reason = 'sonar timeout';
      outcome = 'gave-up';
      break;
    }

    if (polled.status === 'ERROR') {
      if (!sonarRetryUsed && attempt < MAX_ATTEMPTS) {
        const issues = finalSonarIssues;
        if (issues.length === 0 && finalConditions.length === 0) {
          reason = 'sonar ERROR with no open issues to send back';
          outcome = 'gave-up';
          break;
        }
        sonarRetryUsed = true;
        const next = attempt + 1;
        lastGateFailure = { gate: 'c', conditions: finalConditions.map((condition) => ({ ...condition })) };
        const sent =
          issues.length > 0 ? `${issues.length} issues` : 'the failing gate conditions';
        logLine(`gatekeeper -> fixer #${n}: sonar ERROR, sending ${sent} back (once)`);
        logLine(`#${n} -> fixer: sonar ERROR, sending back for attempt ${next}`);
        attempt = next;
        // Persist before calling Tirion: a crash during the retry must never send a second retry.
        persistPending();
        tirionResult = await fix({
          attempt: next,
          sonarIssues: issues,
          sonarGate: {
            conditions: finalConditions.map((condition) => ({ ...condition })),
            duplications: finalDuplications.map((group) => ({ ...group })),
          },
          resumeSession: lastSessionId,
        });
        noteSession(attempt, tirionResult);
        if (resultChangedWorktree(tirionResult)) worktreeHasSourceChanges = true;
        persistPending();
        continue;
      }
      reason = sonarRetryUsed
        ? 'sonar ERROR after retry'
        : `sonar ERROR after ${attempt} attempts`;
      outcome = 'gave-up';
      break;
    }

    reason = `sonar ${polled.status}`;
    outcome = 'gave-up';
    break;
  }
  }

  let patchPath =
    pendingRecord && typeof pendingRecord.patch === 'string' && pendingRecord.patch !== ''
      ? pendingRecord.patch
      : null;
  if (outcome === 'gave-up') {
    if (!patchPath) {
      try {
        patchPath = await captureGiveUpPatch({ config, n, worktree, patchDir, run });
      } catch {
        patchPath = null;
      }
    }
    const closeComment = buildCloseComment(reason, gateC);
    if (prNumber !== null || pushed) {
      const closePending = {
        outcome: null,
        pending: true,
        closePending: true,
        attempts: attempt,
        attempt,
        gateA: { ok: gateA.ok, detail: gateA.detail },
        gateB: {
          ok: gateB.ok,
          tests: { passed: gateB.tests.passed, total: gateB.tests.total },
          suites: [...gateB.suites],
          ...(gateB.detail !== undefined ? { detail: gateB.detail } : {}),
        },
        gateC: {
          status: gateC.status,
          url: gateC.url,
          prNumber: prNumber ?? gateC.prNumber ?? null,
          issues: Array.isArray(gateC.issues)
            ? gateC.issues.map((issue) => ({ ...issue }))
            : [],
          conditions: Array.isArray(gateC.conditions)
            ? gateC.conditions.map((condition) => ({ ...condition }))
            : [],
        },
        prUrl,
        prNumber: prNumber ?? null,
        headSha: pushedHeadSha,
        pushedHeadSha,
        pushedSha: pushedHeadSha,
        sonarRetryUsed,
        reason,
        sessions: sessions.map((entry) => ({ ...entry })),
        patch: patchPath,
      };
      if (ledger && typeof ledger.upsert === 'function') {
        ledger.upsert(n, { gatekeeper: closePending, final: false });
      }
    }
    const finishCwd = config.forkDir || worktree;
    if (prNumber !== null) {
      try {
        await closePr({
          config,
          prNumber,
          comment: closeComment,
          run,
          cwd: finishCwd,
        });
      } catch (err) {
        const message = errorMessage(err);
        if (!/already closed/i.test(message)) {
          reason = `${reason}; pull request close failed: ${message}`;
        }
      }
    }
    if (pushed) {
      try {
        await deleteRemoteBranch(config, n, { cwd: finishCwd });
      } catch (err) {
        reason = `${reason}; remote branch cleanup failed: ${errorMessage(err)}`;
      }
    }
    await removeWorktree(config, n, { deleteLocalBranch: true });
  }

  const gatekeeperRecord = {
    outcome,
    pending: false,
    attempts: attempt,
    attempt,
    gateA: { ok: gateA.ok, detail: gateA.detail },
    gateB: {
      ok: gateB.ok,
      tests: { passed: gateB.tests.passed, total: gateB.tests.total },
      suites: [...gateB.suites],
      ...(gateB.detail !== undefined ? { detail: gateB.detail } : {}),
    },
    gateC: {
      status: gateC.status,
      url: gateC.url,
      prNumber: prNumber ?? null,
      issues: Array.isArray(gateC.issues)
        ? gateC.issues.map((issue) => ({ ...issue }))
        : [],
      conditions: Array.isArray(gateC.conditions)
        ? gateC.conditions.map((condition) => ({ ...condition }))
        : [],
    },
    prUrl: outcome === 'pr-opened' ? prUrl : null,
    prNumber: prNumber ?? null,
    headSha: pushedHeadSha,
    pushedHeadSha,
    pushedSha: pushedHeadSha,
    sonarRetryUsed,
    reason,
    sessions,
    patch: patchPath,
  };

  if (ledger && typeof ledger.upsert === 'function') {
    ledger.upsert(n, { gatekeeper: gatekeeperRecord, final: true, outcome });
  }
  if (ledger && typeof ledger.setStage === 'function') {
    const stageStatus =
      outcome === 'pr-opened' ? 'done' : outcome === 'held-sonar-not-configured' ? 'skipped' : 'failed';
    const stageDetail =
      outcome === 'pr-opened'
        ? `PR ${prShortName(prUrl)}`
        : outcome === 'held-sonar-not-configured'
          ? 'held: sonar not configured (no push, no PR)'
          : reason;
    ledger.setStage(n, 'gatekeeper', stageStatus, stageDetail);
  }

  if (outcome === 'pr-opened') {
    logLine(
      `#${n} PASS tests ${gateB.tests.passed}/${gateB.tests.total}, sonar OK, PR ${prShortName(prUrl)}`,
    );
  } else if (outcome === 'held-sonar-not-configured') {
    logLine(
      `#${n} HOLD tests ${gateB.tests.passed}/${gateB.tests.total}, sonar not-configured, no push, no PR`,
    );
  } else {
    logLine(`#${n} GAVE UP ${reason}`);
  }

  return { ...gatekeeperRecord };
}
