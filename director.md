# Replay — director log

Director: Claude (Opus 5.5), following `Desktop/skill/master director skill.txt`.
Builders: Sonnet and Haiku sub-agents, which **drive Tirion** (`tirion --prompt`). The rules require Tirion to be the main build tool, so every product source file is written by Tirion. Claude directs, reviews and verifies. Every other tool used is listed in the README.

Research: `Desktop/skill/idea-research/nightshift-idea-research.md`.

## Deadline

**Wed 2026-12-23 23:59 IST = 18:29 UTC.**

The 6 h unattended run must start by **2026-12-23 00:00 UTC** at the latest. Target: 2026-12-22 20:00 UTC.

## Product promise (primary acceptance test)

- **Product:** Replay.
- **Intended user:** a maintainer of a developer tool whose bug reports carry playground links. First target: Prettier, through a fork we are allowed to use.
- **Core problem:** hundreds of open bug reports. Nobody knows which are still real on the latest release, and re-checking them by hand is boring.
- **Core promise:** each night Replay replays every report's own input on the latest release and sorts the reports into still-broken, changed, or not-checkable. It hands the still-broken ones to Tirion. A fix branch opens only when three checks pass: the reporter's expected output appears, the existing format tests stay green, and SonarQube passes. A morning report tells the truth about all of it.

**Real user journey:**

1. Set up once: `replay init` with the repo, the fork and a GitHub token (`.env`).
2. `replay start`, or the nightly schedule. Go to bed.
3. Clerk collects open bug issues with a playground link.
4. Replayer re-runs each one on latest (and next) and records the verdict.
5. For still-broken, small-diff bugs, Fixer (Tirion) attempts a fix in a worktree of the fork.
6. Verifier checks the expected output, the folder tests and the SonarQube gate, then pushes the branch and opens a draft PR on the fork. On failure it gives Tirion up to 2 retries, then gives up honestly.
7. The process can be killed at any moment. `replay start` resumes and does not redo finished work.
8. Reporter writes `runs/<night>/morning-report.md` plus an HTML page.
9. The maintainer opens the report, clicks any verdict to re-check it, and reviews the draft PRs.

**Final outcome:** a morning report whose every line links to checkable evidence, plus gated draft PRs.

## What must be real

| Thing | Requirement |
|---|---|
| Input | Real GitHub issues (prettier/prettier), read-only |
| Replays | Real Prettier versions from npm |
| Fixes | Real Tirion runs |
| Tests | Real jest runs on the fork |
| Gate | Real SonarQube Cloud gate status through the API |
| Durability | Real Omega checkpoints; a real SIGKILL in the plug test |

Writes go only to our own fork and our own repo. No comments or PRs upstream without the owner's explicit OK.

## Claim → mechanism → proof ledger

| Claim | Mechanism | Proof | Status |
|---|---|---|---|
| Verdict is a replay, not AI opinion | Replayer is deterministic code | Tests plus a verdict link per issue | pending |
| Fix opens only if all 3 checks pass | Verifier enforces it in code before push | Adversarial test: a failing check means no push | pending |
| A restart redoes no finished work | Omega checkpoint, ledger, idempotency key | SIGKILL drill log | pending |
| Silence ≠ all clear | Down dependency → "not checked" | Test with a mocked GitHub outage | pending |
| 6 h unattended | runs/ log with timestamps | Committed log | pending |

## Owner actions needed (Claude cannot do these)

- [ ] Install Tirion and sign in (Copilot or ChatGPT): `tirion auth login --setup`
- [ ] Create a SonarQube Cloud account through GitHub. Import the repos `replay` and `prettier` (fork) once they exist.
- [ ] Approve: create the public GitHub repo `Techkeyy/replay` and the fork `Techkeyy/prettier`.
- [ ] Machine for the 6 h run: this laptop kept awake, or the VPS.

## Checkpoint log

