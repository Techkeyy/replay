import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeCounts,
  readNightEvents,
  renderMarkdown,
  renderHtml,
  writeReports,
  templateIntro,
} from '../src/reporter.mjs';

function makeTmp(t, prefix = 'replay-reporter-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const PR_URL = 'https://github.com/Techkeyy/prettier/pull/77';
const PLAYGROUND_103 = 'https://prettier.io/playground/#fixture-103';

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

const NIGHT = '2026-12-22';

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
  // A truncated final line must be tolerated.
  lines.push('{"ts":"2026-12-22T04:00:00.000Z","event":"night-end"');
  fs.writeFileSync(path.join(dir, 'shift.log.jsonl'), `${lines.join('\n')}\n`);
}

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
  assert.match(intro, /issues overnight\./);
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

test('markdown report has counts, evidence links, versions, blocks and events', (t) => {
  const runsDir = makeTmp(t);
  writeEventsFixture(runsDir);
  const records = makeFixtureRecords();
  const counts = computeCounts(records);
  const events = readNightEvents(runsDir, NIGHT);
  const md = renderMarkdown({
    night: NIGHT,
    records,
    events,
    counts,
    intro: templateIntro(counts),
  });

  assert.ok(md.includes(`# Morning report — ${NIGHT}`));
  assert.ok(md.includes('Latest Prettier version: 3.10.3'));
  assert.ok(md.includes('## Good morning'));
  assert.ok(md.includes('## Counts'));
  assert.ok(md.includes('## Needs you'));
  assert.ok(md.includes('## Fixes thrown away and why'));
  assert.ok(md.includes('## Crashes and resumes'));
  assert.ok(md.includes('## Still broken'));
  assert.ok(md.includes('## Honest limits'));
  assert.ok(md.indexOf('## Counts') < md.indexOf('## Needs you'));
  assert.ok(md.indexOf('## Needs you') < md.indexOf('## Fixes thrown away and why'));
  assert.ok(md.indexOf('## Fixes thrown away and why') < md.indexOf('## Fixed since reported'));
  assert.ok(md.indexOf('## Fixed since reported') < md.indexOf('## Still broken'));
  assert.ok(md.includes('**Pull requests opened:**'));
  assert.ok(md.includes('**Held fixes:**'));

  // Every integer in the Counts table equals the matching computed count.
  const start = md.indexOf('## Counts');
  const end = md.indexOf('## Needs you');
  const section = md.slice(start, end);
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

  assert.ok(md.includes(`[PR](${PR_URL})`));
  assert.ok(md.includes(`[#102](https://github.com/prettier/prettier/issues/102)`));
  assert.ok(md.includes(`[playground](${PLAYGROUND_103})`));
  assert.ok(md.includes('broken on 3.9.10, fine on 3.10.3'));
  assert.ok(md.includes('const expected = "expected-output-103";'));
  assert.ok(md.includes('const actual = "actual-output-103";'));
  assert.ok(
    md.includes('fix is on branch replay/104 in the fork, not pushed: SonarQube not configured'),
  );
  assert.ok(md.includes('gate a failed after 3 attempts'));
  assert.ok(md.includes('Gate A (expected output)'));
  assert.equal(md.includes('Gate C (SonarQube: not-reached)'), false);
  assert.ok(md.includes("playground input differs from the issue's Input block"));
  assert.ok(md.includes('... (truncated)'));
  assert.ok(md.includes('Issues skipped because of labels or unsupported parsers: 2.'));

  // Crash and resume bullets come from the JSONL fixture.
  assert.ok(md.includes('- 2026-12-22T02:00:00.000Z — night-start: night started'));
  assert.ok(
    md.includes('- 2026-12-22T03:00:00.000Z — crash-detected: process died, resuming'),
  );
  assert.ok(
    md.includes('- 2026-12-22T03:00:05.000Z — resume: resumed from checkpoint'),
  );
  assert.equal(md.includes('#101 fixed'), false, 'non-event log entries are not crash bullets');

  // With no matching events the section says so.
  const quiet = renderMarkdown({
    night: NIGHT,
    records,
    events: [],
    counts,
    intro: templateIntro(counts),
  });
  assert.ok(quiet.includes('no crashes or resumes tonight'));
});

