import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeCounts,
  readNightEvents,
  renderMarkdown,
  renderHtml,
  writeReports,
  templateIntro,
} from '../src/reporter.mjs';
import { nightFacts, handoverIntro } from '../src/night-facts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeTmp(t, prefix = 'replay-reporter-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const PR_URL = 'https://github.com/Techkeyy/prettier/pull/77';
const PLAYGROUND_103 = 'https://prettier.io/playground/#fixture-103';
const NIGHT = '2026-12-22';

function makeFixtureRecords() {
  return [
    {
      number: 101,
      title: 'Fixed issue one',
      status: 'fixed',
      verdict: 'fixed',
      prettierVersion: '3.10.3',
      reporterVersion: '3.9.10',
      brokenOn: '3.9.10',
      fineOn: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-101',
      output: 'const x=1',
      expected: 'const x = 1;',
      replayOutput: 'const x = 1;',
    },
    {
      number: 102,
      title: 'Still broken with a PR',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-102',
      expected: 'const fixed = true;',
      replayOutput: 'const fixed = false;',
      outcome: 'pr-opened',
      stages: {
        replayer: { status: 'done' },
        triager: { status: 'done', detail: 'failing test ready' },
        fixer: { status: 'done' },
        gatekeeper: { status: 'done', detail: 'PR Techkeyy/prettier#77' },
      },
      triage: { status: 'ready', testDir: 'tests/format/js/replay-102', branch: 'replay/102' },
      fixer: {
        attempts: [
          { key: '102#1', attempt: 1, status: 'failed', sessionId: 'sess_102_1', costUsd: 0.036 },
          { key: '102#2', attempt: 2, status: 'done', sessionId: 'sess_102_2', costUsd: 0.014 },
        ],
      },
      gatekeeper: {
        outcome: 'pr-opened',
        attempts: 2,
        gateA: { ok: true, detail: 'formatted output matches expected and is stable' },
        gateB: {
          ok: true,
          tests: { passed: 26392, total: 26392 },
          suites: ['tests/format/js'],
        },
        gateC: { status: 'OK', url: 'https://sonarcloud.io/dashboard?id=replay&pullRequest=77', prNumber: 77 },
        prUrl: PR_URL,
        reason: null,
        sessions: [
          { attempt: 1, sessionId: 'sess_102_1' },
          { attempt: 2, sessionId: 'sess_102_2' },
        ],
      },
    },
    {
      number: 103,
      title: 'Broken <tag> & html',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: PLAYGROUND_103,
      inputMismatch: true,
      expected: 'const expected = "expected-output-103";',
      replayOutput: 'const actual = "actual-output-103";',
    },
    {
      number: 104,
      title: 'Held fix',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-104',
      expected: 'const held = true;',
      replayOutput: 'const held = false;',
      outcome: 'held-sonar-not-configured',
      triage: { status: 'ready', branch: 'replay/104', testDir: 'tests/format/js/replay-104' },
      fixer: {
        attempts: [
          { key: '104#1', attempt: 1, status: 'done', sessionId: 'sess_104_1', costUsd: 0.02 },
        ],
      },
      gatekeeper: {
        outcome: 'held-sonar-not-configured',
        attempts: 1,
        gateA: { ok: true, detail: 'matched' },
        gateB: { ok: true, tests: { passed: 10, total: 10 }, suites: ['tests/format/js'] },
        gateC: { status: 'not-configured', url: null },
        prUrl: null,
        reason: 'sonar not configured',
        sessions: [{ attempt: 1, sessionId: 'sess_104_1' }],
      },
    },
    {
      number: 105,
      title: 'Gave up fix',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-105',
      expected: 'const answer = 42;',
      replayOutput: 'const answer = 0;',
      outcome: 'gave-up',
      triage: { status: 'ready', branch: 'replay/105', testDir: 'tests/format/js/replay-105' },
      fixer: {
        attempts: [
          { key: '105#1', attempt: 1, status: 'failed', sessionId: 'sess_105_1', costUsd: 0.01 },
          { key: '105#2', attempt: 2, status: 'failed', sessionId: 'sess_105_2', costUsd: 0.02 },
          { key: '105#3', attempt: 3, status: 'failed', sessionId: 'sess_105_3', costUsd: 0.03 },
        ],
      },
      gatekeeper: {
        outcome: 'gave-up',
        attempts: 3,
        gateA: { ok: false, detail: 'output did not match expected' },
        gateB: { ok: true, tests: { passed: 5, total: 5 }, suites: ['tests/format/js'] },
        gateC: { status: 'not-reached', url: null },
        prUrl: null,
        reason: 'gate a failed after 3 attempts',
        sessions: [
          { attempt: 1, sessionId: 'sess_105_1' },
          { attempt: 2, sessionId: 'sess_105_2' },
          { attempt: 3, sessionId: 'sess_105_3' },
        ],
      },
    },
    {
      number: 106,
      title: 'Unstable broken issue',
      status: 'still-broken',
      verdict: 'still-broken',
      unstable: true,
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-106',
      expected: 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10\nline 11\nline 12\nline 13',
      replayOutput: 'x'.repeat(700),
    },
    {
      number: 107,
      title: 'Unclear issue',
      status: 'unclear',
      verdict: 'unclear',
      reason: 'changed',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-107',
      expected: 'const a = 1;',
      replayOutput: 'const a = 2;',
    },
    {
      number: 108,
      title: 'No link issue',
      status: 'not-replayable',
      reason: 'no playground link',
    },
    {
      number: 109,
      title: 'Bad state issue',
      status: 'not-replayable',
      reason: 'no decodable state',
    },
    {
      number: 110,
      title: 'Not checked issue',
      status: 'not-checked',
      reason: 'GitHub unreachable',
    },
    {
      number: 111,
      title: 'Skipped by label',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-111',
      expected: 'const skipped = 1;',
      replayOutput: 'const skipped = 2;',
      triage: { status: 'skipped', reason: 'skip label status:wontfix' },
      stages: {
        triager: { status: 'skipped', detail: 'skip label status:wontfix' },
      },
    },
    {
      number: 112,
      title: 'Skipped by parser',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-112',
      expected: 'const parser = 1;',
      replayOutput: 'const parser = 2;',
      triage: { status: 'skipped', reason: 'unsupported parser foo' },
      stages: {
        triager: { status: 'skipped', detail: 'unsupported parser foo' },
      },
    },
  ];
}

