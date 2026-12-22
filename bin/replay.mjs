#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Ledger } from '../src/ledger.mjs';
import { createLogger } from '../src/log.mjs';
import { fetchOpenIssues, keepWithPlaygroundLink, NotCheckedError } from '../src/clerk.mjs';
import { parseIssue } from '../src/playground.mjs';
import { replay } from '../src/replayer.mjs';
import { computeVerdict } from '../src/verdict.mjs';

const USAGE = `Usage: replay <command> [options]

Commands:
  scan [--limit N] [--prettier-path P] [--force]   Replay open issues and record verdicts
  init | start | status | report | drill            Not implemented in phase 1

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

function inputHash(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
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
  const linked = keepWithPlaygroundLink(selected);
  const linkedByNumber = new Map(linked.map((p) => [String(p.number), p]));

  let prettierVersion = null;

  for (const rawIssue of selected) {
    const n = rawIssue.number;
    if (ledger.stageDone(n, 'replayer') && !parsedArgs.force) {
      logger.agent('replayer', `#${n} skipped (already done)`);
      continue;
    }

    const parsed = linkedByNumber.get(String(n)) || parseIssue(rawIssue);
    let notReplayableReason = null;
    if (!parsed.link) {
      notReplayableReason = 'no playground link';
    } else if (!parsed.state) {
      notReplayableReason = 'no decodable state';
    } else if (
      (parsed.output === null || parsed.output === undefined) &&
      (parsed.expected === null || parsed.expected === undefined)
    ) {
      notReplayableReason = 'no Output or Expected block';
    }

    if (notReplayableReason) {
      ledger.upsert(n, {
        status: 'not-replayable',
        reason: notReplayableReason,
        title: rawIssue.title ?? null,
        labels: parsed.labels,
        playgroundLink: parsed.link ?? null,
      });
      ledger.setStage(n, 'replayer', 'skipped', notReplayableReason);
      logger.agent('replayer', `#${n} not-replayable (${notReplayableReason})`);
      continue;
    }

    const result = await replay({
      state: parsed.state,
      ...(parsedArgs.prettierPath ? { prettierPath: parsedArgs.prettierPath } : {}),
    });
    if (result.version) prettierVersion = result.version;

    const verdict = computeVerdict({
      output: parsed.output,
      expected: parsed.expected,
      secondOutput: parsed.secondOutput,
      replay: result,
    });

    const record = {
      status: verdict.status || verdict.verdict,
      prettierVersion: result.version,
      options: parsed.state.options,
      inputHash: inputHash(parsed.state.content),
      output: parsed.output,
      expected: parsed.expected,
      secondOutput: parsed.secondOutput,
      replayOutput: result.output,
      replaySecond: result.secondOutput,
      playgroundLink: parsed.link,
      labels: parsed.labels,
      title: rawIssue.title ?? null,
    };

    if (verdict.verdict) {
      record.verdict = verdict.verdict;
      if (verdict.reason !== undefined) record.reason = verdict.reason;
      if (verdict.unstable) record.unstable = verdict.unstable;
      if (verdict.message !== undefined) record.message = verdict.message;
    } else if (verdict.reason !== undefined) {
      record.reason = verdict.reason;
    }

    ledger.upsert(n, record);
    ledger.setStage(n, 'replayer', 'done');

    const label = verdict.verdict || verdict.status;
    logger.agent('replayer', `#${n} ${label} (prettier ${result.version})`);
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
  if (['init', 'start', 'status', 'report', 'drill'].includes(command)) {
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
