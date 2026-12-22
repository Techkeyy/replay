// Fake Tirion CLI for tests and `replay drill`.
// Accepts the real flags we pass (--prompt, --mode, --format, --timeout, --resume)
// and prints the result-json shape on stdout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
function argValue(name) {
  const index = args.indexOf(name);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : undefined;
}

const resume = argValue('--resume');
const mode = process.env.FAKE_TIRION_MODE || 'fix';
const stateDir = process.env.FAKE_TIRION_DIR || path.join(os.tmpdir(), 'replay-fake-tirion');
fs.mkdirSync(stateDir, { recursive: true });

// A small counter file lets tests and the drill see how often Tirion ran.
const counterFile = path.join(stateDir, 'counter.txt');
let counter = 0;
try {
  counter = Number(fs.readFileSync(counterFile, 'utf8')) || 0;
} catch {
  counter = 0;
}
counter += 1;
fs.writeFileSync(counterFile, String(counter), 'utf8');

// Sleep on a chosen invocation so tests and the drill can kill a running attempt.
// FAKE_TIRION_SLEEP_ON_CALL selects the invocation number (default off).
// FAKE_TIRION_SLEEP_MS_FIRST still works and is the same as sleeping on call 1.
const rawSleepOn = process.env.FAKE_TIRION_SLEEP_ON_CALL;
const hasSleepOnCall =
  rawSleepOn !== undefined && rawSleepOn !== null && String(rawSleepOn).trim() !== '';
const msFirst = Number(process.env.FAKE_TIRION_SLEEP_MS_FIRST || 0);
let sleepOnCall = hasSleepOnCall ? Number(rawSleepOn) : 0;
if (!hasSleepOnCall && Number.isFinite(msFirst) && msFirst > 0) sleepOnCall = 1;
const rawSleepMs = process.env.FAKE_TIRION_SLEEP_MS;
const sleepMs = Number(
  rawSleepMs !== undefined && rawSleepMs !== null && String(rawSleepMs).trim() !== ''
    ? rawSleepMs
    : process.env.FAKE_TIRION_SLEEP_MS_FIRST || 0,
);
if (counter === sleepOnCall && Number.isFinite(sleepMs) && sleepMs > 0) {
  await new Promise((resolve) => setTimeout(resolve, sleepMs));
}

const cwd = process.cwd();
const parsedFixAt = Number(process.env.FAKE_TIRION_FIX_AT);
const fixAt = Number.isFinite(parsedFixAt) && parsedFixAt > 0 ? parsedFixAt : 1;

const rawNoChangeFrom = process.env.FAKE_TIRION_NOCHANGE_FROM;
const noChangeFrom = Number(rawNoChangeFrom);
const forceNoChange =
  rawNoChangeFrom !== undefined &&
  rawNoChangeFrom !== null &&
  String(rawNoChangeFrom).trim() !== '' &&
  Number.isFinite(noChangeFrom) &&
  noChangeFrom > 0 &&
  counter >= noChangeFrom;

if (mode === 'fix' && !forceNoChange) {
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  if (counter >= fixAt) {
    fs.writeFileSync(path.join(cwd, 'src', 'fake-fix.txt'), 'fake fix\n', 'utf8');
    fs.writeFileSync(
      path.join(cwd, 'src', `fake-attempt-${counter}.txt`),
      `fix call ${counter}\n`,
      'utf8',
    );
    fs.writeFileSync(path.join(cwd, 'src', '.fixed'), 'fixed\n', 'utf8');
    const editFile = process.env.FAKE_TIRION_EDIT_FILE;
    if (typeof editFile === 'string' && editFile.trim() !== '') {
      const target = path.resolve(cwd, editFile);
      const backupDir = path.join(stateDir, 'edit-backup');
      fs.mkdirSync(backupDir, { recursive: true });
      const backupFile = path.join(backupDir, editFile.replace(/[\\/]/g, '__'));
      if (counter === 1) {
        let original = null;
        try {
          original = fs.readFileSync(target, 'utf8');
        } catch {
          original = null;
        }
        fs.writeFileSync(backupFile, original === null ? '\u0000MISSING' : original, 'utf8');
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(
          target,
          original === null ? 'edited\n' : `${original}\n// fake tirion edit\n`,
          'utf8',
        );
      } else {
        try {
          const saved = fs.readFileSync(backupFile, 'utf8');
          if (saved === '\u0000MISSING') fs.rmSync(target, { force: true });
          else fs.writeFileSync(target, saved, 'utf8');
        } catch {
          // nothing to restore
        }
      }
    }
  } else {
    fs.writeFileSync(path.join(cwd, 'src', 'fake-wip.txt'), `wip call ${counter}\n`, 'utf8');
  }
}
// 'nochange' writes nothing; 'fail' writes nothing and reports an error.

const sessionId = resume || `sess_fake_${counter}`;
const result = {
  schema_version: 1,
  session_id: sessionId,
  exit_classification: mode === 'fail' ? 'error' : 'success',
  final_text: mode === 'fail' ? 'fake tirion failure' : `fake tirion ${mode} (call ${counter})`,
  usage: { turn: { estimated_usd_micros: 1000 } },
};
process.stdout.write(`${JSON.stringify(result)}\n`);
if (mode === 'fail') process.exitCode = 1;
