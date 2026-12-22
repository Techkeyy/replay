# What is in this folder

## `2026-12-22/`: the real night

One run on a small server, 13:32 to 20:04 UTC, 6 hours 32 minutes.

| File | What it is |
| --- | --- |
| [`morning-report.html`](2026-12-22/morning-report.html) | The report I read with my coffee. Download it and open it in a browser. |
| [`morning-report.md`](2026-12-22/morning-report.md) | The same report, readable on GitHub. |
| [`shift.log`](2026-12-22/shift.log) | The run log, exactly as written during the night. One line per event, with the time, the agent and the issue. |
| [`shift.log.jsonl`](2026-12-22/shift.log.jsonl) | The same log for machines. |
| [`patches/`](2026-12-22/patches) | Every fix the gates threw away, so nothing disappears quietly. |
| [`review.json`](2026-12-22/review.json) | The three fixes I pulled by hand the next morning, and why. |
| [`morning-report-full.md`](2026-12-22/morning-report-full.md) | Every issue Replay checked, with playground links and full output. Long. |

The logs and patches were not touched after the run. The three report files were
generated again the morning after, from the same saved data: I shortened the report,
and it now also lists the fixes I pulled.

## `dev/`: trial runs

Logs and patches from the shorter runs earlier the same day, while I was still fixing
Replay itself. They are here because the bugs they exposed are part of the story.
