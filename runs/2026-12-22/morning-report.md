# Night shift handover, 2026-12-22

I tried 48 fixes while you slept. 16 did not survive the gates. 32 did, and a human then pulled 3 of those. That leaves 29 pull requests worth your coffee.

## Numbers

| Item | Value |
| --- | ---: |
| Hours on shift | 6.5 |
| Fixes tried | 48 |
| Thrown away | 16 |
| Left standing | 29 |
| Sent back by SonarQube | 11 |
| Restarts survived | 1 |
| Tirion cost | $1.65 |

## Best catch

- [#20590](https://github.com/prettier/prettier/issues/20590) — Markdown: list item continuation lines drift right on every format when the paragraph contains `[[ ]]` · [PR](https://github.com/Techkeyy/prettier/pull/28) — SonarQube rejected the first fix, Tirion rewrote it, all gates passed.
- [#20046](https://github.com/prettier/prettier/issues/20046) — Markdown: double underscores inside emphasis can truncate the span · [PR](https://github.com/Techkeyy/prettier/pull/26) — SonarQube rejected the first fix, Tirion rewrote it, all gates passed.

## Needs you: 29 pull requests

| Issue | Tests passed | SonarQube | PR |
| --- | ---: | --- | --- |
| [#20608](https://github.com/prettier/prettier/issues/20608) — Markdown: reference definition labels are decoded, breaking the link (regression in 3.9.0) | 2619/2619 | OK | [PR](https://github.com/Techkeyy/prettier/pull/30) |
| [#20590](https://github.com/prettier/prettier/issues/20590) — Markdown: list item continuation lines drift right on every format when the paragraph contains `[[ ]]` | 2620/2620 | OK | [PR](https://github.com/Techkeyy/prettier/pull/28) |
| [#20560](https://github.com/prettier/prettier/issues/20560) — [CSS] Semicolon is removed from nested blocks in custom property values | 1309/1309 | OK | [PR](https://github.com/Techkeyy/prettier/pull/27) |
| [#20046](https://github.com/prettier/prettier/issues/20046) — Markdown: double underscores inside emphasis can truncate the span | 2620/2620 | OK | [PR](https://github.com/Techkeyy/prettier/pull/26) |
| [#19530](https://github.com/prettier/prettier/issues/19530) — [md] incorrect normalisation of incorrect setex | 2619/2619 | OK | [PR](https://github.com/Techkeyy/prettier/pull/24) |
| [#18704](https://github.com/prettier/prettier/issues/18704) — Indent should be 4 spaces for `--tab-width 4`, but 2 spaces are still created (for indented contents in bullet lists without a bullet) | 2619/2619 | OK | [PR](https://github.com/Techkeyy/prettier/pull/21) |
| [#18529](https://github.com/prettier/prettier/issues/18529) — Need breaking the closing html tag to a new line if there's no content | 1401/1401 | OK | [PR](https://github.com/Techkeyy/prettier/pull/44) |
| [#17907](https://github.com/prettier/prettier/issues/17907) — Format | 1310/1310 | OK | [PR](https://github.com/Techkeyy/prettier/pull/20) |
| [#16955](https://github.com/prettier/prettier/issues/16955) — Unexpected formatting with parenthesized ternary and `--experimental-ternaries` | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/43) |
| [#16589](https://github.com/prettier/prettier/issues/16589) — MDX: Line Break Behavior in Text within JSX Tags | 1130/1130 | OK | [PR](https://github.com/Techkeyy/prettier/pull/41) |
| [#16490](https://github.com/prettier/prettier/issues/16490) — [MDX] - JSX tags of child elements do not align when a blank line precedes closing tag of parent | 1130/1130 | OK | [PR](https://github.com/Techkeyy/prettier/pull/40) |
| [#16183](https://github.com/prettier/prettier/issues/16183) — [bug] [yaml] list indent fix can result in invalid yaml or change the meaning of existing yaml | 2773/2773 | OK | [PR](https://github.com/Techkeyy/prettier/pull/18) |
| [#16167](https://github.com/prettier/prettier/issues/16167) — Ranged formatting for `yield` in iterators breaks with tuples | 28098/28098 | OK | [PR](https://github.com/Techkeyy/prettier/pull/17) |
| [#15998](https://github.com/prettier/prettier/issues/15998) — Unnecessary parentheses for calculation. | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/16) |
| [#15970](https://github.com/prettier/prettier/issues/15970) — Print empty columns in markdown table | 2619/2619 | OK | [PR](https://github.com/Techkeyy/prettier/pull/15) |
| [#15921](https://github.com/prettier/prettier/issues/15921) — Element after one with comment in number array can overrun print width | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/39) |
| [#15611](https://github.com/prettier/prettier/issues/15611) — TS: Unnecessary parentheses added for generic decorators | 28098/28098 | OK | [PR](https://github.com/Techkeyy/prettier/pull/12) |
| [#13533](https://github.com/prettier/prettier/issues/13533) — Incorrect formatting of member chain if last call has template literal as single argument | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/38) |
| [#13041](https://github.com/prettier/prettier/issues/13041) — Common `bracketSameLine` option is not taken into account for Glimmer | 1273/1273 | OK | [PR](https://github.com/Techkeyy/prettier/pull/37) |
| [#12992](https://github.com/prettier/prettier/issues/12992) — [Markdown] Leading spaces aren't trimmed completely from numbered lists | 2619/2619 | OK | [PR](https://github.com/Techkeyy/prettier/pull/11) |
| [#10847](https://github.com/prettier/prettier/issues/10847) — Glimmer: tilde is moved next to the last word | 1273/1273 | OK | [PR](https://github.com/Techkeyy/prettier/pull/9) |
| [#10662](https://github.com/prettier/prettier/issues/10662) — Poor readability in for loop with modified array | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/36) |
| [#10641](https://github.com/prettier/prettier/issues/10641) — Poor readability in braceless arrow IIFE endings | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/35) |
| [#9955](https://github.com/prettier/prettier/issues/9955) — GraphQL formatting unstable | 1230/1230 | OK | [PR](https://github.com/Techkeyy/prettier/pull/34) |
| [#8879](https://github.com/prettier/prettier/issues/8879) — issue with a nested unary (not) condition | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/33) |
| [#8338](https://github.com/prettier/prettier/issues/8338) — Angular: adding whitespace breaks i18n | 1401/1401 | OK | [PR](https://github.com/Techkeyy/prettier/pull/32) |
| [#7562](https://github.com/prettier/prettier/issues/7562) — Ignore semicolon in multiline shebang | 28104/28104 | OK | [PR](https://github.com/Techkeyy/prettier/pull/7) |
| [#6392](https://github.com/prettier/prettier/issues/6392) — styled components interpolated selectors dont generate newline | 28098/28098 | OK | [PR](https://github.com/Techkeyy/prettier/pull/31) |
| [#5736](https://github.com/prettier/prettier/issues/5736) — trailingComma setting is not respected in SCSS lists/maps. | 1250/1250 | OK | [PR](https://github.com/Techkeyy/prettier/pull/6) |

## Passed, then pulled by a human

- [#17597](https://github.com/prettier/prettier/issues/17597) — Align formatting of `%` with `/` and `*` — It passed only because the fix also rewrote Prettier's existing snapshot files. Changing expected output is a human's decision.
- [#18838](https://github.com/prettier/prettier/issues/18838) — Comments moved in `TSConstructorType` — It passed only because the fix also rewrote Prettier's existing snapshot files. Changing expected output is a human's decision.
- [#16654](https://github.com/prettier/prettier/issues/16654) — Place opening { of type definitions in its own line if there are directives — It passed only because the fix also rewrote Prettier's existing snapshot files. Changing expected output is a human's decision.

## Thrown away

| Issue | Why | Patch |
| --- | --- | --- |
| [#20591](https://github.com/prettier/prettier/issues/20591) — Markdown: footnote definition continuation lines drift right when the paragraph contains `[[ ]]` | SonarQube said no twice | [patches/20591.patch](patches/20591.patch) |
| [#20162](https://github.com/prettier/prettier/issues/20162) — Line comment after `case …:` before a block is unstable | SonarQube said no twice | [patches/20162.patch](patches/20162.patch) |
| [#20096](https://github.com/prettier/prettier/issues/20096) — TS:  Statement after top-level `await` is duplicated with `typescript` parser | SonarQube said no twice | [patches/20096.patch](patches/20096.patch) |
| [#19582](https://github.com/prettier/prettier/issues/19582) — Improve comment handling in `SwitchStatement` | broke existing Prettier tests | [patches/19582.patch](patches/19582.patch) |
| [#19533](https://github.com/prettier/prettier/issues/19533) — Extra parentheses added for nullish coalescing operator in ternary expression | SonarQube said no twice | [patches/19533.patch](patches/19533.patch) |
| [#18965](https://github.com/prettier/prettier/issues/18965) — Long condition with `experimental-ternaries` and `no-semi` deletes critical semicolon | SonarQube said no twice | [patches/18965.patch](patches/18965.patch) |
| [#18842](https://github.com/prettier/prettier/issues/18842) — missing line break after trailing comments of empty statement | broke existing Prettier tests | [patches/18842.patch](patches/18842.patch) |
| [#16437](https://github.com/prettier/prettier/issues/16437) — Whitespace sensitivity flag for JSX/TSX | broke existing Prettier tests | [patches/16437.patch](patches/16437.patch) |
| [#16330](https://github.com/prettier/prettier/issues/16330) — `--experimental-ternaries` along with `--no-semi` produces incorrect code | did not produce the reporter's output | [patches/16330.patch](patches/16330.patch) |
| [#16002](https://github.com/prettier/prettier/issues/16002) — [Bug] single quotes have different behavior than backticks | broke existing Prettier tests | [patches/16002.patch](patches/16002.patch) |
| [#15846](https://github.com/prettier/prettier/issues/15846) — JSX Inline comments breaks the empty lines for section | SonarQube never answered | [patches/15846.patch](patches/15846.patch) |
| [#15783](https://github.com/prettier/prettier/issues/15783) — End of multiline ternary expressions not aligned with colon anymore when using tab indentation | SonarQube said no twice | [patches/15783.patch](patches/15783.patch) |
| [#12553](https://github.com/prettier/prettier/issues/12553) — add parentesis on a expression with several compare operators | SonarQube said no twice | [patches/12553.patch](patches/12553.patch) |
| [#9573](https://github.com/prettier/prettier/issues/9573) — css custom property value formatted with space before rgba function bracket | SonarQube said no twice | [patches/9573.patch](patches/9573.patch) |
| [#5903](https://github.com/prettier/prettier/issues/5903) — Proposal: Do not format code with potential errors | did not produce the reporter's output | [patches/5903.patch](patches/5903.patch) |
| [#5635](https://github.com/prettier/prettier/issues/5635) — Nested markdown lists do not follow tabWidth option | SonarQube said no twice | [patches/5635.patch](patches/5635.patch) |

## What went wrong

- 13:53 the process was killed. 13:53 it resumed #5736 at the gatekeeper.
- 15:19 SonarQube timed out on #15846.

## Already fixed, safe to close

- [#20048](https://github.com/prettier/prettier/issues/20048) — Markdown: a second formatting pass removes nested emphasis
- [#18952](https://github.com/prettier/prettier/issues/18952) — Multiline templates in Lit should start with a new line and be indented
- [#17703](https://github.com/prettier/prettier/issues/17703) — Character immediately after closing tag of inline elements cause unnecessary line break
- [#17690](https://github.com/prettier/prettier/issues/17690) — Potentially cramped appearance of sub-lists in Markdown since 3.6.0
- [#17296](https://github.com/prettier/prettier/issues/17296) — YAML - Indented comments after empty braces trigger newline and same indentation in front of braces
- [#17048](https://github.com/prettier/prettier/issues/17048) — softline added in close tag of textarea element indented with a tab
- [#16712](https://github.com/prettier/prettier/issues/16712) — Less parser breaks the code due to comments
- [#16454](https://github.com/prettier/prettier/issues/16454) — Incorrect formatting for highlighted notes in GitHub flavoured Markdown
- [#15572](https://github.com/prettier/prettier/issues/15572) — [Bug] wrong emoji width detect in markdown
- [#15359](https://github.com/prettier/prettier/issues/15359) — Excessive indentation of multiline :is() selector
- [#15140](https://github.com/prettier/prettier/issues/15140) — Markdown: Prettier unescapes symbols in image descriptors

## Still in the pile

324 still broken, 353 unclear, 457 not replayable. Full details: [morning-report-full.md](morning-report-full.md).

## Honest limits

- Verdicts are replays of the playground state on the latest Prettier release; fixed issues are also checked on the reporter's version.
- Items not checked are not counted as fixed or broken.
- SonarQube results cover only pull requests on the fork and read not-configured when no token is set.
- Pull requests go only to the fork; nothing is opened or commented on upstream.
- Issues skipped because of labels or unsupported parsers: 0.
- Omega tool journal status: not reported (the ledger and idempotency keys are the durable record).