const EXPECTED_COUNTS = {
  replayed: 9,
  fixedSinceReported: 1,
  stillBroken: 7,
  unclear: 1,
  notReplayable: 2,
  notChecked: 1,
  fixesAttempted: 3,
  passedAllGates: 1,
  prsOpened: 1,
  heldSonarNotConfigured: 1,
  gaveUp: 1,
  tirionCostUsd: 0.13,
  tirionAttempts: 6,
};

function writeEventsFixture(runsDir) {
  const dir = path.join(runsDir, NIGHT);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    JSON.stringify({ ts: '2026-12-22T02:00:00.000Z', event: 'night-start', msg: 'night started' }),
    JSON.stringify({ ts: '2026-12-22T02:14:07.000Z', agent: 'replayer', msg: '#101 fixed' }),
    JSON.stringify({
      ts: '2026-12-22T03:00:00.000Z',
      event: 'crash-detected',
      msg: 'process died, resuming',
    }),
    JSON.stringify({ ts: '2026-12-22T03:00:05.000Z', event: 'resume', msg: 'resumed from checkpoint' }),
  ];
  lines.push('{"ts":"2026-12-22T04:00:00.000Z","event":"night-end"');
  fs.writeFileSync(path.join(dir, 'shift.log.jsonl'), `${lines.join('\n')}\n`);
}

function makeShortRecords() {
  return [
    {
      number: 201,
      title: 'Needs you <tag> & html | <script>alert(1)</script>',
      status: 'still-broken',
      verdict: 'still-broken',
      gatekeeper: { prUrl: PR_URL, gateC: { status: 'OK', issues: [] } },
    },
    { number: 202, title: 'Thrown away <b>issue</b>', status: 'still-broken' },
    {
      number: 203,
      title: 'Withdrawn issue <b>',
      status: 'still-broken',
      gatekeeper: {
        prUrl: 'https://github.com/Techkeyy/prettier/pull/78',
        gateC: { status: 'OK', issues: [{ rule: 'javascript:S2189' }] },
      },
    },
    { number: 204, title: 'Fixed issue <one>', status: 'fixed', verdict: 'fixed' },
    { number: 205, title: 'Plain still broken', status: 'still-broken' },
    { number: 206, title: 'Unclear thing', status: 'unclear' },
    { number: 207, title: 'No replay link', status: 'not-replayable' },
    { number: 208, title: 'Sonar timeout issue', status: 'still-broken' },
  ];
}

