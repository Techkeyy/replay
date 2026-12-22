// Child process used by test/durability.test.mjs. Runs processIssue once for
// one issue from the fake world in the environment, so the parent can kill it
// mid-flight (SIGKILL) and verify resume in another process.
import fs from 'node:fs';
import { loadConfig } from '../../src/config.mjs';
import { Ledger } from '../../src/ledger.mjs';
import { createLogger } from '../../src/log.mjs';
import { createCrew } from '../../src/night.mjs';

const config = loadConfig(process.env);
const ledger = Ledger.load(config.stateDir);
const runsDir = process.env.REPLAY_TEST_RUNS_DIR;
const night = process.env.REPLAY_TEST_NIGHT || new Date().toISOString().slice(0, 10);
const log = createLogger({ dir: runsDir, night, quiet: true });
const issues = JSON.parse(fs.readFileSync(process.env.REPLAY_ISSUES_FILE, 'utf8'));
const issueNumber = Number(process.env.REPLAY_TEST_ISSUE || process.argv[2] || 1);
const rawIssue = issues.find((issue) => Number(issue.number) === issueNumber);
if (!rawIssue) throw new Error(`issue #${issueNumber} not found in ${process.env.REPLAY_ISSUES_FILE}`);
const crew = createCrew({
  config,
  ledger,
  log,
  env: process.env,
  ghIssues: issues,
  latestPrettier: {},
  night,
  runsDir,
});
const result = await crew.processIssue(rawIssue);
process.stdout.write(`${JSON.stringify(result)}\n`);
