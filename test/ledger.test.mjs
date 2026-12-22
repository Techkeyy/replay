import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ledger, writeJsonAtomic, idempotencyKey, STAGES } from '../src/ledger.mjs';

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-ledger-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeJsonAtomic writes JSON and leaves no .tmp file behind', (t) => {
  const dir = makeTmp(t);
  const target = path.join(dir, 'nested', 'ledger.json');
  const data = { version: 1, issues: { a: { verdict: 'fixed' } } };
  writeJsonAtomic(target, data);
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), data);
  const leftovers = fs.readdirSync(path.dirname(target)).filter((f) => f.endsWith('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('writeJsonAtomic leaves the old file intact and cleans up when rename fails', (t) => {
  const isWindows = process.platform === 'win32';
  if (!isWindows && process.getuid?.() === 0) {
    t.skip('chmod 0o555 does not block writes for root on Linux');
    return;
  }
  const dir = makeTmp(t);
  const target = path.join(dir, 'ledger.json');
  const oldRaw = JSON.stringify({ version: 1, issues: { old: { verdict: 'fixed' } } }, null, 2);
  fs.writeFileSync(target, oldRaw);
  if (isWindows) {
    fs.chmodSync(target, 0o444);
  } else {
    fs.chmodSync(dir, 0o555);
  }
  try {
    assert.throws(() => writeJsonAtomic(target, { version: 1, issues: { next: {} } }));
  } finally {
    if (isWindows) {
      fs.chmodSync(target, 0o666);
    } else {
      fs.chmodSync(dir, 0o755);
    }
  }
  assert.equal(fs.readFileSync(target, 'utf8'), oldRaw);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
});

test('Ledger.load reloads persisted records from disk', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  assert.deepEqual(ledger.all(), []);
  assert.equal(fs.existsSync(path.join(dir, 'ledger.json')), false);

  ledger.upsert(18653, { verdict: 'fixed', status: 'fixed' });
  assert.equal(fs.existsSync(path.join(dir, 'ledger.json')), true);
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    [],
  );

  const reloaded = Ledger.load(dir);
  assert.equal(reloaded.get(18653).verdict, 'fixed');
  assert.equal(reloaded.get('18653').verdict, 'fixed');
  assert.equal(reloaded.all().length, 1);
});

test('Ledger.load throws on a corrupt file', (t) => {
  const dir = makeTmp(t);
  const file = path.join(dir, 'ledger.json');

  fs.writeFileSync(file, '{not json');
  assert.throws(() => Ledger.load(dir), /Corrupt ledger/);

  fs.writeFileSync(file, JSON.stringify({ version: 1, issues: [] }));
  assert.throws(() => Ledger.load(dir), /Corrupt ledger/);

  fs.writeFileSync(file, JSON.stringify({ version: 2, issues: {} }));
  assert.throws(() => Ledger.load(dir), /unsupported version/);
});

test('isFinal recognises final records and survives reload', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  assert.equal(ledger.isFinal(1), false);
  ledger.upsert(1, { final: false });
  assert.equal(ledger.isFinal(1), false);
  ledger.upsert(1, { final: true });
  assert.equal(ledger.isFinal(1), true);
  assert.equal(Ledger.load(dir).isFinal('1'), true);
});

test('stages are tracked per agent and survive reload', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  for (const stage of STAGES) assert.equal(ledger.stageDone(1, stage), false);

  ledger.setStage(1, 'replayer', 'done');
  assert.equal(ledger.stageDone(1, 'replayer'), true);
  assert.equal(ledger.stageDone(1, 'triager'), false);

  ledger.setStage(1, 'triager', 'running');
  assert.equal(ledger.stageDone(1, 'replayer'), true);
  assert.equal(ledger.stageDone(1, 'triager'), false);

  ledger.setStage(1, 'triager', 'skipped');
  ledger.setStage(1, 'fixer', 'failed');
  assert.equal(ledger.stageDone(1, 'triager'), true);
  assert.equal(ledger.stageDone(1, 'fixer'), false);

  const reloaded = Ledger.load(dir);
  assert.equal(reloaded.stageDone(1, 'replayer'), true);
  assert.equal(reloaded.stageDone(1, 'triager'), true);
  assert.equal(reloaded.stageDone(1, 'fixer'), false);
  assert.equal(reloaded.get(1).stages.fixer.status, 'failed');
});

test('unknown stage and unknown stage status throw', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  assert.throws(() => ledger.setStage(1, 'unknown', 'done'), /Unknown stage/);
  assert.throws(() => ledger.setStage(1, 'replayer', 'bogus'), /Unknown stage status/);
  assert.throws(() => ledger.stageDone(1, 'unknown'), /Unknown stage/);
});

test('idempotencyKey formats <issue>#<attempt>', () => {
  assert.equal(idempotencyKey(18653, 1), '18653#1');
  assert.equal(idempotencyKey('17353', '2'), '17353#2');
});

test('counts tallies verdicts and not-replayable/not-checked separately', (t) => {
  const dir = makeTmp(t);
  const ledger = Ledger.load(dir);
  ledger.upsert(1, { verdict: 'fixed', status: 'fixed' });
  ledger.upsert(2, { verdict: 'still-broken', status: 'still-broken', unstable: true });
  ledger.upsert(3, { verdict: 'still-broken', status: 'still-broken' });
  ledger.upsert(4, { verdict: 'unclear', status: 'unclear' });
  ledger.upsert(5, { status: 'not-replayable', reason: 'no playground link' });
  ledger.upsert(6, { status: 'not-checked', reason: 'gh down' });
  assert.deepEqual(ledger.counts(), {
    fixed: 1,
    'still-broken': 2,
    unclear: 1,
    'not-replayable': 1,
    'not-checked': 1,
  });
});
