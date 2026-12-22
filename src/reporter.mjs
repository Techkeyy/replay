import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomicSync } from './atomic.mjs';
import { formatSonarIssue } from './sonar-issues.mjs';

const ISSUE_BASE_URL = 'https://github.com/prettier/prettier/issues/';
const RECENT_ISSUE_LIMIT = 25;
const FULL_REPORT_FILENAME = 'morning-report-full.md';
const CRASH_EVENT_TYPES = new Set([
  'night-start',
  'night-end',
  'resume',
  'rerun',
  'issue-error',
  'crash-detected',
]);

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function toRecordArray(records) {
  if (!records) return [];
  if (Array.isArray(records)) {
    return records.filter((record) => record && typeof record === 'object');
  }
  if (typeof records.all === 'function') {
    const all = records.all();
    return Array.isArray(all) ? all.filter((record) => record && typeof record === 'object') : [];
  }
  if (records.state && records.state.issues && typeof records.state.issues === 'object') {
    return Object.values(records.state.issues).filter((record) => record && typeof record === 'object');
  }
  if (records.issues && typeof records.issues === 'object' && !Array.isArray(records.issues)) {
    return Object.values(records.issues).filter((record) => record && typeof record === 'object');
  }
  if (typeof records === 'object') {
    return Object.values(records).filter((record) => record && typeof record === 'object');
  }
  return [];
}

function numberOf(record) {
  const raw = record && record.number !== undefined && record.number !== null ? record.number : null;
  if (raw === null) return null;
  return String(raw);
}

function sortedRecords(records) {
  const list = toRecordArray(records);
  return [...list].sort((a, b) => {
    const na = Number(a && a.number);
    const nb = Number(b && b.number);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a && a.number).localeCompare(String(b && b.number));
  });
}

function statusOf(record) {
  if (!record || typeof record !== 'object') return null;
  if (typeof record.status === 'string') return record.status;
  if (typeof record.verdict === 'string') return record.verdict;
  return null;
}

function titleOf(record) {
  const n = numberOf(record);
  if (record && typeof record.title === 'string' && record.title.trim() !== '') return record.title;
  return n === null ? 'untitled issue' : `issue ${n}`;
}

function playgroundLinkOf(record) {
  if (!record || typeof record !== 'object') return null;
  const link = record.playgroundLink ?? record.link ?? null;
  return typeof link === 'string' && link.trim() !== '' ? link : null;
}

function gatekeeperOf(record) {
  return record && record.gatekeeper && typeof record.gatekeeper === 'object' ? record.gatekeeper : null;
}

function attemptsOf(record) {
  return record && record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts : [];
}

function wasFixAttempted(record) {
  if (attemptsOf(record).length > 0) return true;
  const stage = record && record.stages && record.stages.fixer;
  if (stage && (stage.status === 'done' || stage.status === 'failed')) return true;
  const gk = gatekeeperOf(record);
  if (gk && Number(gk.attempts) > 0) return true;
  const outcome = record && record.outcome;
  return outcome === 'pr-opened' || outcome === 'held-sonar-not-configured' || outcome === 'gave-up';
}

function issueNumberValue(record) {
  const value = Number(record && record.number);
  return Number.isFinite(value) ? value : -Infinity;
}

function capRecentRecords(records, { limit = RECENT_ISSUE_LIMIT, always = null } = {}) {
  const list = Array.isArray(records) ? records : [];
  if (list.length <= limit) return { records: [...list], omitted: 0 };
  const newest = [...list]
    .sort((a, b) => {
      const diff = issueNumberValue(b) - issueNumberValue(a);
      if (Number.isFinite(diff) && diff !== 0) return diff;
      return String(numberOf(b) ?? '').localeCompare(String(numberOf(a) ?? ''));
    })
    .slice(0, limit);
  const included = new Set(newest);
  if (typeof always === 'function') {
    for (const record of list) {
      if (always(record)) included.add(record);
    }
  }
  const kept = list.filter((record) => included.has(record));
  return { records: kept, omitted: list.length - kept.length };
}

function sonarIssuesOf(record) {
  const gk = gatekeeperOf(record);
  const issues = gk && gk.gateC && Array.isArray(gk.gateC.issues) ? gk.gateC.issues : [];
  return issues.filter((issue) => issue && typeof issue === 'object');
}

function pluralEntries(count) {
  return `${count} ${count === 1 ? 'entry' : 'entries'}`;
}

function prUrlOf(record) {
  const gk = gatekeeperOf(record);
  const url = (gk && gk.prUrl) || (record && record.prUrl) || null;
  return typeof url === 'string' && url.trim() !== '' ? url : null;
}

function outcomeOf(record) {
  const gk = gatekeeperOf(record);
  if (gk && typeof gk.outcome === 'string' && gk.outcome.trim() !== '') return gk.outcome;
  if (record && typeof record.outcome === 'string' && record.outcome.trim() !== '') return record.outcome;
  const stage = record && record.stages && record.stages.gatekeeper;
  if (stage && typeof stage.status === 'string') return stage.status;
  return null;
}

function isHeld(record) {
  const gk = gatekeeperOf(record);
  return (
    (gk && gk.outcome === 'held-sonar-not-configured') ||
    (record && record.outcome === 'held-sonar-not-configured')
  );
}

