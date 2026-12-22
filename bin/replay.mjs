#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { Ledger } from '../src/ledger.mjs';
import { createLogger } from '../src/log.mjs';
import { fetchOpenIssues, NotCheckedError } from '../src/clerk.mjs';
import { replayIssue } from '../src/replayer.mjs';
import { computeCounts, writeReports } from '../src/reporter.mjs';
import { TOOL_JOURNAL_STATUS, planNightQueue, runNight } from '../src/night.mjs';
import { runDrill } from '../src/drill.mjs';
import { runCleanup } from '../src/cleanup.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load the repo-root .env for the CLI start/report paths only. Existing
// environment variables always win, REPLAY_NO_DOTENV=1 skips it, and values
// are never logged.
function loadDotEnv() {
  if (String(process.env.REPLAY_NO_DOTENV) === '1') return;
  const envFile = path.join(REPO_ROOT, '.env');
  if (!fs.existsSync(envFile)) return;
  const previous = new Map(Object.entries(process.env));
  try {
    process.loadEnvFile(envFile);
  } catch {
    return;
  }
  for (const [key, value] of previous) {
    if (process.env[key] !== value) process.env[key] = value;
  }
}

function readJsonIfExists(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const USAGE = `Usage: replay <command> [options]

Commands:
  init                                             Show the environment variables Replay reads
  start [--hours 6.5] [--max-issues N] [--cooldown-sec 60] [--max-workers N]
                                                   Run a night
  status                                           Show the current night, progress, counts, queue and logs
  report [--night YYYY-MM-DD] [--runs-dir DIR]     Write runs/<night>/morning-report.md, .html and -full.md
  scan [--limit N] [--prettier-path P] [--force]   Replay open issues and record verdicts
  drill [--issues N]                               Pull-the-plug test: kill a night mid-Tirion, restart it, check no redo
  cleanup [--dry-run]                              Close draft PRs left open for gave-up issues and delete their branches

Environment:
  REPLAY_FORK_DIR=dir            Fork checkout
  REPLAY_FORK=owner/name         Fork repo (default: Techkeyy/prettier)
  REPLAY_STATE_DIR=dir           State directory (default: state)
  REPLAY_RUNS_DIR=dir            Runs directory (default: runs)
  REPLAY_COOLDOWN_SEC=N          Cool-down between Tirion attempts (default: 60)
  REPLAY_MAX_WORKERS=N           Max Jest workers (default: 1)
  REPLAY_HEARTBEAT_SEC=N         Heartbeat interval (default: 600)
  REPLAY_NO_DOTENV=1             Do not load the repo-root .env
  REPLAY_ISSUES_FILE=path.json   Replay issues from this JSON array instead of gh
  REPLAY_GH_BIN=path             gh binary (default: gh)
  SONAR_TOKEN, SONAR_FORK_PROJECT, SONAR_HOST_URL
  DEEPSEEK_API_KEY
  GITHUB auth through gh
`;

async function loadIssuesFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new NotCheckedError(`cannot read issues file ${file}: ${err.message}`, { cause: err });
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new NotCheckedError(`issues file ${file} is not valid JSON: ${err.message}`, { cause: err });
  }
  if (!Array.isArray(parsed)) {
    throw new NotCheckedError(`issues file ${file} must contain a JSON array`);
  }
  return parsed;
}

function parseScanArgs(args) {
  const opts = { limit: undefined, prettierPath: undefined, force: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--limit' || arg.startsWith('--limit=')) {
      const value = arg.includes('=') ? arg.slice('--limit='.length) : args[++i];
      if (value === undefined || !/^\d+$/.test(String(value)) || Number(value) <= 0) {
        return { error: 'invalid --limit value' };
      }
      opts.limit = Number(value);
    } else if (arg === '--prettier-path' || arg.startsWith('--prettier-path=')) {
      const value = arg.includes('=') ? arg.slice('--prettier-path='.length) : args[++i];
      if (value === undefined || value === '') {
        return { error: 'invalid --prettier-path value' };
      }
      opts.prettierPath = value;
    } else {
      return { error: `unknown argument: ${arg}` };
    }
  }
  return opts;
}

async function defaultPrettierVersion() {
  try {
    const mod = await import('prettier');
    const formatter = mod.default && mod.default.version ? mod.default : mod;
    return formatter.version || null;
  } catch {
    return null;
  }
}

