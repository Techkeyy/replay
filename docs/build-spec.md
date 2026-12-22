# Replay: build spec (director → Tirion)

Every source file is written by Tirion. Sub-agents send Tirion one phase at a time, review the diff, and run the checks.

## Stack

- Node 22.18+ (laptop 24.14, VPS 22.23), ESM JavaScript (`.mjs`). No build step. Tests: `node --test`.
- Omega: `@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory` v1.9.0. **Never** install anything from the `@omega` scope. The cookbook imports `@omega/core`; map those imports to `@future-agi/omega-core`.
- Model for the Omega agents: DeepSeek through Omega's OpenAI-compatible provider (cookbook 04). Base URL `https://api.deepseek.com/v1`, key in `DEEPSEEK_API_KEY`.
- Fixer: the Tirion CLI (`tirion --prompt ... --mode build --format result-json --timeout N`), run as a supervised CLI subagent (cookbook 52).
- GitHub: `gh` CLI or REST with `GITHUB_TOKEN`. Read issues from `prettier/prettier`. Write branches and PRs **only** to `Techkeyy/prettier`.
- Playground decode: `lz-string` `decompressFromEncodedURIComponent(hash)` → `{ content, options }`.
- State: JSON files written atomically (temp file + rename) under `state/`. No native modules: they must work on Windows and on the 1-vCPU VPS.

## Folder layout

```
bin/replay.mjs            CLI: init | start | status | report | drill
src/clerk.mjs             fetch open issues, keep those with a playground link
src/playground.mjs        decode link, extract Input / Output / Second Output / Expected blocks
src/replayer.mjs          format with a given prettier (npm latest, npm next, or the fork's bin/prettier.cjs)
src/verdict.mjs           pure function → verdict object
src/fixer.mjs             build the Tirion prompt, run Tirion in the fork worktree, capture the result JSON
src/verifier.mjs          the 3 gates: expected output, folder tests, SonarQube gate
src/ledger.mjs            per-issue record, attempts, idempotency keys
src/night.mjs             Omega workflow definitions plus the night driver (resume logic)
src/reporter.mjs          morning-report.md + morning-report.html from the ledger; Reporter agent writes the 5-line intro only
src/log.mjs               timestamped JSONL log to runs/<night>/shift.log.jsonl plus a human runs/<night>/shift.log
test/*.test.mjs
runs/                     committed logs
state/                    gitignored (ledger, checkpoints)
```

## Verdicts (pure, deterministic)

Given the reporter's Output (O), Expected (E), optional Second Output (S), and the replay result R (plus R2 = format(R)):

| Condition | Verdict |
|---|---|
| R == E and R2 == R | `matches-expected` (reporter's expected output now appears) |
| R == O | `still-broken` |
| S present and R2 != R | `still-broken (unstable)`: an idempotency bug |
| Otherwise | `changed`: the Analyst agent looks at these |
| Replay threw | `error` (message kept) |
| No link, no decodable state, or no Output block | `not-replayable` |
| GitHub, npm or model unreachable | `not-checked` (**never** counted as fixed or broken) |

Comparisons trim the ends and normalise `\r\n`. Every verdict stores the prettier version, the options, the input hash, the outputs, and a playground link at that version.

## Fix eligibility (in this order)

1. Verdict `still-broken` on the fork's main.
2. Not labelled `status:needs discussion`, `type:intended` or `status:wontfix`. No open linked PR (`status:has pr`).
3. Expected block present.
4. Sort by the smallest line-diff between R and E, then the shortest input.

## Fixer → Verifier loop (per issue, at most 3 attempts)

1. Create a git worktree `replay/<issue>` from the fork's main.
2. Tirion prompt: issue URL, repro command, current output, expected output, why. Rules: minimal change, add a regression test folder under `tests/format/<lang>/...` with snapshots, do not commit.
3. **Verifier gate A:** the fork's `bin/prettier.cjs` on the input gives exactly E, and formatting E again gives E.
4. **Verifier gate B:** `corepack yarn jest <new test folder> <parent folder> --maxWorkers=1` passes. Any existing snapshot that changed outside the new folder means fail.
5. **Verifier gate C (SonarQube):** commit, push the branch to Techkeyy/prettier, and open a **draft** PR against the fork's main titled `[replay] fix #<n>: ...`. Poll the SonarQube Cloud API (`api/qualitygates/project_status?projectKey=<fork key>&pullRequest=<pr>`) until there is a result or a 20 min timeout. Pass means the PR gets the label `replay:gate-passed`. Fail or timeout means the PR is closed with a comment saying why, and the attempt is recorded as failed.
6. If A or B fails, the failure output goes back to Tirion (attempt 2 and 3 use `--resume <session>`). After 3 failures: `gave-up`, and the worktree is removed.

Nothing ever goes to upstream prettier/prettier.

## Omega roles and handoffs

| Role | Kind | Hands to |
|---|---|---|
| Clerk | toolStep | Replayer (queue) |
| Replayer | toolStep (npm latest plus fork main) | Analyst (changed) / Fixer (eligible still-broken) / Ledger |
| Analyst | agentStep (DeepSeek) | Ledger: label `toward-expected` / `unrelated-drift` / `new-break`, one sentence citing the diff |
| Fixer | toolStep wrapping the Tirion CLI subagent | Verifier |
| Verifier | toolStep | Fixer (retry) / Ledger |
| Reporter | agentStep (DeepSeek) | morning report; numbers come only from the ledger |

## Durability (the pull-the-plug test)

- One Omega workflow run per issue: `input → replay → analyse? → fix → verify → record`. A checkpoint after every superstep is written atomically to `state/checkpoints/<issue>.json` **before** the next step starts (cookbook 39 `onEvent`).
- Ledger first: on start, issues whose ledger entry is final are skipped. An issue with a checkpoint resumes from it (`runner.resume`).
- Idempotency key `<issue>#<attempt>`. A Tirion attempt that was in flight when the process died is re-run **once**, and the log says `re-running attempt N (was in flight at crash)`. A branch or PR is never created twice: check the remote first.
- Set up Omega's durable tool journal if the API offers it (see the `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT` warning docs). Otherwise rely on the ledger and the idempotency keys, and disclose it.
- `replay drill`: starts a night, waits until a Tirion attempt is running, sends SIGKILL (on Windows: `taskkill /F /T`), restarts, and asserts that finished issues were not redone.

## Night driver

- `replay start [--hours 6.5] [--max-issues N]` runs until the queue is empty or the time is up. Between fix attempts it sleeps a configurable cool-down (VPS: 60 s) so the 1-vCPU host never stays at 100% CPU. Jest uses `--maxWorkers=1` and runs under `nice -n 10` on Linux.
- After every issue it writes the morning report, so the report is always current even if the night is killed.
- Log lines are human readable, for example `02:14:07 replayer #18653 still-broken (3.10.3 and main)`.

## Morning report (bonus prize)

- Short and honest: counts, fixes ready for review with links, attempts thrown away and why, crashes and resumes, things not checked tonight, and what needs the maintainer.
- Every line links to its evidence: the playground link at that version, the PR, the log line.

## Tests required

1. Unit: playground decode, block extraction (including `<!-- prettier-ignore -->` lines), and every verdict row.
2. Ledger: atomic write; skip-finished; idempotency.
3. Durability: crash mid-workflow → resume runs only the remaining steps (scripted model, no network).
4. Verifier: gate A fail → no push. Gate B fail → no push. Gate C fail → PR closed. Fakes for gh, sonar and jest.
5. Silence: GitHub down → `not-checked`, never `matches-expected`.
