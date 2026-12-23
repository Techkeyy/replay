# Replay

Replay works through Prettier's open bug reports overnight, re-runs each reporter's playground link, has Tirion fix the ones that are still broken, and keeps a fix only if it passes three gates.

**[Demo video (2:33)](https://youtu.be/idBqVx7qZF4)** · **[29 gated PRs on my Prettier fork](https://github.com/Techkeyy/prettier/pulls?q=is%3Apr+is%3Aopen+-is%3Adraft)** · **[The night's log](runs/2026-12-22/shift.log)** · **[Morning report](https://techkeyy.github.io/replay/runs/2026-12-22/morning-report.html)** · **[Pull-the-plug recording](docs/evidence/kill-resume.cast)** · **[SonarQube: this repo](https://sonarcloud.io/summary/overall?id=Techkeyy_replay&branch=main)** · **[SonarQube: the fixes](https://sonarcloud.io/project/pull_requests_list?id=Techkeyy_prettier)** · [Every Tirion session](docs/tirion-sessions.md)

### Judges, start here

| | |
|---|---|
| **Watch** | [Demo video, 2:33](https://youtu.be/idBqVx7qZF4) |
| **6 hours unattended** | [shift.log](runs/2026-12-22/shift.log), 13:32 to 20:04 UTC, and the morning report it left ([web page](https://techkeyy.github.io/replay/runs/2026-12-22/morning-report.html), [Markdown](runs/2026-12-22/morning-report.md)) |
| **SonarQube gate on main** | [Passing, on SonarQube Cloud](https://sonarcloud.io/summary/overall?id=Techkeyy_replay&branch=main) |
| **Pull the plug** | [What happened when I killed the real night](#pulling-the-plug-on-the-real-night). Try it without accounts: `npm ci`, then `node bin/replay.mjs drill` |
| **Best catch** | [#20590](#sonarqube-said-no-and-it-was-right): 2,620 tests said yes, SonarQube said no |
| **The catch that held up** | [PR 26](https://github.com/Techkeyy/prettier/pull/26) (#20046): SonarQube sent it back too, Tirion fixed it, and it still held up when tried on [new inputs](runs/2026-12-22/hand-check.md) |
| **Are the fixes right?** | **28 of 29 pass Prettier's full test suite** ([results](runs/2026-12-22/full-suite.json)). A closer look found a real problem in **7 of the 29**, including the best catch, and 4 more that only fix part of the bug ([what's wrong with each](runs/2026-12-22/second-look.md)) |
| **Judged one by one** | [10 fixes, before and after](runs/2026-12-22/hand-check.md), picked by a fixed rule: 5 good, 4 partly, 1 wrong. Judged by Claude Code; I then judged three of them myself (PRs 20, 30 and 36) and agreed |

Open-source projects carry hundreds of open reports. Some are already fixed and nobody noticed. Many are still broken, and checking each one by hand takes time nobody has. A maintainer opening the tracker on a Monday asks:

> *"Which of these 1,145 issues are still real, and is there a fix for any of them I can actually trust?"*

Replay answers that while you sleep. In the morning you get one report: what's already fixed, what's still broken, and a short list of pull requests that passed the reporter's expected output, Prettier's own test suite, and SonarQube.

<sub>Built for the WeMakeDevs Night Shift hackathon (Sonar + Future AGI). Solo entry.</sub>

[![The morning report: 48 fixes tried, 16 thrown away, 29 left standing](docs/img/morning-report.png)](https://techkeyy.github.io/replay/runs/2026-12-22/morning-report.html)

---

## The night, in numbers

**The scan** (run before the night): every open Prettier issue, replayed on Prettier 3.10.3.

| | |
|---|---:|
| Open issues in the ledger | 1,145 |
| Had a playground link Replay could re-run | 688 |
| Already fixed since they were reported | 11 |
| Still broken | 324 |
| Unclear (the report doesn't pin down the correct output, or the generated test already passes), nothing attempted | 353 |

**The night**: one run on a 1 vCPU VPS, 13:32 to 20:04 UTC on 2026-12-22 (6.5 hours, ended on its timer). It works through the still-broken list until time runs out. Counts are from [shift.log](runs/2026-12-22/shift.log):

| | |
|---|---:|
| Fixes attempted | 48 |
| Thrown away by the gates | 16 |
| Passed the gates as they were that night | 32 |
| Pulled by me afterwards: they had rewritten Prettier's existing snapshots ([below](#the-hole-i-found-after-the-night)) | 3 |
| **Fixes left standing after the night** | **29** |
| ...with no problem found in the [second look](#are-the-29-fixes-right) the next morning | 18 |
| Fixes SonarQube sent back to Tirion | 11 |
| ...that Tirion then fixed, and passed all three gates | 2 |
| Restarts | 1 (the deliberate kill below) |
| Tirion cost (66 attempts) | $1.65 |

**Why the fork shows 29 ready PRs.** The 29 above, plus 2 from a trial run before the night ([#2](https://github.com/Techkeyy/prettier/pull/2), [#3](https://github.com/Techkeyy/prettier/pull/3)), minus [#33](https://github.com/Techkeyy/prettier/pull/33) and [#34](https://github.com/Techkeyy/prettier/pull/34), which went back to draft after the [second look](#are-the-29-fixes-right).

**What I touched while it ran.** Nothing in Replay's code, state or decisions. The small server nearly ran out of disk (low point: 108 MB), because Tirion's caches and finished checkouts piled up, so I set up a timer that cleaned finished issues' files and tightened it twice. Replay now does that itself (`disk-care.mjs`), but that part was written after the night.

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
        |         |-- still failing after retries --> close the draft, delete the branch, keep the patch
        v
   ready PR on the fork  +  a line in the morning report
```

The Gatekeeper is the point. An agent that opens 50 PRs a night is noise. One that throws away a third of its own work, and says why, is worth reading.

---

## What it does

1. **Replays** each issue: parses the playground link, the options and the reporter's Prettier version, then runs it on the latest Prettier. When the reporter was on an older version, it first checks whether the old version reproduces the report, so a version mismatch is never counted as "fixed" (`versions.mjs`).
2. **Triages** the still-broken ones: writes `tests/format/<lang>/replay-<n>/` with the reporter's input and expected output, and confirms the test fails on main. If it passes on main, the issue is "unclear" and nothing is attempted.
3. **Fixes** with Tirion (`tirion --mode build`), one isolated git worktree per issue. If a gate fails, Tirion's session is resumed with the failing gate, test paths or SonarQube conditions.
4. **Gates** every fix: (a) the new test passes, (b) the fix changed nothing outside `src/` and its own generated test, and the existing tests for that language family still pass (1,130 to 28,104 tests per fix), (c) the SonarQube Cloud quality gate is OK on a draft PR. Then `gh pr ready`.
5. **Writes notes**: a DeepSeek notes agent turns the Gatekeeper's recorded facts into one plain sentence. It sees only ledger values, and a template takes over if the API is down. It never decides anything.
6. **Cleans up** after each finished issue: removes its worktree and Tirion's cached copy, and ends the night cleanly if the disk still drops below `REPLAY_MIN_FREE_MB`.
7. **Reports** in the morning: a timeline of the shift, the best catch, what needs a human, what was thrown away and why, and what went wrong. If I pull a fix afterwards, `review.json` records why and the report says so.

The four roles run as one [Omega](https://github.com/future-agi/omega) workflow per issue. Omega checkpoints after every step, so a killed night resumes where it was.

---

## Quickstart

Needs Node 22.18+, `gh` logged in, Tirion, and a fork of Prettier you own.

```bash
git clone https://github.com/Techkeyy/replay && cd replay
npm ci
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
node bin/replay.mjs init                 # lists the environment variables Replay reads
node bin/replay.mjs scan --limit 20      # replay 20 open issues, record verdicts
node bin/replay.mjs start --hours 6.5    # the night
node bin/replay.mjs status               # from another terminal
node bin/replay.mjs report               # morning report into runs/<night>/
```

### Try it without any accounts

```bash
npm test                          # 199 tests, all against fakes (fake Tirion, gh, Jest, SonarQube)
node bin/replay.mjs drill         # the pull-the-plug test, hermetic
```

The drill builds a fake world, starts a night, waits until Tirion is mid-attempt on the last issue, kills the whole process tree, restarts the same command, and checks that finished issues were not redone and the interrupted attempt ran exactly once.

---

## Architecture

| Module | Job |
|---|---|
| `clerk.mjs` | Pulls open issues with `gh` |
| `playground.mjs` | Decodes playground links into input, parser and options |
| `replayer.mjs` · `verdict.mjs` · `versions.mjs` | Re-runs a report and decides fixed / still broken / unclear |
| `triager.mjs` | Writes the failing snapshot test in the fork |
| `fixer.mjs` | Runs Tirion headless, resumes its session on retry |
| `gatekeeper.mjs` · `jest.mjs` · `sonar-gate.mjs` | The three gates, draft PR, ready or close |
| `gitops.mjs` · `config.mjs` | Worktrees and branches; refuses any repo but the fork |
| `night.mjs` · `roles.mjs` | The queue, Omega workflow, checkpoints, resume, notes agent, heartbeat |
| `ledger.mjs` · `atomic.mjs` · `attempts.mjs` | State on disk, written atomically so a kill can't corrupt it |
| `reporter.mjs` · `night-facts.mjs` · `report-html.mjs` · `sonar-issues.mjs` | Works out what happened from the log and the ledger, then writes the report |
| `drill.mjs` · `fakeworld.mjs` · `fakes/` | Pull-the-plug test and the fakes the tests run on |
| `cleanup.mjs` · `disk-care.mjs` | Closes any draft PR a given-up issue left open; keeps the disk from filling up |
| `proc.mjs` · `text.mjs` · `log.mjs` | Child processes without API tokens in their environment; safe titles and code fences; the run log |

---

## SonarQube said no, and it was right

[#20590](https://github.com/prettier/prettier/issues/20590): every time you format this Markdown list, the second line drifts further right.

Tirion's first fix was one line, `text.replace(/[ \t]*\n[ \t]*/g, "\n")`. The output was right and 2,620 tests passed. SonarQube failed it: `javascript:S8786`, a regular expression with super-linear backtracking. I measured it afterwards: 40,000 spaces in a line took over 4 seconds.

[![SonarQube's finding on Tirion's first fix](docs/img/sonarqube-rejection.png)](https://sonarcloud.io/project/issues?id=Techkeyy_prettier&pullRequest=28&issueStatuses=FIXED&open=AaKe1qDDfkvTcjKWO9YN)

Replay sent the finding back, Tirion rewrote it as a plain loop, and three minutes after the rejection all three gates were green. Both commits are on [PR #28](https://github.com/Techkeyy/prettier/pull/28/commits). [PR #26](https://github.com/Techkeyy/prettier/pull/26) went the same way. In both retries Tirion also added one extra assertion to its own new test; the reporter's expected output was not touched.

[![PR #28 on the fork](docs/img/pull-request.png)](https://github.com/Techkeyy/prettier/pull/28)

SonarQube was right about the regular expression. The fix still isn't perfect: [the next morning](#are-the-29-fixes-right) I found a rare case where it changes the meaning of the text.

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

## Are the 29 fixes right?

Three gates passing doesn't make a fix right, so the next morning I had all 29 checked again. The video and the morning report were made before this and say 29.

- **Prettier's full test suite, on clean GitHub machines:** 28 of 29 pass all of its 34,700+ tests. [PR 34](https://github.com/Techkeyy/prettier/pull/34) breaks one: Replay had only run the GraphQL tests, and the broken one is GraphQL inside JavaScript. It is back in draft. [Public run](https://github.com/Techkeyy/replay/actions/runs/51273819794)
- **Tests written by other people:** contributors have open pull requests for 11 of the same bugs. For 3 of the fixes, a contributor's tests for the bug fail on plain Prettier and all pass on Replay's version ([PR 18](https://github.com/Techkeyy/prettier/pull/18), [27](https://github.com/Techkeyy/prettier/pull/27), [30](https://github.com/Techkeyy/prettier/pull/30)). Another contributor's test found the problem in #20590 below. The [full table](runs/2026-12-22/second-look.md#contributors-tests) has the rest.
- **Reading every change and trying new inputs:** this found five more with a real problem. Two add a line break only for the reporter's kind of input, one is partial with a side effect, one leaves extra spaces inside a sentence, and the best catch, #20590, can turn plain text into a list in a rare case.
- **Judging ten fixes one by one:** Claude Code tried ten fixes, picked by a rule, on more new inputs. It found a seventh problem ([PR 33](https://github.com/Techkeyy/prettier/pull/33) only works if there is a comment after the bracket) and four that only fix part of the bug. [Verdicts](runs/2026-12-22/hand-check.md)

So 18 of 29 have no known problem. That isn't proof they are right, and only ten got the closest check. [second-look.md](runs/2026-12-22/second-look.md) shows each problem with its input and output, and what Replay should do about it.

---

## The hole I found after the night

Three fixes ([#19](https://github.com/Techkeyy/prettier/pull/19), [#22](https://github.com/Techkeyy/prettier/pull/22), [#42](https://github.com/Techkeyy/prettier/pull/42)) passed gate b because Tirion had edited Prettier's existing snapshot files, and the tests were then compared against the edited files. The prompt said not to do that. Nothing enforced it.

Changing a snapshot is sometimes the right call in a real Prettier PR, but that is a human's decision, so Replay should not count it as a pass. All three are back in draft with a note. Gate b now fails any fix that touches a file outside `src/` and its own generated test, before a single test runs, and also fails if the generated test was altered. I checked every other ready PR: none does this.

---

## Pulling the plug on the real night

Twenty minutes into the shift I sent `SIGKILL` to the running night. This is the recording, with the wait for the restart shortened:

![Killing the night with SIGKILL and watching it resume](docs/img/kill-resume.gif)

A fix for [#5736](https://github.com/prettier/prettier/issues/5736) was waiting on SonarQube when the process died. The log picks it up from there:

```
13:52:49 gatekeeper #5736 gates a+b passed, pushed replay/5736 to the fork, waiting for SonarQube (up to 15 min)
13:53:27 INFO night resumed after restart (started 2026-12-22T13:32:34.905Z)
13:53:41 INFO resuming #5736 from checkpoint (next: gatekeeper)
```

It ended as one pull request, [#6](https://github.com/Techkeyy/prettier/pull/6). To try it yourself without any accounts, run `node bin/replay.mjs drill`. To try it on a real night, kill the process however you like and run the same `start` command again.

---

## How I tried to break it

| What I did | What happened | Proof |
|---|---|---|
| `kill -9` the real night at 13:53 while the Gatekeeper was waiting on SonarQube for #5736 | systemd restarted it; "resuming #5736 from checkpoint (next: gatekeeper)"; same PR [#6](https://github.com/Techkeyy/prettier/pull/6), no duplicate, no redone issues | [recording](docs/evidence/kill-resume.cast), [shift.log](runs/2026-12-22/shift.log) 13:53 |
| Kill mid-Tirion attempt, with fakes | Interrupted attempt re-run exactly once; finished issues untouched | `replay drill`, `test/drill.test.mjs` |
| Point it at prettier/prettier | Refused before any `gh` or `git push` call; only the configured fork's exact URLs are allowed | `test/config.test.mjs`, `test/gatekeeper.test.mjs` |
| A fix edits an existing snapshot, or its own generated test | Gate b fails before Jest runs | `test/gatekeeper.test.mjs` |
| An issue's playground link carries `plugins: ["data:text/javascript,..."]` | Used to run that code. Now only known formatting options with plain values get through | `test/playground.test.mjs`, `test/replayer.test.mjs` |
| `@mentions` or `owner/repo#1` in an issue title | Neutralised before it reaches a PR title or commit | `test/gatekeeper.test.mjs` |
| Tirion duplicates code to make a test pass | SonarQube ERROR, one retry, then the draft is closed and the branch deleted | PR [#5](https://github.com/Techkeyy/prettier/pull/5) |
| Fix breaks other formatting | Gate b fails with the failing test paths; thrown away | #16437, #18842, #19582, #16002 in the log |
| Crash between "give up" and closing the PR | Give-up is recorded first; on restart the PR is closed without re-running gates | `test/gatekeeper.test.mjs` "resume with a closePending gave-up record" |
| Reporter used an older Prettier | Old version is checked first; a version difference is never reported as "fixed" | `test/versions.test.mjs`, `test/regressions.test.mjs` |
| Range options and prose between heading and code fence | Parsed correctly; issue 20164 stays "not fixed" | `test/regressions.test.mjs` |
| SonarQube never answers | 15-minute timeout, give up, no PR marked ready | #15846 in the log |
| Windows file lock during an atomic rename | Retried, ledger not corrupted | `test/atomic.test.mjs` |

**The invariant: a PR is marked ready only after all three gates pass, and SonarQube's answer is for the commit that was pushed.** The gates are deterministic. Tirion writes the code and the notes agent writes one sentence; neither one decides.

### What it doesn't do well yet

- **Most retries still fail.** Of 18 retries that night, 3 changed any code and 2 ended in a pass. After the night I changed the retry prompt to list SonarQube's failing conditions and the duplicated blocks. That is tested against fakes, but hasn't had a full night.
- **It runs an agent on text written by strangers.** An issue can try to talk Tirion into something. Tirion and Jest now run without any API tokens in their environment, and only `src/` changes can be pushed. The night itself ran as root on a server I use for this. They still run as the same user as Replay, so credentials stored in files are readable. Use a separate user or a container, with a token limited to the fork.
- **Several of these checks are newer than the night.** The `src/`-only rule, the option allowlist, the stripped environment and disk care were all written afterwards. They are tested, but the 48 fixes above did not go through them. I checked the 31 ready PRs for snapshot edits separately.
- **Disk care leaves one thing behind.** Tirion's session scratch in the system temp folder is not cleaned.
- **It can't tell a bug from a wish.** It replays every open issue, so some fixes are for style requests a maintainer might not want.
- **The kill test hit the Gatekeeper, not Tirion.** The recording's on-screen comment says "Tirion is mid-fix", but the log above it shows Tirion had just finished. Killing a Tirion attempt halfway is only covered by the drill, with fakes.
- **SonarQube flags every generated test.** Rule `javascript:S2187` ("add some tests to this file") fires on Prettier's `format.test.js` snapshot convention. The report marks it as known on each PR. It is not suppressed, and the gate still passes on the other conditions.
- **A reliability issue inside the reporter's own example** (for example `await { then() {} }` in [#20096](https://github.com/prettier/prettier/issues/20096)) fails gate c. Editing the example would change the bug, and excluding it would weaken the gate, so these are given up.
- **Gate b is too narrow.** It runs the tests of the language being fixed, not Prettier's full suite. That let [PR 34](https://github.com/Techkeyy/prettier/pull/34) through ([details](#are-the-29-fixes-right)).
- **"Passed three gates" is not "a maintainer would merge it".** The PRs are proposals on my fork, and none have been reviewed by Prettier maintainers.

---

## Sonar and Future AGI: how I used them

**Tirion (Sonar)** built Replay and is the Fixer inside it.
- Tirion wrote the source and tests in this repo. [docs/tirion-sessions.md](docs/tirion-sessions.md) lists every build session, and the seven small edits I finished by hand when my model credit ran out. After that, Claude Code redesigned the morning report's web page.

![Tirion building disk care for Replay](docs/img/tirion-building-replay.png)

- When SonarQube Cloud found 34 issues on Replay's own main branch, Tirion fixed all of them (session `sess_c87bc3eb9f443146`).
- During the night, Tirion ran 66 fix attempts on Prettier, on DeepSeek's `deepseek-flash` model.

**SonarQube Cloud** is gate c and watches this repo.
- Automatic analysis only analyses pull requests, not pushed branches. So the Gatekeeper opens a draft PR, polls `api/qualitygates/project_status?pullRequest=N` until the gate reports, and then marks the PR ready or closes it.
- The [gate on Replay's own main branch](https://sonarcloud.io/summary/overall?id=Techkeyy_replay&branch=main) passes, with 0 open issues. It caught me too: the morning after, I pushed new code with a slow regular expression in it (S8786, the same rule as in #20590), the gate went red, and I fixed it.

![SonarQube on Replay's main branch: gate passed, 0 open issues](docs/img/sonarqube-main.png)

- The `runs/` folder is excluded from analysis because it holds generated logs and reports, not source.
- Vortex is a paid add-on, so it wasn't available on the free plan I used.

**Omega (Future AGI)** is why the night survives a kill.
- **One workflow per issue.** `defineWorkflow` from `@future-agi/omega-core` runs Replayer, Triager, Fixer and Gatekeeper as tool steps, then the notes agent as an agent step.
- **A checkpoint before every next step.** Omega emits `workflow.checkpointed`, and Replay writes it to `state/checkpoints/<issue>.json` before the next step can start. Tool calls also go into Omega's durable journal on disk.
- **Resume after SIGKILL.** On restart, `runner.resume(workflow, { checkpoint })` carries on at the step that was interrupted. On the real night that was the Gatekeeper on #5736, and it ended as one pull request, not two.
- **A failed gate goes back to the same Tirion session.** The Gatekeeper step resumes the session that wrote the fix, so Tirion still has its context. This loop is Replay's code inside one Omega step.

```mermaid
flowchart LR
  R[Replayer] --> T[Triager] --> F[Fixer: Tirion] --> G{Gatekeeper}
  G -->|gate failed: resume the session| F2[Same Tirion session]
  F2 --> G
  G -->|passed or given up| N[Notes agent]
  R -.-> C[(Checkpoint on disk)]
  T -.-> C
  F -.-> C
  G -.-> C
  K[SIGKILL and restart] --> C
  C -->|runner.resume| G
```

The four roles are fixed steps, not free-roaming agents: the order and the gates are code on purpose. The model-driven parts are Tirion and the one-sentence notes agent.

**Other tools**

| Tool | What I used it for |
|---|---|
| Claude Code | Director: planned, wrote Tirion's prompts, ran tests, ran the VPS. Also wrote the [second look](runs/2026-12-22/second-look.md) and its checking workflow, and redesigned the morning report's web page on 23 December. The night's facts on it did not change |
| Claude Sonnet and Haiku | Sub-agents that drove the Tirion build sessions |
| DeepSeek | Tirion's model and the notes agent |
| GitHub CLI | Issues and PRs |
| systemd | Ran the night under CPU and memory limits, restart on failure |
| asciinema | The pull-the-plug recording |

---

## License

[MIT](LICENSE)
