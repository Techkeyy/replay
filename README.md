# Replay

Replay works through Prettier's open bug reports overnight, re-runs each reporter's playground link, has Tirion fix the ones that are still broken, and keeps a fix only if it passes three gates.

**[34 gated PRs on my Prettier fork](https://github.com/Techkeyy/prettier/pulls?q=is%3Apr+is%3Aopen+-is%3Adraft)** · **[The night's log](runs/2026-12-22/shift.log)** · **[Morning report](runs/2026-12-22/morning-report.md)** · **[Pull-the-plug recording](docs/evidence/kill-resume.cast)** · [Every Tirion session](docs/tirion-sessions.md)

Open-source projects carry hundreds of bug reports that nobody has looked at in months. Many have been fixed by accident. Others are still broken but sit there because reproducing them takes an hour. A maintainer opening the tracker on a Monday asks:

> *"Which of these 1,100 issues are still real, and is there a fix for any of them I can actually trust?"*

Replay answers that while you sleep. In the morning you get one report: what's already fixed, what's still broken, and a short list of pull requests that passed the reporter's expected output, Prettier's own test suite, and SonarQube.

<sub>Built for the WeMakeDevs Night Shift hackathon (Sonar + Future AGI). Solo entry.</sub>

---

## The night, in numbers

One unattended run on a 1 vCPU VPS, 13:32 to 20:04 UTC on 2026-12-22 (6.5 hours, ended on its timer):

| | |
|---|---:|
| Bug reports in the ledger | 1,145 |
| Had a playground link Replay could re-run | 688 |
| Already fixed in Prettier 3.10.3 since they were reported | 11 |
| Still broken | 324 |
| Unclear (the report doesn't pin down the correct output, or the generated test already passes), nothing attempted | 353 |
| Fixes Tirion attempted during the night | 48 |
| **Passed all three gates, PR opened on the fork** | **32** |
| Thrown away by the Gatekeeper (a draft PR, if one was opened, is closed) | 16 |
| Restarts | 1 (the deliberate kill below) |
| Tirion spend for the whole ledger (71 attempts) | $1.73 |

The [morning report](runs/2026-12-22/morning-report.md) counts the whole ledger, including the trial run before the night, which is why it says 33 PRs and 18 given up. The fork shows 34 ready PRs: those 33 plus [#3](https://github.com/Techkeyy/prettier/pull/3), which passed every gate in the trial run before the night's Triager re-marked its issue as unclear. Every count above comes from [shift.log](runs/2026-12-22/shift.log) or the report.

**Zero pull requests, issues or comments went to prettier/prettier.** Every PR is on [Techkeyy/prettier](https://github.com/Techkeyy/prettier). The code refuses any other target before it calls `gh` (see "How I tried to break it").

---

## Why this exists

Bug trackers have triage bots that label and close stale issues. Coding agents can write a patch if you hand them one issue. Nothing in between does the boring middle: re-check every old report against today's code, then decide whether an agent's patch is good enough to show a human.

```
  1,145 open reports
        |
   REPLAYER   re-run the playground link on Prettier 3.10.3
        |         |-- output now matches what the reporter wanted --> "fixed since reported"
        |         |-- can't tell --------------------------------------> "unclear" (no attempt)
        v
   TRIAGER    turn the report into a failing Jest snapshot test in the fork
        |
   FIXER      Tirion edits Prettier's source until that test passes
        |
   GATEKEEPER  a) reporter's expected output     b) Prettier's existing tests
        |      c) SonarQube quality gate on a draft PR
        |         |-- any gate fails twice --> close the draft, delete the branch, keep the patch
        v
   ready PR on the fork  +  a line in the morning report
```

The Gatekeeper is the point. An agent that opens 50 PRs a night is noise. One that throws away a third of its own work, and says why, is something a maintainer can read.

---

## What it does

1. **Replays** each issue: parses the playground link, the options and the reporter's Prettier version, then runs it on the latest Prettier. When the reporter was on an older version, it first checks whether the old version reproduces the report, so a version mismatch is never counted as "fixed" (`versions.mjs`).
2. **Triages** the still-broken ones: writes `tests/format/<lang>/replay-<n>/` with the reporter's input and expected output, and confirms the test fails on main. If it passes on main, the issue is "unclear" and nothing is attempted.
3. **Fixes** with Tirion (`tirion --mode build`), one isolated git worktree per issue. If a gate fails, Tirion's session is resumed with the failing gate, test paths or SonarQube conditions.
4. **Gates** every fix: (a) the new test passes, (b) the existing tests for that language family still pass (1,130 to 28,104 tests per fix), (c) the SonarQube Cloud quality gate is OK on a draft PR. Then `gh pr ready`.
5. **Writes notes**: a DeepSeek notes agent turns the Gatekeeper's recorded facts into one plain sentence. It sees only ledger values, and a template takes over if the API is down. It never decides anything.
6. **Reports** in the morning: `morning-report.md` and `.html`, with every PR, every thrown-away fix and its reason, and the SonarQube issues per PR.

The four roles run as one [Omega](https://github.com/future-agi) workflow per issue. Omega checkpoints after every step, so a killed night resumes where it was.

---

## Quickstart

Needs Node 22.18+, `gh` logged in, Tirion, and a fork of Prettier you own.

```bash
git clone https://github.com/Techkeyy/replay && cd replay
npm install
cp .env.example .env     # then fill it in
```

```bash
REPLAY_FORK=you/prettier            # the only repo Replay will ever push to or open PRs on
REPLAY_FORK_DIR=/path/to/prettier   # a clone of that fork, with `yarn install` done
SONAR_TOKEN=...                     # SonarQube Cloud token
SONAR_FORK_PROJECT=you_prettier     # the fork's SonarQube project (automatic analysis on)
DEEPSEEK_API_KEY=...                # optional, only for the notes agent
```

```bash
node bin/replay.mjs init                 # shows what it read from the environment
node bin/replay.mjs scan --limit 20      # replay 20 open issues, record verdicts
node bin/replay.mjs start --hours 6.5    # the night
node bin/replay.mjs status               # from another terminal
node bin/replay.mjs report               # morning report into runs/<night>/
```

### Try it without any accounts

```bash
npm test                          # 165 tests, all against fakes (fake Tirion, gh, Jest, SonarQube)
node bin/replay.mjs drill         # the pull-the-plug test, hermetic
```

The drill builds a fake world, starts a night, waits until Tirion is mid-attempt on the last issue, kills the whole process tree, restarts the same command, and checks that finished issues were not redone and the interrupted attempt ran exactly once.

---

## Architecture

| Module | Job |
|---|---|
| `clerk.mjs` | Pulls open issues with `gh`, caches them, picks the night's queue |
| `playground.mjs` | Decodes playground links into input, parser and options |
| `replayer.mjs` · `verdict.mjs` · `versions.mjs` | Re-runs a report and decides fixed / still broken / unclear |
| `triager.mjs` | Writes the failing snapshot test in the fork |
| `fixer.mjs` | Runs Tirion headless, resumes its session on retry |
| `gatekeeper.mjs` · `jest.mjs` · `sonar-gate.mjs` | The three gates, draft PR, ready or close |
| `gitops.mjs` · `config.mjs` | Worktrees and branches; refuses any repo but the fork |
| `night.mjs` · `roles.mjs` | Omega workflow, checkpoints, resume, notes agent, heartbeat |
| `ledger.mjs` · `atomic.mjs` · `attempts.mjs` | State on disk, written atomically so a kill can't corrupt it |
| `reporter.mjs` · `sonar-issues.mjs` | Morning report and per-PR SonarQube issues |
| `drill.mjs` · `fakeworld.mjs` · `fakes/` | Pull-the-plug test and the fakes the tests run on |
| `cleanup.mjs` | Closes any draft PR a given-up issue left open |

---

## Why the throwaway rate matters

Most agent demos show what the agent made. Replay's report leads with what it threw away. During the night, 16 of 48 fixes were rejected:

| Gate that stopped it | Fixes |
|---|---:|
| c) SonarQube quality gate, twice | 9 |
| b) broke existing Prettier tests | 4 |
| a) didn't produce the reporter's expected output | 2 |
| SonarQube never answered in 15 minutes | 1 |

Two examples:

- [#5635](https://github.com/prettier/prettier/issues/5635): Tirion's fix passed the new test and all 2,619 Markdown tests. SonarQube still failed it, because Tirion had pasted the same 27-line ternary into `printListItem` and `printListItemLegacy`. The draft [PR #5](https://github.com/Techkeyy/prettier/pull/5) was closed.
- [#16437](https://github.com/prettier/prettier/issues/16437): the fix worked for the report but changed output in `tests/format/js/comments/flow-types`, `jsx/text-wrap` and `jsx/escape`. Thrown away, and the [patch is kept](runs/2026-12-22/patches/16437.patch) for a human to look at.

Every rejection has its patch in [runs/2026-12-22/patches](runs/2026-12-22/patches) and its reason in the report.

---

## How I tried to break it

| What I did | What happened | Proof |
|---|---|---|
| `kill -9` the real night at 13:53 while the Gatekeeper was waiting on SonarQube for #5736 | systemd restarted it; "resuming #5736 from checkpoint (next: gatekeeper)"; same PR [#6](https://github.com/Techkeyy/prettier/pull/6), no duplicate, no redone issues | [recording](docs/evidence/kill-resume.cast), [shift.log](runs/2026-12-22/shift.log) 13:53 |
| Kill mid-Tirion attempt, with fakes | Interrupted attempt re-run exactly once; finished issues untouched | `replay drill`, `test/drill.test.mjs` |
| Point it at prettier/prettier | Refused before any `gh` or `git push` call | `test/gatekeeper.test.mjs` "refuses upstream or mismatched forks" |
| Tirion duplicates code to make a test pass | SonarQube ERROR, one retry, then the draft is closed and the branch deleted | PR [#5](https://github.com/Techkeyy/prettier/pull/5) |
| Fix breaks other formatting | Gate b fails with the failing test paths; thrown away | #16437, #18842, #19582, #16002 in the log |
| Crash between "give up" and closing the PR | Give-up is recorded first; on restart the PR is closed without re-running gates | `test/gatekeeper.test.mjs` "resume with a closePending gave-up record" |
| Reporter used an older Prettier | Old version is checked first; a version difference is never reported as "fixed" | `test/versions.test.mjs`, `test/regressions.test.mjs` |
| Range options and prose between heading and code fence | Parsed correctly; issue 20164 stays "not fixed" | `test/regressions.test.mjs` |
| SonarQube never answers | 15-minute timeout, give up, no PR marked ready | #15846 in the log |
| Windows file lock during an atomic rename | Retried, ledger not corrupted | `test/atomic.test.mjs` |

**The invariant: a PR is marked ready only after all three gates pass on the exact commit that was pushed.** The gates are deterministic. Tirion writes the code and the notes agent writes one sentence; neither one decides.

### What it doesn't do well yet

- **Retries rarely helped.** In this night every retry after a failed gate came back with no source change. After the night I changed the retry prompt so it now lists SonarQube's failing conditions and the duplicated blocks. Those changes are tested against fakes, but haven't had a full night.
- **SonarQube flags every generated test.** Rule `javascript:S2187` ("add some tests to this file") fires on Prettier's `format.test.js` snapshot convention. The report marks it as known on each PR. It is not suppressed, and the gate still passes on the other conditions.
- **A reliability issue inside the reporter's own example** (for example `await { then() {} }` in [#20096](https://github.com/prettier/prettier/issues/20096)) fails gate c. Editing the example would change the bug, and excluding it would weaken the gate, so these are given up.
- **"Passed three gates" is not "a maintainer would merge it".** The PRs are proposals on my fork, and none have been reviewed by Prettier maintainers.

---

## Sonar and Future AGI: how I used them

**Tirion (Sonar)** built Replay and is the Fixer inside it.
- Every source file in this repo was written by Tirion in headless `--mode build` sessions. [docs/tirion-sessions.md](docs/tirion-sessions.md) lists all 22 build sessions.
- When SonarQube Cloud found 34 issues on Replay's own main branch, Tirion fixed all of them (session `sess_c87bc3eb9f443146`).
- During the night, Tirion ran 71 fix attempts on Prettier, on DeepSeek's `deepseek-flash` model.

**SonarQube Cloud** is gate c and watches this repo.
- Automatic analysis only analyses pull requests, not pushed branches. So the Gatekeeper opens a draft PR, polls `api/qualitygates/project_status?pullRequest=N` until the gate reports, and then marks the PR ready or closes it.
- The gate on Replay's own main branch passes.
- The `runs/` folder is excluded from analysis because it holds generated logs and reports, not source.
- Vortex is a paid add-on, so it wasn't available on the free plan I used.

**Omega (Future AGI)** runs the crew.
- `@future-agi/omega-core` provides the per-issue workflow, the tools that wrap Tirion and the gates, and checkpoint events written to disk before each next step.
- `runner.resume(workflow, { checkpoint })` is what made the kill test above work.

**Other tools**

| Tool | What I used it for |
|---|---|
| Claude Code | Director: planned, wrote Tirion's prompts, ran tests, ran the VPS |
| Claude Sonnet and Haiku | Sub-agents that drove the Tirion build sessions |
| DeepSeek | Tirion's model and the notes agent |
| GitHub CLI | Issues and PRs |
| systemd | Ran the night under CPU and memory limits, restart on failure |
| asciinema | The pull-the-plug recording |

---

## License

[MIT](LICENSE)
