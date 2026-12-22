import { idempotencyKey } from './ledger.mjs';

const ATTEMPT_STATUSES = ['in-flight', 'done', 'failed', 'no-change', 'timeout'];

/**
 * Idempotency key for one fixer attempt: <issue>#<attempt>.
 * @param {number|string} n
 * @param {number|string} attempt
 * @returns {string}
 */
export function attemptKey(n, attempt) {
  return idempotencyKey(n, attempt);
}

/**
 * Read the fixer attempts stored on an issue record.
 * @param {{get?: Function}} ledger
 * @param {number|string} n
 * @returns {object[]}
 */
export function getAttempts(ledger, n) {
  if (!ledger || typeof ledger.get !== 'function') return [];
  const record = ledger.get(n);
  const attempts =
    record && record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts : [];
  return attempts.map((attempt) => ({ ...attempt }));
}

/**
 * Merge a patch into one attempt record and persist it in the ledger.
 * Other keys under `fixer` are preserved.
 * @param {{get?: Function, upsert?: Function}} ledger
 * @param {number|string} n
 * @param {number|string} attemptNo
 * @param {object} patch
 * @returns {object} the merged attempt record
 */
export function recordAttempt(ledger, n, attemptNo, patch = {}) {
  const attempts = getAttempts(ledger, n);
  const key = attemptKey(n, attemptNo);
  const index = attempts.findIndex((entry) => String(entry.attempt) === String(attemptNo));
  const base =
    index >= 0
      ? attempts[index]
      : { key, attempt: attemptNo, status: 'in-flight' };
  const incoming = patch && typeof patch === 'object' ? patch : {};
  const merged = {
    ...base,
    ...incoming,
    key,
    attempt: attemptNo,
  };
  if (incoming.status !== undefined && !ATTEMPT_STATUSES.includes(incoming.status)) {
    throw new Error(`Unknown attempt status: ${incoming.status}`);
  }
  if (index >= 0) attempts[index] = merged;
  else attempts.push(merged);
  attempts.sort((a, b) => Number(a.attempt) - Number(b.attempt));

  const record = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  const oldFixer =
    record && record.fixer && typeof record.fixer === 'object' && !Array.isArray(record.fixer)
      ? { ...record.fixer }
      : {};
  if (ledger && typeof ledger.upsert === 'function') {
    ledger.upsert(n, { fixer: { ...oldFixer, attempts } });
  }
  return { ...merged };
}

/**
 * Every attempt currently marked in-flight across all issues.
 * @param {{get?: Function, all?: Function, state?: object}} ledger
 * @returns {Array<{n: number|string, attempt: number|string, record: object}>}
 */
export function inFlightAttempts(ledger) {
  if (!ledger) return [];
  const entries = [];
  const issues =
    ledger.state && ledger.state.issues && typeof ledger.state.issues === 'object'
      ? ledger.state.issues
      : null;
  if (issues) {
    for (const [key, record] of Object.entries(issues)) entries.push([key, record]);
  } else if (typeof ledger.all === 'function') {
    for (const record of ledger.all()) {
      const key = record && record.number !== undefined ? String(record.number) : String(entries.length);
      entries.push([key, record]);
    }
  }

  const result = [];
  for (const [key, record] of entries) {
    if (!record || typeof record !== 'object') continue;
    const attempts =
      record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts : [];
    const n = /^\d+$/.test(key) ? Number(key) : record.number ?? key;
    for (const attemptRecord of attempts) {
      if (attemptRecord && attemptRecord.status === 'in-flight') {
        result.push({ n, attempt: attemptRecord.attempt, record: { ...attemptRecord } });
      }
    }
  }
  return result;
}