async function runScan(args) {
  const parsedArgs = parseScanArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }

  const config = loadConfig(process.env);
  const ledger = Ledger.load(config.stateDir);
  const logger = createLogger({ dir: config.runsDir, logName: 'scan' });

  let rawIssues;
  try {
    rawIssues = process.env.REPLAY_ISSUES_FILE
      ? await loadIssuesFile(process.env.REPLAY_ISSUES_FILE)
      : await fetchOpenIssues(
          parsedArgs.limit !== undefined ? { limit: parsedArgs.limit } : {},
        );
  } catch (err) {
    if (err instanceof NotCheckedError || (err && err.name === 'NotCheckedError')) {
      const reason = err.message;
      logger.error(`not-checked: ${reason}`);
      console.log(`not-checked: ${reason}`);
      process.exitCode = 3;
      return;
    }
    throw err;
  }

  const selected =
    parsedArgs.limit !== undefined ? rawIssues.slice(0, parsedArgs.limit) : rawIssues;

  let prettierVersion = null;

  for (const rawIssue of selected) {
    const n = rawIssue.number;
    if (ledger.stageDone(n, 'replayer') && !parsedArgs.force) {
      logger.agent('replayer', `#${n} skipped (already done)`);
      continue;
    }

    const outcome = await replayIssue(rawIssue, {
      latest: parsedArgs.prettierPath ? { prettierPath: parsedArgs.prettierPath } : {},
    });

    if (outcome.notReplayable) {
      ledger.upsert(n, outcome.record);
      ledger.setStage(n, 'replayer', 'skipped', outcome.record.reason);
      logger.agent('replayer', `#${n} ${outcome.label}`);
      continue;
    }

    if (outcome.version) prettierVersion = outcome.version;
    ledger.upsert(n, outcome.record);
    ledger.setStage(n, 'replayer', 'done');
    logger.agent('replayer', `#${n} ${outcome.label} (prettier ${outcome.version})`);
  }

  const counts = ledger.counts();
  const unstable = ledger
    .all()
    .filter((r) => r && r.verdict === 'still-broken' && r.unstable === true).length;
  if (!prettierVersion) prettierVersion = await defaultPrettierVersion();

  console.log('');
  console.log('Summary');
  console.log(`  fixed: ${counts.fixed}`);
  console.log(`  still-broken: ${counts['still-broken']} (unstable: ${unstable})`);
  console.log(`  unclear: ${counts.unclear}`);
  console.log(`  not-replayable: ${counts['not-replayable']}`);
  console.log(`  not-checked: ${counts['not-checked']}`);
  console.log(`  prettier: ${prettierVersion || 'unknown'}`);
  console.log(`  ledger: ${ledger.path}`);
  console.log(`  log: ${logger.path}`);
}

function parseReportArgs(args) {
  const opts = {
    night: undefined,
    runsDir: undefined,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--night' || arg.startsWith('--night=')) {
      const value = arg.includes('=') ? arg.slice('--night='.length) : args[++i];
      if (value === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
        return { error: 'invalid --night value (expected YYYY-MM-DD)' };
      }
      opts.night = String(value);
    } else if (arg === '--runs-dir' || arg.startsWith('--runs-dir=')) {
      const value = arg.includes('=') ? arg.slice('--runs-dir='.length) : args[++i];
      if (value === undefined || String(value).trim() === '') {
        return { error: 'invalid --runs-dir value' };
      }
      opts.runsDir = String(value);
    } else {
      return { error: `unknown argument: ${arg}` };
    }
  }
  return opts;
}