test('html report is self-contained, escapes dynamic strings, and keeps URLs only in href', (t) => {
  const runsDir = makeTmp(t);
  writeEventsFixture(runsDir);
  const records = makeFixtureRecords();
  const counts = computeCounts(records);
  const html = renderHtml({
    night: NIGHT,
    records,
    events: readNightEvents(runsDir, NIGHT),
    counts,
    intro: templateIntro(counts),
  });

  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.equal(/<script/i.test(html), false);
  assert.equal(/<link\b/i.test(html), false);
  assert.equal(/<img\b/i.test(html), false);
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('<pre>'));

  const withoutAnchors = html.replace(/<a\b[^>]*>/gi, '<a>');
  assert.equal(
    /https?:\/\//i.test(withoutAnchors),
    false,
    'URLs may appear only in anchor href attributes',
  );
  assert.ok(html.includes(`href="${PR_URL}"`));
  assert.ok(html.includes(`href="${PLAYGROUND_103}"`));
  assert.ok(html.includes('href="https://github.com/prettier/prettier/issues/103"'));

  assert.ok(html.includes('&lt;tag&gt; &amp; html'));
  assert.equal(html.includes('<tag> & html'), false);
  assert.ok(html.includes('const expected = &quot;expected-output-103&quot;;'));
  assert.ok(html.includes('crashes'));
});

test('a gave-up record with a closed PR still renders under thrown away fixes', () => {
  const records = [
    {
      number: 201,
      title: 'Closed PR issue',
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: 'https://prettier.io/playground/#fixture-201',
      expected: 'const x = 1;',
      replayOutput: 'const x = 2;',
      outcome: 'gave-up',
      triage: { status: 'ready', branch: 'replay/201' },
      gatekeeper: {
        outcome: 'gave-up',
        attempts: 2,
        gateA: { ok: true, detail: 'matched' },
        gateB: { ok: true, tests: { passed: 4, total: 4 }, suites: ['tests/format/js'] },
        gateC: {
          status: 'ERROR',
          url: 'https://sonarcloud.io/dashboard?id=replay&pullRequest=9',
          prNumber: 9,
        },
        prUrl: null,
        reason: 'sonar ERROR after retry',
        sessions: [{ attempt: 1, sessionId: 'sess_a' }],
      },
    },
  ];
  const counts = computeCounts(records);
  assert.equal(counts.prsOpened, 0);
  assert.equal(counts.gaveUp, 1);
  const md = renderMarkdown({
    night: NIGHT,
    records,
    events: [],
    counts,
    intro: templateIntro(counts),
  });
  assert.ok(md.includes('sonar ERROR after retry'));
  assert.ok(md.includes('Gate C (SonarQube: ERROR)'));
  assert.equal(md.includes('[PR]('), false);
  const html = renderHtml({
    night: NIGHT,
    records,
    events: [],
    counts,
    intro: templateIntro(counts),
  });
  assert.ok(html.includes('Gate C (SonarQube: ERROR)'));
  assert.equal(html.includes('>PR</a>'), false);
});

test('writeReports writes both files atomically and rewrites without leftovers', async (t) => {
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
  assert.ok(firstMd.includes(templateIntro(first.counts)));
  assert.ok(firstMd.includes('morning-report-full.md'));
  assert.equal(firstMd.includes('CUSTOM INTRO'), false);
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
  assert.ok(secondMd.includes('CUSTOM INTRO'));
  assert.ok(secondMd.includes('Second line.'));
  assert.ok(secondHtml.includes('CUSTOM INTRO'));
  assert.deepEqual(
    fs.readdirSync(path.dirname(second.mdPath)).filter((name) => name.endsWith('.tmp')),
    [],
  );

  // A missing shift log is tolerated by writeReports too.
  const emptyRuns = makeTmp(t, 'replay-report-empty-');
  const third = await writeReports({ runsDir: emptyRuns, night: '2026-12-23', ledger });
  assert.ok(fs.existsSync(third.mdPath));
  assert.ok(fs.existsSync(third.htmlPath));
  assert.ok(fs.existsSync(third.fullMdPath));
  assert.ok(fs.readFileSync(third.mdPath, 'utf8').includes('no crashes or resumes tonight'));
});

