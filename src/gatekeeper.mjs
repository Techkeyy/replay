import fs from 'node:fs';
import path from 'node:path';
import { assertForkRepo, resolveCommand } from './config.mjs';
import { buildCliArgs } from './replayer.mjs';
import { buildRepro } from './fixer.mjs';
import { run as procRun } from './proc.mjs';
import { runJest, familyPaths } from './jest.mjs';
import { commitAll, pushBranch, deleteRemoteBranch, removeWorktree } from './gitops.mjs';
import { normalize } from './verdict.mjs';

const MAX_ATTEMPTS = 3;
const TEXT_LIMIT = 2000;
const FORMAT_TIMEOUT_MS = 60000;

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
  const minutes = Number.isFinite(seconds) && seconds > 0 ? seconds / 60 : 20;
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

async function evaluateGateA({ worktree, input, parser, options, expected, tirionResult, run }) {
  if (!tirionResult || tirionResult.status !== 'done') {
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

async function evaluateGateB({ config, worktree, testDir }) {
  const resolvedWorktree = path.resolve(worktree);
  const resolvedTestDir = path.isAbsolute(testDir)
    ? path.resolve(testDir)
    : path.resolve(resolvedWorktree, testDir);
  const rel = path.relative(resolvedWorktree, resolvedTestDir).split(path.sep).join('/');
  const match = /^tests\/format\/([^/]+)\//.exec(rel);
  const lang = match ? match[1] : rel.split('/')[2] || 'js';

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

  const suites = familyPaths(lang);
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
  return String(config.sonarHost || 'https://sonarcloud.io').replace(/\/+$/, '');
}

function sonarBranch(n) {
  return `replay/${n}`;
}

function sonarHeaders(config) {
  const token = config.sonarToken || '';
  return {
    Authorization: `Basic ${Buffer.from(`${token}:`).toString('base64')}`,
  };
}

function sonarDashboardUrl(config, n) {
  return `${sonarBase(config)}/dashboard?id=${encodeURIComponent(config.sonarProject)}&branch=${encodeURIComponent(sonarBranch(n))}`;
}

async function fetchSonarStatus({ config, n, fetchImpl }) {
  const url = `${sonarBase(config)}/api/qualitygates/project_status?projectKey=${encodeURIComponent(config.sonarProject)}&branch=${encodeURIComponent(sonarBranch(n))}`;
  let response;
  try {
    response = await fetchImpl(url, { headers: sonarHeaders(config) });
  } catch (err) {
    return { status: 'NONE', error: errorMessage(err) };
  }
  const ok =
    response && (response.ok === true || (response.ok === undefined && response.status === 200));
  if (!ok) return { status: 'NONE', httpStatus: response ? response.status : null };
  let body;
  try {
    body = await response.json();
  } catch {
    return { status: 'NONE' };
  }
  const status =
    body && body.projectStatus && typeof body.projectStatus.status === 'string'
      ? body.projectStatus.status
      : 'NONE';
  return { status };
}

async function pollSonar({ config, n, fetchImpl, sleep }) {
  const timeoutMs = Math.max(0, Number(config.sonarTimeoutSec ?? 1200) * 1000);
  const pollMs = Math.max(0, Number(config.sonarPollSec ?? 15) * 1000);
  const deadline = Date.now() + timeoutMs;
  const url = sonarDashboardUrl(config, n);
  let lastError = null;

  for (;;) {
    const result = await fetchSonarStatus({ config, n, fetchImpl });
    if (result.error) lastError = result.error;
    if (result.status === 'OK' || result.status === 'ERROR') {
      return { status: result.status, url };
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

async function fetchSonarIssues({ config, n, fetchImpl }) {
  const url = `${sonarBase(config)}/api/issues/search?componentKeys=${encodeURIComponent(config.sonarProject)}&branch=${encodeURIComponent(sonarBranch(n))}&resolved=false&ps=50`;
  let response;
  try {
    response = await fetchImpl(url, { headers: sonarHeaders(config) });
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
    `\`\`\`${lang}`,
    String(input ?? ''),
    '```',
    '',
    "### Reporter's expected output",
    `\`\`\`${lang}`,
    String(expected ?? ''),
    '```',
    '',
    '### Verdicts',
    `- Still broken on latest Prettier ${info.prettierVersion ?? 'unknown'}.`,
    `- Reporter's Prettier version: ${info.reporterVersion ?? 'unknown'}.`,
    `- Broken on ${info.brokenOn ?? 'unknown'}; fine on ${info.fineOn ?? 'unknown'}.`,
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
  return run(ghCmd.cmd, [...prefix, ...args], { cwd, timeoutMs: 60000 });
}

async function openOrFindPr({ config, n, branch, titleText, body, run, cwd }) {
  const listResult = await runGh({
    config,
    args: ['pr', 'list', '-R', config.fork, '--head', branch, '--state', 'all', '--json', 'url'],
    run,
    cwd,
  });
  if (listResult.code === 0 && String(listResult.stdout || '').trim()) {
    try {
      const parsed = JSON.parse(listResult.stdout);
      if (Array.isArray(parsed)) {
        const found = parsed.find((entry) => entry && typeof entry.url === 'string' && entry.url);
        if (found) return found.url;
      }
    } catch {
      // fall through to create
    }
  }

  const createResult = await runGh({
    config,
    args: [
      'pr',
      'create',
      '-R',
      config.fork,
      '--base',
      'main',
      '--head',
      branch,
      '--title',
      titleText,
      '--body',
      body,
    ],
    run,
    cwd,
  });
  if (createResult.code !== 0) {
    const detail = String(createResult.stderr || createResult.stdout || '').trim();
    throw new Error(`gh pr create failed (code ${createResult.code})${detail ? `: ${detail}` : ''}`);
  }
  return String(createResult.stdout || '').trim();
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

  const issueObj = issue && typeof issue === 'object' ? issue : {};
  const issueTitle = issueObj.title ?? `issue ${n}`;
  const worktree = triage.worktree;
  const testDir = triage.testDir;
  const branch = triage.branch || `replay/${n}`;
  const resolvedTestDir = path.isAbsolute(testDir)
    ? path.resolve(testDir)
    : path.resolve(worktree, testDir);
  const testRel = path.relative(path.resolve(worktree), resolvedTestDir).split(path.sep).join('/');

  function logLine(message) {
    if (log && typeof log.agent === 'function') log.agent('gatekeeper', message);
  }

  let attempt = 1;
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
  noteSession(attempt, tirionResult);

  let gateA = { ok: false, detail: '' };
  let gateB = { ok: false, tests: { passed: 0, total: 0 }, suites: [] };
  let gateC = { status: 'not-configured', url: null };
  let prUrl = null;
  let reason = null;
  let pushed = false;
  let sonarRetryUsed = false;
  let outcome = null;
  let lastFailedSuites = [];

  while (true) {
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
        logLine(`#${n} -> fixer: gate a failed, sending back for attempt ${next}`);
        tirionResult = await fix({
          attempt: next,
          failure: resultA.failure,
          resumeSession: lastSessionId,
        });
        attempt = next;
        noteSession(attempt, tirionResult);
        continue;
      }
      reason = `gate a failed after ${attempt} attempts`;
      outcome = 'gave-up';
      break;
    }

    const resultB = await evaluateGateB({ config, worktree, testDir });
    gateB = resultB.gateB;
    lastFailedSuites = resultB.failedSuites || [];

    if (!resultB.ok) {
      if (attempt < MAX_ATTEMPTS && !sonarRetryUsed) {
        const next = attempt + 1;
        logLine(`#${n} -> fixer: gate b failed, sending back for attempt ${next}`);
        tirionResult = await fix({
          attempt: next,
          failure: resultB.failure,
          resumeSession: lastSessionId,
        });
        attempt = next;
        noteSession(attempt, tirionResult);
        continue;
      }
      const suiteLabel =
        lastFailedSuites.length > 0
          ? lastFailedSuites
              .map((name) => String(name).replace(/\/format\.test\.js$/, ''))
              .join(', ')
          : 'tests failed';
      reason = `gate b failed after ${attempt} attempts (${suiteLabel})`;
      outcome = 'gave-up';
      break;
    }

    if (!config.sonarToken || !config.sonarProject) {
      gateC = { status: 'not-configured', url: null };
      outcome = 'held-sonar-not-configured';
      reason = 'sonar not configured';
      break;
    }

    await commitAll(config, n, `fix: ${issueTitle} (replay)`, { cwd: worktree });
    await pushBranch(config, n, { cwd: worktree });
    pushed = true;
    logLine(
      `#${n} gates a+b passed, pushed replay/${n} to the fork, waiting for SonarQube (up to ${formatTimeoutMinutes(config.sonarTimeoutSec)} min)`,
    );

    const polled = await pollSonar({ config, n, fetchImpl, sleep: delay });
    gateC = { status: polled.status, url: polled.url };

    if (polled.status === 'OK') {
      const prTitle = `[replay] fix prettier#${n}: ${issueTitle}`;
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
      prUrl = await openOrFindPr({
        config,
        n,
        branch,
        titleText: prTitle,
        body,
        run,
        cwd: config.forkDir || worktree,
      });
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
        const issues = await fetchSonarIssues({ config, n, fetchImpl });
        if (issues.length === 0) {
          reason = 'sonar ERROR with no open issues to send back';
          outcome = 'gave-up';
          break;
        }
        sonarRetryUsed = true;
        const next = attempt + 1;
        logLine(
          `gatekeeper -> fixer #${n}: sonar ERROR, sending ${issues.length} issues back (once)`,
        );
        logLine(`#${n} -> fixer: sonar ERROR, sending back for attempt ${next}`);
        tirionResult = await fix({
          attempt: next,
          sonarIssues: issues,
          resumeSession: lastSessionId,
        });
        attempt = next;
        noteSession(attempt, tirionResult);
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

  let patchPath = null;
  if (outcome === 'gave-up') {
    if (pushed) {
      try {
        await deleteRemoteBranch(config, n, { cwd: worktree });
      } catch (err) {
        reason = `${reason}; remote branch cleanup failed: ${errorMessage(err)}`;
      }
    }
    try {
      patchPath = await captureGiveUpPatch({ config, n, worktree, patchDir, run });
    } catch {
      patchPath = null;
    }
    await removeWorktree(config, n, { deleteLocalBranch: true });
  }

  const gatekeeperRecord = {
    outcome,
    attempts: attempt,
    gateA: { ok: gateA.ok, detail: gateA.detail },
    gateB: {
      ok: gateB.ok,
      tests: { passed: gateB.tests.passed, total: gateB.tests.total },
      suites: [...gateB.suites],
    },
    gateC: { status: gateC.status, url: gateC.url },
    prUrl,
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
