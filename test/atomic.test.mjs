import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renameSyncWithRetry, writeFileAtomicSync } from '../src/atomic.mjs';

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-atomic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function eperm() {
  const err = new Error('EPERM: operation not permitted, rename');
  err.code = 'EPERM';
  return err;
}

test('renameSyncWithRetry retries EPERM with growing back-off then succeeds', () => {
  const delays = [];
  let now = 0;
  let attempts = 0;
  const result = renameSyncWithRetry('from', 'to', {
    rename(from, to) {
      attempts += 1;
      if (attempts <= 3) throw eperm();
      assert.equal(from, 'from');
      assert.equal(to, 'to');
      return 'renamed';
    },
    sleep(ms) {
      delays.push(ms);
      now += ms;
    },
    now: () => now,
  });
  assert.equal(result, 'renamed');
  assert.equal(attempts, 4);
  assert.deepEqual(delays, [25, 50, 100]);
});

test('writeFileAtomicSync retries a transient EPERM rename and writes the file', (t) => {
  const dir = makeTmp(t);
  const target = path.join(dir, 'ledger.json');
  let failuresLeft = 3;
  const delays = [];
  writeFileAtomicSync(target, JSON.stringify({ ok: true }), {
    rename(from, to) {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        throw eperm();
      }
      return fs.renameSync(from, to);
    },
    sleep(ms) {
      delays.push(ms);
    },
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), { ok: true });
  assert.equal(delays.length, 3);
  assert.ok(delays[0] < delays[1] && delays[1] < delays[2], `expected growing delays: ${delays}`);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
});

test('writeFileAtomicSync throws the original error and removes the temp file when rename always fails', (t) => {
  const dir = makeTmp(t);
  const target = path.join(dir, 'ledger.json');
  const oldContent = '{"old":true}';
  fs.writeFileSync(target, oldContent);
  const original = eperm();
  const delays = [];
  let now = 0;
  let attempts = 0;
  assert.throws(
    () =>
      writeFileAtomicSync(target, '{"new":true}', {
        rename() {
          attempts += 1;
          throw original;
        },
        sleep(ms) {
          delays.push(ms);
          now += ms;
        },
        now: () => now,
      }),
    (err) => err === original,
  );
  assert.ok(attempts > 1);
  assert.ok(delays.length > 1);
  assert.equal(delays[0], 25);
  assert.ok(delays[1] > delays[0], `expected growing delays: ${delays}`);
  assert.ok(now <= 3000, `expected retry budget around 3s, got ${now}ms`);
  assert.equal(fs.readFileSync(target, 'utf8'), oldContent);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
});
