# Morning report — 2026-12-22

## Good morning

Overnight, 688 were replayed, with 11 fixed since reported, 326 still broken, 351 unclear, and 457 not replayable. There were 3 fixes attempted, 1 that passed all gates, 1 PR opened, 2 gave up, and 0 held for Sonar not configured.

- Night: 2026-12-22
- Latest Prettier version: 3.10.3

## Counts

| Item | Count |
| --- | ---: |
| Replayed | 688 |
| Fixed since reported | 11 |
| Still broken | 326 |
| Unclear | 351 |
| Not replayable | 457 |
| Not checked | 0 |
| Fixes attempted | 3 |
| Passed all gates | 1 |
| PRs opened | 1 |
| Held because SonarQube is not configured | 0 |
| Gave up | 2 |

Tirion attempts: 5; cost: $0.07561.

Complete details: [morning-report-full.md](morning-report-full.md) (298 entries omitted from this short report).

## Needs you

**Pull requests opened:**
- [#15713](https://github.com/prettier/prettier/issues/15713) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBtAFgRgLpIATowwAOAzkgPQUAmcAbnADYTFwBOAdALYQBeAlo0YBDDhDYBzCggC0AVQDKNCGFIUA6nABGFABIAVALIAZCgFFGcLghh64w6vygSA+has3SAHSipiuAiIyShp6JhZ2bj5BETFJaSh5JWoVNU0dAxNzS2tYCmIfVGEAwhJyKloGZlZOHgEhUXEpWUVlVQ1tPSNTd1zbYUKnYgBXGBKg8tCqiNrohrjmxNaU9vSurN6bCiHRn0KtCAgAa3GykIB3bQ5KikthNigKQi5GCkK2OAAzU+CKsOrInUYo14i1kqkOhluhQAEpfdgIMBwd5wYgQH6TCT8GDoYZaDiQLgUc7oYQwc5SZ6MQqkVhgDEhKkcWlwMAcElkikLChcYaMGD8YjCCRwN5QEAAGhALAF0FIyFA9zYEHOAAV7gh5ShhIxzsIAJ7yqVaNjCMBHOAwBTCazGJxwZCfHWkODG03my0KIVgJwSZAwNjDV0gF1cfj+wPBuAADxq-D6Ov07Cg934cC1TsYLqlpF9lgAisMIPBHc7gwArUjRhR5uCF4sOpCZ7MgACORfgquVZGQIGEpBkUDgcFo1ElIADwkEvoAwhAuFxhL2dYxx7nnJYAIJENj8LSjOCq9h2oelrPBqnqdDY9PeuAKTXY-h0bH63uqI0gOhBgCSUFosAKGAu7EDAm7-goMD6pYZ4tsQyouuoprEL28HpuwDDjk4LpsDAXbCousHBkKbA4b2i5sEcKTnOKUrwU4MDqPw1A4sgAAcAAMUofO2-AfPhEiEU2ZZSjAwhaExLHoMgABMUrDC6+jiRmIkgFYWgjqOxjCM4wzCnAABi4iLkQvrLqMEAgAAvlZQA) · [PR](https://github.com/Techkeyy/prettier/pull/2) — preserve line breaks between links in `.md` — tests 2619/2619; SonarQube OK

**Held fixes:**
- none

## Fixes thrown away and why

- [#13057](https://github.com/prettier/prettier/issues/13057) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAGTgcwIYA26UEMAlmHOhAGboDyADgugCpwBOAtgM7oCCHMAAsyANzgAdKAB4AhAFoFHOMICezJDxhqCcALwB3MgBMYwpAEYADNcYAPANxKAfNJAAaEBEbloPZFA8Dg4IQwAFYIQAlDwxCFNPEAAjDjwwAGs4GABlPC44TDIoOGQaQh44L1T0rNzGdOKcZBgOAFcqkDguZLgTEz7MPCgcNrwcOAAxCG48GHIR5BA8NpgIJOEYLgIAdVF4HgbKHOiycjEztSWwHgCvYsqOGHC0nC48MorOgCseexymnoAIptUilJDlAiVLwNDiPJbvDgZExhKBJRgcYowHamczIAAc1hhoUqOzSjCWGLgjwkSQAjqD4C8fDFljwFCU+n0kioGWQVC9xu9PlDOpUuGQWu0xYC4CCwSLoSAYHhkjizMJkAAmLytPBkAhNADCEC4wpQJBKSTalVYqpikKVYg6AEkoANYDkwJjfPx3TkdHpFZ08Npg14UWBwyBfvYAEJpTLZPIFIpWiFfLwQVaMVZaqUdAC+haAA) — When using rehype-plugin, Return carriage should be omitted — attempts used: 1; failing gate: Gate C (SonarQube: timeout); reason: sonar timeout
- [#14350](https://github.com/prettier/prettier/issues/14350) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAeAhAWkwAgLYCGATgNYAmEA7lADYCWsmZdAzgQEY1yZRwAeMTPV44AsgBEADABYAjDmwA+ADpR0AbRoQA5hAC6ACgB0Aejp5tJrbqMAHKNoCUq1QAk4NLTgDqEIjTIQABoQCFsYOmgWZFBiIioABWIEaJQCGkoCAE9okPYiAjASOBgAZQI8OAAZBjhkADN0ljg8gqKS0ttChm1kGCIAVxaQODx2ODIyCaqCBwGCbTgAMT9CGAiHZBACAZgIYJAACxg8Gm9DungWLrA4UpTLugA3S6ytsBZckAZmohgEgraQgNJrDABWLD4pR6XAAigMIPAQTRmiEukRfltCKQKNQDrYiAwYN46GQYIdkAAOSRo+LNbwFWxbAlwX5POohACOCPgALCqW2LB4cAmEwORDg3LoEoBC2BSEaKOGzTwdD6g2VMLgAEF1oT2Ls4Ak4EQarxkaiQCwtfDEXUFaCQjAOCSyRSkAAmJ0FOjCbQAYQgeHlIxYAFYDgNmgAVDipRWWp5DACSUCmsFKYEJ4W1adKMCyXAtcAAviWgA) — Markdown comment disable next line no blank line — attempts used: 3; failing gate: Gate A (expected output): no source change was made; reason: gate a failed after 3 attempts

## Sonar issues on this PR

**[#15713](https://github.com/prettier/prettier/issues/15713) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBtAFgRgLpIATowwAOAzkgPQUAmcAbnADYTFwBOAdALYQBeAlo0YBDDhDYBzCggC0AVQDKNCGFIUA6nABGFABIAVALIAZCgFFGcLghh64w6vygSA+has3SAHSipiuAiIyShp6JhZ2bj5BETFJaSh5JWoVNU0dAxNzS2tYCmIfVGEAwhJyKloGZlZOHgEhUXEpWUVlVQ1tPSNTd1zbYUKnYgBXGBKg8tCqiNrohrjmxNaU9vSurN6bCiHRn0KtCAgAa3GykIB3bQ5KikthNigKQi5GCkK2OAAzU+CKsOrInUYo14i1kqkOhluhQAEpfdgIMBwd5wYgQH6TCT8GDoYZaDiQLgUc7oYQwc5SZ6MQqkVhgDEhKkcWlwMAcElkikLChcYaMGD8YjCCRwN5QEAAGhALAF0FIyFA9zYEHOAAV7gh5ShhIxzsIAJ7yqVaNjCMBHOAwBTCazGJxwZCfHWkODG03my0KIVgJwSZAwNjDV0gF1cfj+wPBuAADxq-D6Ov07Cg934cC1TsYLqlpF9lgAisMIPBHc7gwArUjRhR5uCF4sOpCZ7MgACORfgquVZGQIGEpBkUDgcFo1ElIADwkEvoAwhAuFxhL2dYxx7nnJYAIJENj8LSjOCq9h2oelrPBqnqdDY9PeuAKTXY-h0bH63uqI0gOhBgCSUFosAKGAu7EDAm7-goMD6pYZ4tsQyouuoprEL28HpuwDDjk4LpsDAXbCousHBkKbA4b2i5sEcKTnOKUrwU4MDqPw1A4sgAAcAAMUofO2-AfPhEiEU2ZZSjAwhaExLHoMgABMUrDC6+jiRmIkgFYWgjqOxjCM4wzCnAABi4iLkQvrLqMEAgAAvlZQA) · [PR](https://github.com/Techkeyy/prettier/pull/2) — preserve line breaks between links in `.md`**

- [BLOCKER] javascript:S2187 tests/format/markdown/replay-15713/format.test.js — Add some tests to this file or delete it. — known: Prettier's snapshot-test convention, not a real smell

## Crashes and resumes

- 2026-12-22T03:36:58.101Z — night-start: night 2026-12-22 started
- 2026-12-22T03:57:07.135Z — issue-error: issue-error #13057 gatekeeper: git add -A -- . :!node_modules :!.tirion :!.agents :!.claude failed (code 1): The following paths are ignored by one of your .gitignore files: node_modules hint: Use -f if you really want to add them. hint: Disable this message with "git config set advice.addIgnoredFile false"
- 2026-12-22T03:57:08.622Z — night-end: night ended (max-issues)
- 2026-12-22T04:06:50.392Z — night-start: night 2026-12-22 started
- 2026-12-22T04:29:37.151Z — night-end: night ended (max-issues)
- 2026-12-22T05:43:59.711Z — night-start: night 2026-12-22 started
- 2026-12-22T11:38:34.638Z — night-end: night ended (max-issues)
- 2026-12-22T11:51:38.132Z — night-start: night 2026-12-22 started
- 2026-12-22T12:00:07.229Z — night-end: night ended (max-issues)

## Fixed since reported

- [#15140](https://github.com/prettier/prettier/issues/15140) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBCA2gQSgAjgRwFcBDGAS2iRwBYcAdOgKhwFZ6mcB2HAXhwEZqABgC6ACgIly0AHQAHKAHMAlCAA0ICHOlQAzslDEATkYgB3AArGE+lMQA2Z4gE99GgEZHiYANZwYAMrEALZwADJkUHDIAGYOunAeXr7+AXLekYrIMEaEiSAJwWTZufm6mfZwAIqEEPCx8fkAVroAHgEV1bX1SHH2CRpEdXAWpnK2IMS6ALRRcAAmC+ogOcRk9pkAwhDBwcTIk-b2y+VKlZgwOWTuhPAWcEYRUQ39+QAWMMH2AOpvZPC6dJgOABGz-MgAN3+zgOYF0bhAELyAEkoItYAEwEYyNpsPMAjBnJUXgMQHJTAlvl45AdyXAEkYIdENJEGTBRsRFHsSfl0kYGQc9kYfPNzFBluTIjBvmR5jA3sgABxCDRGSRkNUcrn7XqNDQwYjuGVyhVIABMGkICQAKobbH1SXBgu4Fot5mFiEoSIo4AAxCBGPaXTIHYi3CAgAC+kaAA) — Markdown: Prettier unescapes symbols in image descriptors — broken on 3.0.0, fine on 3.10.3
- [#15359](https://github.com/prettier/prettier/issues/15359) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEALOAbDEkEsDOAFAIalnkWVWUA0ABAEZPMutvsfMCUdwAvgB0oIGiAgAHGLmj5koYgCcFEAO4AFRQlkpiGFcQCes0QwXEwAazgwAysQC2cADK4ocZADNd+OCbOXrG3FzVwBzZBgFAFdfEB97XAjo2PwwjDgARSiIeE9vWIArfAAPGzTM7NykLwwfUQBHSrg1ZXFtEGJ8AFo3OAATfpEQSOJcDDCAYQh7e2JkDqwh1KhQ9IBBGEjcBij4NTgFFzc82tjUGHsMAHVUXHh8YLA4Gy073AA3O4N5sHxjEHeMQAklABrAbGAFLhJGtQTYYAZ0ic6iBxMofFczOJ5mi4D4FO93KJXPiYC1iKFZsjYsEFPifn8hmjXDArrg+jBUMgABwABlECjgjVwgvJlLm1XyohgxAYbI5XKQACZRFEfAAVWXaGoouD2Bj9AZ9JzEFZRClwABiEAUs02YXmxF2EBAfD4QA) — Excessive indentation of multiline :is() selector — broken on 3.0.3, fine on 3.10.3
- [#15572](https://github.com/prettier/prettier/issues/15572) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAfABJzGvtQHSgyQFok91TyCjNAUcm00AxybQnFi9BvN+x9DqhAAaEBAAOMAJbQAzslABDAE7KIAdwAKKhPJSKANusUBPeaIBGyxWADWcGAGVFAWzgAZKVDjIAZodk4S2s7B0dxGy8Ac2QYZQBXIJBAlylYhKTZaIM4AEV4iHg-AKSAK1kAD0dsvIKipH8DQNEARzq4TTVxPRBFWRJvOAATYZEQOMUpA2iAYQgXF0VkXoMDMayoKJyAQRg4qQt4+E04ZU9vYqakgAsYFwMAdWupeFkIsDhHXRepADcXkzLMCycwgX6JACSUBGsEcYGUUkk22hjhgJhyl2aIHEakCD2s4mWOLggWUvx8oi8pJgnUUUUWmKSEWUpOWi2UtiGGigYxxXhgDykQxg12QAA4AAyiZRwNpSGW0+lLBolUQwRQWQXC0VIABMonigQAKhq9I0sXAXBZhiMhu5FJt4nS4AAxCDKRZ7aLLRRHCAgAC+AaAA) — [Bug] wrong emoji width detect in markdown — broken on 3.0.3, fine on 3.10.3
- [#16454](https://github.com/prettier/prettier/issues/16454) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAZTmArgJwEsYBPdABQgBtCwSAdKRgPnQG0BCASQFlyB5AEoAVAIIA5YQF0W6AFRzyVOAEMAznHQqAbhEIATdLjWEoAc3QwAFpoDixABK4ARukJq1uOGsv4VYAGs4fHQAMwgQ-DgABwiYUwsNPCJSdG1cKihglWdCGnjvADoFRkYuUPQSCFx0Kx1NcNwoQxV0JIJiMnTM7Nz8slNLK3d0aPwIACscGAAadAB3TRVosZxCFXhK6pCbKmi3KHR9dzAqCBNzNxhC9C4tNQChja2aqAgYdDAojaX0exgnK53J44HN1FdPtUqIY4AAPWIaIaabpZPx9TqWCDoAC2KhoYEI1R8-hgER8zjg4SiEJGUTU1G0cH0hVKUFQ7PQghicQSFHGYG8alZwixUVi+A+rXaKS6GVROTynTm0WU6ga1DO8yRiLU8GiaiQrIAjDclKpEd8wFZ0NUPqScZo2AAKABqpmIWDqVn0cAgAEopE6rDAYPqkAB6cMwebEeD4QqQbHht1QYgAfUwXp9-pth0ArBuAeV2tAFWsIYyHgpi2i5sR6qgR0GK4iyoAAmU3jbQGX4+mAqPJMo7eL6EaLxaA2irWZFy3qK0hzUynXDHS6mKm48eHCdWCBaj1gFSHCmNmLjfS4AXMxgAZhuoiomraEGxmnir7CEXuGg8vKPhm0PEDA2XlpzSWc0XnEgWwAFhuO4Y0fU81FiZoq3rSJuQlUZxmxMcqBIMFAjeeZlH0MxeWIHwogFUdJTQsYIC7VcLCPdBvHfH5DHfOAaCyT9MPpKhcC3FsAFYbgAdQiR5y2tD97RUfR9DpYk0OONRTnON8bHAnpIP6ZDUJMZwCJbRgFGEOooEeesBJeEJIAgaJsi3LQ0PUExdSPAUDjaHAOkuawRlEXVxhwyZpmKORGBAGYQGcrc1GQUAVHwcZ5nINKEGSlA8XmFQSGS+LnD8QI4BgTAVFfAAZUw4GQUI8Q0EqyqCSron8BJkBgfAvHijRax6vrQRAOEXKIV9YDxYRgigNLCG8RrmtGi4zGUABFXB3gapAmqoFqQAmNRYUwBJNu2+BloO0aAEdLrgchxn1ZAQHUABaLImSZOKQF6-s+LMABhF9cVevEqF+tblFEEMiGcETHuCOqsmuw7g2xKhJOGeAUP8OBsCgEx4i7UhXrADxfvSOAuGaBBKpHMdRGaTBSGUNHRsYjRJL8aJXtWDR8EZX7TEFmAnpUMwwb2lb4s6-BBde3F8ACfQ9ygX6xlMGBJIMaxkAADgABniqJ7sIKIJallQOfivtnF1-R9aQVt4uMOBhByXL9sOuBsQpZSmRqo8zFwSW4AAMQiTd4nMcGRIgEAAF8k6AA) — Incorrect formatting for highlighted notes in GitHub flavoured Markdown — broken on 3.3.2, fine on 3.10.3
- [#16712](https://github.com/prettier/prettier/issues/16712) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEB6AVAQ3ajAjHAHSgBMBLANwAJgBfEAGhAgAcYzoBnZUTAJz4QA7gAV+CbikwAbIZgCe3Jnj6YwAazgwAypgC2cADJkocZADMZnOMtUat2lmpMBzZDD4BXGyGt6y7l4+cAAeLHB8ZAawMgAqEVD8ZHCSltLWTJyu0nAAip4Q8BZWPgBWnCHa2XkFRUhpGSAAjrVwIoIskiCYnAC0pnAkg4wgHphk0q4AwhB6epjI3dLSI1lQLjkAgjAeZHie8CIRxqbF6T4AFjB60gDqF2TwnE5gcNoSj5SP8otgnEogCjeACSpAQOjAkTYm1I2hg8hyZ0aLEE1luqhYixRKQiFDMTBM1j4MHamBc8yRPicfCJixy-xGKJMMFuZBIMAuyAAHAAGJh8OAtMgC0nkhb1EpMGCYPCs9mcpAAJiYnmssRlqUlIDgejwgyGJEMmHWnjJcAAYhA+PMdq5FpgDhAQLRaEA) — Less parser breaks the code due to comments — broken on 3.3.3, fine on 3.10.3
- [#17048](https://github.com/prettier/prettier/issues/17048) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAeAJgSwG4D4A6UABEagM5xgybQHEmnwAeMAhgE5yu6uH4yoA9MzaduhEkIpUaUOkKx5CIADQgIAB2rQyyUB3YQA7gAUOCXSlYAbI6wCeutQCN2rMAGs4MAMqsAtnAAMphQcMgAZjYULm6e3j4a7qEA5sgw7ACucGoU-pjpWTkgcEwacOyYgbA2ACoVUByYcJZR1jEgZKnWcACKmRDwkdHFAFZkTD7dfQNDSG0dAI6zcCaGGpYgrGQAtGFw6AeqIBmsmNapAMIQ-v6syFvW1sddUCk9AIIwGZjOmfAmCohMLDdrFAAWMH81gA6uDMPAyEkwHAfBYETgEfYHmAyE4QNhsgBJKCHWA+MCVLQfUk+GD2HqgjoaQwUGFuDQPFktCrYcJqUIUdgwNasFJ3JnFJLsIUPSHQ44s0IwGGYdAwcHIAAcAAY1JxlphOKLxfd5iM1GxnKr1ZqkAAmNSZCi1VjOVoWkr+ZwHQ7oIKsN6ZMVwABiEHYd2+qQerH+EBAAF9E0A) — softline added in close tag of textarea element indented with a tab — broken on 3.4.2, fine on 3.10.3
- [#17296](https://github.com/prettier/prettier/issues/17296) · [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBadAdKAHAThAWzhgAs4BXAZwGFoAzASwHMAlOAGwgEMATOXJFgAEQhgS5M4gqCJG44TBpRi4AnkiEBHcl1UA6BhGGz52CJQYwIajXkLEyVVBGz8uV3AHo7RUhUqokFCMTKjynLz8xiIAxKJ0QlAQMEKUxEJc2NgAavwW0EKMHDyF+ARC1CRcuDB6qlwE7KKUQlRwPNFCMBIaGCB9nZRVvf39UMZxvCU+Dv5CQSFC4dx8uELsDABuCHCULVxQJfK8DFC7LXYARnB6QgAicHRc5OwwGk-sacYIXJfscAAFfDXd5cT5wLATOIASQSlFcYAYRR4ABoumQhGYeAByFpWf64dyGKCUPRQpaPDQkGAwbCUJCeTwAa3I11wZ3gpMMnh4EDAlE8QTAcGwMAFC2Y5EJMGJnm6pxgqAOPFQ+LcMugnlksRixjV0uJ9KEAG0ALqdIRxVBCJlwdRCPpJPhhCD-PQstkc3YGCCecTKKJjbWW2QudXWEYAUW0YIGMm1cREmzB5CkDtGkPjcXklAgUuF83ozEK1kxZVmVFowWYbAiq2MObzuGFRuAAF9Otm4NpdmLpAnZGBsOQNAAmAAM44IndkRAI1ntAFZxwBZBgzjYESz0mciIcjoQTqe7oRzhcaZdr4wN3ZNlsAfU5byE7b1rvVhsfvY0ZszIBRIAuBqJLIKA1T4AA7gC1QIJQyAgGCEG6HBAGXISYC2jAADKDRwAAMqccDIB8aQARAlwAFZwGAMAAOqEtg8F4Ls-DbP+IBoVwGHEFh2BcacTDICoqYAWkW5CbgIkgHAAAeri4GICDdOwADy8nuNYALmJYxLwQgPDsbJ8mKbAYIACr8FA1QMLsxFgqRIAWFATD-AAiuQyREUgJFwABFGUDJWECW5HnwHZ4IAdonlAi4cEoFwARnO07TsSoXAMBszm0AQ4jwWC7DsU5LlwAAgjSCmXOQ8AAvwBFnOFDnUo0tEkJYux8cKWGwTpmyWKo8H8ihICbKm0KHEpWFgApoolYcWEwKo-wNb5IB2Gk9GZExOasURAGnGkNRAhIuXefZK18bgB3wfUjTsXgCq0QwPCkMgAAc44AfI2gMPIR1MCdPkAd0lyPc9JDIKOAFtGZvxxYD0kENcPB8DweEHEwOiSAAYtY4g0gJeVVRAIBtm2QA) — YAML - Indented comments after empty braces trigger newline and same indentation in front of braces — broken on 3.5.3, fine on 3.10.3
- [#17690](https://github.com/prettier/prettier/issues/17690) · [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBiABAJTpATgEwEsoBzdATQgFdd0BlMXOBdAMnQEEqiIAdKfgDEItAM6NmUdEzxFSAGnQB3OAHIANuvQAjOOiqjiZANoB5AEJ16MboQgBdABQALGDAAOopAHpvEbaLuuBAAVjgwAHSQALbeAJTKzoRgzugAntQaWlDM+OgwEOjEojAAhpoRFJma6DlweQXokFAAZoQkNHoWVnQ2POilougtEJoQSl78-ACMlQDihY0AVEuChOp63vRwbkaiK-wATJUAklIwznorXDwr+aXaA1B5zW0dTOj4cABuyXBDg2Go3U41EUyk6HQAFp0CsACL-ADWBXcnFsEBWSHQcMIogeG3w-Eh0NhSwAsslvFwAB7rUq4NJo25LLEcOEcAAq6EcAHYANQADgSjkwZIAouhzA80i1SmA9AAFYJxImQmErClgKlUWnqemMm52dCHTHoTXBdzOaB6RzmdRUPR0KDjbTldQqgQQ9AAQjMlms6KZRoRv3loicMhEchIUNKzyh9UIMCMUPETAQYEGMFEEUGoh2oj8AVTfTssfRUK+of+EXcpA9-AAzKdzpdSaYqB5O3cytpFPmYO3O+5O2aIF8e4VrvhvnH5fg7nG8gh8VclobChzcHLEca7sR8m2VthZEYew9wcSADyEaJkUS4MAAXl4IEjBBTS4TRGTpFTEgzLMczzAsi1EEsK2oLsYChd9oyhGBtzAREczrEhXwGdQYBfEBugDfoO2grAcCjIx0C3HcwRAZRCHwC4cIAFgAVgAUlfAA+cEGMqUx3BYFYxR-O4tmnWcoHnIMMSWdAlQgPjcGTf4nheaA3k6cikJQgYhhGMYJkvNVSU1bVqVNDlkl3RCd3QaZ0GgdQ0lVEkNUpGk9xZciLPyTTjTsqAHIMn0-R6UtCg4Gc53qSSZItOAFMIf4IxIj8-y-RNfxjNNJEzEpgNEAdC38cCSgrUoIvE+pyx4KEgjkuLFNQ+twSYypKCodBRCtKh1DyZ0lA65gzVcnUOqtJQyIuPRDBIKByiBWgvlEZE5IGQMlyGrU3MOUbxgmttptmrQRloSb0GiZILStHJWuoM7SkZJhZuiPRJvzVb+irP4hm0B72lcJp1Asva9CevQD1O65Awpak4sXZ4Bo2MAMtJbBQZWSoAFU3tO0GhnhJEUUkuG8hcxg5KuuA7iYQJwkIb44AciJApvO8OsfHC4M-eN0pTLLANy3N8tAoqIOq0oK3OmHcFrUgMPKbDXzw3pAw3IapYw8a6OcHCmIABjYkBOM9AA2THnji0k6GoR9-hWRQkkHFY+WJgZ8BJpYcUCPVGQAYVKdwbCYSdXYaNtolKA8+c9HkeL4qQOQgMp1GhwQAA1+wZ8JOHZLkeW8AUM8HU7vlGKhnrslpOAAORs7xtsaXWIl1z5HnWldtA2dAABkIDk11kI6xZnFKQdxf6KCR0HTMpF0aRkq+PJflKbPOXQPOBWZ2973Z19OdS7mf15gDxKAwWCu8Aok8lqEQT7ndUx2Kh3Bl9DqPlnCE6T6Hu979x+93Ogj93Aa1ovRV8esDZG34G1O6jI+r6DekrUK+RChwXSNbDqx9lJnQuuTa0lQORtl+F8IeI90BIMDONGotV8BUHlDRGozQyjgyUIUEocU4CLE0qIRQ1pEjJFSLiQ8U00jsOiO9I061TqJ0uCdYeU9oDMKgEMU650yaWj4XvEgTNPQwPDoycanUUEDRsKiREcA0jaAgPSPInURAwDAJ2HSIg56nlIPoc2tAViAN2KQfY0kRJLAABKJ3MaI4O4dzHoEBi0PQcBBgJWlvwEA8gQByWTNAUQyBQD0mCEoBU9IEBZJQOUJQ90smpO0JpHYdBSjPS7sQOAyBZTqHzKk-wYQkYAHVtzuGQCAII-w4r0xSSAKpO4anuDlEYZAiEHSpPzOdWZuB5kgDgNSeSt4EBJ14nFEeIgFQQEMBkqA-SED4FGeszZz1YDlA5HFWauAErFJaW0kAhhSAbAAIpUETk0pAry4CpJCKIakdAjDfN+fAZp5Q3kAEcoVwFkp4fpgwoR1AXqMqy6wjA+wgNEcOqLNCjI+SQDYHA3BPO0J2JFcUGk5Bha0oFIBXDRHUF0h2-wpnykAcopMdMkxpH6WAfKozvgOjOF8WADAnkBw4M8XoaQNiMrebVfMPT-b9MGfmXAIzUnFHqkqUoJBCUAthcyqZuAdX9PDrgRE+BxinNSUEYgMAumgOcMgAUutUlMARYQJgRqTWlBVcy3s7qtbIEOKkgwcAOQPBeea1JcBoi6DdvULucYOjGrgMIXA4dfEkFRZ2CAIAAC+ZagA) — Potentially cramped appearance of sub-lists in Markdown since 3.6.0 — broken on 3.6.2, fine on 3.10.3
- [#17703](https://github.com/prettier/prettier/issues/17703) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAeeBbADgGwIbwB8AOlAARmpYnkVkCCOOZAjgK4TwDOZGbXMMgCM4ZAE5wwcAJYA3OABMy0APQQxwuADN1o1EMLBgZBAoAiBOADF1GAvCUBfR6hUGAdKQqvqpV5lxLQhAAGhAILBhpaC5kUDwxMQgAdwAFBIRYlDwcZLwAT1iwoTE8MABrOBgAZTwMOAAZaSg4ZC0crjgwiCEAK0kYAHVSrGQQLAlOsXlQkBKyypqsMuaAc2QYMTYukE6MaQ2tnbgADyw4MWl62ByAeXPSmHVUiC5pKOgx01nTh6uEGA5AAqFygCWkcCy7RwnTCbygqxwcAAihx4G0OjtelwTtU1kjUZxWkhobCQOwiakklgsiA8FwALQtRSKWabPDSHBrADCEAwdjGORws3hiLg9Bgm2kQjY8FSFyaLQxMJ2AAsYBgcINVe9IcspNVMu85O98mMwFwiiBZNsAJJQBQA6pgS6RegO6owfJI5VkiavODDPCjFATSEXGZhZpTGBUvCrAUkzFhZZiKZjG2tFOXWCDaQKGCq5AADgADGEJOxpBI4wm8L6doChHmC0WkAAmML8OBAvBCKHJkBwDAiBSOhQNPAItjx6y2exrQWyiAgZxAA) — Character immediately after closing tag of inline elements cause unnecessary line break — broken on 3.6.2, fine on 3.10.3
- [#18952](https://github.com/prettier/prettier/issues/18952) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAucAbAhgZ0wAgGIQQ5wAe8UAJrgDICWMAoqnALYIw7AA6UOOATggpx+ACgCUnHnz6CYAV368AFjBaoABtJkAeCrQBuPbTNNmA-PszoARswoBeACTAAZoQ+ev3n7884AHwCTM1CbdAjIqOiY2Lj+AF8APhDQ0w0AbhCEnhyoEAAaEAgABxhaaExkUHR+fggAdwAFWoQqlHRUBvQATyqim350MABrOBgAZXQ2Oig4ZFdOzDgiiBsAKzgwGAB1IZLkEBLBZf4DeYGh0fGJkuHaKABzZBh+eRWQZZZaF7eP0hKIlobFgnQA8oChjAIPwmhBMPQKvkUEJCiAAUCQTBOgAVERQWq0ODtRaoZZFBFPZgARXkEHgCyWH3WmBIEwejxpdIZSFJ5JAAEduXAmvUSu0QFgALRzODCCho17oWioDkAYQgLBY6EOnVQaMpnLgAEEYK9aDZ5PAmiJZvNeUyiqp1DtlPRiXcwHAJm1EQZ6D1DmBsGiDO8AJKUdgTMD8WhlY2UCYwHrMRlkj7HeFwPboA4oY7EkTnNFCMGuO2HVCuNEPU4wUXoR7a9P8u78U6HFOAzCx+MwNHHB67WgUGDKZAADgADEVBELaIJG82dQ6M0VsTYdqPx8gAExFeTLHG2EmO9EsGxy+XUdBPeRNuAEfjas0c3VWiAgBIJIA) — Multiline templates in Lit should start with a new line and be indented — broken on 3.8.1, fine on 3.10.3
- [#20048](https://github.com/prettier/prettier/issues/20048) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22**a%20_**b**_%20c**%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D) — Markdown: a second formatting pass removes nested emphasis — broken on 3.9.6, fine on 3.10.3

## Still broken

| Issue | Playground | Triage | Fix | Outcome |
| --- | --- | --- | --- | --- |
| [#13057](https://github.com/prettier/prettier/issues/13057) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAGTgcwIYA26UEMAlmHOhAGboDyADgugCpwBOAtgM7oCCHMAAsyANzgAdKAB4AhAFoFHOMICezJDxhqCcALwB3MgBMYwpAEYADNcYAPANxKAfNJAAaEBEbloPZFA8Dg4IQwAFYIQAlDwxCFNPEAAjDjwwAGs4GABlPC44TDIoOGQaQh44L1T0rNzGdOKcZBgOAFcqkDguZLgTEz7MPCgcNrwcOAAxCG48GHIR5BA8NpgIJOEYLgIAdVF4HgbKHOiycjEztSWwHgCvYsqOGHC0nC48MorOgCseexymnoAIptUilJDlAiVLwNDiPJbvDgZExhKBJRgcYowHamczIAAc1hhoUqOzSjCWGLgjwkSQAjqD4C8fDFljwFCU+n0kioGWQVC9xu9PlDOpUuGQWu0xYC4CCwSLoSAYHhkjizMJkAAmLytPBkAhNADCEC4wpQJBKSTalVYqpikKVYg6AEkoANYDkwJjfPx3TkdHpFZ08Npg14UWBwyBfvYAEJpTLZPIFIpWiFfLwQVaMVZaqUdAC+haAA) | test ready | attempted (1) | gave-up |
| [#14350](https://github.com/prettier/prettier/issues/14350) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAeAhAWkwAgLYCGATgNYAmEA7lADYCWsmZdAzgQEY1yZRwAeMTPV44AsgBEADABYAjDmwA+ADpR0AbRoQA5hAC6ACgB0Aejp5tJrbqMAHKNoCUq1QAk4NLTgDqEIjTIQABoQCFsYOmgWZFBiIioABWIEaJQCGkoCAE9okPYiAjASOBgAZQI8OAAZBjhkADN0ljg8gqKS0ttChm1kGCIAVxaQODx2ODIyCaqCBwGCbTgAMT9CGAiHZBACAZgIYJAACxg8Gm9DungWLrA4UpTLugA3S6ytsBZckAZmohgEgraQgNJrDABWLD4pR6XAAigMIPAQTRmiEukRfltCKQKNQDrYiAwYN46GQYIdkAAOSRo+LNbwFWxbAlwX5POohACOCPgALCqW2LB4cAmEwORDg3LoEoBC2BSEaKOGzTwdD6g2VMLgAEF1oT2Ls4Ak4EQarxkaiQCwtfDEXUFaCQjAOCSyRSkAAmJ0FOjCbQAYQgeHlIxYAFYDgNmgAVDipRWWp5DACSUCmsFKYEJ4W1adKMCyXAtcAAviWgA) | test ready | attempted (3) | gave-up |
| [#15713](https://github.com/prettier/prettier/issues/15713) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBtAFgRgLpIATowwAOAzkgPQUAmcAbnADYTFwBOAdALYQBeAlo0YBDDhDYBzCggC0AVQDKNCGFIUA6nABGFABIAVALIAZCgFFGcLghh64w6vygSA+has3SAHSipiuAiIyShp6JhZ2bj5BETFJaSh5JWoVNU0dAxNzS2tYCmIfVGEAwhJyKloGZlZOHgEhUXEpWUVlVQ1tPSNTd1zbYUKnYgBXGBKg8tCqiNrohrjmxNaU9vSurN6bCiHRn0KtCAgAa3GykIB3bQ5KikthNigKQi5GCkK2OAAzU+CKsOrInUYo14i1kqkOhluhQAEpfdgIMBwd5wYgQH6TCT8GDoYZaDiQLgUc7oYQwc5SZ6MQqkVhgDEhKkcWlwMAcElkikLChcYaMGD8YjCCRwN5QEAAGhALAF0FIyFA9zYEHOAAV7gh5ShhIxzsIAJ7yqVaNjCMBHOAwBTCazGJxwZCfHWkODG03my0KIVgJwSZAwNjDV0gF1cfj+wPBuAADxq-D6Ov07Cg934cC1TsYLqlpF9lgAisMIPBHc7gwArUjRhR5uCF4sOpCZ7MgACORfgquVZGQIGEpBkUDgcFo1ElIADwkEvoAwhAuFxhL2dYxx7nnJYAIJENj8LSjOCq9h2oelrPBqnqdDY9PeuAKTXY-h0bH63uqI0gOhBgCSUFosAKGAu7EDAm7-goMD6pYZ4tsQyouuoprEL28HpuwDDjk4LpsDAXbCousHBkKbA4b2i5sEcKTnOKUrwU4MDqPw1A4sgAAcAAMUofO2-AfPhEiEU2ZZSjAwhaExLHoMgABMUrDC6+jiRmIkgFYWgjqOxjCM4wzCnAABi4iLkQvrLqMEAgAAvlZQA) | test ready | attempted (1) | pr-opened |
| [#19582](https://github.com/prettier/prettier/issues/19582) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBLAZgAgBQEMCUmA9AFRglHAC+AOlAO4AWqANnDgcWRdXQM71UMMIw6FS5SlRAAaEBAAOMVND7JQuAE6aI9AApaEalLhb1cATzVyARptxgA1nBgBlXAFs4AGVRQ4yOimfHByEDYAVnBgMADq9grIIAqacCGaAG4BtvZOLq4KDn4A5sgwmgCuoSAhHqhlldVwAB4KcJqoXrCmAPJt9jAQmnoQfEIqUEkIACayIC39nQgwpgAq7VBaqGmBwdVjUMVsAIoVEPC7LCFyEXzNriUnZxdIQVfVAI7PcHo6CsYgXB8AC0-jg03Bc3KuFYJQAwhAPB5cElTCw5gcjnAAIIwcqoGwVeB6dq+fyXa4gRgwDwsWLMeB8QpgOCuIzjDJCCxJMB8awgDJVACSUAhsFcYA6SmxotcMAsbAp1RSozg8VwiRQKTS7SycxmPXQZICKBY6DmfnSMF+uGKyKVckKmnSSRsuBscHRjo6sFiqGmMEYyAAHAAGOSpL6oVI2u0o157OQrGx+gNBpAAJjkFRCq3dxjelLgHg90wh028uEOFVtcAAYkNkXiSqiiRAQFQqEA) | pending | not attempted | pending |
| [#19727](https://github.com/prettier/prettier/issues/19727) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBLAZgAgBQEMCUmwAOlJpgPQWa6kC+ppVmARqXADYDOcmGOLQiTKVqbKAyjtuvftjBDS5KmHqMonHkSWjMAOgP0QAGhAQADjFTQuyULgBODiAHcACo4S2UuDi9wAnramLA64YADWcDAAyrgAtnAAMqgayOi+PKYQLABWcGAwAOph5sgg5g5wPA4AbnAmIKHhUbHm4akA5sgwDgCucKY88ag9-YMgcAAe5nAOqImwvgDys2EwEA5uEFyoVtDlCAAmjdNrCwgwvgAqc1COqNXpmRO7UJ0ccACKfRDwzzJTLkuFMYl1Pj8-g0kBlASAAI6-eBuZzmbwgXBcAC0GjgRzxjV6uFQHC6AGEIPF4rhyr4OI03h84ABBGC9VAsPrIuYpNIwl6mAAWMHiHCKgr21XaYDgMS8e1QtT2AXKYC4wRAtQGAEkoPjYDEwPNLMy9TEYAFPgCshVnDwSrgyihKtU5vVTnrluhedCQBx0I1UjUYCjcJ1qdaJu0HDVyixcCxOI1KqliqgjjBBcgABwABlMVURqCqofDNP5cKuLCK6czyAATKY+jxrgnvLCbXB4omjvijklcO8+mG4AAxTbUtldWlciAgOh0IA) | pending | not attempted | pending |
| [#19847](https://github.com/prettier/prettier/issues/19847) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAOQOIB0r4A+6AHusQJ7n7q122EC0zTL++GO7UxZl1Ueq0bDC3DAHkA0t17l0VMYPLMRqpR3TTZpeYqLr1IADQgIABxgBLaAGdkoAIYAnZxADuABRcJ7KRwA27o4U9qYARs6OYADWcDAAyo4AtnAAMlZQcMgAZoG2cKYQ4QBWcGAwAOpR5sgg5s5wBc4AbtkRUbHxCebRmQDmyDDOAK6FIAXJVkOj43Ak5nDOVqmwgRKLUTAQzp4QtlbW0HUIACYmIPObKwgwgQAqS1AuVk25+eMHUP0BcACKIwg8HeAQKphKthICQGvwBQOySDyoPGAEdAfBPG5zH4QI5bIwsnBTkSLsNHFYAgMAMIQZLJRx1QIBC5fH5wACCMGGVnCIwxSwyWRBYJAAAsYMkApVRYcmr0wHAEr5DlYWocKHUwLYwiAWmMAJJQYmwBJgZaWdlGhIwCi-YXjBr7ODVRy1FANJpLNoXM4SHKChEgAI5C6ZZowTGOfr0+2mXrOZp1enOGKnDxQC4NTJVKynGCi5AADgADKZGmirI1I9GGYiPqY7uFKrn88gAEymEYFe6OcJ+JEiuDJcJE4mnNKOb4jKNwABiO3pXIGjL5EBAAF910A) | pending | not attempted | pending |
| [#19955](https://github.com/prettier/prettier/issues/19955) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAPATAAgLyYBQCGAlDgHz4GYD0AVJgISY1XUsDSAOlEV1wG4EATpgw4KJbOULU6jZq0yduvKKNyEJUvACNNmYF0yYweIgG4uAXxkMmLKuy48o-ISKzriZfDr0GoRibmVjZy9o7cIAA0IBAADjAAltAAzsigQoIQAO4ACkIIaSgEADbZBACeaTHaggRgANZwMADKBAC2cAAyiVBwyABmpSlwMRDaAFZwYDAA6nVxyCBxgnAjgnz9NXWNzS1x9b0A5sgwggCuoyAj7YmnF1dwqHFwgomdsKUA8i91MBCCXIQFKJJLQJYIAAm0RAT1+7wQMFKABVXlAhIk1oNhlcQVAjiU4ABFc4QeD3S4xCYpVAtY6Eklk-pIIYlEYxACOpPguSycSKIAIKQAtH04JDxTCzgREiVjgBhCDtdoEJalEowvEEuAAQRgZ0S2nOPNePT62LZVwAFjB2iVZlbQWsDmA4C1CqDEnxQRUlmAUtUQHxLgBJKAS2AtMBvBI68MtGAVQkW9nLLIjeYERYoFZrV6bGFQr4DM3MkAlAYw3rrGC8ghHFUpq4HQTrJbaAjaOAamIrXpzRKQmBW5AADgADDFVlzEqs6w3VSycTEkdpZoPh8h0DFziNkZ2iqzU3B2l3IRLIV0CPjzvW4AAxAEq-XHNXGiAgSyWIA) | pending | not attempted | pending |
| [#19968](https://github.com/prettier/prettier/issues/19968) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEB6VACAjAOgweQCMArOMGDGATwAc4MAbAS3gCcBDBjdgZ0oAt6PJlADmDevwCuo0XAAmlWvXatRUgLYIYAHSi8qUMBgBmUozCbQMYXnCwAKVhADuSDACERogMLQoZJbQAEquAJTuAArOGkw8cAA8wBjObp7eflAB5FZQoS4A3BiE5vIS7l5iPqwK2kycHqUSRexgYHA8PAAqEADWCO48MKzeLVIw-BAjAF7sQVAAanCswtDuUJqEyxgAvgB8GMB6GClwMFKsUBgbDFy813AAbssFejt6eugYAEx4RKTkJR0RgsZacB5DBQYOAMeIuQQ1DAiAT0GrnS5AuB6MwWXI2OzfJyuCoZfyBXL5CIYYJkKbyBJDEZiAA0hxSxPSVTJORCriKJSgZTgJKqNXkdQaTTgLTaHW6fQGGEZo2440mMzmuSWK1y602232h2Op3RVxudz4AWerFeUB2IGZIAgNHmPGQoFUqUiqgQbpQnBc7CobsdhA4YH6MAAyuwtAAZERwZAmTjxR0QEiBADqHBoyBANBq8VYzwdIDDrUjUZorW8yGGUjgjvisXrrEbjrgAA86CMtLBOPhe3MppEIMJ5vmEPIy93e0x+zBOF1lvoRh1k6mmyBhGIJABFKQQeCb2Hb4g8LtR7wHo8npAps+OgCOd7g0WdfpAvAAtAFajOjrDOwTDMFyGgaOw+acAwZa7uIcAAIIwMMTAlPAkTLAmASnmmID8DAGgMFm-CgjwNbtFGvosEwjwsFQ+ZgJ0ZaPI2ACSgraFGYAjC6iGClG1ASLh26FuOcA5uweYoIWHTLKWnaCvgJjYUmKAMCYZYiMWMDROwoiQSJjo1isyz5tQdA8DxTAumWhYiDAWZMPIEzIAAHAADI6NSvkwNR6QZUEPluQHsIQTkufwyDfI6UjxF0YV+o+eFwBoWzyOK8hxuwYhSPpcAAGJTJBKF1v64wQCAOw7EAA) | pending | not attempted | pending |
| [#20046](https://github.com/prettier/prettier/issues/20046) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22*a__b__c*%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D) | pending | not attempted | pending |
| [#20047](https://github.com/prettier/prettier/issues/20047) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22alpha%20%3C!--%20retained%20comment%20--%3E%20beta%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%2C%22proseWrap%22%3A%22always%22%2C%22printWidth%22%3A20%7D%7D) | pending | not attempted | pending |
| [#20096](https://github.com/prettier/prettier/issues/20096) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBDA7qgljABMXGACwQAoBKfAX1yoG4AdKJjbPAczhgAUAnCALZYAznDogANCAgAHGFmjDkoVL37puqhEpSoANpgCeSqQCNeqMAGsuAZVQC4AGSxQ4yAGb7RUiKYBWcGAwAOoWMsggMrxworwAbu5mFtZ2Mpau7MgwvACucFKiQtl5BSBwAB4ycLxYjrD6APLVFjAQvNwQwjgKUJEIACaS5VU1dQgw+gAqNVCqWLGe3mXdUOx6cACKuRDwS3o+IP7CFbaZG9u77kheB2UAjjvwfLI6aMIAtG5wAz-DOdg9JkAMKCASoSL6PTDVbrOAAQRgOSwplyzxqLjc+0ORBgAj0ISIOFi6TAcFs2h68RwhkiYGEJhA8XyAEkoL9YLYwLU5PD2bYYIYNtiytEunAwqgIihorEaolhoNGh5MdcQHoPMNXHEeBZ2OCRVJ0rw4pFBdVhNysHJhtFXKEsANiMgABwABikMUeWBifFQ+ohN2WUkmphCjudSAATFJcqIpqhTDpboc4AJTD9fgMnKg1rl-XAAGLtcFIzKQtEQEBUKhAA) | pending | not attempted | pending |
| [#20105](https://github.com/prettier/prettier/issues/20105) | [playground](https://prettier.io/playground/?version=next#N4Igxg9gdgLgprEAuEAfVAdKqAEBaPHTbQXg3ALHcB4Nwb-3BYAhMEsd6uwcx2mTAzHeoEFit0-8hYqnJ16LOux4gANCAgAHGAEtoAZ2SgAhgCcdEAO4AFXQg0otAGwNaAnhrkAjHVrABrODADKWgLZwAGWUoOGQAMys1ODkIRwArODAYAHUXBWQQBR04KJ0AN1CnF3dPLwVXYIBzZBgdAFdokCjfZRr6xrgADwU4HWV-WCsAeR6XGAgdIwg1ZRVoDIQAE1kQLtH+hBgrABVeqF1lHPDIxpmoSss4AEU6iHhjyyi5OLVOryrLm7vQpAjHxoAjrd4EZ9ApzCAtGo8CE4Is4StalplJYqgBhCC+XxaDJWSwrM4XOBcGC1ZSOOog3pBEIPJ4gAAWMF8lmSDNmOXKYDgXjMs2UeVmtgyYDUDhAeQaAEkoPDYF4wH0lFxZV4YLZLnTGllpnBUlp0igsjlegUVkshmEaT8QJYwitgrkYKCtJVsVq5OUdLkMtidG5FoYoCsssEUspFjAGcgABwABjk2SBymyLrdON+JzkW0cyQjUeQACY5HUotstI5zH96XBfI44fDFgEtOc6q64AAxCbY0lVXGUiAgAC+Q6AA) | pending | not attempted | pending |
| [#20162](https://github.com/prettier/prettier/issues/20162) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBnA7gSxmAFgAgAoBDASn2HzGNTnwEYl8B6ZqgHSkoCMBufAL6DOIADQgIABxiZoqZKEnEATrWXIQMAJ6S4qMMszSQAgUA) | pending | not attempted | pending |
| [#20164](https://github.com/prettier/prettier/issues/20164) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEB6VACADgJzjGASzhwFpCBzKCPAHSkigGcYMBDDDAXk4G0BGADQAmQZwwBmALoBueiEEgIWItCbJQWNjiYlkIGAE8scJmByEVCkDjZQKcAMoxtMZPwCci2-bgBRKAATZAAWYQBfcKA) | pending | not attempted | pending |
| [#20174](https://github.com/prettier/prettier/issues/20174) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAbOMAEBDJAdKTTAegCpMxNTiCiAVAbgJABoQIAHGAS2gGdkoDtgBOfOCOQgYATw5w+YEdy4gAvmqA) | pending | not attempted | pending |
| [#20176](https://github.com/prettier/prettier/issues/20176) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAucAbAhgZ0wAgII5wAe8UAJrgEIA6UA9HTmLQDwAqAfDsAL60gAaEBAAOMAJbRMyUCPQAnTHHnIQMAJ4i4mMPPFiQPHkA) | pending | not attempted | pending |
| [#20199](https://github.com/prettier/prettier/issues/20199) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEASAOughgGwA4AWWAegFSoAEWUAJhRugEZwwnnpQenvpEzAAPAL4B9AJaVqdBn2ABPUQCtU3DiAA0ICHhhjoAZ2SgsAJxMQA7gAVTCQylwWscw5sYmsYANYsAylgBbOAAZMSg4ZAAzXH04TQhGRTgwGAB1DzxkEDwTOFiTADcItw9vPzxPMIBzZBgTAFc4kFiAsVqGprgBPDgTMSDYXAB5Ho8YCBMrCH0xXWgshBoNEC7R-oRWHAAVXqhTMTyomKaZqCqcOABFeoh4I5xYzUV9AV9qi+vbiKRoh6aARxu8Cs5jw9hAWH0AFpwnAaHDlnUsGIcNUAMIQAIBLBZXA4Zanc5wACCMDqYkY9WBvVC4XujxABBgARwqQIszyFTAcF8dlmYgKszkWTA+lcIAKjQAkrQNr4wH0dMTaL4YHILvSmjlpnB0lhMigcnlekVloshpFad8QDhIsswvkYCCsFVsZrNBUTPkstiTF4aJYoMscmE0mIaDACMgABwABk0uUBYlyztdOJ+x00rEYqXDkeQACZNPVYlssIx7L8GXAAswaPCaMFqFV6i64AAxCbYsnVXFUiAgIRCIA) | pending | not attempted | pending |
| [#20220](https://github.com/prettier/prettier/issues/20220) | [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBDAzgTymABAMwFccYBLaXAEwgGUZD98AKAHSlw91QCcBzARlwB6AFRJc6GN1JReuEUIA0wobgAqACzgFS3SVz5tOB3gCZhYiVJlyFK9VolxIUSibYBKC+IAK3CAC2pOhwADyS0rIAfPKqQqqa2txw9NzsAG6oADaEcGzARrgu6BBZcAB0WRC8TADkMBqoUADW6ACEtR4A3GwAviCKIBAADmTQ6MigPP4A7j48CBMo2TOomBODAEbcqGDNKTSoAXAAMjJwyPjZIYMQmwBWzjAA6jvDyCDDySHc6RdbOz2B2GuxsyCkuUGISC4O4kJAcAAHsM4NJjrBsgB5FE7GAQbg+CDoUhjKAfBCUAYI5Go0jomDZNSoqA8UhwJZXLI3EDE2RlACKhAg8Eu1zgg3u6ERNBsAqFIqQnO5AEd5XA-CMlmh0ABaKBwOCUQ1UqSoUhZGwAYUCAVQH2yWSpvN4ZQAgjBrJtCPAfKizvrRVzxSANDAAllnhoSeyQWA4DRFiTSOkSZgPmB0BsQOlcgBJVwIGA0MDSUau1x0TBlQPcr5EuCvVDvFBfdmov5UimY-D+i4oLL4KkyH4wPyoXi2mvBkF6VEfTaoTZwR2DL4yF6kSgNZAADgADINkqrdOqdhO7YqxYMGZtnpvt0hTINCCE1IuOVeEQEl5QjZQTk0vCEOOcAAGL4raHpgss3oQCAvS9EAA) | pending | not attempted | pending |
| [#20381](https://github.com/prettier/prettier/issues/20381) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22const%20html%20%3D%20%60%5Cn%5Ct%3Cdiv%3E%5Cn%5Ct%5Ct%3Cul%3E%5Cn%5Ct%5Ct%5Ct%24%7B%5Cn%5Ct%5Ct%5Ct%5Ctitems.map%28%28item%29%20%3D%3E%20%60%3Cli%3E%24%7Bitem.displayName%7D%20%28%24%7Bitem.id%7D%29%3C%2Fli%3E%60%29.join%28%5C%22%5C%22%29%5Cn%5Ct%5Ct%5Ct%7D%5Cn%5Ct%5Ct%3C%2Ful%3E%5Cn%5Ct%3C%2Fdiv%3E%5Cn%60%3B%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22babel%22%2C%22useTabs%22%3Atrue%7D%7D) | pending | not attempted | pending |
| [#20495](https://github.com/prettier/prettier/issues/20495) | [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBLAtgBwgJxgAmHwGV5MBnAGnwBUBDAIytsYEl518BffAMxwicAOiAACdcjAEArcgHpJdHABtUAcwAWMOZCzQEMciIDcQqGZobU5fGoCuqACZx8cAB6ZldVFBsaIAO74AJ4QdvhgdFD4dI6O+DAaLgDCguhR8QAyPi6ssHA4vHRgLjAQIWE4+JgycGAwAHRmZgA8pHAUAHzNUACMDfgAEoEJ5XmKysoJSfgAgpP4qbA4qAx2ZTg2yZmsoxDKPfhHli50kwC0kMur67hbO-joEI52yi7W+I7WUjfw8QBuqDo+AA2lBMOgALoACi0MAoSDkcgCKIa4PQsgaujkAEp8AErGANPgPmsoI43vEAqhEqCoM84DC4QikfTnJjcGpcTFyWYjvhyP5XvEGO9fDAzpSYjZ9PgILwKnYqjUINI6jAAOQ2AAGzn+ABEOghnFAwKg4ORtU1zNFjuUfBMpjT8Dg7FAkIcji16EwBcFTQBpODBAC8IkwAGs1CJurb+d62Bx8F5RcowyB0THPfztbnBXz+fh0ST8Od9TELlcfmsNuRLqoCznc9mvXIfew4OhY4X8AmGB3OCm4Gnw5mQN2e42jrntYL8FPqsXYvEyxXlJdoNXbpt66h53Hp82D0cFy024nOxP4+2k0ORyAAJpKczjlv4GdzhfBZ8xOKl8uShu1w1ncu77j2M4LuBhZnjel6NrBjDkLGZ7tF0ICUCAECYDAqDQOQyCgEoAgBAACkoCAESgZwBHQwQEZhDA4MUEZwDAxB0OgcDZFAcDIEUyjkHAmEQAwar1AA6sxmDICANQWgU-x8YxzFgKx7GYMUPhqMgUh2MJIBCegqC6a6BnuJgBQYAYZwAPKWcxGykRA5A0nhUCycaGEgBZVlcbAZw0AUUBKOaVECUJmGuVAahvAAinYEDwKZ+mYbIbjENp8WJclSARQZACOOVwKRAgULJEjnLxcDOI43lSN4qgxak6DpBVkzedFsVwLMMBbvApEFDxfF5WckUgFo6DKBJVjwOQmklMQlFuYCMDBLJYDkAxID-PpeQmuxYArDhszkqQwRvPxY0GSqQlSXQMkoPJQk4Ep3nGrZvDDbJyi8N5DoFDApV0GobWjYJN1KC9snoI4bjeTUPgwBJTiJMgAAcAAMmE4HARWoLjwOg3QV0Q5hEoMCjjho0gABMmF2EJPrhddmGdqKcQ1ZkUT2CDcAAGK4OkfXaRVtwgFwXBAA) | pending | not attempted | pending |
| [#20560](https://github.com/prettier/prettier/issues/20560) | [playground](https://prettier.io/playground/?utm_source=chatgpt.com#N4Igxg9gdgLgprEAuEA6eBnGACYAdKbbAWmIBMBDGCpXAooqOLOM2-QhogNwoBsArnFoAnVgG56DAL6TORClAgwAFnBG0ARoLhyisgtJAAaEBAAOMAJbQMyUBREiIAdwAKjhHZT8XFAJ52ppoiFGAA1nAwAMoUALZwADJWTMgAZvwYcKYQmgBWcGAwAOqh5sgg5mJZItxwJiAhYZEx5mEpAObIMCJCpllxVt292SBwAB7m6lYJsPwA8lOhMBAibhAYVtbQFQhkDRNLMwjUfAAq6lCOVszpmaObUB18cACKAsr1SBl8WaZ5GHG0U6L3enzuv1GAEcPvA3M5zN4QBQMMQmKxWA0ehQrHxOgBhCBxOIUCr8PgNR7POAAQRgPSsmgEcPUyVS33uphUMDifGKKi2zDaYDg0S8Wys3C2-gqYAwQRA3CEAEkoGQTtEwCIrJYaWrojB-C8IX9Ks4sqUKOUUFVmOo6gc1fM0myviA+GkGikajB4RQOiSTaM2iIarL5Q0qikSlYyKpkAAOAAMpjEMKsYj9AdJHMhpmommKsfjSAATKYBFkzhRNN4fqa4HFNKx1WREooOgJ-XAAGKrEn0zpk5kQEDSaRAA) | pending | not attempted | pending |
| [#20567](https://github.com/prettier/prettier/issues/20567) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEABAtgSwB6agAgCM4BaAdzgBtKAKAEks3iXwGIAzTrgSn2AB0o-GKjxhKAVwAmcIqWIA3KjUHDhNAIz4tCgIYAnGiRLESUgwGsEJDd24AaVTHU38rhkzgOn6gEz5-PUNjU3N9KygSABY7RyFnGCN-EkCDIxNSAAddKCo7J24AbkEAX1UoOlM8CwBnFhV4-hAoXQUm+pDSFoV7fH0Ac0IaAAZe0YDfAE5YnxBzKH64fXb8dNMamF0YCRqzHMX9XoGh3w0o3qjxy5moIpB7EAhMmExoGuRQA30IMgAFAwQ7xQukoZF0AE93g9CPpdGArDAAMq6dBwAAyeDgyHYIJqcAeEEIACs4GAYAB1WGZZAgTL6OB4-RKe4gGFwhGI7JgPD9ZAwfQSfEgPFYPkCoVwbCZJaYVGwEEAeWlsJgEH0vwgNSYrygNIQUhZkuVsoQm0oABUli19JgGdjcUKtQtKHAAIoSCDwe2UPEPIk1bCInku92erFIHE+oUARw98F+30yQJAul2uTgMgND35ukwjAWAGEIOh0LoaSDKCynf0XQBBGD8zCECTxpYY3Le30gAAWMHQlHJ3c8NS5cERgO1CiY4JpYBqUJACkFAEkoDJYIiwDbnrW14iYOCXZ2hXTNXBKbpqSg6QylsyHvqFex2+GQJR2Cy8IyYAndP1S8eDzZPojI0jUc4LnSeAUpgUgwN2yBnKMID0rGmD0r+-5lhGDrZrohDkrB8HIL4Dw7HA5r4UC-KCg+6DEFImZovsEh-nAABiaqlg2PLli2EAgCUJRAA) | pending | not attempted | pending |
| [#20590](https://github.com/prettier/prettier/issues/20590) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22-%20foo%5Cn%20%20bar%20%5B%5B%20%5D%5D%20baz%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D) | pending | not attempted | pending |
| [#20591](https://github.com/prettier/prettier/issues/20591) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22para%5B%5E1%5D%5Cn%5Cn%5B%5E1%5D%3A%20foo%5Cn%20%20%20%20bar%20%5B%5B%20%5D%5D%20baz%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D) | pending | not attempted | pending |
| [#20608](https://github.com/prettier/prettier/issues/20608) | [playground](https://prettier.io/playground/#%7B%22content%22%3A%22See%20%5BRFC%26nbsp%3B9111%5D%5B%5D.%5Cn%5Cn%5BRFC%26nbsp%3B9111%5D%3A%20https%3A%2F%2Fexample.com%2F%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D) | pending | not attempted | pending |
| [#20674](https://github.com/prettier/prettier/issues/20674) | [playground](https://prettier.io/playground/?version=stable#%7B%22content%22%3A%22x%20%3D%20%3Cp%3E%7Baaaaa%7DDone.%20%3Cb%3Ebold%3C%2Fb%3E%20x%3C%2Fp%3E%3B%22%2C%22options%22%3A%7B%22parser%22%3A%22babel%22%2C%22printWidth%22%3A15%2C%22tabWidth%22%3A2%2C%22semi%22%3Atrue%7D%7D) | pending | not attempted | pending |
| [#20691](https://github.com/prettier/prettier/issues/20691) | [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEMCeAHOACAgtgXmwCEAdKbbAeiuzHMoDJsBhAbnJABoQIMYAltADOyUBgCGAJ2FwpyVJjjCwUgf24g4ADyxqAtghgSANgHk9EmBCkAFCMIGDoC4cakwQAXy9A) | pending | not attempted | pending |
| [#20705](https://github.com/prettier/prettier/issues/20705) | [playground](https://prettier.io/playground/?version=next#N4Igxg9gdgLgprEAuEAfABAOQgJwLYCGANuqgDpQYC0NVpFGAgkQJYDmUcAJugCoEAjInHpQG6AKIAPGDgKl0AZQAOBMHEBJhOlHUaC2jqwQA7gubtOPcmJsZFLPMJyGD1jPyEjr4gLK4R9njKTi6GHsKiDIHBIgBkblRuvOwAFjDeUNHCAM4wFIkUPixQDsToArhccDjZFNjocDJy6GApBHJg8DUgADQgEMowLNDZyKDtOCYACu0IoyjExgQAnqN9Ah0A1nAwigR4cAAyxXDIAGbE2XB9EAIAVnCdAOpyysggyjhwVzgAbqfrLY7FRqYpsZCyACu1xAVzwLAhOGhfUaymqDgQMGIAHk0XIYLgphBsiwhtB3gguL0QKj0QdYMReNUoO0WN9zpcYSSoGxhABFSEQeAcohXPp3bJSew8-mC4VIC6imEARzlcCmk2U8xABGyVE43G41NkBBYrB5AGEIHhCO9iERqdzeXBGDBZCwBJD4FNqsdOCKxSA0o4nilSd9VOpFHNSSxfqTlu8wNk1iBftCAJJQKqwRRgHAsQaMbOKGDLYQBmGfYlwF4EN4oT7far-amU7FnP2nFBEM7U4o-GAaghsW0Kzl9VQ1arvQg4TZcExQamfYowJ4sLgwFLIAAcAAY+l9VSwvsPRwRK30sQIN1ud0gAEx9SFXDzzRWBuB4ATcKpcQ4CB5SERzgAAxXBCDdME7S9CAQAAXwQoA) | pending | not attempted | pending |

### [#13057](https://github.com/prettier/prettier/issues/13057) — When using rehype-plugin, Return carriage should be omitted

- Evidence: [#13057](https://github.com/prettier/prettier/issues/13057) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAGTgcwIYA26UEMAlmHOhAGboDyADgugCpwBOAtgM7oCCHMAAsyANzgAdKAB4AhAFoFHOMICezJDxhqCcALwB3MgBMYwpAEYADNcYAPANxKAfNJAAaEBEbloPZFA8Dg4IQwAFYIQAlDwxCFNPEAAjDjwwAGs4GABlPC44TDIoOGQaQh44L1T0rNzGdOKcZBgOAFcqkDguZLgTEz7MPCgcNrwcOAAxCG48GHIR5BA8NpgIJOEYLgIAdVF4HgbKHOiycjEztSWwHgCvYsqOGHC0nC48MorOgCseexymnoAIptUilJDlAiVLwNDiPJbvDgZExhKBJRgcYowHamczIAAc1hhoUqOzSjCWGLgjwkSQAjqD4C8fDFljwFCU+n0kioGWQVC9xu9PlDOpUuGQWu0xYC4CCwSLoSAYHhkjizMJkAAmLytPBkAhNADCEC4wpQJBKSTalVYqpikKVYg6AEkoANYDkwJjfPx3TkdHpFZ08Npg14UWBwyBfvYAEJpTLZPIFIpWiFfLwQVaMVZaqUdAC+haAA)
- Pipeline: triage test test ready; fix attempted (1); outcome gave-up

Expected:

```text
# Legal notice of Open Terms Archive
<!--rehype:style=width:100px;-->
```

Actual (latest release prints):

```text
# Legal notice of Open Terms Archive

<!--rehype:style=width:100px;-->
```

### [#14350](https://github.com/prettier/prettier/issues/14350) — Markdown comment disable next line no blank line

- Evidence: [#14350](https://github.com/prettier/prettier/issues/14350) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAeAhAWkwAgLYCGATgNYAmEA7lADYCWsmZdAzgQEY1yZRwAeMTPV44AsgBEADABYAjDmwA+ADpR0AbRoQA5hAC6ACgB0Aejp5tJrbqMAHKNoCUq1QAk4NLTgDqEIjTIQABoQCFsYOmgWZFBiIioABWIEaJQCGkoCAE9okPYiAjASOBgAZQI8OAAZBjhkADN0ljg8gqKS0ttChm1kGCIAVxaQODx2ODIyCaqCBwGCbTgAMT9CGAiHZBACAZgIYJAACxg8Gm9DungWLrA4UpTLugA3S6ytsBZckAZmohgEgraQgNJrDABWLD4pR6XAAigMIPAQTRmiEukRfltCKQKNQDrYiAwYN46GQYIdkAAOSRo+LNbwFWxbAlwX5POohACOCPgALCqW2LB4cAmEwORDg3LoEoBC2BSEaKOGzTwdD6g2VMLgAEF1oT2Ls4Ak4EQarxkaiQCwtfDEXUFaCQjAOCSyRSkAAmJ0FOjCbQAYQgeHlIxYAFYDgNmgAVDipRWWp5DACSUCmsFKYEJ4W1adKMCyXAtcAAviWgA)
- Pipeline: triage test test ready; fix attempted (3); outcome gave-up

Expected:

```text
<!-- markdownlint-disable-next-line MD041 -->
![logo](./img/logo.png)

Hello World
```

Actual (latest release prints):

```text
<!-- markdownlint-disable-next-line MD041 -->

![logo](./img/logo.png)

Hello World
```

### [#15713](https://github.com/prettier/prettier/issues/15713) — preserve line breaks between links in `.md`

- Evidence: [#15713](https://github.com/prettier/prettier/issues/15713) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBtAFgRgLpIATowwAOAzkgPQUAmcAbnADYTFwBOAdALYQBeAlo0YBDDhDYBzCggC0AVQDKNCGFIUA6nABGFABIAVALIAZCgFFGcLghh64w6vygSA+has3SAHSipiuAiIyShp6JhZ2bj5BETFJaSh5JWoVNU0dAxNzS2tYCmIfVGEAwhJyKloGZlZOHgEhUXEpWUVlVQ1tPSNTd1zbYUKnYgBXGBKg8tCqiNrohrjmxNaU9vSurN6bCiHRn0KtCAgAa3GykIB3bQ5KikthNigKQi5GCkK2OAAzU+CKsOrInUYo14i1kqkOhluhQAEpfdgIMBwd5wYgQH6TCT8GDoYZaDiQLgUc7oYQwc5SZ6MQqkVhgDEhKkcWlwMAcElkikLChcYaMGD8YjCCRwN5QEAAGhALAF0FIyFA9zYEHOAAV7gh5ShhIxzsIAJ7yqVaNjCMBHOAwBTCazGJxwZCfHWkODG03my0KIVgJwSZAwNjDV0gF1cfj+wPBuAADxq-D6Ov07Cg934cC1TsYLqlpF9lgAisMIPBHc7gwArUjRhR5uCF4sOpCZ7MgACORfgquVZGQIGEpBkUDgcFo1ElIADwkEvoAwhAuFxhL2dYxx7nnJYAIJENj8LSjOCq9h2oelrPBqnqdDY9PeuAKTXY-h0bH63uqI0gOhBgCSUFosAKGAu7EDAm7-goMD6pYZ4tsQyouuoprEL28HpuwDDjk4LpsDAXbCousHBkKbA4b2i5sEcKTnOKUrwU4MDqPw1A4sgAAcAAMUofO2-AfPhEiEU2ZZSjAwhaExLHoMgABMUrDC6+jiRmIkgFYWgjqOxjCM4wzCnAABi4iLkQvrLqMEAgAAvlZQA) · [PR](https://github.com/Techkeyy/prettier/pull/2)
- Pipeline: triage test test ready; fix attempted (1); outcome pr-opened

Expected:

```text
[h1]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/Heading_Elements
[p]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/p
[a]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/a
[input]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input

[book]: https://web.dev/learn/html/
[ref]: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference
[repo]: https://github.com/whatwg/html
[spec]: https://html.spec.whatwg.org/multipage/
```

Actual (latest release prints):

```text
[h1]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/Heading_Elements
[p]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/p
[a]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/a
[input]: https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input
[book]: https://web.dev/learn/html/
[ref]: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference
[repo]: https://github.com/whatwg/html
[spec]: https://html.spec.whatwg.org/multipage/
```

### [#19582](https://github.com/prettier/prettier/issues/19582) — Improve comment handling in `SwitchStatement`

- Evidence: [#19582](https://github.com/prettier/prettier/issues/19582) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBLAZgAgBQEMCUmA9AFRglHAC+AOlAO4AWqANnDgcWRdXQM71UMMIw6FS5SlRAAaEBAAOMVND7JQuAE6aI9AApaEalLhb1cATzVyARptxgA1nBgBlXAFs4AGVRQ4yOimfHByEDYAVnBgMADq9grIIAqacCGaAG4BtvZOLq4KDn4A5sgwmgCuoSAhHqhlldVwAB4KcJqoXrCmAPJt9jAQmnoQfEIqUEkIACayIC39nQgwpgAq7VBaqGmBwdVjUMVsAIoVEPC7LCFyEXzNriUnZxdIQVfVAI7PcHo6CsYgXB8AC0-jg03Bc3KuFYJQAwhAPB5cElTCw5gcjnAAIIwcqoGwVeB6dq+fyXa4gRgwDwsWLMeB8QpgOCuIzjDJCCxJMB8awgDJVACSUAhsFcYA6SmxotcMAsbAp1RSozg8VwiRQKTS7SycxmPXQZICKBY6DmfnSMF+uGKyKVckKmnSSRsuBscHRjo6sFiqGmMEYyAAHAAGOSpL6oVI2u0o157OQrGx+gNBpAAJjkFRCq3dxjelLgHg90wh028uEOFVtcAAYkNkXiSqiiRAQFQqEA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
if (a) /*c*/ {
}
while (a) /*c*/ {}
switch (a) /*c*/ {
}
```

Actual (latest release prints):

```text
if (a) /*c*/ {
}
while (a) /*c*/ {}
switch (a /*c*/) {
}
```

### [#19727](https://github.com/prettier/prettier/issues/19727) — Preserve blank line before `else`

- Evidence: [#19727](https://github.com/prettier/prettier/issues/19727) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBLAZgAgBQEMCUmwAOlJpgPQWa6kC+ppVmARqXADYDOcmGOLQiTKVqbKAyjtuvftjBDS5KmHqMonHkSWjMAOgP0QAGhAQADjFTQuyULgBODiAHcACo4S2UuDi9wAnramLA64YADWcDAAyrgAtnAAMqgayOi+PKYQLABWcGAwAOph5sgg5g5wPA4AbnAmIKHhUbHm4akA5sgwDgCucKY88ag9-YMgcAAe5nAOqImwvgDys2EwEA5uEFyoVtDlCAAmjdNrCwgwvgAqc1COqNXpmRO7UJ0ccACKfRDwzzJTLkuFMYl1Pj8-g0kBlASAAI6-eBuZzmbwgXBcAC0GjgRzxjV6uFQHC6AGEIPF4rhyr4OI03h84ABBGC9VAsPrIuYpNIwl6mAAWMHiHCKgr21XaYDgMS8e1QtT2AXKYC4wRAtQGAEkoPjYDEwPNLMy9TEYAFPgCshVnDwSrgyihKtU5vVTnrluhedCQBx0I1UjUYCjcJ1qdaJu0HDVyixcCxOI1KqliqgjjBBcgABwABlMVURqCqofDNP5cKuLCK6czyAATKY+jxrgnvLCbXB4omjvijklcO8+mG4AAxTbUtldWlciAgOh0IA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
if (a) {
  // a
}

// b
else if (b) {
  // b
}

else if (c) {
  //c
}
... (truncated)
```

Actual (latest release prints):

```text
if (a) {
  // a
}

// b
else if (b) {
  // b
} else if (c) {
  //c
} else {
  // ...
}
```

### [#19847](https://github.com/prettier/prettier/issues/19847) — markdown: row indented GFM table rendering idempotency

- Evidence: [#19847](https://github.com/prettier/prettier/issues/19847) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBiABAOQOIB0r4A+6AHusQJ7n7q122EC0zTL++GO7UxZl1Ueq0bDC3DAHkA0t17l0VMYPLMRqpR3TTZpeYqLr1IADQgIABxgBLaAGdkoAIYAnZxADuABRcJ7KRwA27o4U9qYARs6OYADWcDAAyo4AtnAAMlZQcMgAZoG2cKYQ4QBWcGAwAOpR5sgg5s5wBc4AbtkRUbHxCebRmQDmyDDOAK6FIAXJVkOj43Ak5nDOVqmwgRKLUTAQzp4QtlbW0HUIACYmIPObKwgwgQAqS1AuVk25+eMHUP0BcACKIwg8HeAQKphKthICQGvwBQOySDyoPGAEdAfBPG5zH4QI5bIwsnBTkSLsNHFYAgMAMIQZLJRx1QIBC5fH5wACCMGGVnCIwxSwyWRBYJAAAsYMkApVRYcmr0wHAEr5DlYWocKHUwLYwiAWmMAJJQYmwBJgZaWdlGhIwCi-YXjBr7ODVRy1FANJpLNoXM4SHKChEgAI5C6ZZowTGOfr0+2mXrOZp1enOGKnDxQC4NTJVKynGCi5AADgADKZGmirI1I9GGYiPqY7uFKrn88gAEymEYFe6OcJ+JEiuDJcJE4mnNKOb4jKNwABiO3pXIGjL5EBAAF910A)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text

```

Actual (latest release prints):

```text
# NG

| x | y |
|---|---|

# NG

| x | y |
|---|---|

# OK

... (truncated)
```

### [#19955](https://github.com/prettier/prettier/issues/19955) — Unstable comment print in parenthesized arrow function body

- Evidence: [#19955](https://github.com/prettier/prettier/issues/19955) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAPATAAgLyYBQCGAlDgHz4GYD0AVJgISY1XUsDSAOlEV1wG4EATpgw4KJbOULU6jZq0yduvKKNyEJUvACNNmYF0yYweIgG4uAXxkMmLKuy48o-ISKzriZfDr0GoRibmVjZy9o7cIAA0IBAADjAAltAAzsigQoIQAO4ACkIIaSgEADbZBACeaTHaggRgANZwMADKBAC2cAAyiVBwyABmpSlwMRDaAFZwYDAA6nVxyCBxgnAjgnz9NXWNzS1x9b0A5sgwggCuoyAj7YmnF1dwqHFwgomdsKUA8i91MBCCXIQFKJJLQJYIAAm0RAT1+7wQMFKABVXlAhIk1oNhlcQVAjiU4ABFc4QeD3S4xCYpVAtY6Eklk-pIIYlEYxACOpPguSycSKIAIKQAtH04JDxTCzgREiVjgBhCDtdoEJalEowvEEuAAQRgZ0S2nOPNePT62LZVwAFjB2iVZlbQWsDmA4C1CqDEnxQRUlmAUtUQHxLgBJKAS2AtMBvBI68MtGAVQkW9nLLIjeYERYoFZrV6bGFQr4DM3MkAlAYw3rrGC8ghHFUpq4HQTrJbaAjaOAamIrXpzRKQmBW5AADgADDFVlzEqs6w3VSycTEkdpZoPh8h0DFziNkZ2iqzU3B2l3IRLIV0CPjzvW4AAxAEq-XHNXGiAgSyWIA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text

```

Actual (latest release prints):

```text
x2 = (a) =>
  a /* ! */; // K

var x2 = (a) =>
  a /* ! */; // K

x2 = (a) => (b) => {
  c();
}; /* ! */ // K

var x2 = (a) => (b) => {
  c();
... (truncated)
```

### [#19968](https://github.com/prettier/prettier/issues/19968) — TS: idempotent issue with single param and object return type

- Evidence: [#19968](https://github.com/prettier/prettier/issues/19968) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEB6VACAjAOgweQCMArOMGDGATwAc4MAbAS3gCcBDBjdgZ0oAt6PJlADmDevwCuo0XAAmlWvXatRUgLYIYAHSi8qUMBgBmUozCbQMYXnCwAKVhADuSDACERogMLQoZJbQAEquAJTuAArOGkw8cAA8wBjObp7eflAB5FZQoS4A3BiE5vIS7l5iPqwK2kycHqUSRexgYHA8PAAqEADWCO48MKzeLVIw-BAjAF7sQVAAanCswtDuUJqEyxgAvgB8GMB6GClwMFKsUBgbDFy813AAbssFejt6eugYAEx4RKTkJR0RgsZacB5DBQYOAMeIuQQ1DAiAT0GrnS5AuB6MwWXI2OzfJyuCoZfyBXL5CIYYJkKbyBJDEZiAA0hxSxPSVTJORCriKJSgZTgJKqNXkdQaTTgLTaHW6fQGGEZo2440mMzmuSWK1y602232h2Op3RVxudz4AWerFeUB2IGZIAgNHmPGQoFUqUiqgQbpQnBc7CobsdhA4YH6MAAyuwtAAZERwZAmTjxR0QEiBADqHBoyBANBq8VYzwdIDDrUjUZorW8yGGUjgjvisXrrEbjrgAA86CMtLBOPhe3MppEIMJ5vmEPIy93e0x+zBOF1lvoRh1k6mmyBhGIJABFKQQeCb2Hb4g8LtR7wHo8npAps+OgCOd7g0WdfpAvAAtAFajOjrDOwTDMFyGgaOw+acAwZa7uIcAAIIwMMTAlPAkTLAmASnmmID8DAGgMFm-CgjwNbtFGvosEwjwsFQ+ZgJ0ZaPI2ACSgraFGYAjC6iGClG1ASLh26FuOcA5uweYoIWHTLKWnaCvgJjYUmKAMCYZYiMWMDROwoiQSJjo1isyz5tQdA8DxTAumWhYiDAWZMPIEzIAAHAADI6NSvkwNR6QZUEPluQHsIQTkufwyDfI6UjxF0YV+o+eFwBoWzyOK8hxuwYhSPpcAAGJTJBKF1v64wQCAOw7EAA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text

```

Actual (latest release prints):

```text
// 1. Object type literal as the single hugged type argument
async function case1(
  row: BingConnectionRow,
): Promise<{
  row: BingConnectionRow;
  bundle: BingCredentialBundle;
  accessToken: string;
  authorizationVersion: number;
}> {
  return null as never;
}

... (truncated)
```

### [#20046](https://github.com/prettier/prettier/issues/20046) — Markdown: double underscores inside emphasis can truncate the span

- Evidence: [#20046](https://github.com/prettier/prettier/issues/20046) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22*a__b__c*%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
*a__b__c*
```

Actual (latest release prints):

```text
_a__b_\_c_
```

### [#20047](https://github.com/prettier/prettier/issues/20047) — Markdown: wrapping an inline HTML comment splits its paragraph

- Evidence: [#20047](https://github.com/prettier/prettier/issues/20047) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22alpha%20%3C!--%20retained%20comment%20--%3E%20beta%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%2C%22proseWrap%22%3A%22always%22%2C%22printWidth%22%3A20%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
alpha <!-- retained comment --> beta
```

Actual (latest release prints):

```text
alpha
<!-- retained comment -->
beta
```

### [#20096](https://github.com/prettier/prettier/issues/20096) — TS:  Statement after top-level `await` is duplicated with `typescript` parser

- Evidence: [#20096](https://github.com/prettier/prettier/issues/20096) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBDA7qgljABMXGACwQAoBKfAX1yoG4AdKJjbPAczhgAUAnCALZYAznDogANCAgAHGFmjDkoVL37puqhEpSoANpgCeSqQCNeqMAGsuAZVQC4AGSxQ4yAGb7RUiKYBWcGAwAOoWMsggMrxworwAbu5mFtZ2Mpau7MgwvACucFKiQtl5BSBwAB4ycLxYjrD6APLVFjAQvNwQwjgKUJEIACaS5VU1dQgw+gAqNVCqWLGe3mXdUOx6cACKuRDwS3o+IP7CFbaZG9u77kheB2UAjjvwfLI6aMIAtG5wAz-DOdg9JkAMKCASoSL6PTDVbrOAAQRgOSwplyzxqLjc+0ORBgAj0ISIOFi6TAcFs2h68RwhkiYGEJhA8XyAEkoL9YLYwLU5PD2bYYIYNtiytEunAwqgIihorEaolhoNGh5MdcQHoPMNXHEeBZ2OCRVJ0rw4pFBdVhNysHJhtFXKEsANiMgABwABikMUeWBifFQ+ohN2WUkmphCjudSAATFJcqIpqhTDpboc4AJTD9fgMnKg1rl-XAAGLtcFIzKQtEQEBUKhAA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text
await { then() {} };

await getPromise;
```

Actual (latest release prints):

```text
await { then() {} };

await getPromise;
await getPromise;
```

### [#20105](https://github.com/prettier/prettier/issues/20105) — Markdown: 👨🏻‍👩🏻‍👧🏻‍👦🏻 (family emoji with skin modifiers) in GFM table is not treated as double width emoji

- Evidence: [#20105](https://github.com/prettier/prettier/issues/20105) · [playground](https://prettier.io/playground/?version=next#N4Igxg9gdgLgprEAuEAfVAdKqAEBaPHTbQXg3ALHcB4Nwb-3BYAhMEsd6uwcx2mTAzHeoEFit0-8hYqnJ16LOux4gANCAgAHGAEtoAZ2SgAhgCcdEAO4AFXQg0otAGwNaAnhrkAjHVrABrODADKWgLZwAGWUoOGQAMys1ODkIRwArODAYAHUXBWQQBR04KJ0AN1CnF3dPLwVXYIBzZBgdAFdokCjfZRr6xrgADwU4HWV-WCsAeR6XGAgdIwg1ZRVoDIQAE1kQLtH+hBgrABVeqF1lHPDIxpmoSss4AEU6iHhjyyi5OLVOryrLm7vQpAjHxoAjrd4EZ9ApzCAtGo8CE4Is4StalplJYqgBhCC+XxaDJWSwrM4XOBcGC1ZSOOog3pBEIPJ4gAAWMF8lmSDNmOXKYDgXjMs2UeVmtgyYDUDhAeQaAEkoPDYF4wH0lFxZV4YLZLnTGllpnBUlp0igsjlegUVkshmEaT8QJYwitgrkYKCtJVsVq5OUdLkMtidG5FoYoCsssEUspFjAGcgABwABjk2SBymyLrdON+JzkW0cyQjUeQACY5HUotstI5zH96XBfI44fDFgEtOc6q64AAxCbY0lVXGUiAgAC+Q6AA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
|     |
| --- |
| 👨🏻‍👩🏻‍👧🏻‍👦🏻A |

|     |
| --- |
| 👨‍👩‍👧‍👦A |
```

Actual (latest release prints):

```text
|              |
| ------------ |
| 👨🏻‍👩🏻‍👧🏻‍👦🏻A |

|     |
| --- |
| 👨‍👩‍👧‍👦A |
```

### [#20162](https://github.com/prettier/prettier/issues/20162) — Line comment after `case …:` before a block is unstable

- Evidence: [#20162](https://github.com/prettier/prettier/issues/20162) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEBnA7gSxmAFgAgAoBDASn2HzGNTnwEYl8B6ZqgHSkoCMBufAL6DOIADQgIABxiZoqZKEnEATrWXIQMAJ6S4qMMszSQAgUA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text
switch (a) {
  case 1: {
    // c
    b;
  }
}
```

Actual (latest release prints):

```text
switch (a) {
  case 1: { // c
    b;
  }
}
```

### [#20164](https://github.com/prettier/prettier/issues/20164) — Range formatting ignores a `// prettier-ignore` comment just before the range

- Evidence: [#20164](https://github.com/prettier/prettier/issues/20164) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEB6VACADgJzjGASzhwFpCBzKCPAHSkigGcYMBDDDAXk4G0BGADQAmQZwwBmALoBueiEEgIWItCbJQWNjiYlkIGAE8scJmByEVCkDjZQKcAMoxtMZPwCci2-bgBRKAATZAAWYQBfcKA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
// prettier-ignore
const a  =  [1,2,   3];
```

Actual (latest release prints):

```text
// prettier-ignore
const a = [1, 2, 3];
```

### [#20174](https://github.com/prettier/prettier/issues/20174) — Own-line block comment after a type annotation's `:` or after `...` is unstable

- Evidence: [#20174](https://github.com/prettier/prettier/issues/20174) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEAbOMAEBDJAdKTTAegCpMxNTiCiAVAbgJABoQIAHGAS2gGdkoDtgBOfOCOQgYATw5w+YEdy4gAvmqA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text
let a: /* c */ T;

f(.../* c */ a);
```

Actual (latest release prints):

```text
let a: /* c */
T;
```

### [#20176](https://github.com/prettier/prettier/issues/20176) — Line comment between a superclass and its type arguments is unstable

- Evidence: [#20176](https://github.com/prettier/prettier/issues/20176) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAucAbAhgZ0wAgII5wAe8UAJrgEIA6UA9HTmLQDwAqAfDsAL60gAaEBAAOMAJbRMyUCPQAnTHHnIQMAJ4i4mMPPFiQPHkA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text
class A extends B<T> {} // c

class A extends B<T> {} // c
```

Actual (latest release prints):

```text
class A extends B// c
<T> {}
```

### [#20199](https://github.com/prettier/prettier/issues/20199) — Markdown regression in 3.9.9: inline math is modified after disabling singleDollarTextMath

- Evidence: [#20199](https://github.com/prettier/prettier/issues/20199) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEASAOughgGwA4AWWAegFSoAEWUAJhRugEZwwnnpQenvpEzAAPAL4B9AJaVqdBn2ABPUQCtU3DiAA0ICHhhjoAZ2SgsAJxMQA7gAVTCQylwWscw5sYmsYANYsAylgBbOAAZMSg4ZAAzXH04TQhGRTgwGAB1DzxkEDwTOFiTADcItw9vPzxPMIBzZBgTAFc4kFiAsVqGprgBPDgTMSDYXAB5Ho8YCBMrCH0xXWgshBoNEC7R-oRWHAAVXqhTMTyomKaZqCqcOABFeoh4I5xYzUV9AV9qi+vbiKRoh6aARxu8Cs5jw9hAWH0AFpwnAaHDlnUsGIcNUAMIQAIBLBZXA4Zanc5wACCMDqYkY9WBvVC4XujxABBgARwqQIszyFTAcF8dlmYgKszkWTA+lcIAKjQAkrQNr4wH0dMTaL4YHILvSmjlpnB0lhMigcnlekVloshpFad8QDhIsswvkYCCsFVsZrNBUTPkstiTF4aJYoMscmE0mIaDACMgABwABk0uUBYlyztdOJ+x00rEYqXDkeQACZNPVYlssIx7L8GXAAswaPCaMFqFV6i64AAxCbYsnVXFUiAgIRCIA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
$\alpha^*$ and $\beta^*$

**$\hat{x}_i$ and $\hat{y}_j$**
```

Actual (latest release prints):

```text
$\alpha^_$ and $\beta^_$

**$\hat{x}\_i$ and $\hat{y}\_j$**
```

### [#20220](https://github.com/prettier/prettier/issues/20220) — Prettier incorrectly moves Flow inline comments return type definition to the last argument

- Evidence: [#20220](https://github.com/prettier/prettier/issues/20220) · [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBDAzgTymABAMwFccYBLaXAEwgGUZD98AKAHSlw91QCcBzARlwB6AFRJc6GN1JReuEUIA0wobgAqACzgFS3SVz5tOB3gCZhYiVJlyFK9VolxIUSibYBKC+IAK3CAC2pOhwADyS0rIAfPKqQqqa2txw9NzsAG6oADaEcGzARrgu6BBZcAB0WRC8TADkMBqoUADW6ACEtR4A3GwAviCKIBAADmTQ6MigPP4A7j48CBMo2TOomBODAEbcqGDNKTSoAXAAMjJwyPjZIYMQmwBWzjAA6jvDyCDDySHc6RdbOz2B2GuxsyCkuUGISC4O4kJAcAAHsM4NJjrBsgB5FE7GAQbg+CDoUhjKAfBCUAYI5Go0jomDZNSoqA8UhwJZXLI3EDE2RlACKhAg8Eu1zgg3u6ERNBsAqFIqQnO5AEd5XA-CMlmh0ABaKBwOCUQ1UqSoUhZGwAYUCAVQH2yWSpvN4ZQAgjBrJtCPAfKizvrRVzxSANDAAllnhoSeyQWA4DRFiTSOkSZgPmB0BsQOlcgBJVwIGA0MDSUau1x0TBlQPcr5EuCvVDvFBfdmov5UimY-D+i4oLL4KkyH4wPyoXi2mvBkF6VEfTaoTZwR2DL4yF6kSgNZAADgADINkqrdOqdhO7YqxYMGZtnpvt0hTINCCE1IuOVeEQEl5QjZQTk0vCEOOcAAGL4raHpgss3oQCAvS9EAA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
async function doStuff(
    arg1 /*: string */, // The first arg
    arg2 /*: string */ // The second arg
) /*: Promise<string> */ // The return value
{
  console.log('thanks!');
}
```

Actual (latest release prints):

```text
async function doStuff(
  arg1 /*: string */, // The first arg
  arg2 /*: string */, // The second arg
  /*: Promise<string> */
) {
  // The return value
  console.log("thanks!");
}
```

### [#20381](https://github.com/prettier/prettier/issues/20381) — Tabs in template literal text are measured as zero width, so interpolations overflow `printWidth`

- Evidence: [#20381](https://github.com/prettier/prettier/issues/20381) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22const%20html%20%3D%20%60%5Cn%5Ct%3Cdiv%3E%5Cn%5Ct%5Ct%3Cul%3E%5Cn%5Ct%5Ct%5Ct%24%7B%5Cn%5Ct%5Ct%5Ct%5Ctitems.map%28%28item%29%20%3D%3E%20%60%3Cli%3E%24%7Bitem.displayName%7D%20%28%24%7Bitem.id%7D%29%3C%2Fli%3E%60%29.join%28%5C%22%5C%22%29%5Cn%5Ct%5Ct%5Ct%7D%5Cn%5Ct%5Ct%3C%2Ful%3E%5Cn%5Ct%3C%2Fdiv%3E%5Cn%60%3B%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22babel%22%2C%22useTabs%22%3Atrue%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
const html = `
	<div>
		<ul>
			${items
				.map((item) => `<li>${item.displayName} (${item.id})</li>`)
				.join("")}
		</ul>
	</div>
`;
```

Actual (latest release prints):

```text
const html = `
	<div>
		<ul>
			${items.map((item) => `<li>${item.displayName} (${item.id})</li>`).join("")}
		</ul>
	</div>
`;
```

### [#20495](https://github.com/prettier/prettier/issues/20495) — JSX under numbered lists is not handled properly

- Evidence: [#20495](https://github.com/prettier/prettier/issues/20495) · [playground](https://prettier.io/playground#N4Igxg9gdgLgprEAuEBLAtgBwgJxgAmHwGV5MBnAGnwBUBDAIytsYEl518BffAMxwicAOiAACdcjAEArcgHpJdHABtUAcwAWMOZCzQEMciIDcQqGZobU5fGoCuqACZx8cAB6ZldVFBsaIAO74AJ4QdvhgdFD4dI6O+DAaLgDCguhR8QAyPi6ssHA4vHRgLjAQIWE4+JgycGAwAHRmZgA8pHAUAHzNUACMDfgAEoEJ5XmKysoJSfgAgpP4qbA4qAx2ZTg2yZmsoxDKPfhHli50kwC0kMur67hbO-joEI52yi7W+I7WUjfw8QBuqDo+AA2lBMOgALoACi0MAoSDkcgCKIa4PQsgaujkAEp8AErGANPgPmsoI43vEAqhEqCoM84DC4QikfTnJjcGpcTFyWYjvhyP5XvEGO9fDAzpSYjZ9PgILwKnYqjUINI6jAAOQ2AAGzn+ABEOghnFAwKg4ORtU1zNFjuUfBMpjT8Dg7FAkIcji16EwBcFTQBpODBAC8IkwAGs1CJurb+d62Bx8F5RcowyB0THPfztbnBXz+fh0ST8Od9TELlcfmsNuRLqoCznc9mvXIfew4OhY4X8AmGB3OCm4Gnw5mQN2e42jrntYL8FPqsXYvEyxXlJdoNXbpt66h53Hp82D0cFy024nOxP4+2k0ORyAAJpKczjlv4GdzhfBZ8xOKl8uShu1w1ncu77j2M4LuBhZnjel6NrBjDkLGZ7tF0ICUCAECYDAqDQOQyCgEoAgBAACkoCAESgZwBHQwQEZhDA4MUEZwDAxB0OgcDZFAcDIEUyjkHAmEQAwar1AA6sxmDICANQWgU-x8YxzFgKx7GYMUPhqMgUh2MJIBCegqC6a6BnuJgBQYAYZwAPKWcxGykRA5A0nhUCycaGEgBZVlcbAZw0AUUBKOaVECUJmGuVAahvAAinYEDwKZ+mYbIbjENp8WJclSARQZACOOVwKRAgULJEjnLxcDOI43lSN4qgxak6DpBVkzedFsVwLMMBbvApEFDxfF5WckUgFo6DKBJVjwOQmklMQlFuYCMDBLJYDkAxID-PpeQmuxYArDhszkqQwRvPxY0GSqQlSXQMkoPJQk4Ep3nGrZvDDbJyi8N5DoFDApV0GobWjYJN1KC9snoI4bjeTUPgwBJTiJMgAAcAAMmE4HARWoLjwOg3QV0Q5hEoMCjjho0gABMmF2EJPrhddmGdqKcQ1ZkUT2CDcAAGK4OkfXaRVtwgFwXBAA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
import { Steps, Tabs, TabItem } from "@astrojs/starlight/components";

This guide explains how you can add the Command Line Interface to your project.

<Steps>

1. How to Install the All Contributors CLI tool

   The all-contributors CLI module is distributed via [npm](https://www.npmjs.com/) which is bundled with [node](https://nodejs.org/) and
   should be installed as one of your project's `devDependencies`.

   To install it run:
... (truncated)
```

Actual (latest release prints):

```text
import { Steps, Tabs, TabItem } from '@astrojs/starlight/components';

This guide explains how you can add the Command Line Interface to your project.

<Steps>

1.  How to Install the All Contributors CLI tool

    The all-contributors CLI module is distributed via [npm](https://www.npmjs.com/) which is bundled with [node](https://nodejs.org/) and
    should be installed as one of your project's `devDependencies`.

    To install it run:
... (truncated)
```

### [#20560](https://github.com/prettier/prettier/issues/20560) — [CSS] Semicolon is removed from nested blocks in custom property values

- Evidence: [#20560](https://github.com/prettier/prettier/issues/20560) · [playground](https://prettier.io/playground/?utm_source=chatgpt.com#N4Igxg9gdgLgprEAuEA6eBnGACYAdKbbAWmIBMBDGCpXAooqOLOM2-QhogNwoBsArnFoAnVgG56DAL6TORClAgwAFnBG0ARoLhyisgtJAAaEBAAOMAJbQMyUBREiIAdwAKjhHZT8XFAJ52ppoiFGAA1nAwAMoUALZwADJWTMgAZvwYcKYQmgBWcGAwAOqh5sgg5mJZItxwJiAhYZEx5mEpAObIMCJCpllxVt292SBwAB7m6lYJsPwA8lOhMBAibhAYVtbQFQhkDRNLMwjUfAAq6lCOVszpmaObUB18cACKAsr1SBl8WaZ5GHG0U6L3enzuv1GAEcPvA3M5zN4QBQMMQmKxWA0ehQrHxOgBhCBxOIUCr8PgNR7POAAQRgPSsmgEcPUyVS33uphUMDifGKKi2zDaYDg0S8Wys3C2-gqYAwQRA3CEAEkoGQTtEwCIrJYaWrojB-C8IX9Ks4sqUKOUUFVmOo6gc1fM0myviA+GkGikajB4RQOiSTaM2iIarL5Q0qikSlYyKpkAAOAAMpjEMKsYj9AdJHMhpmommKsfjSAATKYBFkzhRNN4fqa4HFNKx1WREooOgJ-XAAGKrEn0zpk5kQEDSaRAA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
.test {
  --data: {
    nested: {
      value: red;
    };
    another: blue;
  };
}
```

Actual (latest release prints):

```text
.test {
  --data: {
    nested: {
      value: red;
    }
    another: blue;
  };
}
```

### [#20567](https://github.com/prettier/prettier/issues/20567) — SCSS: respect `objectWrap: "preserve"` for maps and argument lists

- Evidence: [#20567](https://github.com/prettier/prettier/issues/20567) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEABAtgSwB6agAgCM4BaAdzgBtKAKAEks3iXwGIAzTrgSn2AB0o-GKjxhKAVwAmcIqWIA3KjUHDhNAIz4tCgIYAnGiRLESUgwGsEJDd24AaVTHU38rhkzgOn6gEz5-PUNjU3N9KygSABY7RyFnGCN-EkCDIxNSAAddKCo7J24AbkEAX1UoOlM8CwBnFhV4-hAoXQUm+pDSFoV7fH0Ac0IaAAZe0YDfAE5YnxBzKH64fXb8dNMamF0YCRqzHMX9XoGh3w0o3qjxy5moIpB7EAhMmExoGuRQA30IMgAFAwQ7xQukoZF0AE93g9CPpdGArDAAMq6dBwAAyeDgyHYIJqcAeEEIACs4GAYAB1WGZZAgTL6OB4-RKe4gGFwhGI7JgPD9ZAwfQSfEgPFYPkCoVwbCZJaYVGwEEAeWlsJgEH0vwgNSYrygNIQUhZkuVsoQm0oABUli19JgGdjcUKtQtKHAAIoSCDwe2UPEPIk1bCInku92erFIHE+oUARw98F+30yQJAul2uTgMgND35ukwjAWAGEIOh0LoaSDKCynf0XQBBGD8zCECTxpYY3Le30gAAWMHQlHJ3c8NS5cERgO1CiY4JpYBqUJACkFAEkoDJYIiwDbnrW14iYOCXZ2hXTNXBKbpqSg6QylsyHvqFex2+GQJR2Cy8IyYAndP1S8eDzZPojI0jUc4LnSeAUpgUgwN2yBnKMID0rGmD0r+-5lhGDrZrohDkrB8HIL4Dw7HA5r4UC-KCg+6DEFImZovsEh-nAABiaqlg2PLli2EAgCUJRAA)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text

```

Actual (latest release prints):

```text
@mixin be-well($lite: #ffffff) {
	@include be-bevel((1 1 var(--be-darken-1)), (-1 -1 $lite), (2 2 var(--be-darken-4)), (-2 -2 var(--be-panel)));
}

$be-inks: (
	"nav": (
		--be-nav,
		rgb(0, 0, 229),
	),
	"danger": (
		--be-status-danger,
		rgb(214, 40, 40),
... (truncated)
```

### [#20590](https://github.com/prettier/prettier/issues/20590) — Markdown: list item continuation lines drift right on every format when the paragraph contains `[[ ]]`

- Evidence: [#20590](https://github.com/prettier/prettier/issues/20590) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22-%20foo%5Cn%20%20bar%20%5B%5B%20%5D%5D%20baz%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
- foo
  bar [[ ]] baz
```

Actual (latest release prints):

```text
- foo
    bar [[ ]] baz
```

### [#20591](https://github.com/prettier/prettier/issues/20591) — Markdown: footnote definition continuation lines drift right when the paragraph contains `[[ ]]`

- Evidence: [#20591](https://github.com/prettier/prettier/issues/20591) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22para%5B%5E1%5D%5Cn%5Cn%5B%5E1%5D%3A%20foo%5Cn%20%20%20%20bar%20%5B%5B%20%5D%5D%20baz%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
para[^1]

[^1]:
    foo
    bar [[ ]] baz
```

Actual (latest release prints):

```text
para[^1]

[^1]:
    foo
        bar [[ ]] baz
```

### [#20608](https://github.com/prettier/prettier/issues/20608) — Markdown: reference definition labels are decoded, breaking the link (regression in 3.9.0)

- Evidence: [#20608](https://github.com/prettier/prettier/issues/20608) · [playground](https://prettier.io/playground/#%7B%22content%22%3A%22See%20%5BRFC%26nbsp%3B9111%5D%5B%5D.%5Cn%5Cn%5BRFC%26nbsp%3B9111%5D%3A%20https%3A%2F%2Fexample.com%2F%5Cn%22%2C%22options%22%3A%7B%22parser%22%3A%22markdown%22%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text
See [RFC&nbsp;9111][].

[RFC&nbsp;9111]: https://example.com/
```

Actual (latest release prints):

```text
See [RFC&nbsp;9111][].

[RFC 9111]: https://example.com/
```

### [#20674](https://github.com/prettier/prettier/issues/20674) — Non-idempotent formatting after a soft line break in `fill()`

- Evidence: [#20674](https://github.com/prettier/prettier/issues/20674) · [playground](https://prettier.io/playground/?version=stable#%7B%22content%22%3A%22x%20%3D%20%3Cp%3E%7Baaaaa%7DDone.%20%3Cb%3Ebold%3C%2Fb%3E%20x%3C%2Fp%3E%3B%22%2C%22options%22%3A%7B%22parser%22%3A%22babel%22%2C%22printWidth%22%3A15%2C%22tabWidth%22%3A2%2C%22semi%22%3Atrue%7D%7D)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Unstable: formatting is not idempotent

Expected:

```text

```

Actual (latest release prints):

```text
x = (
  <p>
    {aaaaa}
    Done.{" "}
    <b>bold</b>{" "}
    x
  </p>
);
```

### [#20691](https://github.com/prettier/prettier/issues/20691) — Formatting intersection types with `--experimental-operator-position start` is not idempotent

- Evidence: [#20691](https://github.com/prettier/prettier/issues/20691) · [playground](https://prettier.io/playground/#N4Igxg9gdgLgprEAuEMCeAHOACAgtgXmwCEAdKbbAeiuzHMoDJsBhAbnJABoQIMYAltADOyUBgCGAJ2FwpyVJjjCwUgf24g4ADyxqAtghgSANgHk9EmBCkAFCMIGDoC4cakwQAXy9A)
- Pipeline: triage test pending; fix not attempted; outcome pending

Expected:

```text

```

Actual (latest release prints):

```text
type A = B
  & // c
  C;
```

### [#20705](https://github.com/prettier/prettier/issues/20705) — The most compact (minimal) GFM tables should be printed as are

- Evidence: [#20705](https://github.com/prettier/prettier/issues/20705) · [playground](https://prettier.io/playground/?version=next#N4Igxg9gdgLgprEAuEAfABAOQgJwLYCGANuqgDpQYC0NVpFGAgkQJYDmUcAJugCoEAjInHpQG6AKIAPGDgKl0AZQAOBMHEBJhOlHUaC2jqwQA7gubtOPcmJsZFLPMJyGD1jPyEjr4gLK4R9njKTi6GHsKiDIHBIgBkblRuvOwAFjDeUNHCAM4wFIkUPixQDsToArhccDjZFNjocDJy6GApBHJg8DUgADQgEMowLNDZyKDtOCYACu0IoyjExgQAnqN9Ah0A1nAwigR4cAAyxXDIAGbE2XB9EAIAVnCdAOpyysggyjhwVzgAbqfrLY7FRqYpsZCyACu1xAVzwLAhOGhfUaymqDgQMGIAHk0XIYLgphBsiwhtB3gguL0QKj0QdYMReNUoO0WN9zpcYSSoGxhABFSEQeAcohXPp3bJSew8-mC4VIC6imEARzlcCmk2U8xABGyVE43G41NkBBYrB5AGEIHhCO9iERqdzeXBGDBZCwBJD4FNqsdOCKxSA0o4nilSd9VOpFHNSSxfqTlu8wNk1iBftCAJJQKqwRRgHAsQaMbOKGDLYQBmGfYlwF4EN4oT7far-amU7FnP2nFBEM7U4o-GAaghsW0Kzl9VQ1arvQg4TZcExQamfYowJ4sLgwFLIAAcAAY+l9VSwvsPRwRK30sQIN1ud0gAEx9SFXDzzRWBuB4ATcKpcQ4CB5SERzgAAxXBCDdME7S9CAQAAXwQoA)
- Pipeline: triage test pending; fix not attempted; outcome pending
- Warning: playground input differs from the issue's Input block

Expected:

```text
| Normal        |
| ------------- |
| Aligned Table |

| Extra | Space→  |
| ----- | ------- |
| Now   | Aligned |

| Simler |
| --- |
| Table |

... (truncated)
```

Actual (latest release prints):

```text
| Normal        |
| ------------- |
| Aligned Table |

| Extra | Space→  |
| ----- | ------- |
| Now   | Aligned |

| Simler |
| ------ |
| Table  |

... (truncated)
```

_298 entries omitted; see [morning-report-full.md](morning-report-full.md)._

## Honest limits

- Verdicts are replays of the reporter's playground state on the latest Prettier release; for `fixed` issues the same replay was also checked on the reporter's Prettier version.
- `fixed` means the reporter's expected output appeared on the latest release and the reporter's version reproduced their output.
- Items not checked are not counted as fixed or broken.
- SonarQube results cover only pull requests opened on the fork and read `not-configured` when no token is set.
- Pull requests go only to the fork; nothing is opened or commented on upstream.
- Issues skipped because of labels or unsupported parsers: 0.
- Omega tool journal status: file (state/tool-journal).
