// Fake `gh` CLI shared by tests and the drill.
// Supports: pr create, pr list, issue list.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);

function valueAfter(flag) {
  const index = args.indexOf(flag);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : undefined;
}

const allowedRepo = process.env.FAKE_GH_ALLOWED_REPO || 'Techkeyy/prettier';
const requestedRepo = valueAfter('-R');
if (requestedRepo !== undefined && requestedRepo.toLowerCase() !== allowedRepo.toLowerCase()) {
  process.stderr.write(`refusing to touch ${requestedRepo}: only ${allowedRepo} is allowed\n`);
  process.exit(2);
}

function stateDir() {
  const dir = process.env.FAKE_GH_DIR || path.join(os.tmpdir(), 'replay-fake-gh');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const command = `${args[0] || ''} ${args[1] || ''}`.trim();

if (command === 'pr create') {
  const dir = stateDir();
  const repo = requestedRepo || allowedRepo;
  const counterFile = path.join(dir, 'pr-counter.txt');
  let previous = 0;
  try {
    previous = Number(fs.readFileSync(counterFile, 'utf8')) || 0;
  } catch {
    previous = 0;
  }
  const number = previous + 1;
  fs.writeFileSync(counterFile, String(number), 'utf8');
  const url = `https://github.com/${repo}/pull/${number}`;
  const record = {
    repo,
    base: valueAfter('--base') ?? null,
    head: valueAfter('--head') ?? null,
    title: valueAfter('--title') ?? null,
    body: valueAfter('--body') ?? null,
    url,
    number,
  };
  fs.appendFileSync(path.join(dir, 'gh.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
  process.stdout.write(`${url}\n`);
  process.exit(0);
}

if (command === 'pr list') {
  process.stdout.write('[]\n');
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