function parseStartArgs(args) {
  const opts = {
    hours: 6.5,
    maxIssues: undefined,
    cooldownSec: undefined,
    maxWorkers: undefined,
  };
  function valueFor(arg, name, index) {
    if (arg.includes('=')) return { value: arg.slice(name.length + 1), next: index };
    if (index + 1 >= args.length) return { value: undefined, next: index };
    return { value: args[index + 1], next: index + 1 };
  }
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === '--hours' || arg.startsWith('--hours=')) {
      const got = valueFor(arg, '--hours', i);
      const value = Number(got.value);
      if (got.value === undefined || !Number.isFinite(value) || value < 0) {
        return { error: 'invalid --hours value' };
      }
      opts.hours = value;
      i = got.next + 1;
    } else if (arg === '--max-issues' || arg.startsWith('--max-issues=')) {
      const got = valueFor(arg, '--max-issues', i);
      if (got.value === undefined || !/^\d+$/.test(String(got.value)) || Number(got.value) <= 0) {
        return { error: 'invalid --max-issues value' };
      }
      opts.maxIssues = Number(got.value);
      i = got.next + 1;
    } else if (arg === '--cooldown-sec' || arg.startsWith('--cooldown-sec=')) {
      const got = valueFor(arg, '--cooldown-sec', i);
      const value = Number(got.value);
      if (got.value === undefined || !Number.isFinite(value) || value < 0) {
        return { error: 'invalid --cooldown-sec value' };
      }
      opts.cooldownSec = value;
      i = got.next + 1;
    } else if (arg === '--max-workers' || arg.startsWith('--max-workers=')) {
      const got = valueFor(arg, '--max-workers', i);
      if (got.value === undefined || !/^\d+$/.test(String(got.value)) || Number(got.value) <= 0) {
        return { error: 'invalid --max-workers value' };
      }
      opts.maxWorkers = Number(got.value);
      i = got.next + 1;
    } else {
      return { error: `unknown argument: ${arg}` };
    }
  }
  return opts;
}

async function runStart(args) {
  loadDotEnv();
  const parsedArgs = parseStartArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const config = loadConfig(process.env);
  const result = await runNight({
    config,
    env: process.env,
    hours: parsedArgs.hours,
    maxIssues: parsedArgs.maxIssues,
    cooldownSec: parsedArgs.cooldownSec,
    maxWorkers: parsedArgs.maxWorkers,
  });
  process.exitCode = result.exitCode;
}

function parseDrillArgs(args) {
  const opts = { issues: 3 };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--issues' || arg.startsWith('--issues=')) {
      const value = arg.includes('=') ? arg.slice('--issues='.length) : args[++i];
      if (value === undefined || !/^\d+$/.test(String(value)) || Number(value) <= 0) {
        return { error: 'invalid --issues value' };
      }
      opts.issues = Number(value);
    } else {
      return { error: `unknown argument: ${arg}` };
    }
  }
  return opts;
}

function parseCleanupArgs(args) {
  const opts = { dryRun: false };
  for (const arg of args) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else {
      return { error: `unknown argument: ${arg}` };
    }
  }
  return opts;
}

async function runCleanupCommand(args) {
  loadDotEnv();
  const parsedArgs = parseCleanupArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const config = loadConfig(process.env);
  const ledger = Ledger.load(config.stateDir);
  const result = await runCleanup({ config, ledger, dryRun: parsedArgs.dryRun });
  if (result.failed > 0) process.exitCode = 1;
}

async function runDrillCommand(args) {
  const parsedArgs = parseDrillArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const result = await runDrill({ issues: parsedArgs.issues });
  process.exitCode = result.ok ? 0 : 1;
}

function parseStatusArgs(args) {
  if (args.length > 0) return { error: `unknown argument: ${args[0]}` };
  return {};
}