function makeShortEvents() {
  return [
    { ts: '2026-12-22T22:00:00.000Z', event: 'night-start', msg: 'night 2026-12-22 started' },
    { ts: '2026-12-22T22:01:00.000Z', agent: 'fixer', msg: '#201 attempt 1 started (tirion)' },
    {
      ts: '2026-12-22T22:01:30.000Z',
      agent: 'fixer',
      msg: '#201 attempt 1 done (tirion sess_a, $0.10, 1 files changed)',
    },
    {
      ts: '2026-12-22T22:02:00.000Z',
      agent: 'gatekeeper',
      msg: '#201 PASS tests 120/120, sonar OK, PR Techkeyy/prettier#77',
    },
    { ts: '2026-12-22T22:03:00.000Z', agent: 'fixer', msg: '#202 attempt 1 started (tirion)' },
    {
      ts: '2026-12-22T22:03:30.000Z',
      agent: 'fixer',
      msg: '#202 attempt 1 failed (tirion sess_b, $0.05, 1 files changed)',
    },
    {
      ts: '2026-12-22T22:04:00.000Z',
      agent: 'gatekeeper',
      msg: '#202 GAVE UP gate b failed after 2 attempts (retry made no source change): tests/format/js/a',
    },
    { ts: '2026-12-22T22:05:00.000Z', agent: 'fixer', msg: '#203 attempt 1 started (tirion)' },
    {
      ts: '2026-12-22T22:05:30.000Z',
      agent: 'fixer',
      msg: '#203 attempt 1 done (tirion sess_c, $0.20, 1 files changed)',
    },
    { ts: '2026-12-22T22:05:40.000Z', event: 'crash-detected', msg: 'process died' },
    {
      ts: '2026-12-22T22:05:45.000Z',
      event: 'resume',
      msg: 'night resumed after restart (started 2026-12-22T22:00:00.000Z)',
    },
    {
      ts: '2026-12-22T22:05:50.000Z',
      event: 'resume',
      n: 203,
      msg: 'resuming #203 from checkpoint (next: gatekeeper)',
    },
    {
      ts: '2026-12-22T22:06:00.000Z',
      agent: 'gatekeeper',
      msg: '#203 -> fixer: sonar ERROR, sending back for attempt 2',
    },
    {
      ts: '2026-12-22T22:06:10.000Z',
      agent: 'fixer',
      msg: '#203 attempt 2 started (tirion, resume)',
    },
    {
      ts: '2026-12-22T22:06:40.000Z',
      agent: 'fixer',
      msg: '#203 attempt 2 done (tirion sess_c, $0.02, 1 files changed)',
    },
    {
      ts: '2026-12-22T22:07:00.000Z',
      agent: 'gatekeeper',
      msg: '#203 PASS tests 80/80, sonar OK, PR Techkeyy/prettier#78',
    },
    { ts: '2026-12-22T22:09:00.000Z', agent: 'fixer', msg: '#208 attempt 1 started (tirion)' },
    {
      ts: '2026-12-22T22:09:30.000Z',
      agent: 'fixer',
      msg: '#208 attempt 1 failed (tirion sess_d, $0.01, 1 files changed)',
    },
    {
      ts: '2026-12-22T22:10:00.000Z',
      agent: 'gatekeeper',
      msg: '#208 GAVE UP sonar timeout',
    },
    {
      ts: '2026-12-22T22:10:30.000Z',
      event: 'issue-error',
      n: 204,
      role: 'triager',
      msg: 'issue-error #204 triager: boom | <bad>',
    },
    { ts: '2026-12-22T23:00:00.000Z', event: 'night-end', msg: 'night ended (time up)' },
  ];
}

function writeShortEvents(runsDir) {
  const dir = path.join(runsDir, NIGHT);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'shift.log.jsonl'),
    `${makeShortEvents().map((event) => JSON.stringify(event)).join('\n')}\n`,
  );
}

const ISSUE_URL = (n) => `https://github.com/prettier/prettier/issues/${n}`;

test('computeCounts sums ledger records exactly', () => {
  const records = makeFixtureRecords();
  assert.deepEqual(computeCounts(records), EXPECTED_COUNTS);
});

test('templateIntro uses only numbers that appear in counts', () => {
  const counts = { ...EXPECTED_COUNTS };
  const intro = templateIntro(counts);
  const tokens = intro.match(/\d+/g) || [];
  assert.ok(tokens.length >= 5, `expected several counts in intro: ${intro}`);
  const countValues = new Set(
    Object.values(counts).filter((value) => Number.isInteger(value)),
  );
  for (const token of tokens) {
    assert.ok(
      countValues.has(Number(token)),
      `intro number ${token} is not a count value: ${intro}`,
    );
  }
  assert.match(intro, /^Replay has checked \d+ issues\./);
  assert.equal(intro.includes('overnight'), false);
});

test('readNightEvents tolerates missing files and a truncated last line', (t) => {
  const runsDir = makeTmp(t);
  assert.deepEqual(readNightEvents(runsDir, 'missing-night'), []);

  writeEventsFixture(runsDir);
  const events = readNightEvents(runsDir, NIGHT);
  assert.equal(events.length, 4);
  assert.equal(events[0].event, 'night-start');
  assert.equal(events[2].event, 'crash-detected');
  assert.equal(events[3].event, 'resume');
});

