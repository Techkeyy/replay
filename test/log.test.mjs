import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger } from '../src/log.mjs';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('every .log line starts with an ISO timestamp and JSONL entries have ts', (t) => {
  const dir = makeTmp(t);
  const logger = createLogger({ dir, night: '2026-12-22', logName: 'shift', quiet: true });
  assert.equal(logger.path, path.join(dir, '2026-12-22', 'shift.log'));
  assert.equal(logger.jsonlPath, path.join(dir, '2026-12-22', 'shift.log.jsonl'));

  logger.info('hello');
  logger.warn('careful', { issue: 1 });
  logger.error('boom');
  logger.agent('replayer', '#1 still-broken');

  const logLines = fs.readFileSync(logger.path, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(logLines.length, 4);
  for (const line of logLines) {
    const ts = line.split(' ')[0];
    assert.match(ts, ISO_RE);
    assert.equal(Number.isNaN(Date.parse(ts)), false);
    assert.equal(line.startsWith(`${ts} `), true);
  }

  const jsonlLines = fs.readFileSync(logger.jsonlPath, 'utf8').trimEnd().split(/\r?\n/);
  assert.equal(jsonlLines.length, 4);
  for (const line of jsonlLines) {
    const entry = JSON.parse(line);
    assert.equal(typeof entry.ts, 'string');
    assert.match(entry.ts, ISO_RE);
    assert.equal(Number.isNaN(Date.parse(entry.ts)), false);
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
});

test('agent line format is "<ISO timestamp> <agent> <message>"', (t) => {
  const dir = makeTmp(t);
  const logger = createLogger({ dir, night: '2026-12-22', logName: 'shift', quiet: true });
  logger.agent('replayer', '#1 still-broken');

  const [line] = fs.readFileSync(logger.path, 'utf8').trimEnd().split(/\r?\n/);
  assert.match(line, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z replayer #1 still-broken$/);

  const entry = JSON.parse(fs.readFileSync(logger.jsonlPath, 'utf8').trimEnd());
  assert.equal(entry.ts, line.split(' ')[0]);
  assert.equal(entry.agent, 'replayer');
  assert.equal(entry.level, 'agent');
  assert.equal(entry.msg, '#1 still-broken');
});
