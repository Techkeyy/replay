import path from 'node:path';
import { resolveCommand } from './config.mjs';
import { childEnv, run as procRun } from './proc.mjs';
import { buildCliArgs } from './replayer.mjs';
import { getAttempts, recordAttempt } from './attempts.mjs';
import { isKnownSonarIssue } from './sonar-issues.mjs';
import { formatGateCondition } from './sonar-gate.mjs';
import {
  isSpaceChar,
  lastTestsSummary,
  parseMarkerName,
  splitLines,
  stripTrailingSlashes,
  stripTrailingSpacesTabs,
  summaryCount,
} from './text.mjs';

const FAILURE_TAIL_CHARS = 5400;
const FINAL_TEXT_CHARS = 4000;
const STDERR_TAIL_CHARS = 4000;
const SONAR_ISSUE_LIMIT = 20;
const MAX_PROMPT_CHARS = 5900;
const MAX_GATE_B_TEST_NAMES = 20;
const MAX_TEST_NAME_CHARS = 180;
const MAX_DIFF_CHARS = 1400;
const ANSI_RE = /\u001B\[[0-?]*[ -/]*[@-~]/g;

function shellSingleQuote(text) {
  return `'${String(text ?? '').replace(/'/g, "'\\''")}'`;
}

/**
 * Build a shell command that reproduces the issue through the fork's
 * bin/prettier.cjs with the issue's options.
 * @param {string|null|undefined} parser
 * @param {string} input
 * @param {object} [options]
 * @returns {string}
 */
export function buildRepro(parser, input, options) {
  const opts = options && typeof options === 'object' ? { ...options } : {};
  if (parser !== undefined && parser !== null && parser !== '') {
    opts.parser = String(parser);
  } else {
    delete opts.parser;
  }
  const args = buildCliArgs(opts);
  return `printf '%s' ${shellSingleQuote(input)} | node bin/prettier.cjs ${args.map(shellSingleQuote).join(' ')}`;
}

function isGateBFailureText(failure) {
  return /^Gate B failed\b/.test(failure) || /(?:^|\n)Failed suites:/.test(failure);
}

function parseJestFailedCount(output) {
  const summary = lastTestsSummary(output);
  if (summary === null) return 0;
  const count = summaryCount(summary, 'failed');
  return count === null ? 0 : count;
}

function isJestDuration(inner) {
  let index = 0;
  const digitsStart = index;
  while (index < inner.length) {
    const code = inner.charCodeAt(index);
    if (code < 48 || code > 57) break;
    index += 1;
  }
  if (index === digitsStart) return false;
  if (inner[index] === '.') {
    index += 1;
    const fractionStart = index;
    while (index < inner.length) {
      const code = inner.charCodeAt(index);
      if (code < 48 || code > 57) break;
      index += 1;
    }
    if (index === fractionStart) return false;
  }
  while (index < inner.length && isSpaceChar(inner[index])) index += 1;
  if (inner[index] === 'm') index += 1;
  if (inner[index] !== 's') return false;
  return index + 1 === inner.length;
}

function parseCrossTestName(line) {
  const text = String(line);
  let index = 0;
  while (index < text.length && isSpaceChar(text[index])) index += 1;
  if (!text.startsWith('✕', index)) return null;
  index += 1;
  if (index >= text.length || !isSpaceChar(text[index])) return null;
  const segment = text.slice(index);
  let start = 0;
  while (start < segment.length && isSpaceChar(segment[start])) start += 1;
  if (start === segment.length) {
    return segment.length >= 2 ? segment.slice(-1) : null;
  }
  const rest = segment.slice(start);
  let end = rest.length;
  while (end > 0 && isSpaceChar(rest[end - 1])) end -= 1;
  const trimmed = rest.slice(0, end);
  if (trimmed[trimmed.length - 1] === ')') {
    const open = trimmed.lastIndexOf('(');
    if (open > 0 && isSpaceChar(trimmed[open - 1]) && isJestDuration(trimmed.slice(open + 1, -1))) {
      let captureEnd = open;
      while (captureEnd > 0 && isSpaceChar(trimmed[captureEnd - 1])) captureEnd -= 1;
      if (captureEnd > 0) return trimmed.slice(0, captureEnd);
    }
  }
  return trimmed;
}

function parseJestFailedTestNames(output) {
  const names = [];
  const seen = new Set();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.replace(ANSI_RE, '');
    let name = parseMarkerName(line, '●');
    if (name === null) name = parseCrossTestName(line);
    if (name === null) continue;
    name = name.replace(/\s+/g, ' ').trim();
    if (!name || /^console$/i.test(name)) continue;
    if (name.length > MAX_TEST_NAME_CHARS) {
      name = `${name.slice(0, MAX_TEST_NAME_CHARS - 3)}...`;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  if (names.length === 0) {
    for (const rawLine of output.split(/\r?\n/)) {
      const captured = parseMarkerName(rawLine.replace(ANSI_RE, ''), 'FAIL');
      if (captured === null) continue;
      const name = captured.replace(/\(\d+(?:\.\d+)?\s*m?s\)$/, '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

function looksLikeDiffLine(line) {
  return /^\s*(?:@@|[-+]\s|[-+]$)/.test(line);
}

function hasChangeMark(text) {
  for (const line of splitLines(text)) {
    let index = 0;
    while (index < line.length && isSpaceChar(line[index])) index += 1;
    const ch = line[index];
    if (ch !== '-' && ch !== '+') continue;
    const next = line[index + 1];
    if (next === undefined || isSpaceChar(next)) return true;
  }
  return false;
}

function extractJestDiffs(output) {
  const lines = output.replace(ANSI_RE, '').replace(/\r\n?/g, '\n').split('\n');
  const diffs = [];
  let index = 0;
  while (index < lines.length && diffs.length < 2) {
    if (!looksLikeDiffLine(lines[index])) {
      index += 1;
      continue;
    }
    const isHeader = /^\s*(?:-\s*(?:Snapshot|Expected)\b|@@)/.test(lines[index]);
    const nextLooksLikeDiff =
      index + 1 < lines.length && looksLikeDiffLine(lines[index + 1]);
    if (!isHeader && !nextLooksLikeDiff) {
      index += 1;
      continue;
    }
    const block = [];
    let cursor = index;
    for (; cursor < lines.length && block.length < 16; cursor += 1) {
      const line = lines[cursor];
      if (cursor > index && /^\s*(?:●|✕|FAIL\b|PASS\b|Tests:)/.test(line)) break;
      if (cursor > index && /^\s*-\s*(?:Snapshot|Expected)\b/.test(line)) break;
      if (line.trim() === '') {
        if (block.length === 0) break;
        const next = lines[cursor + 1];
        if (next === undefined || (!looksLikeDiffLine(next) && !/^\s{2,}\S/.test(next))) break;
      } else if (!looksLikeDiffLine(line) && !/^\s{2,}\S/.test(line)) {
        if (cursor > index) break;
      }
      block.push(line);
    }
    while (block.length > 0 && block[block.length - 1].trim() === '') block.pop();
    const text = block.join('\n').trim();
    const hasChange = hasChangeMark(text) || /@@/.test(text);
    if (text && hasChange && !diffs.includes(text)) {
      diffs.push(text);
      index = Math.max(cursor, index + 1);
    } else {
      index += 1;
    }
  }
  return diffs;
}

function buildGateBRetryPrompt(failure) {
  const output = failure.replace(ANSI_RE, '').replace(/\r\n?/g, '\n');
  if (
    /changed files outside src[/:]|Gate B failed \(changed files outside src\/\)|generated test was modified/i.test(
      output,
    )
  ) {
    const message = output.trim();
    return message.length > MAX_PROMPT_CHARS
      ? `${message.slice(0, MAX_PROMPT_CHARS - 18)}\n... (truncated)`
      : message;
  }
  const names = parseJestFailedTestNames(output);
  const parsedCount = parseJestFailedCount(output);
  const failedCount = parsedCount > 0 ? parsedCount : names.length;
  const shownNames = names.slice(0, MAX_GATE_B_TEST_NAMES);
  const diffs = extractJestDiffs(output);
  const lines = [
    'The Gatekeeper ran the format tests against your change.',
    `Your change in the worktree fixes the reported issue but breaks ${failedCount} existing test${failedCount === 1 ? '' : 's'}.`,
  ];
  if (shownNames.length > 0) {
    const showing =
      shownNames.length < failedCount ? `, showing ${shownNames.length}` : '';
    lines.push('');
    lines.push(`Failing tests (${failedCount} total${showing}):`);
    for (const name of shownNames) lines.push(`- ${name}`);
    if (failedCount > shownNames.length) {
      lines.push(`- ... and ${failedCount - shownNames.length} more`);
    }
  } else {
    lines.push('');
    lines.push(`Failing tests: ${failedCount} failed (names were not present in the Jest output).`);
  }
  lines.push('');
  lines.push(
    'Narrow the source condition so the reported case still works and those existing tests pass again, without editing tests or snapshots.',
  );
  lines.push('Keep the change minimal. Do not commit. Summarise what you changed.');
  const base = lines.join('\n');
  if (diffs.length > 0) {
    const diffHeader = '\n\nRepresentative diffs:\n';
    const budget = MAX_PROMPT_CHARS - base.length - diffHeader.length;
    if (budget > 40) {
      const perDiff = Math.min(
        MAX_DIFF_CHARS,
        Math.max(40, Math.floor((budget - 8) / diffs.length)),
      );
      const rendered = [];
      let used = 0;
      for (const diff of diffs) {
        let text =
          diff.length > perDiff
            ? `${diff.slice(0, Math.max(0, perDiff - 18))}\n... (truncated)`
            : diff;
        if (used + text.length > budget) {
          const remaining = budget - used - 2;
          if (remaining < 20) break;
          text = `${text.slice(0, Math.max(0, remaining - 18))}\n... (truncated)`;
        }
        rendered.push(text);
        used += text.length + 2;
      }
      if (rendered.length > 0) {
        const prompt = `${base}${diffHeader}${rendered.join('\n\n')}`;
        return prompt.length > MAX_PROMPT_CHARS
          ? `${prompt.slice(0, MAX_PROMPT_CHARS - 18)}\n... (truncated)`
          : prompt;
      }
    }
  }
  const remaining = MAX_PROMPT_CHARS - base.length;
  if (remaining > 80) {
    const excerpt = output.trim();
    const tail =
      excerpt.length > remaining - 40
        ? excerpt.slice(-(remaining - 40))
        : excerpt;
    return `${base}\n\nJest output tail:\n${tail}`.slice(0, MAX_PROMPT_CHARS);
  }
  return base.slice(0, MAX_PROMPT_CHARS);
}

function metricExplanation(metricKey) {
  const key = String(metricKey ?? '').toLowerCase();
  if (key.includes('duplicated')) return 'new duplicated lines percentage';
  if (key.includes('reliability_rating')) {
    return 'reliability rating (1=A best .. 5=E worst)';
  }
  if (key.includes('security_rating')) {
    return 'security rating (1=A best .. 5=E worst)';
  }
  if (key.includes('maintainability_rating')) {
    return 'maintainability rating (1=A best .. 5=E worst)';
  }
  if (key.includes('hotspots_reviewed') || key.includes('hotspots')) {
    return 'security hotspots reviewed percentage';
  }
  return 'SonarQube quality gate condition';
}

function buildSonarRetryPrompt({ issues, conditions, duplications }) {
  const lines = ['The SonarQube quality gate failed on your PR.'];
  if (conditions.length > 0) {
    lines.push('Failing gate conditions:');
    for (const condition of conditions) {
      const source = condition && typeof condition === 'object' ? condition : {};
      lines.push(`- ${formatGateCondition(source)} — ${metricExplanation(source.metricKey)}`);
    }
  }
  if (duplications.length > 0) {
    lines.push('');
    lines.push('Duplicated blocks:');
    for (const group of duplications) {
      if (!group || typeof group !== 'object') continue;
      const file = group.file !== undefined ? group.file : group.path ?? '';
      lines.push(`- ${file} lines ${group.from}-${group.to}`);
    }
    lines.push(
      'Remove the duplication by moving the shared code into one helper used by both places.',
    );
  }
  const knownOnly = issues.length > 0 && issues.every((issue) => isKnownSonarIssue(issue));
  if (issues.length > 0) {
    lines.push('');
    lines.push('SonarQube issues on this PR:');
    issues.slice(0, SONAR_ISSUE_LIMIT).forEach((issue) => {
      const source = issue && typeof issue === 'object' ? issue : {};
      const rule = source.rule !== undefined ? source.rule : 'unknown-rule';
      const severity = source.severity !== undefined ? source.severity : 'UNKNOWN';
      const component = source.component ?? source.file ?? '';
      const line =
        source.line !== undefined && source.line !== null ? `:${source.line}` : '';
      const message = source.message !== undefined ? source.message : '';
      const tag = isKnownSonarIssue(source) ? ' [known, ignore]' : '';
      lines.push(`- [${severity}] ${rule} ${component}${line}: ${message}${tag}`);
    });
    if (issues.length > SONAR_ISSUE_LIMIT) {
      lines.push(`- ... and ${issues.length - SONAR_ISSUE_LIMIT} more`);
    }
  }
  if (knownOnly && conditions.length > 0) {
    lines.push('');
    lines.push(
      'The listed issues are known false positives, so ignore them: the failing gate conditions above are what must be fixed.',
    );
  } else if (conditions.length > 0) {
    lines.push('');
    lines.push('Fix the failing gate conditions above.');
  }
  lines.push('');
  lines.push(
    'Resolve these SonarQube findings without changing behaviour. Do not add suppression comments or Sonar exclusions. Do not edit tests or snapshots. Keep the change minimal. Do not commit. Summarise what you changed.',
  );
  return lines.join('\n');
}

/**
 * Build the prompt sent to Tirion for one fixer attempt.
 * @param {object} params
 * @returns {string}
 */
export function buildPrompt({
  n,
  title,
  url,
  link,
  parser,
  options,
  input,
  current,
  expected,
  testDir,
  repro,
  attempt,
  failure,
  sonarIssues,
  sonarGate,
} = {}) {
  if (typeof failure === 'string' && failure.length > 0) {
    if (isGateBFailureText(failure)) return buildGateBRetryPrompt(failure);
    const tail = failure.length > FAILURE_TAIL_CHARS ? failure.slice(-FAILURE_TAIL_CHARS) : failure;
    return (
      `The Gatekeeper ran the format tests against your change. ${tail}. ` +
      'Refine the fix so both the target test and the previously failing existing tests pass. ' +
      'Do not update existing snapshots; they are correct. Keep the change minimal. ' +
      'Do not commit. Summarise what you changed.'
    );
  }

  const sonarConditions =
    sonarGate && Array.isArray(sonarGate.conditions) ? sonarGate.conditions : [];
  const sonarDuplications =
    sonarGate && Array.isArray(sonarGate.duplications) ? sonarGate.duplications : [];
  const issueList = Array.isArray(sonarIssues) ? sonarIssues : [];
  if (issueList.length > 0 || sonarConditions.length > 0) {
    return buildSonarRetryPrompt({
      issues: issueList,
      conditions: sonarConditions,
      duplications: sonarDuplications,
    });
  }

  const bugUrl =
    url || link || `https://github.com/prettier/prettier/issues/${n === undefined ? '' : n}`;
  const reproText =
    typeof repro === 'string' && repro.length > 0 ? repro : buildRepro(parser, input, options);
  return [
    `You are fixing a real, open Prettier bug: ${bugUrl}`,
    `Reproduce: ${reproText}`,
    `Current output:  ${current ?? ''}`,
    `Expected output: ${expected ?? ''}`,
    `Why it matters: ${title ?? ''}`,
    `A failing regression test already exists: ${testDir ?? ''} (generated from the reporter's input and expected output; do not edit its snapshot or input).`,
    'Do this:',
    '1. Find where Prettier makes this decision and make a minimal change so the output equals the expected output, and formatting the expected output again leaves it unchanged.',
    `2. Run: node node_modules/jest/bin/jest.js ${testDir ?? ''} --maxWorkers=2 and make sure it passes, then run the nearby existing format tests of the language folder.`,
    '3. Keep the change minimal. Do not touch unrelated files or other snapshots. Do NOT commit.',
    'Finish with a short summary: files changed, before/after output, test results.',
  ].join('\n');
}

function truncateStart(text, max) {
  const value = String(text ?? '');
  return value.length > max ? value.slice(0, max) : value;
}

function truncateEnd(text, max) {
  const value = String(text ?? '');
  return value.length > max ? value.slice(-max) : value;
}

/**
 * Run the Tirion CLI for one fixer attempt and parse its result JSON.
 * Never throws for a non-zero exit or unparseable output.
 * @param {{config: object, cwd: string, prompt: string, resumeSession?: string, timeoutSec?: number, run?: Function}} params
 * @returns {Promise<{sessionId: string|null, exitClassification: string, exitCode: number|null, costUsd: number, finalText: string, timedOut: boolean, stderrTail: string}>}
 */
export async function runTirion({
  config,
  cwd,
  prompt,
  resumeSession,
  timeoutSec,
  run = procRun,
} = {}) {
  const tirionCmd =
    config && config.tirionCmd && typeof config.tirionCmd === 'object' && config.tirionCmd.cmd
      ? config.tirionCmd
      : resolveCommand((config && config.tirionBin) || 'tirion');
  const requestedSec = Number(timeoutSec);
  const seconds =
    Number.isFinite(requestedSec) && requestedSec > 0
      ? requestedSec
      : Number.isFinite(Number(config && config.tirionTimeoutSec))
        ? Number(config.tirionTimeoutSec)
        : 1200;

  const args = [
    ...(Array.isArray(tirionCmd.prefixArgs) ? tirionCmd.prefixArgs : []),
    '--prompt',
    String(prompt ?? ''),
    '--mode',
    'build',
    '--format',
    'result-json',
    '--timeout',
    String(seconds),
  ];
  if (resumeSession) args.push('--resume', String(resumeSession));

  let result;
  try {
    result = await run(tirionCmd.cmd, args, {
      cwd,
      timeoutMs: (seconds + 120) * 1000,
      env: childEnv(),
    });
  } catch (err) {
    return {
      sessionId: null,
      exitClassification: 'unparseable',
      exitCode: null,
      costUsd: 0,
      finalText: '',
      timedOut: false,
      stderrTail: truncateEnd(err && err.message ? err.message : String(err), STDERR_TAIL_CHARS),
    };
  }

  const stdoutText = String((result && result.stdout) || '').trim();
  const stderrTail = truncateEnd((result && result.stderr) || '', STDERR_TAIL_CHARS);
  const timedOut = Boolean(result && result.timedOut);
  const exitCode = result && result.code !== undefined ? result.code : null;

  let json = null;
  if (stdoutText.length > 0) {
    try {
      json = JSON.parse(stdoutText);
    } catch {
      json = null;
    }
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return {
      sessionId: null,
      exitClassification: 'unparseable',
      exitCode,
      costUsd: 0,
      finalText: truncateStart(stdoutText, FINAL_TEXT_CHARS),
      timedOut,
      stderrTail,
    };
  }

  const micros = Number(json.usage && json.usage.turn && json.usage.turn.estimated_usd_micros);
  const costUsd = Number.isFinite(micros) ? micros / 1e6 : 0;
  const sessionId =
    typeof json.session_id === 'string'
      ? json.session_id
      : json.session_id !== undefined && json.session_id !== null
        ? String(json.session_id)
        : null;
  const exitClassification =
    typeof json.exit_classification === 'string' ? json.exit_classification : 'unparseable';

  return {
    sessionId,
    exitClassification,
    exitCode,
    costUsd,
    finalText: truncateStart(json.final_text ?? '', FINAL_TEXT_CHARS),
    timedOut,
    stderrTail,
  };
}

function parsePorcelainStatus(text) {
  const entries = [];
  for (const rawLine of String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    if (rawLine.trim() === '') continue;
    const line = stripTrailingSpacesTabs(rawLine);
    let filePart = line.length > 3 ? line.slice(3) : line.slice(2).trim();
    if (filePart.includes(' -> ')) filePart = filePart.split(' -> ').pop();
    if (filePart.startsWith('"') && filePart.endsWith('"')) {
      try {
        filePart = JSON.parse(filePart);
      } catch {
        filePart = filePart.slice(1, -1);
      }
    }
    entries.push({ line, path: filePart.replace(/\\/g, '/') });
  }
  return entries;
}

function buildIgnoreFilter(worktree, testDir) {
  let testRel = null;
  if (testDir) {
    const abs = path.isAbsolute(testDir) ? testDir : path.resolve(worktree, testDir);
    const rel = path.relative(path.resolve(worktree), abs).split(path.sep).join('/');
    if (rel && !rel.startsWith('..')) testRel = stripTrailingSlashes(rel);
  }
  const ignoredNames = ['node_modules', '.tirion', '.agents', '.claude'];
  return (filePath) => {
    if (!filePath) return true;
    const norm = stripTrailingSlashes(filePath.replace(/^\.\//, ''));
    if (testRel && (norm === testRel || norm.startsWith(`${testRel}/`))) return true;
    for (const name of ignoredNames) {
      if (norm === name || norm.startsWith(`${name}/`)) return true;
    }
    return false;
  };
}

async function readWorktreeStatus(worktree, ignore) {
  const result = await procRun('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: worktree,
    timeoutMs: 60000,
  });
  if (!result || result.code !== 0) return [];
  return parsePorcelainStatus(result.stdout).filter((entry) => !ignore(entry.path));
}

async function resetWorktreeSources(worktree) {
  await procRun('git', ['checkout', '--', '.'], { cwd: worktree, timeoutMs: 60000 });
  await procRun('git', ['clean', '-fd', '--', 'src'], { cwd: worktree, timeoutMs: 60000 });
}

function lastKnownSessionId(ledger, n, attemptNo) {
  const attempts = getAttempts(ledger, n)
    .filter((entry) => typeof entry.sessionId === 'string' && entry.sessionId.length > 0)
    .sort((a, b) => {
      const currentA = String(a.attempt) === String(attemptNo) ? 1 : 0;
      const currentB = String(b.attempt) === String(attemptNo) ? 1 : 0;
      if (Number(a.attempt) !== Number(b.attempt)) return Number(a.attempt) - Number(b.attempt);
      return currentA - currentB;
    });
  return attempts.length > 0 ? attempts[attempts.length - 1].sessionId : undefined;
}

/**
 * Run one Fixer/Tirion attempt in a fork worktree.
 * @param {object} params
 * @returns {Promise<{status: string, sessionId: string|null, costUsd: number, changedFiles: string[], finalText: string, reason?: string}>}
 */
export async function runFixer({
  config,
  n,
  issue,
  worktree,
  testDir,
  input,
  parser,
  options,
  current,
  expected,
  attempt,
  failure,
  sonarIssues,
  sonarGate,
  resumeSession,
  ledger,
  log,
  run = procRun,
} = {}) {
  const issueObj = issue && typeof issue === 'object' ? issue : {};
  const ledgerRecord = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  const issueData = { ...(ledgerRecord || {}), ...issueObj };
  const attemptNo = attempt === undefined || attempt === null ? 1 : attempt;
  const attempts = getAttempts(ledger, n);
  const existing =
    attempts.find((entry) => String(entry.attempt) === String(attemptNo)) || null;

  if (existing && existing.status === 'done') {
    return {
      status: 'done',
      sessionId: existing.sessionId ?? null,
      costUsd: Number.isFinite(Number(existing.costUsd)) ? Number(existing.costUsd) : 0,
      changedFiles: Array.isArray(existing.changedFiles) ? [...existing.changedFiles] : [],
      finalText: existing.finalText ?? '',
    };
  }

  let reruns = existing && Number.isFinite(Number(existing.reruns)) ? Number(existing.reruns) : 0;
  let effectiveResume = resumeSession;

  if (existing && existing.status === 'in-flight') {
    if (reruns >= 1) {
      recordAttempt(ledger, n, attemptNo, {
        status: 'failed',
        note: 'crashed twice',
        endedAt: new Date().toISOString(),
      });
      if (ledger && typeof ledger.setStage === 'function') {
        ledger.setStage(n, 'fixer', 'failed', 'crashed twice');
      }
      if (log && typeof log.agent === 'function') {
        log.agent('fixer', `#${n} attempt ${attemptNo} failed (crashed twice)`);
      }
      return { status: 'failed', reason: 'crashed twice' };
    }
    if (log && typeof log.agent === 'function') {
      log.agent('fixer', `#${n} re-running attempt ${attemptNo} (was in flight at crash)`);
    }
    reruns += 1;
    if (Number(attemptNo) > 1 && !effectiveResume) {
      effectiveResume = lastKnownSessionId(ledger, n, attemptNo);
    }
  } else if (Number(attemptNo) > 1 && !effectiveResume) {
    effectiveResume = lastKnownSessionId(ledger, n, attemptNo);
  }

  // Persist the in-flight state before spawning Tirion so a crash is visible.
  recordAttempt(ledger, n, attemptNo, {
    status: 'in-flight',
    startedAt: new Date().toISOString(),
    reruns,
  });
  if (ledger && typeof ledger.setStage === 'function') {
    ledger.setStage(n, 'fixer', 'running');
  }
  if (log && typeof log.agent === 'function') {
    log.agent(
      'fixer',
      `#${n} attempt ${attemptNo} started (tirion${effectiveResume ? ', resume' : ''})`,
    );
  }

  const title = issueData.title ?? `issue ${n}`;
  const upstreamRepo = process.env.REPLAY_UPSTREAM || 'prettier/prettier';
  const url =
    issueData.url ||
    issueData.html_url ||
    `https://github.com/${upstreamRepo}/issues/${n}`;
  const link = issueData.playgroundLink ?? issueData.link ?? null;
  const repro = buildRepro(parser, input, options);
  const prompt = buildPrompt({
    n,
    title,
    url,
    link,
    parser,
    options,
    input,
    current,
    expected,
    testDir,
    repro,
    attempt: attemptNo,
    failure,
    sonarIssues,
    sonarGate,
  });

  if (existing && existing.status === 'in-flight' && Number(attemptNo) === 1) {
    await resetWorktreeSources(worktree);
  }

  const ignore = buildIgnoreFilter(worktree, testDir);
  const before = await readWorktreeStatus(worktree, ignore);

  const tirion = await runTirion({
    config,
    cwd: worktree,
    prompt,
    resumeSession: effectiveResume,
    timeoutSec: config && config.tirionTimeoutSec,
    run,
  });

  const after = await readWorktreeStatus(worktree, ignore);
  const beforeLines = new Set(before.map((entry) => entry.line));
  const afterLines = new Set(after.map((entry) => entry.line));
  const hasChanges =
    beforeLines.size !== afterLines.size ||
    [...beforeLines].some((line) => !afterLines.has(line));
  const changedFiles = [];
  const seenFiles = new Set();
  for (const entry of after) {
    if (!beforeLines.has(entry.line) && !seenFiles.has(entry.path)) {
      seenFiles.add(entry.path);
      changedFiles.push(entry.path);
    }
  }
  for (const entry of before) {
    if (!afterLines.has(entry.line) && !seenFiles.has(entry.path)) {
      seenFiles.add(entry.path);
      changedFiles.push(entry.path);
    }
  }

  let status;
  if (tirion.timedOut) {
    status = 'timeout';
  } else if (tirion.exitCode !== 0 || tirion.exitClassification !== 'success') {
    status = 'failed';
  } else if (!hasChanges) {
    status = 'no-change';
  } else {
    status = 'done';
  }

  const endedAt = new Date().toISOString();
  recordAttempt(ledger, n, attemptNo, {
    status,
    endedAt,
    sessionId: tirion.sessionId,
    exitClassification: tirion.exitClassification,
    costUsd: tirion.costUsd,
    changedFiles,
  });
  if (ledger && typeof ledger.setStage === 'function') {
    ledger.setStage(n, 'fixer', status === 'done' ? 'done' : 'failed');
  }
  if (log && typeof log.agent === 'function') {
    const sessionText = tirion.sessionId === null || tirion.sessionId === undefined ? 'none' : tirion.sessionId;
    log.agent(
      'fixer',
      `#${n} attempt ${attemptNo} ${status} (tirion ${sessionText}, $${tirion.costUsd}, ${changedFiles.length} files changed)`,
    );
  }

  return {
    status,
    sessionId: tirion.sessionId,
    costUsd: tirion.costUsd,
    changedFiles,
    finalText: tirion.finalText,
  };
}
