// Fake `gh` CLI shared by tests and the drill.
// Supports: pr create, pr list, pr ready, pr edit, pr close, issue list.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const command = `${args[0] || ''} ${args[1] || ''}`.trim();

function valueAfter(flag) {
  const index = args.indexOf(flag);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : undefined;
}

const requestedRepo = valueAfter('--repo') ?? valueAfter('-R');
const allowedRepo = process.env.FAKE_GH_ALLOWED_REPO || 'Techkeyy/prettier';
if (
  command.startsWith('pr ') &&
  requestedRepo !== undefined &&
  requestedRepo.toLowerCase() !== allowedRepo.toLowerCase()
) {
  process.stderr.write(`refusing to touch ${requestedRepo}: only ${allowedRepo} is allowed\n`);
  process.exit(2);
}

function stateDir() {
  const dir = process.env.FAKE_GH_DIR || path.join(os.tmpdir(), 'replay-fake-gh');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function recordsFile(dir) {
  return path.join(dir, 'gh.jsonl');
}

function readRecords(dir) {
  try {
    return fs
      .readFileSync(recordsFile(dir), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line))
      .filter((record) => record && typeof record === 'object');
  } catch {
    return [];
  }
}

function writeRecords(dir, records) {
  fs.mkdirSync(dir, { recursive: true });
  const text = records.map((record) => JSON.stringify(record)).join('\n');
  fs.writeFileSync(recordsFile(dir), text === '' ? '' : `${text}\n`, 'utf8');
}

function numericArg() {
  return args.slice(2).find((arg) => /^\d+$/.test(String(arg)));
}

function findRecord(records, number) {
  const repoFilter = requestedRepo;
  return (
    records.find((record) => {
      if (!record || Number(record.number) !== Number(number)) return false;
      if (repoFilter === undefined) return true;
      return String(record.repo || '').toLowerCase() === repoFilter.toLowerCase();
    }) || null
  );
}

if (command === 'pr create') {
  const dir = stateDir();
  const repo = requestedRepo || allowedRepo;
  const records = readRecords(dir);
  const counterFile = path.join(dir, 'pr-counter.txt');
  let previous = 0;
  try {
    previous = Number(fs.readFileSync(counterFile, 'utf8')) || 0;
  } catch {
    previous = records.reduce((max, record) => Math.max(max, Number(record.number) || 0), 0);
  }
  if (records.length > 0) {
    const maxExisting = records.reduce(
      (max, record) => Math.max(max, Number(record.number) || 0),
      0,
    );
    previous = Math.max(previous, maxExisting);
  }
  const number = previous + 1;
  fs.writeFileSync(counterFile, String(number), 'utf8');
  const url = `https://github.com/${repo}/pull/${number}`;
  const draft = args.includes('--draft');
  const record = {
    repo,
    base: valueAfter('--base') ?? null,
    head: valueAfter('--head') ?? null,
    title: valueAfter('--title') ?? null,
    body: valueAfter('--body') ?? null,
    url,
    number,
    state: 'open',
    draft,
    isDraft: draft,
    createdDraft: draft,
    ready: !draft,
  };
  records.push(record);
  writeRecords(dir, records);
  process.stdout.write(`${url}\n`);
  process.exit(0);
}

if (command === 'pr list') {
  const dir = stateDir();
  const records = readRecords(dir);
  let matches = records.filter((record) => record && typeof record === 'object');
  const head = valueAfter('--head');
  if (head) matches = matches.filter((record) => record.head === head);
  if (requestedRepo !== undefined) {
    matches = matches.filter(
      (record) => String(record.repo || '').toLowerCase() === requestedRepo.toLowerCase(),
    );
  }
  const stateArg = valueAfter('--state') || 'open';
  if (stateArg !== 'all') {
    matches = matches.filter((record) => (record.state || 'open') === stateArg);
  }
  const fieldsArg = valueAfter('--json');
  const fields = fieldsArg
    ? fieldsArg.split(',').map((field) => field.trim()).filter((field) => field !== '')
    : null;
  const output = matches.map((record) => {
    if (!fields) return record;
    const picked = {};
    for (const field of fields) {
      if (field === 'headRefName') {
        picked[field] = record.headRefName ?? record.head ?? null;
      } else if (field === 'isDraft') {
        picked[field] = record.isDraft ?? record.draft ?? false;
      } else {
        picked[field] = record[field] ?? null;
      }
    }
    return picked;
  });
  process.stdout.write(`${JSON.stringify(output)}\n`);
  process.exit(0);
}

if (command === 'pr ready') {
  const numberArg = numericArg();
  if (!numberArg) {
    process.stderr.write(`fake gh: missing pull request number: ${args.join(' ')}\n`);
    process.exit(1);
  }
  const dir = stateDir();
  const records = readRecords(dir);
  const record = findRecord(records, numberArg);
  if (!record) {
    process.stderr.write(`fake gh: pull request ${numberArg} not found\n`);
    process.exit(1);
  }
  record.draft = false;
  record.isDraft = false;
  record.ready = true;
  writeRecords(dir, records);
  process.stdout.write(`${record.url}\n`);
  process.exit(0);
}

if (command === 'pr edit') {
  const numberArg = numericArg();
  if (!numberArg) {
    process.stderr.write(`fake gh: missing pull request number: ${args.join(' ')}\n`);
    process.exit(1);
  }
  const dir = stateDir();
  const records = readRecords(dir);
  const record = findRecord(records, numberArg);
  if (!record) {
    process.stderr.write(`fake gh: pull request ${numberArg} not found\n`);
    process.exit(1);
  }
  const body = valueAfter('--body');
  if (body !== undefined) record.body = body;
  const title = valueAfter('--title');
  if (title !== undefined) record.title = title;
  writeRecords(dir, records);
  process.stdout.write(`${record.url}\n`);
  process.exit(0);
}

if (command === 'pr close') {
  const numberArg = numericArg();
  if (!numberArg) {
    process.stderr.write(`fake gh: missing pull request number: ${args.join(' ')}\n`);
    process.exit(1);
  }
  const dir = stateDir();
  const records = readRecords(dir);
  const record = findRecord(records, numberArg);
  if (!record) {
    process.stderr.write(`fake gh: pull request ${numberArg} not found\n`);
    process.exit(1);
  }
  record.state = 'closed';
  const comment = valueAfter('--comment');
  if (comment !== undefined) {
    record.closeComment = comment;
    record.comment = comment;
  }
  record.closedAt = new Date().toISOString();
  writeRecords(dir, records);
  process.stdout.write(`${record.url}\n`);
  process.exit(0);
}

if (command === 'issue list') {
  const issuesFile = process.env.REPLAY_ISSUES_FILE;
  if (!issuesFile) {
    process.stderr.write('REPLAY_ISSUES_FILE is not set\n');
    process.exit(1);
  }
  try {
    const contents = fs.readFileSync(issuesFile, 'utf8');
    process.stdout.write(contents.endsWith('\n') ? contents : `${contents}\n`);
    process.exit(0);
  } catch (err) {
    process.stderr.write(`cannot read ${issuesFile}: ${err.message}\n`);
    process.exit(1);
  }
}

process.stderr.write(`fake gh: unsupported command: ${args.join(' ')}\n`);
process.exit(1);