test('full markdown report keeps counts, evidence links, versions, blocks and events', (t) => {
  const runsDir = makeTmp(t);
  writeEventsFixture(runsDir);
  const records = makeFixtureRecords();
  const counts = computeCounts(records);
  const events = readNightEvents(runsDir, NIGHT);
  const fullMd = renderMarkdown({
    night: NIGHT,
    records,
    events,
    counts,
    intro: templateIntro(counts),
    full: true,
  });

  assert.ok(fullMd.includes(`# Morning report — ${NIGHT}`));
  assert.ok(fullMd.includes('Latest Prettier version: 3.10.3'));
  assert.ok(fullMd.includes('## Good morning'));
  assert.ok(fullMd.includes('## Counts'));
  assert.ok(fullMd.includes('## Needs you'));
  assert.ok(fullMd.includes('## Fixes thrown away and why'));
  assert.ok(fullMd.includes('## Crashes and resumes'));
  assert.ok(fullMd.includes('## Still broken'));
  assert.ok(fullMd.includes('## Honest limits'));
  assert.ok(fullMd.indexOf('## Counts') < fullMd.indexOf('## Needs you'));
  assert.ok(fullMd.indexOf('## Needs you') < fullMd.indexOf('## Fixes thrown away and why'));
  assert.ok(fullMd.indexOf('## Fixes thrown away and why') < fullMd.indexOf('## Fixed since reported'));
  assert.ok(fullMd.indexOf('## Fixed since reported') < fullMd.indexOf('## Still broken'));
  assert.ok(fullMd.includes('**Pull requests opened:**'));
  assert.ok(fullMd.includes('**Held fixes:**'));

  const start = fullMd.indexOf('## Counts');
  const end = fullMd.indexOf('## Needs you');
  const section = fullMd.slice(start, end);
  const tableLines = section
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .slice(2);
  const labelToKey = {
    Replayed: 'replayed',
    'Fixed since reported': 'fixedSinceReported',
    'Still broken': 'stillBroken',
    Unclear: 'unclear',
    'Not replayable': 'notReplayable',
    'Not checked': 'notChecked',
    'Fixes attempted': 'fixesAttempted',
    'Passed all gates': 'passedAllGates',
    'PRs opened': 'prsOpened',
    'Held because SonarQube is not configured': 'heldSonarNotConfigured',
    'Gave up': 'gaveUp',
  };
  assert.equal(tableLines.length, Object.keys(labelToKey).length);
  for (const line of tableLines) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    assert.equal(cells.length, 2, `bad counts row: ${line}`);
    assert.match(cells[1], /^\d+$/, `count cell must be an integer: ${line}`);
    const key = labelToKey[cells[0]];
    assert.ok(key, `unknown counts label: ${cells[0]}`);
    assert.equal(Number(cells[1]), counts[key], `row ${cells[0]} mismatch`);
  }

  assert.ok(fullMd.includes(`[PR](${PR_URL})`));
  assert.ok(fullMd.includes(`[#102](https://github.com/prettier/prettier/issues/102)`));
  assert.ok(fullMd.includes(`[playground](${PLAYGROUND_103})`));
  assert.ok(fullMd.includes('broken on 3.9.10, fine on 3.10.3'));
  assert.ok(fullMd.includes('const expected = "expected-output-103";'));
  assert.ok(fullMd.includes('const actual = "actual-output-103";'));
  assert.ok(fullMd.includes('### [#103](https://github.com/prettier/prettier/issues/103) — Broken <tag> & html'));
  assert.ok(
    fullMd.includes('fix is on branch replay/104 in the fork, not pushed: SonarQube not configured'),
  );
  assert.ok(fullMd.includes('gate a failed after 3 attempts'));
  assert.ok(fullMd.includes('Gate A (expected output)'));
  assert.equal(fullMd.includes('Gate C (SonarQube: not-reached)'), false);
  assert.ok(fullMd.includes("playground input differs from the issue's Input block"));
  assert.ok(fullMd.includes('... (truncated)'));
  assert.ok(fullMd.includes('Issues skipped because of labels or unsupported parsers: 2.'));
  assert.ok(fullMd.includes('- 2026-12-22T02:00:00.000Z — night-start: night started'));
  assert.ok(fullMd.includes('- 2026-12-22T03:00:00.000Z — crash-detected: process died, resuming'));
  assert.ok(fullMd.includes('- 2026-12-22T03:00:05.000Z — resume: resumed from checkpoint'));
  assert.equal(fullMd.includes('#101 fixed'), false, 'non-event log entries are not crash bullets');

  const quiet = renderMarkdown({
    night: NIGHT,
    records,
    events: [],
    counts,
    intro: templateIntro(counts),
    full: true,
  });
  assert.ok(quiet.includes('no crashes or resumes tonight'));
});

