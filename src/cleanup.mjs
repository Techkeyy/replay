// Close draft PRs left open for issues whose gatekeeper gave up.
import { assertForkRepo, resolveCommand } from './config.mjs';
import { run as procRun } from './proc.mjs';
import { deleteRemoteBranch } from './gitops.mjs';
import { buildCloseComment } from './gatekeeper.mjs';

async function runGh({ config, args, run, cwd }) {
  const ghCmd =
    config.ghCmd && typeof config.ghCmd === 'object' && config.ghCmd.cmd
      ? config.ghCmd
      : resolveCommand(config.gh || 'gh');
  const prefix = Array.isArray(ghCmd.prefixArgs) ? ghCmd.prefixArgs : [];
  return run(ghCmd.cmd, [...prefix, ...args], { cwd, timeoutMs: 60000, env: process.env });
}

function ghDetail(result) {
  return String((result && (result.stderr || result.stdout)) || '').trim();
}

/**
 * List open draft PRs whose head branch is replay/<n> and whose ledger record
 * gave up, and (unless dryRun) close them and delete their remote branches.
 * @param {{config: object, ledger: object, dryRun?: boolean, run?: Function, log?: Function}} params
 * @returns {Promise<{selected: number, closed: number, failed: number}>}
 */
export async function runCleanup({
  config,
  ledger,
  dryRun = false,
  run = procRun,
  log = (line) => console.log(line),
} = {}) {
  assertForkRepo(config && config.fork, config);
  const cwd = config.forkDir;
  const list = await runGh({
    config,
    args: [
      'pr',
      'list',
      '--repo',
      config.fork,
      '--state',
      'open',
      '--json',
      'number,headRefName,isDraft,url',
      '--limit',
      '200',
    ],
    run,
    cwd,
  });
  if (!list || list.code !== 0) {
    const detail = ghDetail(list);
    throw new Error(
      `gh pr list failed (code ${list ? list.code : 'null'})${detail ? `: ${detail}` : ''}`,
    );
  }
  let entries;
  try {
    const text = String(list.stdout || '').trim();
    entries = text === '' ? [] : JSON.parse(text);
  } catch {
    entries = null;
  }
  if (!Array.isArray(entries)) {
    throw new Error('gh pr list returned invalid JSON');
  }

  const selected = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || entry.isDraft !== true) continue;
    const head = typeof entry.headRefName === 'string' ? entry.headRefName : '';
    const match = /^replay\/(\d+)$/.exec(head);
    if (!match) continue;
    const number = Number(match[1]);
    if (!Number.isInteger(number)) continue;
    const record =
      ledger && typeof ledger.get === 'function' ? ledger.get(number) : null;
    const gaveUp = Boolean(
      record &&
        (record.outcome === 'gave-up' ||
          (record.gatekeeper && record.gatekeeper.outcome === 'gave-up')),
    );
    if (!gaveUp) continue;
    const gk = record.gatekeeper && typeof record.gatekeeper === 'object' ? record.gatekeeper : {};
    const reason = gk.reason ?? record.reason ?? 'gave-up';
    selected.push({
      number,
      head,
      url: entry.url || `https://github.com/${config.fork}/pull/${number}`,
      reason,
      gateC: gk.gateC || null,
    });
  }

  if (dryRun) {
    for (const item of selected) {
      log(`would close #${item.number} ${item.url} (${item.head}): ${item.reason}`);
    }
    log(
      `cleanup: ${selected.length} draft PR${selected.length === 1 ? '' : 's'} would be closed (dry run)`,
    );
    return { selected: selected.length, closed: 0, failed: 0 };
  }

  let closed = 0;
  let failed = 0;
  for (const item of selected) {
    try {
      const comment = buildCloseComment(item.reason, item.gateC);
      const result = await runGh({
        config,
        args: [
          'pr',
          'close',
          String(item.number),
          '--repo',
          config.fork,
          '--comment',
          comment,
        ],
        run,
        cwd,
      });
      if (!result || result.code !== 0) {
        const detail = ghDetail(result);
        throw new Error(
          `gh pr close failed (code ${result ? result.code : 'null'})${detail ? `: ${detail}` : ''}`,
        );
      }
      await deleteRemoteBranch(config, item.number, { cwd: config.forkDir });
      closed += 1;
      log(`closed #${item.number} ${item.url} (${item.head}): ${item.reason}`);
    } catch (err) {
      failed += 1;
      log(`failed #${item.number}: ${err && err.message ? err.message : String(err)}`);
    }
  }
  log(`cleanup: ${closed} closed, ${failed} failed`);
  return { selected: selected.length, closed, failed };
}