- 2026-12-21 23:40 UTC: folder created, director.md written. Waiting on the Tirion install.
- 2026-12-22 00:15 UTC:
  - Repos Techkeyy/replay and Techkeyy/prettier (fork) created.
  - Tirion 0.6.0.998 installed on the laptop; sign-in still to do.
  - Prettier fork cloned to Desktop/replay-work/prettier; `yarn install` OK in 206 s.
  - **Run machine: canned-vps**, the owner's choice: 1 vCPU, 2 GB RAM plus 1 GB swap, 2.6 GB free after the owner-approved cleanup (removed prior, villa, checker-merchant, clinch, callout-keeper, shoptill; journal trimmed to 200 MB). Kept: hermes-agent, demo-studio, onescan.
  - Risk: the host powers off under sustained 100% CPU. So run jest with `--maxWorkers=1`, use `nice`, and pause between attempts.
- 2026-12-22 01:00 UTC:
  - The owner sent an updated design: 4 agents (Replayer → Triager → Fixer → Gatekeeper), verdicts fixed / still-broken / unclear, and a PR only when all 3 checks pass. Folded into docs/build-spec.md. The owner's doc calls it "Playback"; the repo is `replay`, and the name is still to be confirmed.
  - **Load-bearing check PASSED.** Tirion (DeepSeek flash, session sess_0c55d1952dbf4748) fixed the real bug prettier#18653 in 764 s for $0.036: a 14-line change in needs-parentheses.js plus a regression test folder. The output now equals the reporter's expected output, and the fix is idempotent. Tirion reported 723 tests passing in the class folders. The full JS/TS suite is running to confirm.
  - Full suite (js, typescript, jsx; 26,392 tests): attempt 1 FAILED with 1 regression (`typescript/non-null`: `({}!)` became `(({})!)`). The failure went back to Tirion with `--resume`. **Attempt 2 passed: 26,392 / 26,392**, both cases print correctly, 139 s. Committed locally as 41be390 on branch replay/18653 in the fork clone; not pushed. Demo story: the gate caught a plausible-looking fix.
  - Phase 1 (Sonnet → Tirion, 4 sessions): 40/40 tests; the live scan of 60 issues works. **Director review found 2 of 3 "fixed" verdicts were FALSE**: range options had been stripped (#20164), and prose before the fence was missed (#20378). Fixed by Haiku → Tirion (ce72b88, 45/45 tests).
  - New rule going into phase 2: "fixed" needs a reproduction on the reporter's own version first.
  - Pushed main to github.com/Techkeyy/replay after a secret scan (clean, no co-author lines).
  - Phase 2 (Omega crew, Triager/Fixer/Gatekeeper, night driver, drill, reporter) launched to a Sonnet builder.
  - Phase 2 paused when DeepSeek ran out of credit (402). Spend to that point: $0.48 across 12 Tirion sessions. The owner topped up; the builder resumed with C–H.
  - SonarQube Cloud: org `techkeyy`, projects Techkeyy_replay and Techkeyy_prettier. The first analysis of replay main found 12 issues (1 bug S2871, 2 vulnerabilities S4036, 9 smells S8786). Tirion will fix these on camera.
  - Vortex is a paid add-on and unavailable on the free plan, so the Sonar integration is API-only.
  - .env holds validated keys (Sonar valid, DeepSeek 200).
- 2026-12-22 08:05 UTC, VPS ready for the night:
  - Tirion 0.6.0.998 CLI installed (~/.local/bin/tirion).
  - The fork is cloned at /opt/replay-work/prettier; yarn install took 43 s (420 MB). 1.4 GB disk left.
  - Full js+ts+jsx suite under `systemd-run --scope -p CPUQuota=70% -p MemoryMax=1500M nice -n 10`, maxWorkers=1: **122 s, 26,388 passed**, load 0.67, no power-off. **Use this wrapper for the night.**
  - Note: Tirion re-ran jest "outside the sandbox" because jest workers hit spawn EPERM inside it. For the night, decide the access level on purpose.
- 2026-12-22 ~10:15 UTC (laptop clock is 5h18m slow; use the VPS or google Date). Phase 2 built: 146/146 tests; the drill passes with fakes; the dry night fixed #13057 for real (gates a+b passed).
  - BLOCKER found: SonarCloud automatic analysis never analyses a plain pushed branch (404 after 20 min). SOLVED by director probe: a DRAFT PR inside the fork (Techkeyy/prettier#1) went from gate NONE to OK in about 90 s. Gate c is redesigned around fork draft PRs (OK leads to gh pr ready; ERROR leads to one Tirion retry with the Sonar issues; else close).
  - Also sent: gate b by language family, notes attribution, a trimmed judge-facing report.
- Name locked by owner: **Replay**.
- 2026-12-22 13:32 UTC: **6.5 h unattended night STARTED on the VPS** (systemd unit replay-night, CPUQuota 70%, MemoryMax 1500M, Restart=on-failure). Ends about 20:03 UTC. Log: /opt/replay/runs/2026-12-22/shift.log.
  - Before it: VPS trials opened Techkeyy/prettier#3 (#18005, Sonar OK). An old gh 2.45 failed on `pr edit` (Projects classic), so it was upgraded to 2.108. The drill passed on the VPS. The second trial resumed #18005 from its checkpoint with no duplicate PR.
  - Tirion fixed all 34 SonarQube issues on replay main (sess_c87bc3eb9f443146); 160/160 tests run by the director; pushed f2b59e1.
  - Known: test 73 fails only as root (chmod doesn't bind root); not a product bug.
- 2026-12-22 13:53 UTC: **pull-the-plug test done for real during the night**, recorded with asciinema (docs/evidence/kill-resume.cast).
  - SIGKILL landed while the Gatekeeper waited on SonarQube for #5736. systemd restarted the unit; at 13:53:41 it logged "resuming #5736 from checkpoint (next: gatekeeper)" and PASSED onto the SAME PR #6, with no duplicate. NRestarts=1.
- Real Sonar ERROR path exercised twice (#20096, #5635): the gate failed on new_duplicated_lines_density (86.7% on #5635). The retry got only the issue list (S2187 false positive), not the failing condition, so Tirion made no change and the Gatekeeper gave up. The gate is correct, but the retry prompt is weak.
  - POST-NIGHT fixes (do not touch the running night): include failing gate conditions plus duplication blocks in the retry prompt; close the draft PR and delete the branch on give-up (PRs #4 and #5 were left open as drafts).
- Disk: Tirion workspaces were growing about 125 MB per issue (search cache). The replay-prune timer (every 10 min) removes caches of finished issues, keeps session state, and skips the active worktree. Deleting system logs was refused by the safety classifier and not done.
- 2026-12-22 14:35 UTC: CORRECTION, my earlier note was wrong. PRs #4 and #5 WERE closed on give-up (isDraft stays true on a closed draft). #4 failed on new_reliability_rating (S7739 in the reporter's own repro, `await { then() {} }`), not on duplication. #5's duplication is in Tirion's fix: the same ternary in printListItem and printListItemLegacy, list.js 104-130 and 226-252.
  - Builder (Tirion sess_a8bbb8a6dcbb8f3f): the retry prompt now names the failing conditions and duplicated blocks; give-up is saved before the close, so it survives a restart; added `replay cleanup`. 165/165 tests, drill OK, pushed. NOT on the VPS night (tag night-2026-12-22).
  - Disk scare: down to 230 MB at 14:30. Cause: per-issue Tirion caches (about 125 MB) plus finished worktrees (about 70 MB) kept. replay-prune now removes caches except the issue in progress (state/progress.json) and worktrees of issues the log marks PASS or GAVE UP (branches kept, fork node_modules untouched), plus apt-get clean. Disk back to 913 MB. The night was never interrupted.
  - Count by 14:30: PRs passed: #6 (#5736), #7, #9 (#10847). Gave up: #20096, #5635, #12553 (and #8).

## 2026-12-22 21:30 UTC — Night complete
- Night ran 13:32–20:04 UTC (6.5 h, time-up end), NRestarts=1 (the deliberate 13:53 kill). Disk scares at 16:23 (301 MB) and 17:38 (108 MB): Tirion /tmp session scratch and per-issue caches outpaced the 10-min prune; fixed by pruning /tmp sessions >20 min and running the prune every 2 min. No logs deleted.
- Morning report: 688 replayed, 11 fixed since reported, 324 still broken, 353 unclear, 457 not replayable. 51 fixes attempted, 33 passed all three gates, 33 PRs opened, 18 gave up. 71 Tirion attempts, $1.73.
- GitHub check: fork has 35 open (33 night + probe #1 + trial) and 10 closed rejects; 0 PRs by Techkeyy on prettier/prettier.
- `replay cleanup --dry-run` only listed probe PR #1; kept open as evidence of the Sonar-on-PR probe.
- Night output copied to runs/2026-12-22 (secret scan clean).
