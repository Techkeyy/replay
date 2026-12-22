#!/usr/bin/env node
import fs from 'node:fs';
import { Ledger } from '../src/ledger.mjs';
import { createLogger } from '../src/log.mjs';
import { fetchOpenIssues, NotCheckedError } from '../src/clerk.mjs';
import { replayIssue } from '../src/replayer.mjs';
import { writeReports } from '../src/reporter.mjs';

const USAGE = `Usage: replay <command> [options]

Commands:
  scan [--limit N] [--prettier-path P] [--force]   Replay open issues and record verdicts
  report [--night YYYY-MM-DD] [--runs-dir DIR]     Write runs/<night>/morning-report.md and .html
  init | start | status | drill                     Not implemented in phase 1

Environment:
  REPLAY_ISSUES_FILE=path.json   Replay issues from this JSON array instead of gh
  REPLAY_GH_BIN=path             gh binary (default: gh)
  REPLAY_STATE_DIR=dir           State directory (default: state)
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

  const ledger = Ledger.load();
  const logger = createLogger({ dir: 'runs', logName: 'scan' });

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
    night: new Date().toISOString().slice(0, 10),
    runsDir: 'runs',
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

async function runReport(args) {
  const parsedArgs = parseReportArgs(args);
  if (parsedArgs.error) {
    console.error(parsedArgs.error);
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const ledger = Ledger.load();
  const result = await writeReports({
    runsDir: parsedArgs.runsDir,
    night: parsedArgs.night,
    ledger,
  });
  console.log(`report: ${result.mdPath}`);
  console.log(`report: ${result.htmlPath}`);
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
  if (['init', 'start', 'status', 'drill'].includes(command)) {
    console.log('not implemented in phase 1');
    process.exitCode = 2;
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