function isGaveUp(record) {
  const gk = gatekeeperOf(record);
  return (
    (gk && gk.outcome === 'gave-up') || (record && record.outcome === 'gave-up')
  );
}

function passedAllGates(record) {
  const gk = gatekeeperOf(record);
  if (!gk) return false;
  return Boolean(
    gk.gateA &&
      gk.gateA.ok === true &&
      gk.gateB &&
      gk.gateB.ok === true &&
      gk.gateC &&
      gk.gateC.status === 'OK',
  );
}

function issueUrlOf(record) {
  const n = numberOf(record);
  return n === null ? null : `${ISSUE_BASE_URL}${n}`;
}

function brokenOnOf(record) {
  if (!record) return 'unknown';
  const value =
    record.brokenOn ??
    (record.fixedOnLatest && record.fixedOnLatest.brokenOn) ??
    record.reporterVersion ??
    null;
  return value === null || value === undefined || String(value).trim() === ''
    ? 'unknown'
    : String(value);
}

function fineOnOf(record) {
  if (!record) return 'unknown';
  const value =
    record.fineOn ??
    (record.fixedOnLatest && record.fixedOnLatest.fineOn) ??
    record.prettierVersion ??
    null;
  return value === null || value === undefined || String(value).trim() === ''
    ? 'unknown'
    : String(value);
}

function latestPrettierVersion(records) {
  const versions = [];
  for (const record of records) {
    const value = record && record.prettierVersion;
    if (typeof value === 'string' && value.trim() !== '') versions.push(value.trim());
  }
  if (versions.length === 0) return 'unknown';

  const parse = (value) => {
    const text = String(value);
    let index = 0;
    const readDigits = () => {
      const start = index;
      while (index < text.length) {
        const code = text.charCodeAt(index);
        if (code < 48 || code > 57) break;
        index += 1;
      }
      return index > start ? text.slice(start, index) : null;
    };
    const major = readDigits();
    if (major === null || text[index] !== '.') return null;
    index += 1;
    const minor = readDigits();
    if (minor === null || text[index] !== '.') return null;
    index += 1;
    const patch = readDigits();
    if (patch === null) return null;
    const rest = text.slice(index);
    for (let i = 0; i < rest.length; i += 1) {
      const ch = rest[i];
      if (ch === '\n' || ch === '\r' || ch === '\u2028' || ch === '\u2029') return null;
    }
    return [Number(major), Number(minor), Number(patch), rest];
  };
  const parsed = versions
    .map((version) => ({ version, parts: parse(version) }))
    .filter((entry) => entry.parts !== null);
  if (parsed.length === 0) return versions[versions.length - 1];
  parsed.sort((a, b) => {
    for (let i = 0; i < 3; i++) {
      if (a.parts[i] !== b.parts[i]) return b.parts[i] - a.parts[i];
    }
    return b.parts[3].localeCompare(a.parts[3]);
  });
  return parsed[0].version;
}

function countSkippedByLabelOrParser(records) {
  let count = 0;
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const triage = record.triage && typeof record.triage === 'object' ? record.triage : null;
    const stage = record.stages && record.stages.triager;
    const stageSkipped = Boolean(stage && stage.status === 'skipped');
    const triageSkipped = Boolean(triage && triage.status === 'skipped');
    if (!stageSkipped && !triageSkipped) continue;
    const candidates = [];
    if (stage && typeof stage.detail === 'string') candidates.push(stage.detail);
    if (triage && typeof triage.reason === 'string') candidates.push(triage.reason);
    const matched = candidates.some((text) => {
      const lower = text.trim().toLowerCase();
      return lower.startsWith('skip label') || lower.startsWith('unsupported parser');
    });
    if (matched) count += 1;
  }
  return count;
}

function formatUsd(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  const rounded = Math.round(number * 1e6) / 1e6;
  return String(rounded);
}

/**
 * Sum ledger records into the report's counts.
 * @param {object[]} records
 * @returns {{replayed: number, fixedSinceReported: number, stillBroken: number, unclear: number, notReplayable: number, notChecked: number, fixesAttempted: number, passedAllGates: number, prsOpened: number, heldSonarNotConfigured: number, gaveUp: number, tirionCostUsd: number, tirionAttempts: number}}
 */
export function computeCounts(records) {
  const list = toRecordArray(records);
  const counts = {
    replayed: 0,
    fixedSinceReported: 0,
    stillBroken: 0,
    unclear: 0,
    notReplayable: 0,
    notChecked: 0,
    fixesAttempted: 0,
    passedAllGates: 0,
    prsOpened: 0,
    heldSonarNotConfigured: 0,
    gaveUp: 0,
    tirionCostUsd: 0,
    tirionAttempts: 0,
  };

  for (const record of list) {
    const status = statusOf(record);
    if (status === 'fixed') {
      counts.replayed += 1;
      counts.fixedSinceReported += 1;
    } else if (status === 'still-broken') {
      counts.replayed += 1;
      counts.stillBroken += 1;
    } else if (status === 'unclear') {
      counts.replayed += 1;
      counts.unclear += 1;
    } else if (status === 'not-replayable') {
      counts.notReplayable += 1;
    } else if (status === 'not-checked') {
      counts.notChecked += 1;
    }

    const attempts = attemptsOf(record);
    if (attempts.length > 0) counts.fixesAttempted += 1;
    counts.tirionAttempts += attempts.length;
    for (const attempt of attempts) {
      const cost = Number(attempt && attempt.costUsd);
      if (Number.isFinite(cost)) counts.tirionCostUsd += cost;
    }

    if (passedAllGates(record)) counts.passedAllGates += 1;
    if (prUrlOf(record)) counts.prsOpened += 1;
    if (isHeld(record)) counts.heldSonarNotConfigured += 1;
    if (isGaveUp(record)) counts.gaveUp += 1;
  }

  counts.tirionCostUsd = Math.round(counts.tirionCostUsd * 1e6) / 1e6;
  return counts;
}

