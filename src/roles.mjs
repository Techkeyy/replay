import path from 'node:path';
import { tool } from '@future-agi/omega-core';
import { replayIssue } from './replayer.mjs';
import { parseIssue } from './playground.mjs';
import { isEligible, triageIssue } from './triager.mjs';
import { runFixer } from './fixer.mjs';
import { runGatekeeper } from './gatekeeper.mjs';
import { formatSonarIssue } from './sonar-issues.mjs';

// The four Omega role tools. They are thin wrappers: all durable state lives in
// the ledger (and raw issues in state/issues/<n>.json), and each tool returns a
// small JSON summary that is stored in the workflow checkpoint.
//
// Test/drill crash hook: when REPLAY_TEST_CRASH_AT equals a role name, that role
// kills its own process as its very first action. This simulates pulling the plug
// in the middle of the crew at a deterministic point. It is used only by tests
// and `replay drill`; normal runs never set the variable.

const ROLE_NAMES = ['replayer', 'triager', 'fixer', 'gatekeeper'];

const ROLE_DESCRIPTIONS = {
  replayer:
    "Replayer: replays the reporter's playground input on the latest Prettier (and on the reporter's version when it looks fixed) and saves a verdict: fixed / still-broken / unclear.",
  triager:
    "Triager: keeps only still-broken issues and turns each one into a failing regression test in the fork worktree; skips issues that are fixed, unclear, not replayable or labelled to skip.",
  fixer:
    'Fixer: hands the failing test and repro to Tirion for its first fix attempt; it never writes code itself.',
  gatekeeper:
    "Gatekeeper: checks the reporter's expected output, the existing test suites and the SonarQube quality gate, then opens a fork-only PR only when all three pass.",
};

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowMs(state) {
  if (state && typeof state.now === 'function') {
    const value = Number(state.now());
    if (Number.isFinite(value)) return value;
  }
  return Date.now();
}

function formatSeconds(ms) {
  const seconds = ms / 1000;
  if (Number.isInteger(seconds)) return String(seconds);
  return String(Number(seconds.toFixed(3)));
}

/**
 * Wait until config.cooldownSec has passed since the previous Tirion attempt
 * ended. The first attempt of the process never waits, and cooldownSec 0 means
 * no sleeping. The shared state carries { attempts, lastEndedAt, log, sleep, now }.
 * @param {{cooldownSec?: number}} config
 * @param {object} state
 * @returns {Promise<number>} milliseconds slept
 */
export async function cooldownIfNeeded(config, state = {}) {
  const cooldownSec = Number(config && config.cooldownSec);
  if (!Number.isFinite(cooldownSec) || cooldownSec <= 0) return 0;
  const attempts = Number(state && state.attempts) || 0;
  if (attempts <= 0) return 0;
  const endedAt = Number(state.lastEndedAt ?? state.lastAttemptEndedAt ?? state.endedAt);
  if (!Number.isFinite(endedAt)) return 0;
  const elapsed = nowMs(state) - endedAt;
  const waitMs = Math.max(0, cooldownSec * 1000 - elapsed);
  if (waitMs <= 0) return 0;

  const message = `cooldown ${formatSeconds(waitMs)}s before next attempt`;
  const log = state.log;
  if (log) {
    if (typeof log.info === 'function') log.info(message, { event: 'cooldown' });
    else if (typeof log.agent === 'function') log.agent('cooldown', message);
    else if (typeof log === 'function') log(message);
  }
  const sleep = typeof state.sleep === 'function' ? state.sleep : defaultSleep;
  await sleep(waitMs);
  return waitMs;
}

function ensureCooldownState(ctx) {
  if (!ctx.cooldownState || typeof ctx.cooldownState !== 'object') {
    ctx.cooldownState = {
      attempts: 0,
      lastEndedAt: null,
      log: ctx.log,
      sleep: ctx.sleep,
      now: ctx.now,
    };
  } else {
    if (!ctx.cooldownState.log) ctx.cooldownState.log = ctx.log;
    if (!ctx.cooldownState.sleep && typeof ctx.sleep === 'function') {
      ctx.cooldownState.sleep = ctx.sleep;
    }
    if (!ctx.cooldownState.now && typeof ctx.now === 'function') {
      ctx.cooldownState.now = ctx.now;
    }
  }
  return ctx.cooldownState;
}

