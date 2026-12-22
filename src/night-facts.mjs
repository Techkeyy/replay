// Pure facts about one night, computed from shift.log.jsonl events plus ledger records.
// Nothing here reads the filesystem: missing or malformed inputs simply yield zeros.

const ISSUE_BASE_URL = 'https://github.com/prettier/prettier/issues/';
const HOUR_MS = 3600000;
const RULE_RE = /[A-Za-z][A-Za-z0-9_-]*:S\d+/g;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanEvents(events) {
  return Array.isArray(events) ? events.filter(isObject) : [];
}

function toRecordArray(records) {
  if (!records) return [];
  if (Array.isArray(records)) return records.filter(isObject);
  if (typeof records.all === 'function') {
    const all = records.all();
    return Array.isArray(all) ? all.filter(isObject) : [];
  }
  if (records.state && isObject(records.state.issues)) {
    return Object.values(records.state.issues).filter(isObject);
  }
  if (isObject(records.issues)) return Object.values(records.issues).filter(isObject);
  if (isObject(records)) return Object.values(records).filter(isObject);
  return [];
}

function numberFromValue(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function firstIssueNumber(text) {
  const value = String(text ?? '');
  const hash = value.indexOf('#');
  if (hash < 0) return null;
  let index = hash + 1;
  let digits = '';
  while (index < value.length) {
    const code = value.charCodeAt(index);
    if (code < 48 || code > 57) break;
    digits += value[index];
    index += 1;
  }
  return digits === '' ? null : Number(digits);
}

function parseMs(value) {
  if (value === undefined || value === null) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function isoValue(value) {
  if (typeof value === 'string' && value.trim() !== '') return value;
  const ms = parseMs(value);
  return ms === null ? null : new Date(ms).toISOString();
}

function clockOf(ms) {
  if (!Number.isFinite(ms)) return '??:??';
  return new Date(ms).toISOString().slice(11, 16);
}

function messageOf(event) {
  const value = event && (event.msg ?? event.message ?? event.detail);
  if (value === undefined || value === null) return '';
  return String(value).replace(/\r?\n/g, ' ').trim();
}

function eventMs(event) {
  const value = event && (event.ts ?? event.time ?? event.at ?? event.timestamp);
  return parseMs(value);
}

function eventIso(event) {
  const value = event && (event.ts ?? event.time ?? event.at ?? event.timestamp);
  return isoValue(value);
}

function extractCost(message) {
  const value = String(message ?? '');
  const dollar = value.indexOf('$');
  if (dollar < 0) return 0;
  let index = dollar + 1;
  let dot = false;
  let digits = '';
  while (index < value.length) {
    const ch = value[index];
    if (ch >= '0' && ch <= '9') {
      digits += ch;
      index += 1;
    } else if (ch === '.' && !dot) {
      dot = true;
      digits += ch;
      index += 1;
    } else {
      break;
    }
  }
  const cost = Number(digits);
  return Number.isFinite(cost) ? cost : 0;
}

function extractRules(message) {
  const found = [];
  const value = String(message ?? '');
  RULE_RE.lastIndex = 0;
  let match = RULE_RE.exec(value);
  while (match !== null) {
    if (!found.includes(match[0])) found.push(match[0]);
    if (match.index === RULE_RE.lastIndex) RULE_RE.lastIndex += 1;
    match = RULE_RE.exec(value);
  }
  return found;
}

function parsePassMessage(message) {
  const value = String(message ?? '');
  if (!value.startsWith('#')) return null;
  const n = firstIssueNumber(value);
  if (n === null) return null;
  const testsMarker = ' PASS tests ';
  const testsAt = value.indexOf(testsMarker);
  if (testsAt < 0) return null;
  const rest = value.slice(testsAt + testsMarker.length);
  const sonarMarker = ', sonar ';
  const sonarAt = rest.indexOf(sonarMarker);
  if (sonarAt < 0) return null;
  const testsPart = rest.slice(0, sonarAt);
  const slash = testsPart.indexOf('/');
  if (slash < 0) return null;
  const passed = Number(testsPart.slice(0, slash));
  const total = Number(testsPart.slice(slash + 1));
  if (!Number.isFinite(passed) || !Number.isFinite(total)) return null;
  const afterSonar = rest.slice(sonarAt + sonarMarker.length);
  const prMarker = ', PR ';
  const prAt = afterSonar.indexOf(prMarker);
  if (prAt < 0) return null;
  const sonar = afterSonar.slice(0, prAt).trim();
  const prLabel = afterSonar.slice(prAt + prMarker.length).trim();
  return { n, passed, total, sonar, prLabel };
}

function nextCheckpoint(message) {
  const value = String(message ?? '');
  const marker = 'next: ';
  const at = value.indexOf(marker);
  if (at < 0) return null;
  let rest = value.slice(at + marker.length);
  const close = rest.indexOf(')');
  if (close >= 0) rest = rest.slice(0, close);
  const next = rest.trim();
  return next === '' ? null : next;
}

function prUrlFromLabel(label) {
  const value = typeof label === 'string' ? label.trim() : '';
  if (value === '') return null;
  if (value.startsWith('http://') || value.startsWith('https://')) return value;
  const hash = value.lastIndexOf('#');
  if (hash <= 0) return null;
  const repo = value.slice(0, hash);
  const number = value.slice(hash + 1);
  if (!/^\d+$/.test(number)) return null;
  return `https://github.com/${repo}/pull/${number}`;
}

function issueUrlFor(n) {
  return n === null || n === undefined ? null : `${ISSUE_BASE_URL}${n}`;
}

function statusOfRecord(record) {
  if (!isObject(record)) return null;
  if (typeof record.status === 'string') return record.status;
  if (typeof record.verdict === 'string') return record.verdict;
  return null;
}

function titleOfRecord(record, n) {
  if (isObject(record) && typeof record.title === 'string' && record.title.trim() !== '') {
    return record.title;
  }
  return `issue ${n}`;
}

function gatekeeperOfRecord(record) {
  return isObject(record) && isObject(record.gatekeeper) ? record.gatekeeper : null;
}

function recordsByNumber(records) {
  const map = new Map();
  for (const record of records) {
    const n = numberFromValue(record && record.number);
    if (n !== null) map.set(String(n), record);
  }
  return map;
}

function normalizeReview(review) {
  if (Array.isArray(review)) return review;
  if (isObject(review)) {
    if (Array.isArray(review.withdrawn)) return review.withdrawn;
    if (Array.isArray(review.issues)) return review.issues;
  }
  return [];
}

function compareNumericDesc(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na;
  return String(b).localeCompare(String(a));
}

function gaveUpReason(tail) {
  const text = String(tail ?? '').trim();
  if (text.includes('sonar timeout')) {
    return { reason: 'SonarQube never answered', kind: 'sonar-timeout', detail: text };
  }
  if (text.includes('gate c failed') || text.startsWith('gate c')) {
    return { reason: 'SonarQube said no twice', kind: 'gate-c', detail: text };
  }
  if (text.includes('gate b failed') || text.startsWith('gate b')) {
    return { reason: 'broke existing Prettier tests', kind: 'gate-b', detail: text };
  }
  if (text.includes('gate a failed') || text.startsWith('gate a')) {
    return { reason: "did not produce the reporter's output", kind: 'gate-a', detail: text };
  }
  return { reason: text === '' ? 'gave up' : text, kind: 'other', detail: text };
}

function hoursBetween(startedAt, endedAt) {
  const startMs = parseMs(startedAt);
  const endMs = parseMs(endedAt);
  if (startMs === null || endMs === null || endMs < startMs) return 0;
  return Math.round(((endMs - startMs) / HOUR_MS) * 10) / 10;
}

/**
 * Summarize what actually happened during one night.
 * @param {{events?: object[], records?: object[]|object, review?: object[]|object}} params
 * @returns {object}
 */
export function nightFacts({ events, records, review } = {}) {
  const evs = cleanEvents(events);
  const recordList = toRecordArray(records);
  const recordsMap = recordsByNumber(recordList);

  let startedAt = null;
  let endedAt = null;
  const nightResumes = [];
  const issueResumes = [];
  const crashTimes = [];
  const triedSet = new Set();
  const firstStartedMs = new Map();
  const lastEventMsByIssue = new Map();
  const passByIssue = new Map();
  const gaveUpByIssue = new Map();
  const sonarSentBackSet = new Set();
  const rulesByIssue = new Map();
  const sonarTimeouts = [];
  const issueErrors = [];
  let attempts = 0;
  let costTotal = 0;

  for (const event of evs) {
    const msg = messageOf(event);
    const ms = eventMs(event);
    const iso = eventIso(event);
    const eventName = typeof event.event === 'string' ? event.event : '';
    const agent = typeof event.agent === 'string' ? event.agent : '';
    const fieldN = numberFromValue(event.n);
    const msgN = firstIssueNumber(msg);
    const issueN = fieldN ?? msgN;

    if (eventName === 'night-start' && startedAt === null) startedAt = iso;
    if (eventName === 'night-end') endedAt = iso;
    if (eventName === 'crash-detected') {
      crashTimes.push({ ms, ts: iso, time: clockOf(ms), message: msg });
    }

    if (eventName === 'resume') {
      let resumeN = fieldN;
      if (resumeN === null && msg.includes('resuming #')) resumeN = msgN;
      if (resumeN === null) {
        nightResumes.push({ ms, ts: iso, time: clockOf(ms), message: msg });
      } else {
        issueResumes.push({
          n: resumeN,
          ms,
          ts: iso,
          time: clockOf(ms),
          next: nextCheckpoint(msg),
        });
      }
    }

    if (startedAt === null && eventName === 'resume' && msg.includes('(started ')) {
      const at = msg.indexOf('(started ');
      const rest = msg.slice(at + '(started '.length);
      const close = rest.indexOf(')');
      const stamp = isoValue(close >= 0 ? rest.slice(0, close) : rest);
      if (stamp !== null) startedAt = stamp;
    }

    if (issueN !== null && ms !== null) {
      const previous = lastEventMsByIssue.get(issueN);
      if (previous === undefined || ms > previous) lastEventMsByIssue.set(issueN, ms);
    }

    if (issueN !== null) {
      const foundRules = extractRules(msg);
      if (foundRules.length > 0) {
        const list = rulesByIssue.get(issueN) || [];
        for (const rule of foundRules) {
          if (!list.includes(rule)) list.push(rule);
        }
        rulesByIssue.set(issueN, list);
      }
    }

    if (agent === 'fixer') {
      costTotal += extractCost(msg);
      if (msg.includes(' started (tirion') && msg.includes(' attempt ') && issueN !== null) {
        attempts += 1;
        triedSet.add(issueN);
        if (ms !== null) {
          const previous = firstStartedMs.get(issueN);
          if (previous === undefined || ms < previous) firstStartedMs.set(issueN, ms);
        }
      }
    }

    if (agent === 'gatekeeper') {
      const pass = parsePassMessage(msg);
      if (pass !== null) {
        passByIssue.set(pass.n, {
          ...pass,
          ms,
          ts: iso,
          time: clockOf(ms),
        });
      }
      if (msg.includes(' GAVE UP ')) {
        const marker = ' GAVE UP ';
        const at = msg.indexOf(marker);
        const tail = msg.slice(at + marker.length).trim();
        const reason = gaveUpReason(tail);
        if (issueN !== null) {
          const gaveUp = { n: issueN, ms, ts: iso, time: clockOf(ms), ...reason };
          gaveUpByIssue.set(issueN, gaveUp);
          if (reason.kind === 'sonar-timeout') {
            sonarTimeouts.push({ n: issueN, ms, ts: iso, time: clockOf(ms) });
          }
        }
      }
      if (msg.includes('sonar ERROR') && msg.includes('sending') && issueN !== null) {
        sonarSentBackSet.add(issueN);
      }
    }

    if (eventName === 'issue-error' || msg.startsWith('issue-error')) {
      issueErrors.push({
        n: issueN,
        ms,
        ts: iso,
        time: clockOf(ms),
        message: msg,
        role: typeof event.role === 'string' ? event.role : null,
      });
    }
  }

  const restartDetails = [];
  const usedCrash = new Set();
  for (let index = 0; index < nightResumes.length; index += 1) {
    const restart = nightResumes[index];
    const nextRestartMs =
      index + 1 < nightResumes.length && nightResumes[index + 1].ms !== null
        ? nightResumes[index + 1].ms
        : Infinity;
    let killedMs = restart.ms;
    let bestCrashIndex = -1;
    for (let crashIndex = 0; crashIndex < crashTimes.length; crashIndex += 1) {
      const crash = crashTimes[crashIndex];
      if (usedCrash.has(crashIndex) || crash.ms === null) continue;
      if (restart.ms !== null && crash.ms > restart.ms) continue;
      if (restart.ms !== null && crash.ms < restart.ms - 10 * 60 * 1000) continue;
      if (bestCrashIndex === -1 || crash.ms > crashTimes[bestCrashIndex].ms) bestCrashIndex = crashIndex;
    }
    if (bestCrashIndex >= 0) {
      usedCrash.add(bestCrashIndex);
      killedMs = crashTimes[bestCrashIndex].ms;
    }
    const resumed =
      issueResumes.find(
        (entry) =>
          entry.ms !== null &&
          (restart.ms === null || entry.ms >= restart.ms) &&
          entry.ms < nextRestartMs,
      ) || null;
    const resumeMs = resumed ? resumed.ms : restart.ms;
    restartDetails.push({
      at: restart.ts,
      time: clockOf(killedMs),
      killedAtMs: killedMs,
      resumedAt: resumed ? resumed.ts : restart.ts,
      resumedTime: clockOf(resumeMs),
      n: resumed ? resumed.n : null,
      next: resumed ? resumed.next : null,
      message: restart.message,
    });
  }

  const triedNumbers = [...triedSet];
  const passedNumbers = [...passByIssue.keys()].filter((n) => triedSet.has(n));
  const passedSet = new Set(passedNumbers);
  const gaveUpNumbers = [...gaveUpByIssue.keys()].filter(
    (n) => triedSet.has(n) && !passedSet.has(n),
  );
  const sonarSentBackNumbers = [...sonarSentBackSet].filter((n) => triedSet.has(n));
  const turnedAroundNumbers = sonarSentBackNumbers.filter((n) => passedSet.has(n));

  const withdrawnByIssue = new Map();
  for (const rawEntry of normalizeReview(review)) {
    const entry = isObject(rawEntry) ? rawEntry : { n: rawEntry };
    const n = numberFromValue(entry.n ?? entry.number);
    if (n === null || !passedSet.has(n) || withdrawnByIssue.has(n)) continue;
    const reason =
      typeof entry.reason === 'string' && entry.reason.trim() !== ''
        ? entry.reason.trim()
        : 'withdrawn by a human reviewer';
    withdrawnByIssue.set(n, reason);
  }

  const withdrawn = withdrawnByIssue.size;
  const standing = Math.max(0, passedNumbers.length - withdrawn);

  const detailForPassed = (n) => {
    const record = recordsMap.get(String(n));
    const gk = gatekeeperOfRecord(record);
    const pass = passByIssue.get(n) || {};
    let prUrl = null;
    if (gk && typeof gk.prUrl === 'string' && gk.prUrl.trim() !== '') prUrl = gk.prUrl.trim();
    else if (record && typeof record.prUrl === 'string' && record.prUrl.trim() !== '') {
      prUrl = record.prUrl.trim();
    } else prUrl = prUrlFromLabel(pass.prLabel);
    let testsPassed = pass.passed;
    let testsTotal = pass.total;
    if (!Number.isFinite(testsPassed) || !Number.isFinite(testsTotal)) {
      const tests = gk && gk.gateB && isObject(gk.gateB.tests) ? gk.gateB.tests : null;
      if (tests) {
        const p = Number(tests.passed);
        const t = Number(tests.total);
        if (Number.isFinite(p) && Number.isFinite(t)) {
          testsPassed = p;
          testsTotal = t;
        }
      }
    }
    const sonar =
      (typeof pass.sonar === 'string' && pass.sonar.trim() !== '' ? pass.sonar.trim() : null) ||
      (gk && gk.gateC && typeof gk.gateC.status === 'string' ? gk.gateC.status : null) ||
      'unknown';
    const testsText =
      Number.isFinite(testsPassed) && Number.isFinite(testsTotal)
        ? `${testsPassed}/${testsTotal}`
        : 'unknown';
    return {
      n,
      title: titleOfRecord(record, n),
      issueUrl: issueUrlFor(n),
      testsPassed: Number.isFinite(testsPassed) ? testsPassed : null,
      testsTotal: Number.isFinite(testsTotal) ? testsTotal : null,
      testsText,
      sonar,
      prUrl,
      prLabel: typeof pass.prLabel === 'string' ? pass.prLabel : null,
      ts: pass.ts ?? null,
      ms: pass.ms ?? null,
    };
  };

  const passedDetailMap = new Map();
  for (const n of passedNumbers) passedDetailMap.set(n, detailForPassed(n));
  const passedIssues = passedNumbers
    .slice()
    .sort(compareNumericDesc)
    .map((n) => passedDetailMap.get(n));
  const needsYou = passedIssues.filter((item) => !withdrawnByIssue.has(item.n));

  const withdrawnIssues = [];
  for (const [n, reason] of withdrawnByIssue) {
    const detail = passedDetailMap.get(n);
    if (detail) withdrawnIssues.push({ ...detail, reason });
  }

  const sonarRulesFor = (n, record) => {
    const rules = [...(rulesByIssue.get(n) || [])];
    const gk = gatekeeperOfRecord(record);
    if (gk && gk.gateC && Array.isArray(gk.gateC.issues)) {
      for (const issue of gk.gateC.issues) {
        if (issue && typeof issue.rule === 'string' && issue.rule.trim() !== '') {
          const rule = issue.rule.trim();
          if (!rules.includes(rule)) rules.push(rule);
        }
      }
    }
    if (record && Array.isArray(record.sonarIssues)) {
      for (const issue of record.sonarIssues) {
        if (issue && typeof issue.rule === 'string' && issue.rule.trim() !== '') {
          const rule = issue.rule.trim();
          if (!rules.includes(rule)) rules.push(rule);
        }
      }
    }
    return rules.length > 0 ? rules.join(', ') : null;
  };

  const turnedAroundIssues = turnedAroundNumbers
    .slice()
    .sort(compareNumericDesc)
    .map((n) => {
      const detail = passedDetailMap.get(n);
      const record = recordsMap.get(String(n));
      return {
        ...detail,
        sonarRule: sonarRulesFor(n, record),
      };
    });

  const thrownAwayIssues = gaveUpNumbers
    .slice()
    .sort(compareNumericDesc)
    .map((n) => {
      const record = recordsMap.get(String(n));
      const info = gaveUpByIssue.get(n);
      return {
        n,
        title: titleOfRecord(record, n),
        issueUrl: issueUrlFor(n),
        reason: info.reason,
        detail: info.detail,
        kind: info.kind,
        ts: info.ts,
        ms: info.ms,
      };
    });

  const timeline = triedNumbers
    .map((n) => {
      const startMs = firstStartedMs.has(n)
        ? firstStartedMs.get(n)
        : lastEventMsByIssue.get(n) ?? 0;
      let endMs = startMs;
      const pass = passByIssue.get(n);
      const gaveUp = gaveUpByIssue.get(n);
      if (pass && Number.isFinite(pass.ms)) endMs = pass.ms;
      else if (gaveUp && Number.isFinite(gaveUp.ms)) endMs = gaveUp.ms;
      else if (lastEventMsByIssue.has(n)) endMs = Math.max(startMs, lastEventMsByIssue.get(n));
      if (endMs < startMs) endMs = startMs;
      const outcome = withdrawnByIssue.has(n)
        ? 'withdrawn'
        : passByIssue.has(n)
          ? 'passed'
          : 'thrown-away';
      return { n, startMs, endMs, outcome };
    })
    .sort((a, b) => a.startMs - b.startMs || a.n - b.n);

  const fixedIssues = recordList
    .filter((record) => statusOfRecord(record) === 'fixed')
    .map((record) => {
      const n = numberFromValue(record.number);
      return {
        n,
        title: titleOfRecord(record, n),
        issueUrl: issueUrlFor(n),
      };
    })
    .filter((item) => item.n !== null)
    .sort((a, b) => compareNumericDesc(a.n, b.n));

  const pile = { stillBroken: 0, unclear: 0, notReplayable: 0 };
  for (const record of recordList) {
    const status = statusOfRecord(record);
    if (status === 'still-broken') pile.stillBroken += 1;
    else if (status === 'unclear') pile.unclear += 1;
    else if (status === 'not-replayable') pile.notReplayable += 1;
  }

  return {
    startedAt,
    endedAt,
    hours: hoursBetween(startedAt, endedAt),
    restarts: restartDetails.length,
    restartDetails,
    tried: triedSet.size,
    attempts,
    costUsd: Math.round(costTotal * 1e6) / 1e6,
    passed: passedNumbers.length,
    thrownAway: gaveUpNumbers.length,
    sonarSentBack: sonarSentBackNumbers.length,
    turnedAround: turnedAroundNumbers.length,
    withdrawn,
    standing,
    timeline,
    needsYou,
    passedIssues,
    thrownAwayIssues,
    turnedAroundIssues,
    withdrawnIssues,
    sonarSentBackIssues: sonarSentBackNumbers.slice().sort(compareNumericDesc),
    fixedIssues,
    pile,
    sonarTimeouts,
    issueErrors,
    crashEvents: crashTimes,
  };
}

/**
 * The one-paragraph handover intro, generated from facts only.
 * Zero parts are left out, and singular/plural are kept correct.
 * @param {object} facts
 * @returns {string}
 */
export function handoverIntro(facts) {
  const f = isObject(facts) ? facts : {};
  const tried = Number(f.tried) || 0;
  const thrownAway = Number(f.thrownAway) || 0;
  const passed = Number(f.passed) || 0;
  const withdrawn = Number(f.withdrawn) || 0;
  const standing = Number(f.standing) || 0;
  if (tried === 0) return 'No fixes were tried while you slept.';
  const sentences = [`I tried ${tried} ${tried === 1 ? 'fix' : 'fixes'} while you slept.`];
  if (thrownAway > 0) sentences.push(`${thrownAway} did not survive the gates.`);
  if (passed > 0) {
    const pulled = withdrawn > 0 ? `, and a human then pulled ${withdrawn} of those` : '';
    sentences.push(`${passed} did${pulled}.`);
  }
  if (standing > 0) {
    sentences.push(
      `That leaves ${standing} pull ${standing === 1 ? 'request' : 'requests'} worth your coffee.`,
    );
  }
  return sentences.join(' ');
}
