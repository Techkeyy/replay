// `replay drill`: the pull-the-plug test.
//
// It builds a hermetic fake world, starts a night with the fake fixer scripts,
// waits until the LAST issue's first fixer attempt is in flight inside the fake
// Tirion, kills the whole process tree, and restarts the same command. The night
// must resume the same night, finish issue N by re-running its attempt exactly
// once, and never redo the issues that were already final before the kill.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFakeWorld } from './fakeworld.mjs';
import { startFakeSonar } from './fakes/sonar-server.mjs';
import { inFlightAttempts } from './attempts.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPLAY_BIN = path.join(REPO_ROOT, 'bin', 'replay.mjs');
const AGENTS = ['replayer', 'triager', 'fixer', 'gatekeeper'];
const POLL_MS = 500;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readLines(file) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '');
  } catch {
    return [];
  }
}

function readJsonLines(file) {
  const entries = [];
  for (const line of readLines(file)) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') entries.push(parsed);
    } catch {
      // A kill can truncate the last line; ignore an unparseable line.
    }
  }
  return entries;
}

function countKey(table, n) {
  if (!table) return undefined;
  if (typeof table.get === 'function') {
    if (table.has(String(n))) return table.get(String(n));
    if (table.has(Number(n))) return table.get(Number(n));
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(table, String(n))) return table[String(n)];
  if (Object.prototype.hasOwnProperty.call(table, Number(n))) return table[Number(n)];
  return undefined;
}

/**
 * Count agent log lines per issue and per role from shift.log.jsonl entries.
 * Lines whose message says "skipped" are ignored (a skip is not a redo).
 * @param {object[]} entries
 * @returns {Record<string, Record<string, number>>}
 */
export function countAgentLogLines(entries) {
  const counts = {};
  for (const entry of entries || []) {
    if (!entry || typeof entry !== 'object') continue;
    const agent = entry.agent;
    if (!AGENTS.includes(agent)) continue;
    const message = String(entry.msg ?? '');
    if (/\bskipped\b/i.test(message)) continue;
    const match = /#(\d+)/.exec(message);
    if (!match) continue;
    const issue = match[1];
    if (!counts[issue]) {
      counts[issue] = {};
      for (const role of AGENTS) counts[issue][role] = 0;
    }
    counts[issue][agent] += 1;
  }
  return counts;
}