async function withCooldown(ctx, fn) {
  const state = ensureCooldownState(ctx);
  await cooldownIfNeeded(ctx.config, state);
  try {
    return await fn();
  } finally {
    state.attempts = (Number(state.attempts) || 0) + 1;
    state.lastEndedAt = nowMs(state);
  }
}

function setProgress(ctx, { n, role, attempt }) {
  if (!ctx.progress || typeof ctx.progress !== 'object') {
    ctx.progress = { n: null, role: null, attempt: null, since: null };
  }
  const since = (() => {
    if (typeof ctx.now === 'function') {
      const value = Number(ctx.now());
      if (Number.isFinite(value)) return new Date(value).toISOString();
    }
    return new Date().toISOString();
  })();
  Object.assign(ctx.progress, {
    n,
    role,
    attempt,
    since,
  });
  if (ctx.hooks && typeof ctx.hooks.onProgress === 'function') {
    try {
      ctx.hooks.onProgress({ ...ctx.progress }, ctx);
    } catch {
      // progress reporting must never break a role
    }
  }
}

function existingSummaries(ledger, n) {
  const record = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  return record && record.summaries && typeof record.summaries === 'object' ? record.summaries : {};
}

function nonEmptyFacts(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function shortErrorLine(text) {
  return (
    String(text ?? '')
      .split(/\r?\n/)
      .find((line) => line.trim() !== '')
      ?.trim()
      .slice(0, 200) ?? 'unknown error'
  );
}

function fallbackSummaryFacts(ctx, n, role, summary) {
  if (role === 'gatekeeper') {
    const fromLedger = factsFromRecord(n, ctx.ledger.get(n) || {});
    if (nonEmptyFacts(fromLedger)) return fromLedger;
  }
  const status = summary && (summary.status ?? summary.outcome);
  const reason = summary && (summary.reason ?? summary.error);
  let line = `Issue ${n}: ${role} ${status ?? 'finished'}`;
  if (reason !== undefined && reason !== null && String(reason).trim() !== '') {
    line += `: ${shortErrorLine(reason)}`;
  }
  return line;
}

function ensureSummaryFacts(ctx, n, role, summary) {
  if (summary && nonEmptyFacts(summary.facts)) return summary;
  return {
    ...(summary || {}),
    n,
    facts: fallbackSummaryFacts(ctx, n, role, summary),
  };
}

function saveSummary(ctx, n, role, summary, extra = {}) {
  const complete = ensureSummaryFacts(ctx, n, role, summary);
  const summaries = { ...existingSummaries(ctx.ledger, n), [role]: complete };
  const patch = { ...extra, summaries };
  if (role === 'gatekeeper' && nonEmptyFacts(complete.facts)) patch.facts = complete.facts;
  ctx.ledger.upsert(n, patch);
  return complete;
}

function prLabel(prUrl) {
  if (typeof prUrl !== 'string' || prUrl.trim() === '') return null;
  const match = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(prUrl);
  return match ? `${match[1]}#${match[2]}` : prUrl;
}

/**
 * Build the one-line plain-text fact sheet the notes agent is given. It uses
 * only values stored in the ledger (gatekeeper record).
 * @param {number|string} n
 * @param {object} gatekeeper
 * @returns {string}
 */
export function buildFacts(n, gatekeeper = {}) {
  const gk = gatekeeper && typeof gatekeeper === 'object' ? gatekeeper : {};
  if (!gk || Object.keys(gk).length === 0) {
    return `Issue ${n}: gatekeeper not run`;
  }
  const gateA = gk.gateA ? (gk.gateA.ok ? 'passed' : 'failed') : 'not-run';
  const tests = gk.gateB && gk.gateB.tests ? gk.gateB.tests : { passed: 0, total: 0 };
  const sonar = gk.gateC && gk.gateC.status ? gk.gateC.status : 'not-run';
  const pr = prLabel(gk.prUrl) || 'none';
  const sessions = (Array.isArray(gk.sessions) ? gk.sessions : [])
    .map((entry) => (entry && typeof entry.sessionId === 'string' ? entry.sessionId : null))
    .filter(Boolean);
  let line = `Issue ${n}: gate a (reporter's expected output): ${gateA}. gate b (existing tests): ${tests.passed}/${tests.total} passed. gate c (SonarQube): ${sonar}. PR ${pr}. Tirion sessions ${
    sessions.length > 0 ? sessions.join(', ') : 'none'
  }.`;
  if (gk.outcome && gk.outcome !== 'pr-opened') {
    line += ` Outcome: ${gk.outcome}${gk.reason ? ` (${gk.reason})` : ''}.`;
  }
  const issues = gk.gateC && Array.isArray(gk.gateC.issues) ? gk.gateC.issues : [];
  const issueLines =
    issues.length > 0 ? issues.map((issue) => `- ${formatSonarIssue(issue)}`) : ['- none'];
  return `${line}\nSonar issues on this PR\n${issueLines.join('\n')}`;
}

/**
 * Build fallback facts directly from a ledger record.
 * @param {number|string} n
 * @param {object} record
 * @returns {string}
 */
export function factsFromRecord(n, record) {
  if (record && record.facts && typeof record.facts === 'string' && record.facts.trim() !== '') {
    return record.facts;
  }
  if (record && record.gatekeeper && typeof record.gatekeeper === 'object') {
    return buildFacts(n, record.gatekeeper);
  }
  const status = record ? record.outcome || record.status || record.verdict || 'not processed' : 'not processed';
  return `Issue ${n}: gatekeeper not run (${status})`;
}

function fallbackSummary(ctx, n, role) {
  const record = ctx.ledger.get(n) || {};
  if (role === 'replayer') {
    return {
      n,
      status: record.status ?? record.verdict ?? null,
      verdict: record.verdict ?? null,
      prettierVersion: record.prettierVersion ?? null,
      final: record.final === true,
      ...(record.fixedOnLatest ? { fixedOnLatest: record.fixedOnLatest } : {}),
    };
  }
  if (role === 'triager') {
    const triage = record.triage || {};
    return {
      n,
      status: triage.status ?? record.stages?.triager?.status ?? 'skipped',
      testDir: triage.testDir ?? null,
      ...(triage.testDigest ? { testDigest: triage.testDigest } : {}),
      ...(triage.reason ? { reason: triage.reason } : {}),
    };
  }
  if (role === 'fixer') {
    const attempt =
      record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts[0] : null;
    return {
      n,
      status: attempt?.status ?? record.stages?.fixer?.status ?? 'skipped',
      sessionId: attempt?.sessionId ?? null,
      changedFiles: Array.isArray(attempt?.changedFiles) ? attempt.changedFiles.length : 0,
      attempt: 1,
    };
  }
  const gk = record.gatekeeper || null;
  return {
    n,
    status: gk?.outcome ?? record.stages?.gatekeeper?.status ?? 'skipped',
    outcome: gk?.outcome ?? null,
    prUrl: gk?.prUrl ?? null,
    facts: factsFromRecord(n, record),
  };
}

function storedSummary(ctx, n, role) {
  const summaries = existingSummaries(ctx.ledger, n);
  const stored = summaries[role];
  if (stored && typeof stored === 'object') return { ...stored };
  return fallbackSummary(ctx, n, role);
}

function recordIssueError(ctx, n, role, err) {
  const message = errorMessage(err);
  const record = ctx.ledger.get(n) || {};
  const errors = (Number(record.errors) || 0) + 1;
  const facts = `Issue ${n}: the ${role} stopped with an error: ${shortErrorLine(message)}`;
  const summary = { n, ok: false, error: message, facts };
  if (typeof ctx.ledger.upsert === 'function') {
    const summaries = { ...existingSummaries(ctx.ledger, n), [role]: summary };
    const patch = {
      number: record.number ?? n,
      errors,
      lastError: { role, message },
      summaries,
    };
    if (role === 'gatekeeper') patch.facts = facts;
    ctx.ledger.upsert(n, patch);
  }
  if (typeof ctx.ledger.setStage === 'function') {
    try {
      ctx.ledger.setStage(n, role, 'failed', message);
    } catch {
      // ignore stage recording failure
    }
  }
  if (ctx.log && typeof ctx.log.error === 'function') {
    ctx.log.error(`issue-error #${n} ${role}: ${message}`, {
      event: 'issue-error',
      n,
      role,
      error: message,
    });
  }
  return summary;
}

function normalizeLatest(latest) {
  if (!latest) return {};
  if (typeof latest.format === 'function') return { prettier: latest };
  if (typeof latest === 'object') return latest;
  return {};
}

function prettierModuleFor(latest) {
  if (!latest) return undefined;
  if (typeof latest.format === 'function') return latest;
  if (latest.prettier && typeof latest.prettier.format === 'function') return latest.prettier;
  return undefined;
}

function attemptNumberFor(record, role) {
  if (role === 'fixer' || role === 'gatekeeper') {
    const attempts =
      record && record.fixer && Array.isArray(record.fixer.attempts)
        ? record.fixer.attempts.length
        : 0;
    return Math.max(1, attempts || 1);
  }
  return 1;
}

async function runReplayer(n, ctx) {
  const rawIssue = await ctx.loadIssue(n);
  const result = await replayIssue(rawIssue, { latest: normalizeLatest(ctx.latestPrettier) });
  const record = result.record || {};
  const status = record.status ?? result.label;
  const notReplayable = Boolean(result.notReplayable) || status === 'not-replayable';
  const verdict =
    record.verdict ?? (['fixed', 'still-broken', 'unclear'].includes(status) ? status : undefined);
  const final = status !== 'still-broken' && status !== 'not-checked';
  const version = record.prettierVersion ?? result.version ?? null;
  const fixed = record.fixedOnLatest ?? null;

  ctx.ledger.upsert(n, {
    ...record,
    number: record.number ?? n,
    status,
    ...(verdict ? { verdict } : {}),
    final,
  });
  const stageStatus = notReplayable
    ? 'skipped'
    : status === 'not-checked'
      ? 'pending'
      : 'done';
  ctx.ledger.setStage(
    n,
    'replayer',
    stageStatus,
    notReplayable ? record.reason ?? result.label : undefined,
  );

  if (ctx.log && typeof ctx.log.agent === 'function') {
    if (notReplayable) {
      ctx.log.agent('replayer', `#${n} ${result.label}`);
    } else {
      const parts = [`prettier ${version ?? 'unknown'}`];
      if (fixed) {
        parts.push(`broken on ${fixed.brokenOn ?? 'unknown'}`);
        parts.push(`fine on ${fixed.fineOn ?? version ?? 'unknown'}`);
      }
      ctx.log.agent('replayer', `#${n} ${result.label} (${parts.join(', ')})`);
    }
  }

  const summary = {
    n,
    status,
    verdict: verdict ?? null,
    prettierVersion: version,
    final,
  };
  if (fixed) summary.fixedOnLatest = fixed;
  if (record.reason !== undefined) summary.reason = record.reason;
  return saveSummary(ctx, n, 'replayer', summary);
}

async function runTriager(n, ctx) {
  const rawIssue = await ctx.loadIssue(n);
  const parsed = parseIssue(rawIssue);
  const record = ctx.ledger.get(n) || {};
  const eligibility = isEligible(record);

  if (!eligibility.eligible) {
    const reason = eligibility.reason || 'not eligible';
    ctx.ledger.setStage(n, 'triager', 'skipped', reason);
    ctx.ledger.upsert(n, { final: true });
    if (ctx.log && typeof ctx.log.agent === 'function') {
      ctx.log.agent('triager', `#${n} skipped (${reason})`);
    }
    return saveSummary(ctx, n, 'triager', { n, status: 'skipped', reason, testDir: null });
  }

  if (!parsed.state) {
    const reason = 'no decodable state';
    ctx.ledger.setStage(n, 'triager', 'skipped', reason);
    ctx.ledger.upsert(n, { final: true });
    if (ctx.log && typeof ctx.log.agent === 'function') {
      ctx.log.agent('triager', `#${n} skipped (${reason})`);
    }
    return saveSummary(ctx, n, 'triager', { n, status: 'skipped', reason, testDir: null });
  }

  const result = await triageIssue({
    config: ctx.config,
    issue: n,
    content: parsed.state.content,
    options: parsed.state.options,
    expected: record.expected ?? parsed.expected ?? '',
    title: record.title ?? rawIssue?.title ?? `issue ${n}`,
    prettier: prettierModuleFor(ctx.latestPrettier),
    ledger: ctx.ledger,
    log: ctx.log,
  });

  const summary = {
    n,
    status: result.status,
    testDir: result.testDir ?? null,
  };
  if (result.testDigest) summary.testDigest = result.testDigest;
  if (result.reason !== undefined) summary.reason = result.reason;
  if (result.branch !== undefined) summary.branch = result.branch;
  return saveSummary(ctx, n, 'triager', summary);
}

async function runFixerRole(n, ctx) {
  const record = ctx.ledger.get(n) || {};
  const triage = record.triage;
  if (!triage || triage.status !== 'ready') {
    const reason = `triager ${triage && triage.status ? triage.status : 'not-ready'}`;
    ctx.ledger.setStage(n, 'fixer', 'skipped', reason);
    if (ctx.log && typeof ctx.log.agent === 'function') {
      ctx.log.agent('fixer', `#${n} skipped (${reason})`);
    }
    return saveSummary(ctx, n, 'fixer', { n, status: 'skipped', reason });
  }

  const rawIssue = await ctx.loadIssue(n);
  const parsed = parseIssue(rawIssue);
  const state = parsed.state || {};
  const options =
    state.options && typeof state.options === 'object' ? state.options : record.options || {};
  const input = typeof state.content === 'string' ? state.content : '';
  const parser = options.parser ?? 'babel';
  const current = record.replayOutput ?? parsed.output ?? record.output ?? '';
  const expected = record.expected ?? parsed.expected ?? '';

  const result = await withCooldown(ctx, () =>
    runFixer({
      config: ctx.config,
      n,
      issue: rawIssue,
      worktree: triage.worktree,
      testDir: triage.testDir,
      input,
      parser,
      options,
      current,
      expected,
      attempt: 1,
      ledger: ctx.ledger,
      log: ctx.log,
    }),
  );

  const summary = {
    n,
    status: result.status,
    sessionId: result.sessionId ?? null,
    changedFiles: Array.isArray(result.changedFiles) ? result.changedFiles.length : 0,
    attempt: 1,
  };
  return saveSummary(ctx, n, 'fixer', summary);
}

async function runGatekeeperRole(n, ctx) {
  const record = ctx.ledger.get(n) || {};
  const attempts =
    record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts : [];

  if (attempts.length === 0) {
    const reason = 'no fixer attempt';
    const facts = `Issue ${n}: gatekeeper skipped (${reason})`;
    ctx.ledger.setStage(n, 'gatekeeper', 'skipped', reason);
    ctx.ledger.upsert(n, { facts });
    if (ctx.log && typeof ctx.log.agent === 'function') {
      ctx.log.agent('gatekeeper', `#${n} skipped (${reason})`);
    }
    return saveSummary(ctx, n, 'gatekeeper', {
      n,
      status: 'skipped',
      outcome: 'skipped',
      prUrl: null,
      facts,
    });
  }

  const rawIssue = await ctx.loadIssue(n);
  const parsed = parseIssue(rawIssue);
  const state = parsed.state || {};
  const options =
    state.options && typeof state.options === 'object' ? state.options : record.options || {};
  const input = typeof state.content === 'string' ? state.content : '';
  const parser = options.parser ?? 'babel';
  const current = record.replayOutput ?? parsed.output ?? record.output ?? '';
  const expected = record.expected ?? parsed.expected ?? '';
  const triage = record.triage || {};
  const attempt1 = attempts.find((entry) => String(entry.attempt) === '1') || attempts[0] || {};
  const fixerSummary = (record.summaries && record.summaries.fixer) || {};
  const fixerResult = {
    status: attempt1.status ?? fixerSummary.status ?? 'failed',
    sessionId: attempt1.sessionId ?? fixerSummary.sessionId ?? null,
    costUsd: Number(attempt1.costUsd) || 0,
    changedFiles: Array.isArray(attempt1.changedFiles) ? attempt1.changedFiles : [],
    finalText: '',
  };
  const verdictInfo = {
    prettierVersion: record.prettierVersion ?? null,
    reporterVersion: record.reporterVersion ?? null,
    brokenOn: record.fixedOnLatest?.brokenOn ?? record.reporterVersion ?? null,
    fineOn: record.fixedOnLatest?.fineOn ?? record.prettierVersion ?? null,
  };
  const nightName = ctx.night || new Date().toISOString().slice(0, 10);
  const runsDir = ctx.runsDir || ctx.config?.runsDir || 'runs';
  const patchDir = path.join(runsDir, nightName, 'patches');

  const fix = async (params = {}) => {
    const attemptNo = params.attempt ?? 2;
    setProgress(ctx, { n, role: 'gatekeeper', attempt: attemptNo });
    return withCooldown(ctx, () =>
      runFixer({
        config: ctx.config,
        n,
        issue: rawIssue,
        worktree: triage.worktree,
        testDir: triage.testDir,
        input,
        parser,
        options,
        current,
        expected,
        attempt: attemptNo,
        failure: params.failure,
        sonarIssues: params.sonarIssues,
        sonarGate: params.sonarGate,
        resumeSession: params.resumeSession,
        ledger: ctx.ledger,
        log: ctx.log,
      }),
    );
  };

  const issueForGatekeeper = {
    ...record,
    ...rawIssue,
    title: record.title ?? rawIssue?.title ?? `issue ${n}`,
    link: record.playgroundLink ?? rawIssue?.link ?? null,
  };
  const result = await runGatekeeper({
    config: ctx.config,
    n,
    issue: issueForGatekeeper,
    triage: {
      worktree: triage.worktree,
      testDir: triage.testDir,
      branch: triage.branch,
      ...(triage.testDigest ? { testDigest: triage.testDigest } : {}),
    },
    fixerResult,
    input,
    parser,
    options,
    current,
    expected,
    verdictInfo,
    ledger: ctx.ledger,
    log: ctx.log,
    fix,
    patchDir,
  });

  const updated = ctx.ledger.get(n) || {};
  const gatekeeperRecord = updated.gatekeeper || result;
  const facts = buildFacts(n, gatekeeperRecord);
  ctx.ledger.upsert(n, {
    facts,
    final: true,
    ...(gatekeeperRecord.outcome ? { outcome: gatekeeperRecord.outcome } : {}),
  });

  const summary = {
    n,
    status: gatekeeperRecord.outcome ?? 'done',
    outcome: gatekeeperRecord.outcome ?? null,
    prUrl: gatekeeperRecord.prUrl ?? null,
    facts,
  };
  return saveSummary(ctx, n, 'gatekeeper', summary);
}

const HANDLERS = {
  replayer: runReplayer,
  triager: runTriager,
  fixer: runFixerRole,
  gatekeeper: runGatekeeperRole,
};

/**
 * Create the four Omega role tools over shared crew context.
 * @param {{config: object, ledger: object, log: object, progress?: object, loadIssue: Function, latestPrettier?: object, hooks?: object, runsDir?: string, night?: string, sleep?: Function, now?: Function}} ctx
 * @returns {object[]} four Omega ToolDefinition objects
 */
export function createRoleTools(ctx) {
  if (!ctx || typeof ctx !== 'object') {
    throw new TypeError('createRoleTools requires a context object');
  }
  if (!ctx.progress || typeof ctx.progress !== 'object') {
    ctx.progress = { n: null, role: null, attempt: null, since: null };
  }
  return ROLE_NAMES.map((role) =>
    tool({
      name: role,
      description: ROLE_DESCRIPTIONS[role],
      inputSchema: { n: 'number' },
      annotations: { idempotent: true },
      execute: async ({ n }) => {
        // Simulated pull-the-plug point for tests and the drill.
        if (process.env.REPLAY_TEST_CRASH_AT === role) {
          process.kill(process.pid, 'SIGKILL');
        }
        try {
          const record = ctx.ledger.get(n) || {};
          const attempt = attemptNumberFor(record, role);
          setProgress(ctx, { n, role, attempt });
          if (ctx.hooks && typeof ctx.hooks.onRoleStart === 'function') {
            await ctx.hooks.onRoleStart({ n, role, attempt, ctx });
          }
          if (ctx.ledger.stageDone(n, role)) {
            // Already recorded (for example by the night driver's phase 1):
            // reuse the stored summary without adding a duplicate agent line.
            return ensureSummaryFacts(ctx, n, role, storedSummary(ctx, n, role));
          }
          return await HANDLERS[role](n, ctx, record);
        } catch (err) {
          return recordIssueError(ctx, n, role, err);
        }
      },
    }),
  );
}

export const ROLE_TOOL_NAMES = ROLE_NAMES;
