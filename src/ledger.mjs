import fs from 'node:fs';
import path from 'node:path';

export const STAGES = ['replayer', 'triager', 'fixer', 'gatekeeper'];
export const STAGE_STATUSES = ['pending', 'running', 'done', 'skipped', 'failed'];

function assertStage(stage) {
  if (!STAGES.includes(stage)) {
    throw new Error(`Unknown stage: ${stage}`);
  }
}

function assertStageStatus(status) {
  if (!STAGE_STATUSES.includes(status)) {
    throw new Error(`Unknown stage status: ${status}`);
  }
}

function buildStages(previousStages, patchStages, now) {
  const prev = previousStages && typeof previousStages === 'object' ? previousStages : {};
  const patch = patchStages && typeof patchStages === 'object' ? patchStages : {};
  const stages = {};
  for (const stage of STAGES) {
    const prior = prev[stage];
    const incoming = patch[stage];
    if (incoming && typeof incoming === 'object') {
      stages[stage] = { ...(prior || { status: 'pending', at: now }), ...incoming, at: incoming.at || now };
    } else if (prior && typeof prior === 'object') {
      stages[stage] = { ...prior };
    } else {
      stages[stage] = { status: 'pending', at: now };
    }
  }
  return stages;
}

/**
 * Atomically write JSON to a file: temp file in the same directory, fsync, rename.
 * @param {string} filePath
 * @param {any} data
 */
export function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'w');
    fs.writeFileSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function resolveDir(dir) {
  return dir || process.env.REPLAY_STATE_DIR || 'state';
}

/**
 * Persistent per-issue ledger backed by <dir>/ledger.json.
 */
export class Ledger {
  /**
   * @param {string} dir
   * @param {{version: number, issues: Record<string, object>}} state
   */
  constructor(dir, state) {
    this.dir = dir;
    this.path = path.join(dir, 'ledger.json');
    this.state = state;
  }

  /**
   * Load the ledger from a directory; a missing file gives an empty ledger.
   * A corrupt file throws.
   * @param {string} [dir]
   * @returns {Ledger}
   */
  static load(dir) {
    const resolved = resolveDir(dir);
    const filePath = path.join(resolved, 'ledger.json');
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return new Ledger(resolved, { version: 1, issues: {} });
      }
      throw new Error(`Cannot read ledger at ${filePath}: ${err.message}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Corrupt ledger at ${filePath}: invalid JSON (${err.message})`);
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Corrupt ledger at ${filePath}: expected a JSON object`);
    }
    if (parsed.issues === null || typeof parsed.issues !== 'object' || Array.isArray(parsed.issues)) {
      throw new Error(`Corrupt ledger at ${filePath}: "issues" must be an object`);
    }
    if (parsed.version !== undefined && parsed.version !== 1) {
      throw new Error(`Corrupt ledger at ${filePath}: unsupported version ${parsed.version}`);
    }

    return new Ledger(resolved, { version: 1, issues: { ...parsed.issues } });
  }

  /**
   * @param {number|string} n
   * @returns {object|null}
   */
  get(n) {
    const record = this.state.issues[String(n)];
    return record ? { ...record } : null;
  }

  /**
   * @param {number|string} n
   * @returns {boolean}
   */
  isFinal(n) {
    const record = this.state.issues[String(n)];
    return Boolean(record && record.final === true);
  }

  /**
   * Merge a patch into an issue record and persist the ledger atomically.
   * @param {number|string} n
   * @param {object} patch
   * @returns {object}
   */
  upsert(n, patch = {}) {
    const key = String(n);
    const existing = this.state.issues[key] || {};
    const now = new Date().toISOString();
    const stages = buildStages(existing.stages, patch.stages, now);
    const record = { ...existing, ...patch, stages, updatedAt: now };
    this.state.issues[key] = record;
    writeJsonAtomic(this.path, this.state);
    return { ...record };
  }

  /**
   * Set one pipeline stage for an issue and persist atomically.
   * @param {number|string} n
   * @param {'replayer'|'triager'|'fixer'|'gatekeeper'} stage
   * @param {'pending'|'running'|'done'|'skipped'|'failed'} status
   * @param {string} [detail]
   * @returns {object}
   */
  setStage(n, stage, status, detail) {
    assertStage(stage);
    assertStageStatus(status);
    const key = String(n);
    const existing = this.state.issues[key] || {};
    const now = new Date().toISOString();
    const stages = buildStages(existing.stages, {}, now);
    const entry = { status, at: now };
    if (detail !== undefined) entry.detail = detail;
    stages[stage] = entry;
    const record = { ...existing, stages, updatedAt: now };
    this.state.issues[key] = record;
    writeJsonAtomic(this.path, this.state);
    return { ...record };
  }

  /**
   * True when a stage is done or skipped.
   * @param {number|string} n
   * @param {'replayer'|'triager'|'fixer'|'gatekeeper'} stage
   * @returns {boolean}
   */
  stageDone(n, stage) {
    assertStage(stage);
    const record = this.state.issues[String(n)];
    if (!record || !record.stages || typeof record.stages !== 'object') return false;
    const entry = record.stages[stage];
    if (!entry || typeof entry !== 'object') return false;
    return entry.status === 'done' || entry.status === 'skipped';
  }

  /**
   * @returns {object[]}
   */
  all() {
    return Object.values(this.state.issues).map((r) => ({ ...r }));
  }

  /**
   * Tally records by verdict.
   * @returns {Record<string, number>}
   */
  counts() {
    const tally = {
      fixed: 0,
      'still-broken': 0,
      unclear: 0,
      'not-replayable': 0,
      'not-checked': 0,
    };
    for (const record of Object.values(this.state.issues)) {
      if (!record || typeof record !== 'object') continue;
      if (typeof record.verdict === 'string') {
        tally[record.verdict] = (tally[record.verdict] || 0) + 1;
      }
      if (record.status === 'not-replayable' || record.status === 'not-checked') {
        tally[record.status] = (tally[record.status] || 0) + 1;
      }
    }
    return tally;
  }
}

/**
 * Idempotency key for an issue attempt.
 * @param {number|string} n
 * @param {number|string} attempt
 * @returns {string}
 */
export function idempotencyKey(n, attempt) {
  return `${n}#${attempt}`;
}
