import fs from 'node:fs';
import path from 'node:path';

function resolveNow(now) {
  if (typeof now !== 'function') return new Date();
  const value = now();
  if (value instanceof Date) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value);
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function clockOf(ts) {
  return ts.slice(11, 19);
}

/**
 * Create a logger writing human-readable and JSONL logs under <dir>/<night>/.
 * Human lines are `HH:MM:SS <agent> <message>` or `HH:MM:SS LEVEL <message>` in UTC;
 * extra fields go only to the JSONL twin, which keeps the full ISO `ts`.
 * @param {{dir?: string, night?: string, logName?: string, quiet?: boolean, now?: () => (Date|number|string)}} [options]
 * @returns {{path: string, jsonlPath: string, info: Function, warn: Function, error: Function, agent: Function}}
 */
export function createLogger({ dir, night, logName, quiet, now } = {}) {
  const baseDir = dir || 'runs';
  const day = night || resolveNow(now).toISOString().slice(0, 10);
  const name = logName || 'shift';
  const dayDir = path.join(baseDir, day);
  fs.mkdirSync(dayDir, { recursive: true });

  const logPath = path.join(dayDir, `${name}.log`);
  const jsonlPath = path.join(dayDir, `${name}.log.jsonl`);

  function appendLog(line, entry) {
    fs.appendFileSync(logPath, line + '\n');
    fs.appendFileSync(jsonlPath, JSON.stringify(entry) + '\n');
    if (!quiet) process.stdout.write(line + '\n');
  }

  function emit(level, msg, fields) {
    const ts = resolveNow(now).toISOString();
    const text = String(msg);
    const hasFields = fields && typeof fields === 'object' && Object.keys(fields).length > 0;
    const line = `${clockOf(ts)} ${level.toUpperCase()} ${text}`;
    const entry = hasFields ? { ...fields, ts, level, msg: text } : { ts, level, msg: text };
    appendLog(line, entry);
  }

  function emitAgent(agentName, msg, fields) {
    const ts = resolveNow(now).toISOString();
    const text = String(msg);
    const nameText = String(agentName);
    const hasFields = fields && typeof fields === 'object' && Object.keys(fields).length > 0;
    const line = `${clockOf(ts)} ${nameText} ${text}`;
    const entry = hasFields
      ? { ...fields, ts, agent: nameText, level: 'agent', msg: text }
      : { ts, agent: nameText, level: 'agent', msg: text };
    appendLog(line, entry);
  }

  return {
    path: logPath,
    jsonlPath,
    info(msg, fields) {
      emit('info', msg, fields);
    },
    warn(msg, fields) {
      emit('warn', msg, fields);
    },
    error(msg, fields) {
      emit('error', msg, fields);
    },
    agent(name, msg, fields) {
      emitAgent(name, msg, fields);
    },
  };
}