/**
 * Read the shift log's JSONL entries, tolerating a missing file or a truncated last line.
 * @param {string} [runsDir]
 * @param {string} night
 * @returns {object[]}
 */
export function readNightEvents(runsDir = 'runs', night) {
  const filePath = path.join(runsDir || 'runs', String(night ?? ''), 'shift.log.jsonl');
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw err;
  }

  const lines = raw.split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '') continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) entries.push(parsed);
    } catch {
      // A truncated (usually last) line is ignored so a killed night still reports.
    }
  }
  return entries;
}

/**
 * Deterministic 3-sentence intro using only values from counts.
 * @param {object} counts
 * @returns {string}
 */
export function templateIntro(counts) {
  const c = counts && typeof counts === 'object' ? counts : {};
  const num = (key) => {
    const value = Number(c[key]);
    return Number.isFinite(value) ? value : 0;
  };
  return [
    `Replay checked ${num('replayed')} issues overnight.`,
    `${num('stillBroken')} are still broken, ${num('unclear')} are unclear, and ${num('fixedSinceReported')} are fixed since they were reported.`,
    `Tirion attempted ${num('fixesAttempted')} fixes; ${num('passedAllGates')} cleared every gate and ${num('prsOpened')} pull requests are open on the fork.`,
  ].join(' ');
}

function introTextFrom(intro, counts) {
  if (Array.isArray(intro)) {
    const text = intro
      .map((line) => String(line ?? '').trim())
      .filter((line) => line !== '')
      .join('\n');
    return text || templateIntro(counts);
  }
  if (typeof intro === 'string' && intro.trim() !== '') return intro;
  return templateIntro(counts);
}

function journalStatusFrom(options = {}) {
  const candidates = [
    options.omegaToolJournal,
    options.omegaJournal,
    options.omegaToolJournalStatus,
    options.journalStatus,
    options.toolJournal,
  ];
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue;
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim();
    if (typeof candidate === 'object') {
      const value = candidate.status ?? candidate.state ?? candidate.journal ?? null;
      if (typeof value === 'string' && value.trim() !== '') return value.trim();
      try {
        return JSON.stringify(candidate);
      } catch {
        return null;
      }
    }
    if (typeof candidate === 'boolean' || typeof candidate === 'number') return String(candidate);
  }
  return null;
}

function truncateBlock(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  let truncated = false;
  let text = lines.join('\n');
  if (lines.length > 12) {
    text = lines.slice(0, 12).join('\n');
    truncated = true;
  }
  if (text.length > 600) {
    text = text.slice(0, 600);
    truncated = true;
  }
  if (truncated) text += '\n... (truncated)';
  return text;
}