test('short markdown report tells the night in order with facts, plain reasons and patch links', () => {
  const md = renderMarkdown({
    night: NIGHT,
    records: makeShortRecords(),
    events: makeShortEvents(),
    review: [],
    hasPatch: (n) => n === 202,
    intro: 'CUSTOM INTRO\nShould not appear.',
    toolJournal: 'file (state/tool-journal)',
  });

  assert.ok(md.startsWith(`# Night shift handover, ${NIGHT}`));
  assert.ok(
    md.includes(
      'I tried 4 fixes while you slept. 2 did not survive the gates. 2 did. That leaves 2 pull requests worth your coffee.',
    ),
  );
  assert.equal(md.includes('CUSTOM INTRO'), false, 'the short intro is computed, not model-written');
  assert.equal(md.includes('Should not appear.'), false);

  const order = [
    '## Numbers',
    '## Best catch',
    '## Needs you: 2 pull requests',
    '## Thrown away',
    '## What went wrong',
    '## Already fixed, safe to close',
    '## Still in the pile',
    '## Honest limits',
  ];
  let previous = -1;
  for (const heading of order) {
    const at = md.indexOf(heading);
    assert.ok(at > previous, `expected ${heading} after previous section`);
    previous = at;
  }
  assert.equal(md.includes('## Passed, then pulled by a human'), false);

  assert.ok(md.includes('| Hours on shift | 1.0 |'));
  assert.ok(md.includes('| Fixes tried | 4 |'));
  assert.ok(md.includes('| Thrown away | 2 |'));
  assert.ok(md.includes('| Left standing | 2 |'));
  assert.ok(md.includes('| Sent back by SonarQube | 1 |'));
  assert.ok(md.includes('| Restarts survived | 1 |'));
  assert.ok(md.includes('| Tirion cost | $0.38 |'));

  const best = md.slice(md.indexOf('## Best catch'), md.indexOf('## Needs you'));
  assert.ok(best.includes(`[#203](${ISSUE_URL(203)})`));
  assert.ok(best.includes('[PR](https://github.com/Techkeyy/prettier/pull/78)'));
  assert.ok(best.includes('SonarQube rejected the first fix, Tirion rewrote it, all gates passed'));
  assert.ok(best.includes('SonarQube rule `javascript:S2189`'));

  const needs = md.slice(
    md.indexOf('## Needs you: 2 pull requests'),
    md.indexOf('## Thrown away'),
  );
  assert.ok(needs.includes(`[#203](${ISSUE_URL(203)})`));
  assert.ok(needs.includes(`[#201](${ISSUE_URL(201)})`));
  assert.ok(needs.indexOf(`[#203](${ISSUE_URL(203)})`) < needs.indexOf(`[#201](${ISSUE_URL(201)})`));
  assert.ok(needs.includes('| 80/80 | OK |'));
  assert.ok(needs.includes('[PR](https://github.com/Techkeyy/prettier/pull/78)'));
  assert.ok(needs.includes('Needs you <tag> & html \\| <script>alert(1)</script>'));
  assert.equal(needs.includes('#202'), false);
  assert.equal(needs.includes('#208'), false);

  const thrown = md.slice(md.indexOf('## Thrown away'), md.indexOf('## What went wrong'));
  assert.ok(thrown.includes('broke existing Prettier tests'));
  assert.ok(thrown.includes('SonarQube never answered'));
  assert.ok(thrown.includes('[patches/202.patch](patches/202.patch)'));
  assert.equal(thrown.includes('patches/208.patch'), false);
  assert.ok(thrown.includes(`[#202](${ISSUE_URL(202)}) — Thrown away <b>issue</b>`));

  const wrong = md.slice(md.indexOf('## What went wrong'), md.indexOf('## Already fixed'));
  assert.ok(wrong.includes('- 22:05 the process was killed. 22:05 it resumed #203 at the gatekeeper.'));
  assert.ok(wrong.includes('- 22:10 SonarQube timed out on #208.'));
  assert.ok(wrong.includes('- 22:10 issue-error #204 triager: boom \\| <bad>'));

  const fixed = md.slice(
    md.indexOf('## Already fixed, safe to close'),
    md.indexOf('## Still in the pile'),
  );
  assert.ok(fixed.includes(`- [#204](${ISSUE_URL(204)}) — Fixed issue <one>`));
  assert.equal(fixed.includes('broken on'), false);

  const pile = md.slice(md.indexOf('## Still in the pile'), md.indexOf('## Honest limits'));
  assert.ok(
    pile.includes(
      '5 still broken, 1 unclear, 1 not replayable. Full details: [morning-report-full.md](morning-report-full.md).',
    ),
  );
  assert.equal(pile.includes('[#205]'), false);
  assert.equal(pile.includes('[#206]'), false);
  assert.equal(pile.includes('[#207]'), false);

  assert.ok(md.includes('Issues skipped because of labels or unsupported parsers: 0.'));
  assert.ok(md.includes('Omega tool journal status: file (state/tool-journal).'));
});

test('handoverIntro keeps singular/plural correct and leaves out zero parts', () => {
  assert.equal(
    handoverIntro({ tried: 48, thrownAway: 16, passed: 32, withdrawn: 3, standing: 29 }),
    'I tried 48 fixes while you slept. 16 did not survive the gates. 32 did, and a human then pulled 3 of those. That leaves 29 pull requests worth your coffee.',
  );
  assert.equal(
    handoverIntro({ tried: 1, thrownAway: 0, passed: 1, withdrawn: 0, standing: 1 }),
    'I tried 1 fix while you slept. 1 did. That leaves 1 pull request worth your coffee.',
  );
  assert.equal(
    handoverIntro({ tried: 0, thrownAway: 0, passed: 0, withdrawn: 0, standing: 0 }),
    'No fixes were tried while you slept.',
  );
  const thrownOnly = handoverIntro({ tried: 1, thrownAway: 1, passed: 0, withdrawn: 0, standing: 0 });
  assert.equal(thrownOnly, 'I tried 1 fix while you slept. 1 did not survive the gates.');
  assert.equal(thrownOnly.includes('0'), false);
});

