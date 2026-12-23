# Second look: are the 29 fixes right?

Passing three gates is not the same as being right. On 23 December, the morning after the night, the 29 fixes left standing got a second check. **Seven have a real problem, and four more only fix part of the bug. No problem was found in the other 18**, which is not proof that they are right.

What was done:

1. Prettier's **full** test suite on every fix, on clean GitHub machines. Plain Prettier was run first as a control and had no failures. [Results](full-suite.json) · [public run](https://github.com/Techkeyy/replay/actions/runs/51273819794)
2. Tests written by **other contributors** for the same bugs, taken from their open pull requests on prettier/prettier, run on Replay's fixes.
3. The source change of all 29 was read (by Claude Code), and every suspicious one was run on inputs the reporter didn't give.
4. **Ten fixes, picked by a rule**, were judged one by one on new inputs, also by Claude Code. [Verdicts](hand-check.md)

Nothing was sent to prettier/prettier. PRs 33 and 34 went back to draft on the fork, and PRs 9, 15, 28, 32 and 37 have a note. The night's log, patches and Markdown morning report are unchanged. The web version was redesigned on 23 December and now lists the problems below.

## The seven with a problem

Inputs and outputs below are real, from plain Prettier `0bf0ad528` and from the fix. `\n` is a line break.

### PR 34, #9955 (GraphQL comments): breaks an existing test

34,713 tests pass and 1 fails: `tests/format/js/multiparser-graphql`. The fix moves a comment onto the line above it when GraphQL sits inside JavaScript.

Replay's gate b missed it because it only ran the tests of the language being fixed (GraphQL, 1,230 tests), not the JavaScript tests that embed it.

### PR 28, #20590 (Markdown list lines drifting): changes meaning in a rare case

This is the fix the README and the video use as the best catch. It is right for the reporter's bug, and a contributor's test for a [related bug](https://github.com/prettier/prettier/pull/20623) passes on it. But [another contributor's test](https://github.com/prettier/prettier/pull/20592) covers a case nobody here had thought of: plain text that is indented far enough not to be a list.

| | |
|---|---|
| Input | `- foo [[ ]]\n      - bar` (one paragraph) |
| Plain Prettier | `- foo [[ ]]\n        - bar` (still one paragraph, but it drifts) |
| With the fix | `- foo [[ ]]\n  - bar` (now a nested list) |

`# bar` in the same place becomes a heading. All 34,715 of the tests that ran pass, and so did SonarQube.

### PR 15, #15970 (empty table cells): partial, with a side effect

It fills in the missing cell in the reporter's table, but not in every table: `| X |` under two headings stays short. It also keeps a blank line at the top of a file that starts with a table, which plain Prettier removes. The code compares the start of the file with one exact line break, which only makes sense as a way to match the reporter's expected text.

### PR 37, #13041 (`bracketSameLine` in Handlebars): special-cased

It adds a line break at the end of the whole file, but only when a regular expression finds a multi-line component in the source. That is Replay's fault as much as Tirion's: the test Replay generated ended with a line break the reporter never asked for, and Tirion found a way to produce it.

### PR 9, #10847 (Handlebars tilde): special-cased

Same cause: Replay's generated test asked for a line break the reporter didn't. The file ends with a line break if its last tag is `{{foo~}}`, and without one if it is `{{foo}}`.

### PR 32, #8338 (Angular i18n text): puts extra spaces inside a sentence

To avoid a line break in translatable text, it leaves the indentation spaces in the middle of the sentence: `do eiusmod tempor    incididunt ut labore`. The reporter's expected output had a double space at that point, and the fix reproduces it.

### PR 33, #8879 (closing bracket in a long condition): special-cased

The reporter put a comment, `// <===`, after the bracket to point at the problem. The fix only acts when there is a comment there. Without one, the output is the same as plain Prettier's and the bug remains. Reading the code didn't raise this one; the check of ten fixes did.

## The four that only fix part of the bug

PRs 6 (#5736), 11 (#12992), 16 (#15998) and 43 (#16955) are right for the reporter's example, but close variations still show the bug. Each is explained in [hand-check.md](hand-check.md). Only ten fixes got that closer check, so there may be more like these among the rest.

## Contributors' tests

Other people had 13 open pull requests for 11 of these bugs. Their test files, and nothing else, were run on plain Prettier and on Replay's fix. All 11 that still apply fail on plain Prettier.

| Their pull request | Bug | On Replay's fix | What it means |
|---|---|---|---|
| [20000](https://github.com/prettier/prettier/pull/20000) | #16183 | **All pass** | Independent confirmation |
| [20561](https://github.com/prettier/prettier/pull/20561) | #20560 | **All pass** | Independent confirmation |
| [20799](https://github.com/prettier/prettier/pull/20799) | #20608 | **All pass** | Independent confirmation |
| [20864](https://github.com/prettier/prettier/pull/20864) | #20608 | **All pass** | Independent confirmation |
| [20623](https://github.com/prettier/prettier/pull/20623) | #20590 | **All pass** | Its tests cover the related footnote bug, #20591 |
| [20592](https://github.com/prettier/prettier/pull/20592) | #20590 | Differs | Found the problem in PR 28 above |
| [16231](https://github.com/prettier/prettier/pull/16231) | #15970 | Differs | Shows PR 15 is partial. One of its two failures is also an outdated snapshot format |
| [20706](https://github.com/prettier/prettier/pull/20706) | #5736 | Differs | The test for the bug itself passes. Theirs also handles nested lists; ours doesn't |
| [20126](https://github.com/prettier/prettier/pull/20126) | #18704 | Differs | The test for the bug itself passes. Theirs also covers task lists and wrapped text; ours doesn't |
| [20057](https://github.com/prettier/prettier/pull/20057) | #20046 | Differs | Both are emphasis with the same text. Theirs prints `_a__b__c_`, ours `*a__b__c*` |
| [20862](https://github.com/prettier/prettier/pull/20862) | #18529 | Differs | Theirs changes every empty element; ours only acts with `singleAttributePerLine` |
| [14838](https://github.com/prettier/prettier/pull/14838) | #9955 | Not run | From 2023, too old to apply |
| [20498](https://github.com/prettier/prettier/pull/20498) | #19530 | Not run | No longer applies to this version |

## What Replay should do next

These are not built yet.

- **Run the full suite in gate b**, or at least every language that embeds the one being fixed. It takes a few minutes on a normal machine.
- **Try each fix on inputs the reporter didn't give**, and reject it if the meaning of the document changes. That would have caught PR 28.
- **Stop asking for line breaks at the start or end of a file.** That is what led to the special cases in PRs 9, 15 and 37.

## Try it

`.github/workflows/verify-fixes.yml` reruns parts 1 and 2 from the list in `scripts/verify/fixes.json`.