function countFor(table, n, agent) {
  const row = countKey(table, n);
  if (!row || typeof row !== 'object') return 0;
  const value = Number(row[agent]);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Pure verdict computation for the drill (also unit-tested with synthetic counts).
 * @param {object} params
 * @returns {{ok: boolean, redone: number, redoneIssues: number[], rerunOnce: boolean, allFinalWithPr: boolean, onePrPerIssue: boolean}}
 */
export function computeVerdict({
  issues = [],
  finishedBefore = [],
  beforeCounts = {},
  afterCounts = {},
  rerunLines = 0,
  killedIssue = null,
  resumeEvents = 0,
  ledgerIssues = {},
  prCounts = {},
  prReadyCounts = null,
  prTotal = null,
} = {}) {
  const issueNumbers = (Array.isArray(issues) ? issues : []).map((n) => Number(n));

  const redoneIssues = [];
  for (const raw of finishedBefore || []) {
    const n = Number(raw);
    let grew = false;
    for (const agent of AGENTS) {
      if (countFor(afterCounts, n, agent) > countFor(beforeCounts, n, agent)) {
        grew = true;
        break;
      }
    }
    if (grew) redoneIssues.push(n);
  }
  const redone = redoneIssues.length;

  const recordFor = (n) => {
    if (!ledgerIssues || typeof ledgerIssues !== 'object') return null;
    return ledgerIssues[String(n)] || ledgerIssues[Number(n)] || null;
  };
  const isFinalWithPr = (n) => {
    const record = recordFor(n);
    return Boolean(record && record.final === true && record.outcome === 'pr-opened');
  };
  const prCountFor = (n) => {
    const value = countKey(prCounts, n);
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  };

  const totalPrs =
    prTotal === null || prTotal === undefined
      ? Object.values(prCounts || {}).reduce((sum, value) => sum + (Number(value) || 0), 0)
      : Number(prTotal);

  const allFinalWithPr =
    issueNumbers.length > 0 && issueNumbers.every((n) => isFinalWithPr(n));
  const prReadyFor = (n) => {
    const value = countKey(prReadyCounts, n);
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  };
  const allPrsReady =
    prReadyCounts === null ||
    (issueNumbers.length > 0 && issueNumbers.every((n) => prReadyFor(n) === 1));
  const onePrPerIssue =
    issueNumbers.length > 0 &&
    issueNumbers.every((n) => prCountFor(n) === 1) &&
    totalPrs === issueNumbers.length &&
    allPrsReady;

  const rerunOnce =
    Number(rerunLines) === 1 &&
    killedIssue !== null &&
    killedIssue !== undefined &&
    isFinalWithPr(killedIssue) &&
    Number(resumeEvents) > 0;

  const hasFinishedBefore =
    issueNumbers.length <= 1 || (Array.isArray(finishedBefore) && finishedBefore.length > 0);
  const ok =
    redone === 0 && rerunOnce && allFinalWithPr && onePrPerIssue && hasFinishedBefore;
  return {
    ok,
    redone,
    redoneIssues,
    rerunOnce,
    rerunLines: Number(rerunLines) || 0,
    allFinalWithPr,
    onePrPerIssue,
    allPrsReady,
    hasFinishedBefore,
    totalPrs,
  };
}

function formatVerdictLine({ finishedBefore, redone, attempt, rerunCount }) {
  const list = finishedBefore.length > 0 ? `#${finishedBefore.join(', #')}` : '';
  const times = rerunCount === 1 ? 'once' : `${rerunCount} times`;
  return `issues finished before the kill: ${finishedBefore.length} (${list}); redone after restart: ${redone}; attempt ${attempt} re-run ${times}`;
}

function findNightDir(runsDir) {
  try {
    const names = fs
      .readdirSync(runsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
    return names.length > 0 ? names[names.length - 1] : null;
  } catch {
    return null;
  }
}

function spawnStart(env, cwd, issues) {
  const child = spawn(
    process.execPath,
    [REPLAY_BIN, 'start', '--hours', '1', '--max-issues', String(issues)],
    {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    },
  );
  let stdout = '';
  let stderr = '';
  if (child.stdout) child.stdout.on('data', (chunk) => (stdout += chunk.toString()));
  if (child.stderr) child.stderr.on('data', (chunk) => (stderr += chunk.toString()));
  const exited = new Promise((resolve) => {
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
    child.once('error', (err) => resolve({ code: null, signal: null, stdout, stderr, error: err.message }));
  });
  return { child, exited, getStdout: () => stdout, getStderr: () => stderr };
}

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

function killWholeTree(pid) {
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
      // fall through to the direct kill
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

function waitWithTimeout(promise, ms) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ timedOut: true, value: null });
    }, Math.max(1, Number(ms) || 0));
    promise.then((value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ timedOut: false, value });
    });
  });
}

function buildDrillEnv(baseEnv, world, sonar, { issues, sleepMs, runsDir }) {
  const env = {};
  for (const [key, value] of Object.entries(baseEnv || {})) {
    if (value === undefined) continue;
    if (
      key === 'DEEPSEEK' ||
      key.startsWith('DEEPSEEK_') ||
      key === 'SONAR_TOKEN' ||
      key === 'SONAR_FORK_PROJECT' ||
      key === 'GITHUB_TOKEN' ||
      key === 'GH_TOKEN' ||
      key === 'REPLAY_TEST_CRASH_AT' ||
      key === 'REPLAY_DRILL_SABOTAGE' ||
      key === 'FAKE_TIRION_SLEEP_ON_CALL' ||
      key === 'FAKE_TIRION_SLEEP_MS' ||
      key === 'FAKE_TIRION_SLEEP_MS_FIRST' ||
      key === 'FAKE_TIRION_FIX_AT'
    ) {
      continue;
    }
    env[key] = value;
  }
  Object.assign(env, world.env);
  env.SONAR_TOKEN = 'drill-test-token';
  env.SONAR_FORK_PROJECT = 'Techkeyy_prettier';
  env.SONAR_HOST_URL = sonar.url;
  env.REPLAY_COOLDOWN_SEC = '0';
  env.REPLAY_FORK = 'Techkeyy/prettier';
  env.REPLAY_NO_LLM = '1';
  env.REPLAY_NO_DOTENV = '1';
  env.REPLAY_SONAR_POLL = '1';
  env.REPLAY_SONAR_TIMEOUT = '5';
  env.REPLAY_STATE_DIR = world.env.REPLAY_STATE_DIR || path.join(world.dir, 'state');
  env.REPLAY_RUNS_DIR = runsDir;
  env.FAKE_TIRION_SLEEP_ON_CALL = String(issues);
  env.FAKE_TIRION_SLEEP_MS = String(sleepMs);
  env.FAKE_TIRION_SLEEP_MS_FIRST = '0';
  delete env.DEEPSEEK;
  delete env.DEEPSEEK_API_KEY;
  return env;
}