async function runStatus(args) {
  const parsedArgs = parseStatusArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const config = loadConfig(process.env);
  const stateDir = config.stateDir || 'state';
  const runsDir = config.runsDir || 'runs';
  const nightState = readJsonIfExists(path.join(stateDir, 'night.json'));
  if (!nightState || typeof nightState !== 'object') {
    console.log('no night yet');
    return;
  }
  const night = typeof nightState.night === 'string' ? nightState.night : 'unknown';
  const progress = readJsonIfExists(path.join(stateDir, 'progress.json')) || {};
  const updatedMs = Date.parse(progress.updatedAt || progress.since || '');
  const fresh = Number.isFinite(updatedMs) && Date.now() - updatedMs <= 15 * 60 * 1000;
  const running = nightState.finished !== true && fresh;

  console.log(`night: ${night}`);
  console.log(`running: ${running ? 'yes' : 'no'}`);
  console.log(`finished: ${nightState.finished === true ? 'yes' : 'no'}`);
  if (progress.n !== undefined && progress.n !== null) {
    let detail = `issue #${progress.n}`;
    if (progress.role !== undefined && progress.role !== null) detail += `, ${progress.role}`;
    if (progress.attempt !== undefined && progress.attempt !== null) {
      detail += ` attempt ${progress.attempt}`;
    }
    const sinceMs = Date.parse(progress.since || progress.updatedAt || '');
    if (Number.isFinite(sinceMs)) {
      const seconds = Math.max(0, Math.floor((Date.now() - sinceMs) / 1000));
      const minutes = Math.floor(seconds / 60);
      detail += minutes > 0 ? `, for ${minutes} min` : `, for ${seconds} s`;
    }
    console.log(`current: ${detail}`);
  } else {
    console.log('current: idle');
  }

  const ledger = Ledger.load(stateDir);
  const counts = computeCounts(ledger);
  console.log(
    `counts: replayed=${counts.replayed} fixed=${counts.fixedSinceReported} still-broken=${counts.stillBroken} unclear=${counts.unclear} not-replayable=${counts.notReplayable} not-checked=${counts.notChecked} fixes-attempted=${counts.fixesAttempted} passed-all-gates=${counts.passedAllGates} prs-opened=${counts.prsOpened} gave-up=${counts.gaveUp}`,
  );

  const cached = readJsonIfExists(path.join(stateDir, 'issues-cache.json'));
  const issuesByNumber = new Map();
  if (Array.isArray(cached)) {
    for (const issue of cached) {
      if (!issue || typeof issue !== 'object') continue;
      if (issue.number === undefined || issue.number === null) continue;
      issuesByNumber.set(String(issue.number), issue);
    }
  }
  let queueSize = planNightQueue({ ledger, stateDir, issuesByNumber }).length;
  if (issuesByNumber.size === 0) {
    queueSize = ledger.all().filter((record) => record && record.final !== true).length;
  }
  console.log(`queue: ${queueSize}`);

  const logPath = path.join(runsDir, String(night), 'shift.log');
  let lines = [];
  try {
    lines = fs
      .readFileSync(logPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '');
  } catch {
    lines = [];
  }
  console.log('last log lines:');
  if (lines.length === 0) {
    console.log('  (none)');
  } else {
    for (const line of lines.slice(-5)) console.log(`  ${line}`);
  }
  console.log(`report: ${path.join(runsDir, String(night), 'morning-report.md')}`);
  console.log(`report: ${path.join(runsDir, String(night), 'morning-report.html')}`);
}

function runInit() {
  console.log('Replay environment variables:');
  console.log('  REPLAY_FORK_DIR       path to the fork checkout');
  console.log('  REPLAY_FORK           fork repo (default Techkeyy/prettier)');
  console.log('  SONAR_TOKEN           SonarQube token');
  console.log('  SONAR_FORK_PROJECT    SonarQube fork project key');
  console.log('  DEEPSEEK_API_KEY      DeepSeek key for the notes model (optional)');
  console.log('  GITHUB auth through gh  run `gh auth login` (or set GITHUB_TOKEN)');
}

async function runReport(args) {
  loadDotEnv();
  const parsedArgs = parseReportArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const config = loadConfig(process.env);
  const runsDir = parsedArgs.runsDir || config.runsDir || 'runs';
  const stateDir = config.stateDir || 'state';
  let night = parsedArgs.night;
  if (!night) {
    const nightState = readJsonIfExists(path.join(stateDir, 'night.json'));
    if (nightState && typeof nightState.night === 'string') night = nightState.night;
  }
  if (!night) {
    try {
      const entries = fs
        .readdirSync(runsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
        .map((entry) => entry.name)
        .sort()
        .reverse();
      if (entries.length > 0) night = entries[0];
    } catch {
      // no runs directory yet
    }
  }
  if (!night) {
    console.error('no nights found');
    process.exitCode = 1;
    return;
  }
  const ledger = Ledger.load(stateDir);
  const result = await writeReports({ runsDir, night, ledger, toolJournal: TOOL_JOURNAL_STATUS });
  console.log(`report: ${result.mdPath}`);
  console.log(`report: ${result.htmlPath}`);
  console.log(`report: ${result.fullMdPath}`);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command) {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  if (command === 'scan') {
    await runScan(args.slice(1));
    return;
  }
  if (command === 'report') {
    await runReport(args.slice(1));
    return;
  }
  if (command === 'start') {
    await runStart(args.slice(1));
    return;
  }
  if (command === 'status') {
    await runStatus(args.slice(1));
    return;
  }
  if (command === 'init') {
    runInit();
    return;
  }
  if (command === 'drill') {
    await runDrillCommand(args.slice(1));
    return;
  }
  if (command === 'cleanup') {
    await runCleanupCommand(args.slice(1));
    return;
  }
  console.log(`Unknown command: ${command}`);
  console.log(USAGE);
  process.exitCode = 2;
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
});
