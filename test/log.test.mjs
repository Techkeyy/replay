import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger } from '../src/log.mjs';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CLOCK_RE = /^\d{2}:\d{2}:\d{2} /;

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('human lines use UTC HH:MM:SS prefixes while JSONL keeps the full ISO ts', (t) => {
  const dir = makeTmp(t);
  const fixed = Date.parse('2026-12-22T02:14:07.123Z');
  const logger = createLogger({
    dir,
    night: '2026-12-22',
    logName: 'shift',
    quiet: true,
    now: () => fixed,
  });
  assert.equal(logger.path, path.join(dir, '2026-12-22', 'shift.log'));
  assert.equal(logger.jsonlPath, path.join(dir, '2026-12-22', 'shift.log.jsonl'));

  logger.info('hello');
  logger.warn('careful', { issue: 1 });
  logger.error('boom');
  logger.agent('replayer', '#1 still-broken');

  const logLines = fs.readFileSync(logger.path, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(logLines.length, 4);
  assert.deepEqual(logLines, [
    '02:14:07 INFO hello',
    '02:14:07 WARN careful',
    '02:14:07 ERROR boom',
    '02:14:07 replayer #1 still-broken',
  ]);
  for (const line of logLines) assert.match(line, CLOCK_RE);

  const jsonlLines = fs.readFileSync(logger.jsonlPath, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(jsonlLines.length, 4);
  for (const line of jsonlLines) {
    const entry = JSON.parse(line);
    assert.equal(typeof entry.ts, 'string');
    assert.match(entry.ts, ISO_RE);
    assert.equal(entry.ts, '2026-12-22T02:14:07.123Z');
    assert.equal(typeof entry.level, 'string');
    assert.equal(typeof entry.msg, 'string');
  }
  const entries = jsonlLines.map((line) => JSON.parse(line));
  assert.equal(entries[0].level, 'info');
  assert.equal(entries[0].msg, 'hello');
  assert.equal(entries[1].issue, 1);
  assert.equal(entries[1].warn, undefined);
  assert.equal(entries[2].level, 'error');
  assert.equal(entries[2].msg, 'boom');
  assert.equal(entries[3].agent, 'replayer');
  assert.equal(entries[3].level, 'agent');
  assert.equal(entries[3].msg, '#1 still-broken');
});

test('agent line format is "HH:MM:SS <agent> <message>" and fields stay out of the human line', (t) => {
  const dir = makeTmp(t);
  const logger = createLogger({
    dir,
    night: '2026-12-22',
    logName: 'shift',
    quiet: true,
    now: () => '2026-12-22T02:14:07.000Z',
  });
  logger.agent('replayer', '#1 still-broken', { event: 'verdict', n: 1 });

  const [line] = fs.readFileSync(logger.path, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(line, '02:14:07 replayer #1 still-broken');
  assert.equal(line.includes('{'), false);

  const entry = JSON.parse(fs.readFileSync(logger.jsonlPath, 'utf8').trimEnd());
  assert.equal(entry.ts, '2026-12-22T02:14:07.000Z');
  assert.equal(entry.agent, 'replayer');
  assert.equal(entry.level, 'agent');
  assert.equal(entry.msg, '#1 still-broken');
  assert.equal(entry.event, 'verdict');
  assert.equal(entry.n, 1);
});

test('night directory defaults to the UTC start date of the injected clock', (t) => {
  const dir = makeTmp(t);
  const logger = createLogger({
    dir,
    quiet: true,
    now: () => Date.parse('2026-12-23T00:30:00.000Z'),
  });
  logger.info('late');
  assert.ok(fs.existsSync(path.join(dir, '2026-12-23', 'shift.log')));
  const [line] = fs.readFileSync(logger.path, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(line, '00:30:00 INFO late');
});