test('short reports cap per-issue lists at the 25 newest issues plus attempted fixes, link the full report, and note omissions', async (t) => {
  const records = [];
  for (let n = 1; n <= 30; n += 1) {
    const record = {
      number: n,
      title: `Broken issue ${n}`,
      status: 'still-broken',
      verdict: 'still-broken',
      prettierVersion: '3.10.3',
      playgroundLink: `https://prettier.io/playground/#cap-${n}`,
      expected: `expected-${n}`,
      replayOutput: `actual-${n}`,
    };
    if (n === 2) {
      record.fixer = { attempts: [{ key: '2#1', attempt: 1, status: 'failed' }] };
      record.outcome = 'gave-up';
      record.gatekeeper = {
        outcome: 'gave-up',
        attempts: 1,
        gateA: { ok: true, detail: 'matched' },
        gateB: { ok: false, tests: { passed: 1, total: 2 }, suites: ['tests/format/js'] },
        gateC: { status: 'not-reached', url: null },
        reason: 'gate b failed after 1 attempts',
      };
    }
    records.push(record);
  }
  for (let n = 101; n <= 130; n += 1) {
    records.push({
      number: n,
      title: `Fixed issue ${n}`,
      status: 'fixed',
      verdict: 'fixed',
      prettierVersion: '3.10.3',
      brokenOn: '3.9.10',
      fineOn: '3.10.3',
      playgroundLink: `https://prettier.io/playground/#fixed-${n}`,
    });
  }
  const runsDir = makeTmp(t, 'replay-report-cap-');
  const result = await writeReports({ runsDir, night: NIGHT, ledger: { all: () => records } });
  const shortMd = fs.readFileSync(result.mdPath, 'utf8');
  const shortHtml = fs.readFileSync(result.htmlPath, 'utf8');
  const fullMd = fs.readFileSync(result.fullMdPath, 'utf8');

  assert.ok(shortMd.includes('[morning-report-full.md](morning-report-full.md)'));
  assert.ok(shortMd.includes('9 entries omitted'));
  assert.ok(shortMd.includes('4 entries omitted; see [morning-report-full.md](morning-report-full.md)'));
  assert.ok(shortMd.includes('5 entries omitted; see [morning-report-full.md](morning-report-full.md)'));
  assert.ok(shortMd.includes('[#30](https://github.com/prettier/prettier/issues/30)'));
  assert.ok(shortMd.includes('[#6](https://github.com/prettier/prettier/issues/6)'));
  assert.ok(shortMd.includes('[#2](https://github.com/prettier/prettier/issues/2)'));
  for (const omitted of [1, 3, 4, 5]) {
    assert.equal(
      shortMd.includes(`[#${omitted}](https://github.com/prettier/prettier/issues/${omitted})`),
      false,
      `still-broken #${omitted} should be omitted from the short report`,
    );
  }
  assert.ok(shortMd.includes('[#130](https://github.com/prettier/prettier/issues/130)'));
  assert.ok(shortMd.includes('[#106](https://github.com/prettier/prettier/issues/106)'));
  for (const omitted of [101, 105]) {
    assert.equal(
      shortMd.includes(`[#${omitted}](https://github.com/prettier/prettier/issues/${omitted})`),
      false,
      `fixed #${omitted} should be omitted from the short report`,
    );
  }

  assert.ok(shortHtml.includes('href="morning-report-full.md"'));
  assert.ok(shortHtml.includes('9 entries omitted'));
  assert.equal(shortHtml.includes('href="https://github.com/prettier/prettier/issues/1"'), false);
  assert.ok(shortHtml.includes('href="https://github.com/prettier/prettier/issues/2"'));
  assert.ok(shortHtml.includes('href="https://github.com/prettier/prettier/issues/30"'));
  assert.equal(shortHtml.includes('href="https://github.com/prettier/prettier/issues/101"'), false);
  assert.ok(shortHtml.includes('href="https://github.com/prettier/prettier/issues/130"'));

  assert.ok(fullMd.includes('[#1](https://github.com/prettier/prettier/issues/1)'));
  assert.ok(fullMd.includes('[#30](https://github.com/prettier/prettier/issues/30)'));
  assert.ok(fullMd.includes('[#101](https://github.com/prettier/prettier/issues/101)'));
  assert.ok(fullMd.includes('[#130](https://github.com/prettier/prettier/issues/130)'));
  assert.equal(fullMd.includes('Complete details:'), false);
});

test('morning reports list Sonar issues under the heading and tag only the known snapshot-test convention', (t) => {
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
  const md = renderMarkdown({ night: NIGHT, records, events: [], counts });
  const fullMd = renderMarkdown({ night: NIGHT, records, events: [], counts, full: true });
  const html = renderHtml({ night: NIGHT, records, events: [], counts });
  const tag = "known: Prettier's snapshot-test convention, not a real smell";
  for (const text of [md, fullMd]) {
    assert.ok(text.includes('## Sonar issues on this PR'));
    assert.ok(text.includes('Add at least one test'));
    assert.ok(text.includes('Remove unused variable'));
    const knownLine = text.split('\n').find((line) => line.includes('Add at least one test'));
    assert.ok(knownLine.includes(tag));
    const otherLine = text.split('\n').find((line) => line.includes('Remove unused variable'));
    assert.equal(otherLine.includes('known:'), false);
  }
  assert.ok(html.includes('Sonar issues on this PR'));
  assert.ok(html.includes(tag));
  assert.ok(html.includes('Remove unused variable'));
});