test('human review withdrawals subtract from standing and invalid review.json means none', async (t) => {
  const events = makeShortEvents();
  const records = makeShortRecords();
  const noReview = nightFacts({ events, records });
  assert.equal(noReview.withdrawn, 0);
  assert.equal(noReview.standing, 2);
  const invalid = nightFacts({ events, records, review: { nope: true } });
  assert.equal(invalid.withdrawn, 0);
  assert.equal(invalid.standing, 2);
  const facts = nightFacts({
    events,
    records,
    review: [
      { n: 203, reason: 'human overruled <reason> | pipe' },
      { n: 999, reason: 'not passed' },
    ],
  });
  assert.equal(facts.withdrawn, 1);
  assert.equal(facts.standing, 1);
  assert.equal(facts.timeline.find((item) => item.n === 203).outcome, 'withdrawn');
  assert.equal(facts.withdrawnIssues.length, 1);
  assert.equal(facts.withdrawnIssues[0].n, 203);
  assert.equal(facts.withdrawnIssues[0].reason, 'human overruled <reason> | pipe');
  const defaultReason = nightFacts({ events, records, review: [{ n: 203 }] });
  assert.equal(defaultReason.withdrawnIssues[0].reason, 'withdrawn by a human reviewer');

  const md = renderMarkdown({
    night: NIGHT,
    records,
    events,
    review: [{ n: 203, reason: 'human overruled <reason> | pipe' }],
  });
  assert.ok(md.includes('## Needs you: 1 pull request'));
  assert.ok(md.includes('| Left standing | 1 |'));
  assert.ok(md.includes('## Passed, then pulled by a human'));
  const withdrawn = md.slice(
    md.indexOf('## Passed, then pulled by a human'),
    md.indexOf('## Thrown away'),
  );
  assert.ok(withdrawn.includes(`[#203](${ISSUE_URL(203)})`));
  assert.ok(withdrawn.includes('human overruled <reason> \\| pipe'));
  const needs = md.slice(
    md.indexOf('## Needs you: 1 pull request'),
    md.indexOf('## Passed, then pulled'),
  );
  assert.ok(needs.includes(`[#201](${ISSUE_URL(201)})`));
  assert.equal(needs.includes('#203'), false);

  const runsDir = makeTmp(t, 'replay-report-review-');
  writeShortEvents(runsDir);
  const ledger = { all: () => records };
  const first = await writeReports({ runsDir, night: NIGHT, ledger });
  assert.equal(
    fs.readFileSync(first.mdPath, 'utf8').includes('## Passed, then pulled by a human'),
    false,
  );
  const reviewPath = path.join(runsDir, NIGHT, 'review.json');
  fs.writeFileSync(reviewPath, '{not json');
  const second = await writeReports({ runsDir, night: NIGHT, ledger });
  assert.equal(
    fs.readFileSync(second.mdPath, 'utf8').includes('## Passed, then pulled by a human'),
    false,
  );
  fs.writeFileSync(reviewPath, JSON.stringify({ not: 'an array' }));
  const third = await writeReports({ runsDir, night: NIGHT, ledger });
  assert.equal(
    fs.readFileSync(third.mdPath, 'utf8').includes('## Passed, then pulled by a human'),
    false,
  );
  fs.mkdirSync(path.join(runsDir, NIGHT, 'patches'), { recursive: true });
  fs.writeFileSync(path.join(runsDir, NIGHT, 'patches', '202.patch'), 'diff --git a/x b/x\n');
  fs.writeFileSync(reviewPath, JSON.stringify([{ n: 203, reason: 'human overruled' }]));
  const fourth = await writeReports({ runsDir, night: NIGHT, ledger });
  const fourthMd = fs.readFileSync(fourth.mdPath, 'utf8');
  const fourthHtml = fs.readFileSync(fourth.htmlPath, 'utf8');
  assert.ok(fourthMd.includes('## Passed, then pulled by a human'));
  assert.ok(fourthMd.includes('human overruled'));
  assert.ok(fourthMd.includes('[patches/202.patch](patches/202.patch)'));
  assert.ok(fourthHtml.includes('href="patches/202.patch"'));
});

test('nightFacts matches the committed 2026-12-22 shift log', () => {
  const events = readNightEvents(path.join(ROOT, 'runs'), NIGHT);
  const facts = nightFacts({ events, records: [], review: [] });
  assert.equal(facts.tried, 48);
  assert.equal(facts.attempts, 66);
  assert.equal(facts.passed, 32);
  assert.equal(facts.thrownAway, 16);
  assert.equal(facts.sonarSentBack, 11);
  assert.equal(facts.turnedAround, 2);
  assert.equal(facts.restarts, 1);
  assert.equal(facts.withdrawn, 0);
  assert.equal(facts.standing, 32);
  assert.equal(facts.hours, 6.5);
  assert.ok(Math.abs(facts.costUsd - 1.654196) < 0.001);
  assert.equal(Math.round(facts.costUsd * 100), 165);
  assert.equal(facts.timeline.length, 48);
  for (const entry of facts.timeline) {
    assert.deepEqual(Object.keys(entry).sort(), ['endMs', 'n', 'outcome', 'startMs']);
    assert.ok(['passed', 'thrown-away', 'withdrawn'].includes(entry.outcome));
  }
  assert.deepEqual(
    facts.turnedAroundIssues.map((item) => item.n).sort((a, b) => a - b),
    [20046, 20590],
  );
  assert.equal(facts.restartDetails.length, 1);
  assert.equal(facts.restartDetails[0].n, 5736);
  assert.equal(facts.restartDetails[0].next, 'gatekeeper');
  const reasons = new Set(facts.thrownAwayIssues.map((item) => item.reason));
  assert.ok(reasons.has('SonarQube said no twice'));
  assert.ok(reasons.has('broke existing Prettier tests'));
  assert.ok(reasons.has("did not produce the reporter's output"));
  assert.ok(reasons.has('SonarQube never answered'));
});

