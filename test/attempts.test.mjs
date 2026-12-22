import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ledger, idempotencyKey } from '../src/ledger.mjs';
import { attemptKey, getAttempts, inFlightAttempts, recordAttempt } from '../src/attempts.mjs';

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-attempts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('attemptKey reuses the ledger idempotency key', () => {
  assert.equal(attemptKey(1, 2), idempotencyKey(1, 2));
  assert.equal(attemptKey('7', '3'), '7#3');
});

test('getAttempts returns [] when missing and clones stored attempts', (t) => {
  const ledger = Ledger.load(makeTmp(t));
  assert.deepEqual(getAttempts(ledger, 1), []);
  recordAttempt(ledger, 1, 1, { status: 'in-flight', startedAt: 't0' });
  const attempts = getAttempts(ledger, 1);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].key, '1#1');
  assert.equal(attempts[0].attempt, 1);
  attempts[0].status = 'mutated';
  assert.equal(getAttempts(ledger, 1)[0].status, 'in-flight');
});

test('recordAttempt merges one attempt, keeps other fixer keys and persists', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  ledger.upsert(5, { verdict: 'still-broken', fixer: { other: 'keep', attempts: [] } });
  recordAttempt(ledger, 5, 1, {
    status: 'in-flight',
    startedAt: '2026-01-01T00:00:00.000Z',
    reruns: 0,
  });
  const done = recordAttempt(ledger, 5, 1, {
    status: 'done',
    endedAt: '2026-01-01T00:01:00.000Z',
    sessionId: 'sess_1',
    exitClassification: 'success',
    costUsd: 0.001,
    changedFiles: ['src/a.js'],
  });
  assert.equal(done.key, '5#1');
  assert.equal(done.attempt, 1);
  assert.equal(done.status, 'done');
  assert.equal(done.startedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(done.endedAt, '2026-01-01T00:01:00.000Z');
  assert.equal(done.sessionId, 'sess_1');
  assert.equal(done.exitClassification, 'success');
  assert.equal(done.costUsd, 0.001);
  assert.equal(done.reruns, 0);
  assert.deepEqual(done.changedFiles, ['src/a.js']);

  const reloaded = Ledger.load(dir);
  const record = reloaded.get(5);
  assert.equal(record.verdict, 'still-broken');
  assert.equal(record.fixer.other, 'keep');
  assert.equal(record.fixer.attempts.length, 1);
  assert.equal(record.fixer.attempts[0].status, 'done');

  recordAttempt(reloaded, 5, 2, { status: 'failed', note: 'boom' });
  assert.deepEqual(
    getAttempts(reloaded, 5).map((a) => [a.key, a.attempt, a.status]),
    [
      ['5#1', 1, 'done'],
      ['5#2', 2, 'failed'],
    ],
  );
  assert.throws(
    () => recordAttempt(reloaded, 5, 3, { status: 'bogus' }),
    /Unknown attempt status/,
  );
});

test('inFlightAttempts lists every in-flight attempt with its issue number', (t) => {
  const ledger = Ledger.load(makeTmp(t));
  recordAttempt(ledger, 1, 1, { status: 'done', sessionId: 's1' });
  recordAttempt(ledger, 2, 1, { status: 'in-flight', startedAt: 't' });
  recordAttempt(ledger, 2, 2, { status: 'timeout' });
  recordAttempt(ledger, 3, 2, { status: 'in-flight', startedAt: 't2', reruns: 1 });

  const inflight = inFlightAttempts(ledger);
  assert.equal(inflight.length, 2);
  const summary = inflight
    .map((item) => [item.n, item.attempt, item.record.status, item.record.reruns ?? null])
    .sort((a, b) => a[0] - b[0]);
  assert.deepEqual(summary, [
    [2, 1, 'in-flight', null],
    [3, 2, 'in-flight', 1],
  ]);
});