function readPrRecords(world) {
  const file = path.join(world.env.FAKE_GH_DIR || path.join(world.dir, 'fake-gh'), 'gh.jsonl');
  return readJsonLines(file);
}

/**
 * Run the pull-the-plug drill.
 * @param {{issues?: number, sleepMs?: number, timeoutSec?: number, env?: object, log?: Function}} [options]
 * @returns {Promise<{ok: boolean, report: object}>}
 */
export async function runDrill({
  issues = 3,
  sleepMs = 120000,
  timeoutSec = 180,
  env = process.env,
  log = console.log,
} = {}) {
  const issueCount = Number(issues);
  if (!Number.isInteger(issueCount) || issueCount < 1) {
    throw new Error(`issues must be a positive integer, got ${issues}`);
  }
  const totalTimeoutMs = Math.max(1, Number(timeoutSec) || 180) * 1000;
  const startedAt = Date.now();
  const say = (line) => {
    try {
      log(String(line));
    } catch {
      // logging must never break the drill
    }
  };

  say('replay drill: scripted fake fixer (the drill never calls the real Tirion; a real fix takes about 12 minutes)');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-drill-'));
  const world = buildFakeWorld(dir, { issues: issueCount });
  const runDir = path.join(dir, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  const runsDir = path.join(runDir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const stateDir = world.env.REPLAY_STATE_DIR || path.join(dir, 'state');
  const ledgerPath = path.join(stateDir, 'ledger.json');
  const issueNumbers = Array.from({ length: issueCount }, (_, i) => i + 1);

  let sonar = null;
  let firstChild = null;
  let secondChild = null;
  let worldRemoved = false;
  let finishedBefore = [];
  let beforeCounts = {};
  let afterCounts = {};
  let beforeEntryCount = 0;
  let beforeHumanCount = 0;
  let nightDir = null;
  let night = null;
  let killedIssue = null;
  let killedAttempt = null;
  let pid = null;
  let excerpt = [];
  let rerunCount = 0;
  let resumeEvents = 0;
  let prRecords = [];
  let prCounts = {};
  let prReadyCounts = {};
  let ledgerAfter = null;
  let restartExit = null;
  let failureReason = null;
  let verdict = {
    ok: false,
    redone: 0,
    redoneIssues: [],
    rerunOnce: false,
    rerunLines: 0,
    allFinalWithPr: false,
    onePrPerIssue: false,
    allPrsReady: false,
    totalPrs: 0,
  };

  const removeWorld = () => {
    if (worldRemoved) return;
    worldRemoved = true;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // best effort cleanup
    }
  };

  try {
    sonar = await startFakeSonar({
      defaultStatus: 'OK',
      ghDir: world.env.FAKE_GH_DIR,
      remoteDir: world.remoteDir,
    });
    const childEnv = buildDrillEnv(env || {}, world, sonar, {
      issues: issueCount,
      sleepMs,
      runsDir,
    });

    say(`drill world: ${dir}`);
    firstChild = spawnStart(childEnv, runDir, issueCount);
    pid = firstChild.child.pid;

    // Poll the ledger until the last issue's first fixer attempt is in flight.
    let inFlight = null;
    let firstExited = false;
    void firstChild.exited
      .then(() => {
        firstExited = true;
      })
      .catch(() => {});
    const pollDeadline = Date.now() + totalTimeoutMs;
    const lastIssue = issueNumbers[issueNumbers.length - 1];
    while (Date.now() < pollDeadline) {
      if (firstExited) {
        const result = await waitWithTimeout(firstChild.exited, 1000);
        const detail = result.value
          ? result.value.stderr || result.value.error || ''
          : '';
        failureReason = `night exited before the last issue's fixer attempt was in flight (code ${result.value ? result.value.code : 'unknown'})${detail ? `: ${String(detail).slice(-1000)}` : ''}`;
        break;
      }
      const ledgerSnapshot = readJson(ledgerPath, null);
      if (ledgerSnapshot && ledgerSnapshot.issues && typeof ledgerSnapshot.issues === 'object') {
        const attempts = inFlightAttempts({ state: ledgerSnapshot });
        const finals = Object.entries(ledgerSnapshot.issues)
          .filter(([, record]) => record && record.final === true)
          .map(([key]) => Number(key))
          .filter((value) => Number.isFinite(value))
          .sort((a, b) => a - b);
        // Only pull the plug on the hung LAST issue, after all earlier issues finished.
        const lastInFlight =
          attempts.find((entry) => Number(entry.n) === Number(lastIssue)) || null;
        if (lastInFlight && finals.length === issueCount - 1) {
          inFlight = lastInFlight;
          finishedBefore = finals;
          nightDir = findNightDir(runsDir);
          night = nightDir ? path.basename(nightDir) : null;
          const jsonlPath = nightDir
            ? path.join(runsDir, nightDir, 'shift.log.jsonl')
            : null;
          const beforeEntries = jsonlPath ? readJsonLines(jsonlPath) : [];
          beforeCounts = countAgentLogLines(beforeEntries);
          beforeEntryCount = beforeEntries.length;
          const humanPath = nightDir ? path.join(runsDir, nightDir, 'shift.log') : null;
          beforeHumanCount = humanPath ? readLines(humanPath).length : 0;
          killedIssue = inFlight.n;
          killedAttempt = inFlight.attempt;
          break;
        }
      }
      await delay(POLL_MS);
    }

    if (!inFlight) {
      if (!failureReason) {
        const ledgerSnapshot = readJson(ledgerPath, null);
        const finalsCount = ledgerSnapshot && ledgerSnapshot.issues
          ? Object.values(ledgerSnapshot.issues).filter((record) => record && record.final === true).length
          : 0;
        failureReason = `timed out after ${timeoutSec}s waiting for issue #${lastIssue}'s fixer attempt to be in flight with ${issueCount - 1} finished issue(s) (saw ${finalsCount} finished)`;
      }
    } else {
      // Pull the plug on the whole tree.
      killWholeTree(pid);
      say(`plug pulled (pid ${pid})`);
      await waitWithTimeout(firstChild.exited, 15000);

      // Restart the exact same command and environment.
      secondChild = spawnStart(childEnv, runDir, issueCount);
      const second = await waitWithTimeout(secondChild.exited, totalTimeoutMs);
      if (second.timedOut) {
        killWholeTree(secondChild.child.pid);
        await waitWithTimeout(secondChild.exited, 15000);
        failureReason = `restarted night timed out after ${timeoutSec}s`;
      } else {
        restartExit = second.value;
      }

      if (nightDir) {
        const humanPath = path.join(runsDir, nightDir, 'shift.log');
        const jsonlPath = path.join(runsDir, nightDir, 'shift.log.jsonl');
        const allHuman = readLines(humanPath);
        const allEntries = readJsonLines(jsonlPath);
        const newEntries = allEntries.slice(beforeEntryCount);
        afterCounts = countAgentLogLines(allEntries);

        const rerunPattern = new RegExp(
          `#${killedIssue}\\s+re-running attempt ${killedAttempt} \\(was in flight at crash\\)`,
        );
        rerunCount = newEntries.filter(
          (entry) =>
            entry &&
            entry.agent === 'fixer' &&
            rerunPattern.test(String(entry.msg ?? '')),
        ).length;
        resumeEvents = newEntries.filter(
          (entry) => entry && entry.event === 'resume' && entry.night === night,
        ).length;

        const beforePart = allHuman.slice(0, beforeHumanCount).slice(-8);
        const afterPart = allHuman.slice(beforeHumanCount).slice(0, 14);
        excerpt = [...beforePart, `>>> plug pulled (pid ${pid})`, ...afterPart];
      }

      ledgerAfter = readJson(ledgerPath, null);
      const ledgerIssues =
        ledgerAfter && ledgerAfter.issues && typeof ledgerAfter.issues === 'object'
          ? ledgerAfter.issues
          : {};
      prRecords = readPrRecords(world);
      prCounts = {};
      prReadyCounts = {};
      for (const record of prRecords) {
        const match = /^replay\/(\d+)$/.exec(String(record && record.head ? record.head : ''));
        if (!match) continue;
        const key = match[1];
        prCounts[key] = (prCounts[key] || 0) + 1;
        if (
          record.ready === true ||
          record.isDraft === false ||
          record.draft === false
        ) {
          prReadyCounts[key] = (prReadyCounts[key] || 0) + 1;
        }
      }

      verdict = computeVerdict({
        issues: issueNumbers,
        finishedBefore,
        beforeCounts,
        afterCounts,
        rerunLines: rerunCount,
        killedIssue,
        resumeEvents,
        ledgerIssues,
        prCounts,
        prReadyCounts,
        prTotal: prRecords.length,
      });
    }
  } catch (err) {
    failureReason = err && err.message ? err.message : String(err);
  } finally {
    const liveChildren = [firstChild, secondChild].filter(
      (entry) =>
        entry &&
        entry.child &&
        entry.child.pid &&
        entry.child.exitCode === null &&
        entry.child.signalCode === null,
    );
    for (const entry of liveChildren) {
      try {
        killWholeTree(entry.child.pid);
      } catch {
        // already gone
      }
    }
    if (liveChildren.length > 0) {
      await Promise.all(liveChildren.map((entry) => waitWithTimeout(entry.exited, 5000)));
    }
    if (sonar && typeof sonar.close === 'function') {
      try {
        await sonar.close();
      } catch {
        // ignore server close failure
      }
    }
  }

  if (failureReason) {
    verdict = {
      ok: false,
      redone: verdict.redone || 0,
      redoneIssues: verdict.redoneIssues || [],
      rerunOnce: false,
      rerunLines: rerunCount,
      allFinalWithPr: false,
      onePrPerIssue: false,
      allPrsReady: false,
      totalPrs: 0,
    };
  }

  const verdictLine = formatVerdictLine({
    finishedBefore,
    redone: verdict.redone,
    attempt: killedAttempt === null || killedAttempt === undefined ? '?' : killedAttempt,
    rerunCount,
  });
  say(verdictLine);

  say(`  night: ${night || 'unknown'}; issues: ${issueNumbers.map((n) => `#${n}`).join(', ')}`);
  say(
    `  killed in flight: ${killedIssue === null || killedIssue === undefined ? 'none' : `issue #${killedIssue} attempt ${killedAttempt}`}; pid: ${pid ?? 'none'}`,
  );
  say(
    `  resume events: ${resumeEvents}; re-run lines: ${rerunCount}; PR creates: ${
      prRecords.length > 0 ? Object.entries(prCounts).map(([n, c]) => `#${n}=${c}`).join(', ') : 'none'
    }`,
  );
  if (restartExit) {
    say(`  restarted night exit code: ${restartExit.code}`);
  }
  if (failureReason) {
    say(`  reason: ${failureReason}`);
  }
  if (excerpt.length > 0) {
    say('  log excerpt around the kill:');
    for (const line of excerpt) say(`  ${line}`);
  }

  const ok = Boolean(verdict.ok) && !failureReason;
  if (ok) {
    removeWorld();
  } else {
    say(`world kept at: ${dir}`);
  }

  const report = {
    ok,
    verdictLine,
    issues: issueNumbers,
    night,
    killedIssue,
    killedAttempt,
    finishedBefore,
    redone: verdict.redone,
    redoneIssues: verdict.redoneIssues,
    rerunOnce: verdict.rerunOnce,
    rerunLines: rerunCount,
    resumeEvents,
    allFinalWithPr: verdict.allFinalWithPr,
    onePrPerIssue: verdict.onePrPerIssue,
    allPrsReady: verdict.allPrsReady,
    prCounts,
    prReadyCounts,
    prTotal: prRecords.length,
    beforeCounts,
    afterCounts,
    excerpt,
    worldDir: ok ? null : dir,
    failureReason,
    restartExitCode: restartExit ? restartExit.code : null,
    durationMs: Date.now() - startedAt,
  };
  return { ok, report };
}