test('html report is self-contained, plays the night back and escapes text', () => {
  const html = renderHtml({
    night: NIGHT,
    records: makeShortRecords(),
    events: makeShortEvents(),
    review: [{ n: 203, reason: 'human <reason> & pipe' }],
    hasPatch: (n) => n === 202,
    toolJournal: 'file (state/tool-journal)',
  });

  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.equal(html.match(/<script/gi).length, 1, 'only the built-in player script');
  assert.ok(html.includes('<script>\n// Plays the night back'));
  assert.equal(/<link\b/i.test(html), false);
  assert.equal(/<img\b/i.test(html), false);
  assert.equal(html.includes('<pre>'), false);
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('src: url(data:font/woff2;base64,'));
  assert.equal(html.includes('fonts.googleapis'), false);
  assert.equal(/@import/i.test(html), false);

  const withoutAnchors = html.replace(/<a\b[^>]*>/gi, '<a>');
  assert.equal(/https?:\/\//i.test(withoutAnchors), false, 'URLs may appear only in anchor href attributes');
  assert.ok(html.includes(`href="${PR_URL}"`));
  assert.ok(html.includes(`href="${ISSUE_URL(201)}"`));
  assert.ok(html.includes('href="https://github.com/Techkeyy/prettier/pull/78"'));
  assert.ok(html.includes('href="patches/202.patch"'));

  assert.ok(html.includes('Good morning.'));
  const tapes = html.match(/<a class="tape [^>]+>/g) || [];
  assert.equal(tapes.length, 4);
  for (const outcome of ['passed', 'thrown-away', 'withdrawn']) {
    assert.ok(tapes.some((tape) => tape.includes(`class="tape ${outcome}"`)), `no ${outcome} tape`);
  }
  for (const tape of tapes) {
    const target = /href="#([^"]+)"/.exec(tape)[1];
    assert.ok(html.includes(`<li id="${target}">`), `tape points at a missing row: ${target}`);
    assert.match(tape, /data-start="\d+" data-end="\d+"/);
  }
  assert.ok(html.includes('aria-label="#203, passed, then pulled by a human"'));
  assert.match(html, /data-killed="\d+">Back on at 22:0\d\. Picked up #203 at the gatekeeper, where it left off\.</);
  assert.equal(html.includes('id="after"'), false, 'no update box without corrections');

  assert.ok(html.includes('&lt;tag&gt; &amp; html'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal(html.includes('<tag> & html'), false);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('<b>issue</b>'), false);
  assert.ok(html.includes('human &lt;reason&gt; &amp; pipe'));
  assert.ok(html.includes('boom | &lt;bad&gt;'));
  assert.ok(html.includes('Needs you: 1 pull request'));
  const needs = html.slice(html.indexOf('id="needs-you"'), html.indexOf('id="withdrawn"'));
  assert.ok(needs.includes(`href="${ISSUE_URL(201)}"`));
  assert.equal(needs.includes(`href="${ISSUE_URL(203)}"`), false);
  const withdrawn = html.slice(
    html.indexOf('id="withdrawn"'),
    html.indexOf('id="thrown-away"'),
  );
  assert.ok(withdrawn.includes(`href="${ISSUE_URL(203)}"`));
  assert.ok(withdrawn.includes('human &lt;reason&gt; &amp; pipe'));
  assert.ok(html.includes('5 still broken, 1 unclear, 1 not replayable.'));
  assert.ok(html.includes('href="morning-report-full.md"'));
  assert.ok(html.includes('$0.38'));
  for (const label of [
    'Hours on shift',
    'Fixes tried',
    'Thrown away',
    'Left standing',
    'Sent back by SonarQube',
    'Restarts survived',
    'Tirion cost',
  ]) {
    assert.ok(html.includes(label), `missing stat tile ${label}`);
  }
  assert.ok(html.includes('Omega tool journal status: file (state/tool-journal).'));
});

test('corrections.json adds an update to the web page only, and flags the pull requests', async (t) => {
  const runsDir = makeTmp(t, 'replay-report-corrections-');
  writeShortEvents(runsDir);
  const ledger = { all: () => makeShortRecords() };
  const before = await writeReports({ runsDir, night: NIGHT, ledger });
  const mdBefore = fs.readFileSync(before.mdPath, 'utf8');
  const corrections = {
    date: '2026-12-23',
    summary: 'Checked <again>.',
    items: [
      { n: 201, problem: 'Breaks a <test>.' },
      { n: 203, partial: true, problem: 'Fixes `half` of it.' },
      { n: 999, problem: 'Not from this night.' },
    ],
  };
  const file = path.join(runsDir, NIGHT, 'corrections.json');
  fs.writeFileSync(file, JSON.stringify(corrections));
  const after = await writeReports({ runsDir, night: NIGHT, ledger });
  const html = fs.readFileSync(after.htmlPath, 'utf8');
  assert.equal(fs.readFileSync(after.mdPath, 'utf8'), mdBefore);
  assert.ok(html.includes('Update: 1 of the 2 have a real problem'));
  assert.ok(html.includes('1 more only fix part of the bug'));
  assert.ok(html.includes('Breaks a &lt;test&gt;.'));
  assert.ok(html.includes('Checked &lt;again&gt;.'));
  assert.ok(html.includes('Fixes <code>half</code> of it.'));
  assert.ok(html.includes('<span class="flag">Has a problem</span>'));
  assert.ok(html.includes('<span class="flag">Fixes part of it</span>'));
  assert.equal(html.includes('Not from this night.'), false);
  fs.writeFileSync(file, '{broken');
  const broken = await writeReports({ runsDir, night: NIGHT, ledger });
  assert.equal(fs.readFileSync(broken.htmlPath, 'utf8').includes('id="after"'), false);
});

test('writeReports writes both files atomically, ignores introText in the short report, and rewrites without leftovers', async (t) => {
  const runsDir = makeTmp(t, 'replay-report-runs-');
  writeEventsFixture(runsDir);
  const records = makeFixtureRecords();
  const ledger = { all: () => records };

  const first = await writeReports({ runsDir, night: NIGHT, ledger });
  assert.equal(first.mdPath, path.join(runsDir, NIGHT, 'morning-report.md'));
  assert.equal(first.htmlPath, path.join(runsDir, NIGHT, 'morning-report.html'));
  assert.equal(first.fullMdPath, path.join(runsDir, NIGHT, 'morning-report-full.md'));
  assert.deepEqual(first.counts, EXPECTED_COUNTS);
  assert.ok(fs.existsSync(first.mdPath));
  assert.ok(fs.existsSync(first.htmlPath));
  assert.ok(fs.existsSync(first.fullMdPath));
  const firstMd = fs.readFileSync(first.mdPath, 'utf8');
  const firstFullMd = fs.readFileSync(first.fullMdPath, 'utf8');
  assert.ok(firstMd.includes(`# Night shift handover, ${NIGHT}`));
  assert.ok(firstMd.includes('morning-report-full.md'));
  assert.equal(firstMd.includes(templateIntro(first.counts)), false);
  assert.ok(firstFullMd.includes(templateIntro(first.counts)));
  assert.deepEqual(
    fs.readdirSync(path.dirname(first.mdPath)).filter((name) => name.endsWith('.tmp')),
    [],
  );

  const second = await writeReports({
    runsDir,
    night: NIGHT,
    ledger,
    introText: 'CUSTOM INTRO\nSecond line.',
  });
  assert.deepEqual(second.counts, EXPECTED_COUNTS);
  const secondMd = fs.readFileSync(second.mdPath, 'utf8');
  const secondHtml = fs.readFileSync(second.htmlPath, 'utf8');
  const secondFullMd = fs.readFileSync(second.fullMdPath, 'utf8');
  assert.equal(secondMd.includes('CUSTOM INTRO'), false);
  assert.equal(secondHtml.includes('CUSTOM INTRO'), false);
  assert.ok(secondFullMd.includes('CUSTOM INTRO'));
  assert.ok(secondFullMd.includes('Second line.'));
  assert.deepEqual(
    fs.readdirSync(path.dirname(second.mdPath)).filter((name) => name.endsWith('.tmp')),
    [],
  );

  const emptyRuns = makeTmp(t, 'replay-report-empty-');
  const third = await writeReports({ runsDir: emptyRuns, night: '2026-12-23', ledger });
  assert.ok(fs.existsSync(third.mdPath));
  assert.ok(fs.existsSync(third.htmlPath));
  assert.ok(fs.existsSync(third.fullMdPath));
  const thirdMd = fs.readFileSync(third.mdPath, 'utf8');
  assert.ok(thirdMd.includes('# Night shift handover, 2026-12-23'));
  assert.ok(thirdMd.includes('Nothing crashed, timed out or threw an error. Suspicious.'));
});

test('full morning report lists Sonar issues under the heading and tags only the known snapshot-test convention', () => {
  const known = {
    rule: 'javascript:S2187',
    severity: 'MAJOR',
    message: 'Add at least one test',
    file: 'tests/format/js/replay-77/format.test.js',
    line: 1,
  };
  const other = {
    rule: 'typescript:S1481',
    severity: 'MINOR',
    message: 'Remove unused variable',
    file: 'src/a.ts',
    line: 7,
  };
  const records = [
    {
      number: 77,
      title: 'PR with Sonar issues',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      outcome: 'pr-opened',
      gatekeeper: {
        outcome: 'pr-opened',
        gateA: { ok: true, detail: 'matched' },
        gateB: { ok: true, tests: { passed: 5, total: 5 }, suites: ['tests/format/js'] },
        gateC: { status: 'OK', prNumber: 77, issues: [known, other] },
        prUrl: PR_URL,
      },
    },
  ];
  const counts = computeCounts(records);
  const fullMd = renderMarkdown({ night: NIGHT, records, events: [], counts, full: true });
  const shortMd = renderMarkdown({ night: NIGHT, records, events: [], counts });
  const tag = "known: Prettier's snapshot-test convention, not a real smell";
  assert.ok(fullMd.includes('## Sonar issues on this PR'));
  assert.ok(fullMd.includes('Add at least one test'));
  assert.ok(fullMd.includes('Remove unused variable'));
  const knownLine = fullMd.split('\n').find((line) => line.includes('Add at least one test'));
  assert.ok(knownLine.includes(tag));
  const otherLine = fullMd.split('\n').find((line) => line.includes('Remove unused variable'));
  assert.equal(otherLine.includes('known:'), false);
  assert.equal(shortMd.includes('## Sonar issues on this PR'), false);
});