function codeFence(text) {
  const longest = (String(text).match(/`+/g) || []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

function branchOf(record) {
  const n = numberOf(record);
  const triage = record && record.triage && typeof record.triage === 'object' ? record.triage : null;
  if (triage && typeof triage.branch === 'string' && triage.branch.trim() !== '') return triage.branch;
  return n === null ? 'replay/unknown' : `replay/${n}`;
}

function triageState(record) {
  const triage = record && record.triage && typeof record.triage === 'object' ? record.triage : null;
  const stage = record && record.stages && record.stages.triager;
  if (triage && triage.status === 'ready') return 'test ready';
  if (stage && stage.status === 'done') return 'test ready';
  if (triage && triage.status === 'skipped') {
    return `skipped${triage.reason ? ` (${triage.reason})` : ''}`;
  }
  if (stage && stage.status === 'skipped') {
    return `skipped${stage.detail ? ` (${stage.detail})` : ''}`;
  }
  if (triage && typeof triage.status === 'string') return triage.status;
  if (stage && typeof stage.status === 'string') return stage.status;
  return 'not run';
}

function fixState(record) {
  const attempts = attemptsOf(record);
  if (attempts.length > 0) return `attempted (${attempts.length})`;
  const stage = record && record.stages && record.stages.fixer;
  if (stage && (stage.status === 'failed' || stage.status === 'done')) {
    return `attempted (${stage.status})`;
  }
  return 'not attempted';
}

function outcomeState(record) {
  const outcome = outcomeOf(record);
  return outcome === null ? 'none' : outcome;
}

function failingGateOf(record) {
  const gk = gatekeeperOf(record) || {};
  if (gk.gateA && gk.gateA.ok === false) {
    const detail =
      typeof gk.gateA.detail === 'string' && gk.gateA.detail.trim() !== ''
        ? `: ${gk.gateA.detail}`
        : '';
    return `Gate A (expected output)${detail}`;
  }
  if (gk.gateB && gk.gateB.ok === false) {
    const tests = gk.gateB.tests;
    const countsText =
      tests && Number.isFinite(Number(tests.passed)) && Number.isFinite(Number(tests.total))
        ? ` (${tests.passed}/${tests.total} tests passed)`
        : '';
    return `Gate B (existing tests)${countsText}`;
  }
  if (
    gk.gateC &&
    typeof gk.gateC.status === 'string' &&
    gk.gateC.status !== 'OK' &&
    gk.gateC.status !== 'not-reached'
  ) {
    return `Gate C (SonarQube: ${gk.gateC.status})`;
  }
  return 'unknown';
}

function mdCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|');
}

function mdIssueLink(record) {
  const n = numberOf(record);
  const url = issueUrlOf(record);
  if (url === null) return '(no issue number)';
  return `[#${n}](${url})`;
}

function mdPlaygroundLink(record) {
  const link = playgroundLinkOf(record);
  return link === null ? 'no playground link' : `[playground](${link})`;
}

function mdPrLink(record) {
  const url = prUrlOf(record);
  return url === null ? null : `[PR](${url})`;
}

function mdEvidence(record) {
  const parts = [mdIssueLink(record), mdPlaygroundLink(record)];
  const pr = mdPrLink(record);
  if (pr) parts.push(pr);
  return parts.join(' · ');
}

function countRows(counts) {
  return [
    ['Replayed', counts.replayed],
    ['Fixed since reported', counts.fixedSinceReported],
    ['Still broken', counts.stillBroken],
    ['Unclear', counts.unclear],
    ['Not replayable', counts.notReplayable],
    ['Not checked', counts.notChecked],
    ['Fixes attempted', counts.fixesAttempted],
    ['Passed all gates', counts.passedAllGates],
    ['PRs opened', counts.prsOpened],
    ['Held because SonarQube is not configured', counts.heldSonarNotConfigured],
    ['Gave up', counts.gaveUp],
  ];
}

function cleanCount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function cleanEvents(events) {
  return Array.isArray(events)
    ? events.filter((event) => event && typeof event === 'object' && !Array.isArray(event))
    : [];
}

function crashEventsOf(events) {
  return cleanEvents(events).filter(
    (event) => typeof event.event === 'string' && CRASH_EVENT_TYPES.has(event.event),
  );
}

function eventTime(event) {
  const value = event.ts ?? event.time ?? event.at ?? event.timestamp;
  return value === undefined || value === null || String(value).trim() === ''
    ? 'unknown time'
    : String(value);
}

function eventMessage(event) {
  const value = event.msg ?? event.message ?? event.detail ?? '';
  return String(value).replace(/\r?\n/g, ' ').trim();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function htmlIssueLink(record) {
  const n = numberOf(record);
  const url = issueUrlOf(record);
  if (url === null) return escText('(no issue number)');
  return `<a href="${escapeHtml(url)}">#${escapeHtml(n)}</a>`;
}

function escText(value) {
  return escapeHtml(value);
}

function htmlPlaygroundLink(record) {
  const link = playgroundLinkOf(record);
  return link === null
    ? escText('no playground link')
    : `<a href="${escapeHtml(link)}">playground</a>`;
}

function htmlPrLink(record) {
  const url = prUrlOf(record);
  return url === null ? null : `<a href="${escapeHtml(url)}">PR</a>`;
}

function htmlEvidence(record) {
  const parts = [htmlIssueLink(record), htmlPlaygroundLink(record)];
  const pr = htmlPrLink(record);
  if (pr) parts.push(pr);
  return parts.join(' · ');
}

function htmlIntro(intro) {
  return String(intro)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => `      <p>${escText(line)}</p>`)
    .join('\n');
}

function htmlList(items, emptyText) {
  if (items.length === 0) return `      <p>${escText(emptyText)}</p>`;
  return `      <ul>\n${items.map((item) => `        <li>${item}</li>`).join('\n')}\n      </ul>`;
}

/**
 * Render the morning report as Markdown.
 * @param {object} params
 * @returns {string}
 */
export function renderMarkdown(params = {}) {
  const { night, records, events, intro, ...rest } = params;
  const full = params.full === true || params.fullReport === true;
  const list = sortedRecords(records);
  const counts = params.counts && typeof params.counts === 'object' ? params.counts : computeCounts(list);
  const c = counts;
  const evs = cleanEvents(events);
  const introText = introTextFrom(intro, c);
  const latestVersion = latestPrettierVersion(list);
  const journal = journalStatusFrom(rest);
  const lines = [];
  const fixedAll = list.filter((record) => statusOf(record) === 'fixed');
  const fixedView = full
    ? { records: fixedAll, omitted: 0 }
    : capRecentRecords(fixedAll, { always: wasFixAttempted });
  const stillAll = list.filter((record) => statusOf(record) === 'still-broken');
  const stillView = full
    ? { records: stillAll, omitted: 0 }
    : capRecentRecords(stillAll, { always: wasFixAttempted });
  const totalOmitted = fixedView.omitted + stillView.omitted;
  const sonarRecords = list.filter((record) => sonarIssuesOf(record).length > 0);

  lines.push(`# Morning report — ${night ?? 'unknown night'}`);
  lines.push('');
  lines.push('## Good morning');
  lines.push('');
  for (const line of introText.split(/\r?\n/)) lines.push(line);
  lines.push('');
  lines.push(`- Night: ${night ?? 'unknown'}`);
  lines.push(`- Latest Prettier version: ${latestVersion}`);
  lines.push('');

  lines.push('## Counts');
  lines.push('');
  lines.push('| Item | Count |');
  lines.push('| --- | ---: |');
  for (const [label, value] of countRows(c)) {
    lines.push(`| ${label} | ${cleanCount(value)} |`);
  }
  lines.push('');
  lines.push(
    `Tirion attempts: ${cleanCount(c.tirionAttempts)}; cost: $${formatUsd(c.tirionCostUsd)}.`,
  );
  lines.push('');
  if (!full) {
    lines.push(
      `Complete details: [${FULL_REPORT_FILENAME}](${FULL_REPORT_FILENAME}) (${pluralEntries(totalOmitted)} omitted from this short report).`,
    );
    lines.push('');
  }

  lines.push('## Needs you');
  lines.push('');
  lines.push('**Pull requests opened:**');
  const prRecords = list.filter((record) => prUrlOf(record) !== null);
  if (prRecords.length === 0) {
    lines.push('- none');
  } else {
    for (const record of prRecords) {
      const gk = gatekeeperOf(record) || {};
      const tests = gk.gateB && gk.gateB.tests ? gk.gateB.tests : {};
      const testsText =
        Number.isFinite(Number(tests.passed)) && Number.isFinite(Number(tests.total))
          ? `${tests.passed}/${tests.total}`
          : 'unknown';
      const sonar = gk.gateC && gk.gateC.status ? gk.gateC.status : 'unknown';
      lines.push(
        `- ${mdEvidence(record)} — ${titleOf(record)} — tests ${testsText}; SonarQube ${sonar}`,
      );
    }
  }
  lines.push('');
  lines.push('**Held fixes:**');
  const heldRecords = list.filter(isHeld);
  if (heldRecords.length === 0) {
    lines.push('- none');
  } else {
    for (const record of heldRecords) {
      lines.push(
        `- ${mdEvidence(record)} — ${titleOf(record)} — fix is on branch ${branchOf(record)} in the fork, not pushed: SonarQube not configured`,
      );
    }
  }
  lines.push('');

  lines.push('## Fixes thrown away and why');
  lines.push('');
  const gaveUpRecords = list.filter(isGaveUp);
  if (gaveUpRecords.length === 0) {
    lines.push('No fixes were thrown away tonight.');
  } else {
    for (const record of gaveUpRecords) {
      const gk = gatekeeperOf(record) || {};
      const attemptCount = Number.isFinite(Number(gk.attempts))
        ? Number(gk.attempts)
        : attemptsOf(record).length;
      const reason = typeof gk.reason === 'string' && gk.reason.trim() !== '' ? gk.reason : record.reason ?? 'unknown reason';
      lines.push(
        `- ${mdEvidence(record)} — ${titleOf(record)} — attempts used: ${attemptCount}; failing gate: ${failingGateOf(record)}; reason: ${reason}`,
      );
    }
  }
  lines.push('');

  if (sonarRecords.length > 0) {
    lines.push('## Sonar issues on this PR');
    lines.push('');
    for (const record of sonarRecords) {
      lines.push(`**${mdEvidence(record)} — ${titleOf(record)}**`);
      lines.push('');
      for (const issue of sonarIssuesOf(record)) {
        lines.push(`- ${formatSonarIssue(issue)}`);
      }
      lines.push('');
    }
  }

  lines.push('## Crashes and resumes');
  lines.push('');
  const crashEvents = crashEventsOf(evs);
  if (crashEvents.length === 0) {
    lines.push('no crashes or resumes tonight');
  } else {
    for (const event of crashEvents) {
      const msg = eventMessage(event);
      lines.push(`- ${eventTime(event)} — ${event.event}${msg ? `: ${msg}` : ''}`);
    }
  }
  lines.push('');

  lines.push('## Fixed since reported');
  lines.push('');
  if (fixedAll.length === 0) {
    lines.push('- none');
  } else {
    for (const record of fixedView.records) {
      lines.push(
        `- ${mdEvidence(record)} — ${titleOf(record)} — broken on ${brokenOnOf(record)}, fine on ${fineOnOf(record)}`,
      );
    }
    if (!full && fixedView.omitted > 0) {
      lines.push('');
      lines.push(
        `_${pluralEntries(fixedView.omitted)} omitted; see [${FULL_REPORT_FILENAME}](${FULL_REPORT_FILENAME})._`,
      );
    }
  }
  lines.push('');

  lines.push('## Still broken');
  lines.push('');
  if (stillAll.length === 0) {
    lines.push('No still-broken issues tonight.');
  } else {
    lines.push('| Issue | Playground | Triage | Fix | Outcome |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const record of stillView.records) {
      lines.push(
        `| ${mdIssueLink(record)} | ${mdPlaygroundLink(record)} | ${mdCell(triageState(record))} | ${mdCell(fixState(record))} | ${mdCell(outcomeState(record))} |`,
      );
    }
    for (const record of stillView.records) {
      lines.push('');
      lines.push(`### ${mdIssueLink(record)} — ${titleOf(record)}`);
      lines.push('');
      lines.push(`- Evidence: ${mdEvidence(record)}`);
      lines.push(
        `- Pipeline: triage test ${triageState(record)}; fix ${fixState(record)}; outcome ${outcomeState(record)}`,
      );
      if (record.unstable === true) lines.push('- Unstable: formatting is not idempotent');
      if (record.inputMismatch === true) {
        lines.push("- Warning: playground input differs from the issue's Input block");
      }
      lines.push('');
      lines.push('Expected:');
      lines.push('');
      lines.push(codeFence(truncateBlock(record.expected ?? '')));
      lines.push('');
      lines.push('Actual (latest release prints):');
      lines.push('');
      lines.push(codeFence(truncateBlock(record.replayOutput ?? '')));
    }
    if (!full && stillView.omitted > 0) {
      lines.push('');
      lines.push(
        `_${pluralEntries(stillView.omitted)} omitted; see [${FULL_REPORT_FILENAME}](${FULL_REPORT_FILENAME})._`,
      );
    }
  }
  lines.push('');

  lines.push('## Honest limits');
  lines.push('');
  lines.push(
    "- Verdicts are replays of the reporter's playground state on the latest Prettier release; for `fixed` issues the same replay was also checked on the reporter's Prettier version.",
  );
  lines.push(
    "- `fixed` means the reporter's expected output appeared on the latest release and the reporter's version reproduced their output.",
  );
  lines.push('- Items not checked are not counted as fixed or broken.');
  lines.push(
    '- SonarQube results cover only pull requests opened on the fork and read `not-configured` when no token is set.',
  );
  lines.push('- Pull requests go only to the fork; nothing is opened or commented on upstream.');
  lines.push(
    `- Issues skipped because of labels or unsupported parsers: ${countSkippedByLabelOrParser(list)}.`,
  );
  if (journal !== null) {
    lines.push(`- Omega tool journal status: ${journal}.`);
  } else {
    lines.push(
      '- Omega tool journal status: not reported (the ledger and idempotency keys are the durable record).',
    );
  }
  lines.push('');

  return lines.join('\n');
}

export function renderFullMarkdown(params = {}) {
  return renderMarkdown({ ...params, full: true });
}

/**
 * Render the morning report as a single self-contained HTML page.
 * @param {object} params
 * @returns {string}
 */
export function renderHtml(params = {}) {
  const { night, records, events, intro, ...rest } = params;
  const list = sortedRecords(records);
  const counts = params.counts && typeof params.counts === 'object' ? params.counts : computeCounts(list);
  const c = counts;
  const evs = cleanEvents(events);
  const introText = introTextFrom(intro, c);
  const latestVersion = latestPrettierVersion(list);
  const journal = journalStatusFrom(rest);
  const out = [];
  const fixedAll = list.filter((record) => statusOf(record) === 'fixed');
  const fixedView = capRecentRecords(fixedAll, { always: wasFixAttempted });
  const stillAll = list.filter((record) => statusOf(record) === 'still-broken');
  const stillView = capRecentRecords(stillAll, { always: wasFixAttempted });
  const totalOmitted = fixedView.omitted + stillView.omitted;
  const sonarRecords = list.filter((record) => sonarIssuesOf(record).length > 0);

  out.push('<!DOCTYPE html>');
  out.push('<html lang="en">');
  out.push('<head>');
  out.push('<meta charset="utf-8">');
  out.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  out.push(`<title>Morning report — ${escText(night ?? 'unknown night')}</title>`);
  out.push('<style>');
  out.push(
    [
      '* { box-sizing: border-box; }',
      'body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.45; color: #1f2328; background: #ffffff; }',
      'main { max-width: 1100px; margin: 0 auto; }',
      'h1 { font-size: 1.7rem; margin: 0 0 12px; }',
      'h2 { font-size: 1.35rem; margin: 32px 0 10px; border-bottom: 1px solid #d0d7de; padding-bottom: 6px; }',
      'h3 { font-size: 1.05rem; margin: 20px 0 8px; }',
      'h4 { font-size: 0.95rem; margin: 14px 0 6px; }',
      'table { border-collapse: collapse; width: 100%; margin: 10px 0 14px; }',
      'th, td { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; vertical-align: top; }',
      'th { background: #f6f8fa; }',
      'a { color: #0969da; }',
      'pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }',
      '.muted { color: #57606a; }',
      '.warning { color: #9a6700; font-weight: 600; }',
      'ul { padding-left: 20px; }',
      'article.issue { margin: 18px 0; padding-top: 10px; border-top: 1px solid #eaeef2; }',
    ].join('\n'),
  );
  out.push('</style>');
  out.push('</head>');
  out.push('<body>');
  out.push('<main>');
  out.push(`<h1>Morning report — ${escText(night ?? 'unknown night')}</h1>`);

  out.push('<section id="good-morning">');
  out.push('<h2>Good morning</h2>');
  out.push(htmlIntro(introText));
  out.push(`<p class="muted">Night: ${escText(night ?? 'unknown')}</p>`);
  out.push(`<p class="muted">Latest Prettier version: ${escText(latestVersion)}</p>`);
  out.push('</section>');

  out.push('<section id="counts">');
  out.push('<h2>Counts</h2>');
  out.push('<table>');
  out.push('<thead><tr><th>Item</th><th>Count</th></tr></thead>');
  out.push('<tbody>');
  for (const [label, value] of countRows(c)) {
    out.push(`<tr><td>${escText(label)}</td><td>${escText(cleanCount(value))}</td></tr>`);
  }
  out.push('</tbody>');
  out.push('</table>');
  out.push(
    `<p class="muted">Tirion attempts: ${escText(cleanCount(c.tirionAttempts))}; cost: $${escText(formatUsd(c.tirionCostUsd))}.</p>`,
  );
  out.push(
    `<p class="muted">Complete details: <a href="${FULL_REPORT_FILENAME}">${FULL_REPORT_FILENAME}</a> (${escText(pluralEntries(totalOmitted))} omitted from this short report).</p>`,
  );
  out.push('</section>');

  out.push('<section id="needs-you">');
  out.push('<h2>Needs you</h2>');
  out.push('<h3>Pull requests opened</h3>');
  const prRecords = list.filter((record) => prUrlOf(record) !== null);
  out.push(
    htmlList(
      prRecords.map((record) => {
        const gk = gatekeeperOf(record) || {};
        const tests = gk.gateB && gk.gateB.tests ? gk.gateB.tests : {};
        const testsText =
          Number.isFinite(Number(tests.passed)) && Number.isFinite(Number(tests.total))
            ? `${tests.passed}/${tests.total}`
            : 'unknown';
        const sonar = gk.gateC && gk.gateC.status ? gk.gateC.status : 'unknown';
        return `${htmlEvidence(record)} — ${escText(titleOf(record))} — tests ${escText(testsText)}; SonarQube ${escText(sonar)}`;
      }),
      'none',
    ),
  );
  out.push('<h3>Held fixes</h3>');
  const heldRecords = list.filter(isHeld);
  out.push(
    htmlList(
      heldRecords.map(
        (record) =>
          `${htmlEvidence(record)} — ${escText(titleOf(record))} — fix is on branch ${escText(branchOf(record))} in the fork, not pushed: SonarQube not configured`,
      ),
      'none',
    ),
  );
  out.push('</section>');

  out.push('<section id="thrown-away">');
  out.push('<h2>Fixes thrown away and why</h2>');
  const gaveUpRecords = list.filter(isGaveUp);
  out.push(
    htmlList(
      gaveUpRecords.map((record) => {
        const gk = gatekeeperOf(record) || {};
        const attemptCount = Number.isFinite(Number(gk.attempts))
          ? Number(gk.attempts)
          : attemptsOf(record).length;
        const reason =
          typeof gk.reason === 'string' && gk.reason.trim() !== ''
            ? gk.reason
            : record.reason ?? 'unknown reason';
        return `${htmlEvidence(record)} — ${escText(titleOf(record))} — attempts used: ${escText(attemptCount)}; failing gate: ${escText(failingGateOf(record))}; reason: ${escText(reason)}`;
      }),
      'No fixes were thrown away tonight.',
    ),
  );
  out.push('</section>');

  if (sonarRecords.length > 0) {
    out.push('<section id="sonar-issues">');
    out.push('<h2>Sonar issues on this PR</h2>');
    for (const record of sonarRecords) {
      out.push(`<h3>${htmlEvidence(record)} — ${escText(titleOf(record))}</h3>`);
      out.push(
        htmlList(
          sonarIssuesOf(record).map((issue) => escText(formatSonarIssue(issue))),
          'none',
        ),
      );
    }
    out.push('</section>');
  }

  out.push('<section id="crashes">');
  out.push('<h2>Crashes and resumes</h2>');
  const crashEvents = crashEventsOf(evs);
  if (crashEvents.length === 0) {
    out.push('<p>no crashes or resumes tonight</p>');
  } else {
    out.push(
      htmlList(
        crashEvents.map((event) => {
          const msg = eventMessage(event);
          return `${escText(eventTime(event))} — ${escText(event.event)}${msg ? `: ${escText(msg)}` : ''}`;
        }),
        'no crashes or resumes tonight',
      ),
    );
  }
  out.push('</section>');

  out.push('<section id="fixed-since-reported">');
  out.push('<h2>Fixed since reported</h2>');
  out.push(
    htmlList(
      fixedView.records.map(
        (record) =>
          `${htmlEvidence(record)} — ${escText(titleOf(record))} — broken on ${escText(brokenOnOf(record))}, fine on ${escText(fineOnOf(record))}`,
      ),
      'none',
    ),
  );
  if (fixedView.omitted > 0) {
    out.push(
      `<p class="muted">${escText(pluralEntries(fixedView.omitted))} omitted; see <a href="${FULL_REPORT_FILENAME}">${FULL_REPORT_FILENAME}</a>.</p>`,
    );
  }
  out.push('</section>');

  out.push('<section id="still-broken">');
  out.push('<h2>Still broken</h2>');
  if (stillAll.length === 0) {
    out.push('<p>No still-broken issues tonight.</p>');
  } else {
    out.push('<table>');
    out.push(
      '<thead><tr><th>Issue</th><th>Playground</th><th>Triage</th><th>Fix</th><th>Outcome</th></tr></thead>',
    );
    out.push('<tbody>');
    for (const record of stillView.records) {
      out.push(
        `<tr><td>${htmlIssueLink(record)}</td><td>${htmlPlaygroundLink(record)}</td><td>${escText(triageState(record))}</td><td>${escText(fixState(record))}</td><td>${escText(outcomeState(record))}</td></tr>`,
      );
    }
    out.push('</tbody>');
    out.push('</table>');
    for (const record of stillView.records) {
      out.push('<article class="issue">');
      out.push(`<h3>${htmlIssueLink(record)} — ${escText(titleOf(record))}</h3>`);
      out.push(`<p>Evidence: ${htmlEvidence(record)}</p>`);
      out.push(
        `<p>Pipeline: triage test ${escText(triageState(record))}; fix ${escText(fixState(record))}; outcome ${escText(outcomeState(record))}</p>`,
      );
      if (record.unstable === true) {
        out.push('<p class="warning">Unstable: formatting is not idempotent</p>');
      }
      if (record.inputMismatch === true) {
        out.push(
          '<p class="warning">Warning: playground input differs from the issue\'s Input block</p>',
        );
      }
      out.push('<h4>Expected</h4>');
      out.push(`<pre>${escText(truncateBlock(record.expected ?? ''))}</pre>`);
      out.push('<h4>Actual (latest release prints)</h4>');
      out.push(`<pre>${escText(truncateBlock(record.replayOutput ?? ''))}</pre>`);
      out.push('</article>');
    }
    if (stillView.omitted > 0) {
      out.push(
        `<p class="muted">${escText(pluralEntries(stillView.omitted))} omitted; see <a href="${FULL_REPORT_FILENAME}">${FULL_REPORT_FILENAME}</a>.</p>`,
      );
    }
  }
  out.push('</section>');

  out.push('<section id="honest-limits">');
  out.push('<h2>Honest limits</h2>');
  const limitItems = [
    escText(
      "Verdicts are replays of the reporter's playground state on the latest Prettier release; for fixed issues the same replay was also checked on the reporter's Prettier version.",
    ),
    escText(
      "fixed means the reporter's expected output appeared on the latest release and the reporter's version reproduced their output.",
    ),
    escText('Items not checked are not counted as fixed or broken.'),
    escText(
      'SonarQube results cover only pull requests opened on the fork and read not-configured when no token is set.',
    ),
    escText('Pull requests go only to the fork; nothing is opened or commented on upstream.'),
    escText(
      `Issues skipped because of labels or unsupported parsers: ${countSkippedByLabelOrParser(list)}.`,
    ),
  ];
  if (journal !== null) {
    limitItems.push(escText(`Omega tool journal status: ${journal}.`));
  } else {
    limitItems.push(
      escText(
        'Omega tool journal status: not reported (the ledger and idempotency keys are the durable record).',
      ),
    );
  }
  out.push(htmlList(limitItems, ''));
  out.push('</section>');

  out.push('</main>');
  out.push('</body>');
  out.push('</html>');
  out.push('');
  return out.join('\n');
}

function writeTextAtomic(filePath, text) {
  try {
    writeFileAtomicSync(filePath, text);
  } catch (err) {
    throw new Error(`Cannot write ${filePath}: ${errorMessage(err)}`);
  }
}

/**
 * Render and atomically write the short reports and the full Markdown report under <runsDir>/<night>/.
 * @param {{runsDir?: string, night: string, ledger: object, introText?: string}} params
 * @returns {Promise<{mdPath: string, htmlPath: string, fullMdPath: string, counts: object}>}
 */
export async function writeReports(params = {}) {
  const { runsDir = 'runs', night, ledger, introText, ...rest } = params;
  const records = sortedRecords(ledger);
  const events = readNightEvents(runsDir, night);
  const counts = computeCounts(records);
  const intro =
    typeof introText === 'string' && introText.trim() !== ''
      ? introText
      : Array.isArray(introText)
        ? introText.join('\n')
        : templateIntro(counts);
  const finalIntro = intro.trim() === '' ? templateIntro(counts) : intro;
  const context = { night, records, events, counts, intro: finalIntro, ...rest };
  const md = renderMarkdown(context);
  const fullMd = renderMarkdown({ ...context, full: true });
  const html = renderHtml(context);
  const dir = path.join(runsDir || 'runs', String(night ?? ''));
  const mdPath = path.join(dir, 'morning-report.md');
  const htmlPath = path.join(dir, 'morning-report.html');
  const fullMdPath = path.join(dir, FULL_REPORT_FILENAME);
  writeTextAtomic(mdPath, md);
  writeTextAtomic(htmlPath, html);
  writeTextAtomic(fullMdPath, fullMd);
  return { mdPath, htmlPath, fullMdPath, counts };
}
