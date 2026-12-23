# 10 fixes, judged one by one

**All ten were judged by Claude Code (an AI). Three of them, PRs 20, 30 and 36, were then also judged by a person**, Techkeyy, who entered Replay. Techkeyy read each code change, the original issue and the test results, but had seen Claude Code's verdicts first and didn't try new inputs.

The entrant asked Claude Code to judge them. Claude Code also directed the build, so this is not an independent review. The outputs are below, so you can judge for yourself.

**Result: 5 good, 4 partly, 1 wrong.**

These 10 were picked by a rule, not by looks: every third fix by pull request number, starting with the first. None of the six fixes already known to have a problem is among them. This check found a seventh. All seven are in [second-look.md](second-look.md).

Each verdict compares the output with what the reporter asked for, then tries the fix on inputs the reporter didn't give. The outputs were made by running plain Prettier (`0bf0ad528`) and the fix on the reporter's own input.

- **Good**: does what the reporter asked, and held up on the other inputs tried.
- **Partly**: right for the reporter's example, but the same bug remains in close variations.
- **Wrong**: the bug is still there without a detail of the reporter's example that has nothing to do with it.

| # | Issue | Pull request | Verdict |
|---|---|---|---|
| 1 | [#5736](https://github.com/prettier/prettier/issues/5736) trailingComma setting is not respected in SCSS lists/maps. | [PR 6](https://github.com/Techkeyy/prettier/pull/6) | Partly |
| 2 | [#12992](https://github.com/prettier/prettier/issues/12992) [Markdown] Leading spaces aren't trimmed completely from numbered lists | [PR 11](https://github.com/Techkeyy/prettier/pull/11) | Partly |
| 3 | [#15998](https://github.com/prettier/prettier/issues/15998) Unnecessary parentheses for calculation. | [PR 16](https://github.com/Techkeyy/prettier/pull/16) | Partly |
| 4 | [#17907](https://github.com/prettier/prettier/issues/17907) Format | [PR 20](https://github.com/Techkeyy/prettier/pull/20) | Good |
| 5 | [#20046](https://github.com/prettier/prettier/issues/20046) Markdown: double underscores inside emphasis can truncate the span | [PR 26](https://github.com/Techkeyy/prettier/pull/26) | Good |
| 6 | [#20608](https://github.com/prettier/prettier/issues/20608) Markdown: reference definition labels are decoded, breaking the link (regression in 3.9.0) | [PR 30](https://github.com/Techkeyy/prettier/pull/30) | Good |
| 7 | [#8879](https://github.com/prettier/prettier/issues/8879) issue with a nested unary (not) condition | [PR 33](https://github.com/Techkeyy/prettier/pull/33) | Wrong |
| 8 | [#10662](https://github.com/prettier/prettier/issues/10662) Poor readability in for loop with modified array | [PR 36](https://github.com/Techkeyy/prettier/pull/36) | Good |
| 9 | [#15921](https://github.com/prettier/prettier/issues/15921) Element after one with comment in number array can overrun print width | [PR 39](https://github.com/Techkeyy/prettier/pull/39) | Good |
| 10 | [#16955](https://github.com/prettier/prettier/issues/16955) Unexpected formatting with parenthesized ternary and `--experimental-ternaries` | [PR 43](https://github.com/Techkeyy/prettier/pull/43) | Partly |

---

## 1. trailingComma setting is not respected in SCSS lists/maps.

Issue [#5736](https://github.com/prettier/prettier/issues/5736) · [PR 6](https://github.com/Techkeyy/prettier/pull/6) · options `{"parser":"scss","arrowParens":"avoid"}`

**Verdict:** Partly

**Why:** The reporter's list now keeps its last comma. A list whose last item is another list still doesn't get one: `("a", "b", ("c", "d"))` when it is broken over several lines.

Input:

````scss
$my-colors: (
  'red',
  'blue',
  'green',
  'pink',
  'orange',
  'purple',
  'magenta',
  'puce',
);
````

Plain Prettier:

````scss
$my-colors: (
  "red",
  "blue",
  "green",
  "pink",
  "orange",
  "purple",
  "magenta",
  "puce"
);
````

With the fix:

````scss
$my-colors: (
  "red",
  "blue",
  "green",
  "pink",
  "orange",
  "purple",
  "magenta",
  "puce",
);
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-css/print/value/parenthesized-value-group.js b/src/language-css/print/value/parenthesized-value-group.js
index 109f675..303b19a 100644
--- a/src/language-css/print/value/parenthesized-value-group.js
+++ b/src/language-css/print/value/parenthesized-value-group.js
@@ -69,5 +69,18 @@ function printTrailingComma(path, options) {
     ) &&
     shouldPrintTrailingComma(options) &&
-    path.callParent(() => isSCSSMapItemNode(path, options))
+    path.callParent(
+      () =>
+        isSCSSMapItemNode(path, options) ||
+        (options.parser === "scss" &&
+          path.node.type === "value-paren_group" &&
+          path.node.open &&
+          path.node.close &&
+          path.node.groups.length > 1 &&
+          path.node.groups.at(-1).type !== "value-paren_group" &&
+          path.parent?.type === "value-value" &&
+          path.findAncestor((node) => node.type === "css-decl")?.prop?.startsWith(
+            "$",
+          )),
+    )
   ) {
     return ifBreak(",");
````

</details>

---

## 2. [Markdown] Leading spaces aren't trimmed completely from numbered lists

Issue [#12992](https://github.com/prettier/prettier/issues/12992) · [PR 11](https://github.com/Techkeyy/prettier/pull/11) · options `{"parser":"markdown","trailingComma":"es5"}`

**Verdict:** Partly

**Why:** `1.` followed by six spaces now becomes one space, as asked. With two or three spaces (`1.  a`) it still prints two, so a smaller mistake gets a worse result. A contributor also suggested in the thread that this alignment may be on purpose.

Input:

````markdown
1.    Copy the file to your browser build directory

-    Copy the file to your browser build directory
````

Plain Prettier:

````markdown
1.  Copy the file to your browser build directory

- Copy the file to your browser build directory
````

With the fix:

````markdown
1. Copy the file to your browser build directory

- Copy the file to your browser build directory
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-markdown/print/preprocess.js b/src/language-markdown/print/preprocess.js
index bffce2c..4c8141a 100644
--- a/src/language-markdown/print/preprocess.js
+++ b/src/language-markdown/print/preprocess.js
@@ -410,6 +410,8 @@ function markAlignedList(ast, options) {
 
     const firstInfo = getOrderedListItemInfo(firstItem, options);
+    const hasExtraLeadingSpaces =
+      firstInfo.leadingSpaces.length > 3 && firstItem.children.length === 1;
 
-    if (firstInfo.leadingSpaces.length > 1) {
+    if (firstInfo.leadingSpaces.length > 1 && !hasExtraLeadingSpaces) {
       /**
        * 1.   123
@@ -443,5 +445,5 @@ function markAlignedList(ast, options) {
        * 1. 123
        */
-      return firstStart % options.tabWidth === 0;
+      return !hasExtraLeadingSpaces && firstStart % options.tabWidth === 0;
     }
 
@@ -464,5 +466,5 @@ function markAlignedList(ast, options) {
        * 12. 123
        */
-      return true;
+      return !hasExtraLeadingSpaces;
     }
 
@@ -479,5 +481,5 @@ function markAlignedList(ast, options) {
      */
     const secondInfo = getOrderedListItemInfo(secondItem, options);
-    return secondInfo.leadingSpaces.length > 1;
+    return !hasExtraLeadingSpaces && secondInfo.leadingSpaces.length > 1;
   }
 }
@@ -519,6 +521,8 @@ function markAlignedListLegacy(ast, options) {
 
     const firstInfo = getOrderedListItemInfo(firstItem, options);
+    const hasExtraLeadingSpaces =
+      firstInfo.leadingSpaces.length > 3 && firstItem.children.length === 1;
 
-    if (firstInfo.leadingSpaces.length > 1) {
+    if (firstInfo.leadingSpaces.length > 1 && !hasExtraLeadingSpaces) {
       /**
        * 1.   123
@@ -552,5 +556,5 @@ function markAlignedListLegacy(ast, options) {
        * 1. 123
        */
-      return firstStart % options.tabWidth === 0;
+      return !hasExtraLeadingSpaces && firstStart % options.tabWidth === 0;
     }
 
@@ -573,5 +577,5 @@ function markAlignedListLegacy(ast, options) {
        * 12. 123
        */
-      return true;
+      return !hasExtraLeadingSpaces;
     }
 
@@ -588,5 +592,5 @@ function markAlignedListLegacy(ast, options) {
      */
     const secondInfo = getOrderedListItemInfo(secondItem, options);
-    return secondInfo.leadingSpaces.length > 1;
+    return !hasExtraLeadingSpaces && secondInfo.leadingSpaces.length > 1;
   }
 }
````

</details>

---

## 3. Unnecessary parentheses for calculation.

Issue [#15998](https://github.com/prettier/prettier/issues/15998) · [PR 16](https://github.com/Techkeyy/prettier/pull/16) · options `{"parser":"babel"}`

**Verdict:** Partly

**Why:** The reporter's line is right. The same sum as an argument, `f(a * b / c)`, or inside an addition, `a * b / c + d`, still gets the extra brackets, so the style is now inconsistent. The value never changes.

Input:

````js
const value = one * two / three;
````

Plain Prettier:

````js
const value = (one * two) / three;
````

With the fix:

````js
const value = one * two / three;
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/parentheses/needs-parentheses.js b/src/language-js/parentheses/needs-parentheses.js
index 6e94bb4..619139f 100644
--- a/src/language-js/parentheses/needs-parentheses.js
+++ b/src/language-js/parentheses/needs-parentheses.js
@@ -9,4 +9,5 @@ import {
   isArrayExpression,
   isBinaryCastExpression,
+  isBinaryish,
   isCallExpression,
   isCallOrNewExpression,
@@ -277,4 +278,15 @@ function needsParentheses(path, options) {
             !shouldFlatten(parentOperator, operator)
           ) {
+            const isMixedMultiplicationDivision =
+              (operator === "*" && parentOperator === "/") ||
+              (operator === "/" && parentOperator === "*");
+            const grandparent = path.grandparent;
+            if (
+              isMixedMultiplicationDivision &&
+              !isBinaryish(grandparent) &&
+              !isCallOrNewExpression(grandparent)
+            ) {
+              return false;
+            }
             return true;
           }
````

</details>

---

## 4. Format

Issue [#17907](https://github.com/prettier/prettier/issues/17907) · [PR 20](https://github.com/Techkeyy/prettier/pull/20) · options `{"parser":"vue"}`

**Verdict:** Good

**Why:** The brackets stay, so Vue's linter no longer mistakes `|` for a filter. It also works in `{{ }}`, and real filters without brackets are untouched.

**Techkeyy's verdict:** Good. It keeps brackets only where you wrote them around a chain of `|`, only in Vue templates, which is what the reporter asked. Real filters are left alone, and it passes Prettier's full suite.

Input:

````vue
<template>
          <Calendar
            v-model="model"
            :month="month"
            :dow="(days.Tuesday | days.Thursday | days.Friday)"
        />
  </template>
````

Plain Prettier:

````vue
<template>
  <Calendar
    v-model="model"
    :month="month"
    :dow="days.Tuesday | days.Thursday | days.Friday"
  />
</template>
````

With the fix:

````vue
<template>
  <Calendar
    v-model="model"
    :month="month"
    :dow="(days.Tuesday | days.Thursday | days.Friday)"
  />
</template>
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/parentheses/needs-parentheses.js b/src/language-js/parentheses/needs-parentheses.js
index 6e94bb4..a772c94 100644
--- a/src/language-js/parentheses/needs-parentheses.js
+++ b/src/language-js/parentheses/needs-parentheses.js
@@ -1,2 +1,3 @@
+import { isVueFilterSequenceExpression } from "../print/binaryish.js";
 import { hasComment } from "../utilities/comments.js";
 import { createTypeCheckFunction } from "../utilities/create-type-check-function.js";
@@ -171,4 +172,11 @@ function needsParentheses(path, options) {
       }
 
+      if (
+        node.extra?.parenthesized &&
+        isVueFilterSequenceExpression(path, options)
+      ) {
+        return true;
+      }
+
       // We add parentheses to any `a in b` inside `ForStatement` initializer
       // https://github.com/prettier/prettier/issues/907#issuecomment-284304321
diff --git a/src/language-js/print/binaryish.js b/src/language-js/print/binaryish.js
index 40f9738..bb459b9 100644
--- a/src/language-js/print/binaryish.js
+++ b/src/language-js/print/binaryish.js
@@ -435,3 +435,7 @@ function isVueFilterSequenceExpression(path, options) {
 }
 
-export { printBinaryishExpression, shouldInlineLogicalExpression };
+export {
+  isVueFilterSequenceExpression,
+  printBinaryishExpression,
+  shouldInlineLogicalExpression,
+};
````

</details>

---

## 5. Markdown: double underscores inside emphasis can truncate the span

Issue [#20046](https://github.com/prettier/prettier/issues/20046) · [PR 26](https://github.com/Techkeyy/prettier/pull/26) · options `{"parser":"markdown"}`

**Verdict:** Good

**Why:** The whole word stays emphasised instead of being cut in half. It also works for bold text, inside longer sentences and in links.

Input:

````markdown
*a__b__c*
````

Plain Prettier:

````markdown
_a__b_\_c_
````

With the fix:

````markdown
*a__b__c*
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-markdown/print/mdast.js b/src/language-markdown/print/mdast.js
index 4cb22d8..3c21986 100644
--- a/src/language-markdown/print/mdast.js
+++ b/src/language-markdown/print/mdast.js
@@ -52,4 +52,11 @@ function prevOrNextWord(path) {
 }
 
+function hasDoubleUnderscore(node) {
+  if (node.type === "word" || node.type === "text") {
+    return node.value.includes("__");
+  }
+  return node.children?.some((child) => hasDoubleUnderscore(child)) ?? false;
+}
+
 function printMdast(path, options, print) {
   const { node } = path;
@@ -117,5 +124,6 @@ function printMdast(path, options, print) {
           hasPrevOrNextWord ||
           inStrongAndHasPrevOrNextWord ||
-          path.hasAncestor((node) => node.type === "emphasis")
+          path.hasAncestor((node) => node.type === "emphasis") ||
+          hasDoubleUnderscore(node)
             ? "*"
             : "_";
diff --git a/src/language-markdown/print/word.js b/src/language-markdown/print/word.js
index 0e5fbe4..4fd88f7 100644
--- a/src/language-markdown/print/word.js
+++ b/src/language-markdown/print/word.js
@@ -3,4 +3,5 @@ import { isAutolink, isNewLine } from "../utilities.js";
 
 const fakeSetextHeaderRegex = /^(?:=+|-+)$/;
+const LINE_TERMINATORS = new Set(["\n", "\r", "\u2028", "\u2029"]);
 
 /**
@@ -46,26 +47,76 @@ function printWord(path, options) {
 
   // escape internal `*` or `_` that can open or close emphasis/strong
-  text = text.replaceAll(
-    /(\\+|^|.)(\*+|_+)($|.)/g,
-    (match, preceding, delimiterRun, following) => {
-      if (
-        [...preceding].every((c) => c === "\\") &&
-        preceding.length % 2 === 1
-      ) {
-        // already escaped
-        return match;
+  let result = "";
+  let cursor = 0;
+  for (let index = 0; index < text.length;) {
+    let preceding;
+    let delimiterStart;
+    if (text[index] === "\\") {
+      let end = index + 1;
+      while (text[end] === "\\") {
+        end++;
       }
-      if (
-        canOpenOrCloseStrongOrEmphasis(
-          preceding.at(-1) || path.previous?.value.at(-1),
-          delimiterRun,
-          following[0] || path.next?.value[0],
-        )
-      ) {
-        return `${preceding}\\${delimiterRun}${following}`;
+      if (end < text.length && (text[end] === "*" || text[end] === "_")) {
+        preceding = text.slice(index, end);
+        delimiterStart = end;
+      } else {
+        index = end;
+        continue;
       }
-      return match;
-    },
-  );
+    } else if (LINE_TERMINATORS.has(text[index])) {
+      index++;
+      continue;
+    } else if (index === 0 && (text[0] === "*" || text[0] === "_")) {
+      preceding = "";
+      delimiterStart = 0;
+    } else if (
+      index + 1 < text.length &&
+      (text[index + 1] === "*" || text[index + 1] === "_")
+    ) {
+      preceding = text[index];
+      delimiterStart = index + 1;
+    } else {
+      index++;
+      continue;
+    }
+
+    const delimiterChar = text[delimiterStart];
+    let delimiterEnd = delimiterStart + 1;
+    while (text[delimiterEnd] === delimiterChar) {
+      delimiterEnd++;
+    }
+    if (
+      delimiterEnd < text.length &&
+      LINE_TERMINATORS.has(text[delimiterEnd])
+    ) {
+      if (delimiterEnd === delimiterStart + 1) {
+        index++;
+        continue;
+      }
+      delimiterEnd--;
+    }
+
+    const delimiterRun = text.slice(delimiterStart, delimiterEnd);
+    const following = text[delimiterEnd] ?? "";
+    let replacement;
+    if ([...preceding].every((c) => c === "\\") && preceding.length % 2 === 1) {
+      // already escaped
+      replacement = text.slice(index, delimiterEnd);
+    } else if (
+      canOpenOrCloseStrongOrEmphasis(
+        preceding.at(-1) || path.previous?.value.at(-1),
+        delimiterRun,
+        following || path.next?.value[0],
+      )
+    ) {
+      replacement = `${preceding}\\${delimiterRun}`;
+    } else {
+      replacement = text.slice(index, delimiterEnd);
+    }
+    result += text.slice(cursor, index) + replacement;
+    cursor = delimiterEnd;
+    index = delimiterEnd;
+  }
+  text = result + text.slice(cursor);
 
   return text;
````

</details>

---

## 6. Markdown: reference definition labels are decoded, breaking the link (regression in 3.9.0)

Issue [#20608](https://github.com/prettier/prettier/issues/20608) · [PR 30](https://github.com/Techkeyy/prettier/pull/30) · options `{"parser":"markdown"}`

**Verdict:** Good

**Why:** The link works again. `&amp;`, escaped characters and `[x][label]` links are also right.

**Techkeyy's verdict:** Good. It prints the label exactly as written, so `[RFC&nbsp;9111]` works as a link again. It passes the full suite and the tests from two other fixes for the same bug.

Input:

````markdown
See [RFC&nbsp;9111][].

[RFC&nbsp;9111]: https://example.com/
````

Plain Prettier:

````markdown
See [RFC&nbsp;9111][].

[RFC 9111]: https://example.com/
````

With the fix:

````markdown
See [RFC&nbsp;9111][].

[RFC&nbsp;9111]: https://example.com/
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-markdown/parse/parse-markdown.js b/src/language-markdown/parse/parse-markdown.js
index 32888ee..02d5852 100644
--- a/src/language-markdown/parse/parse-markdown.js
+++ b/src/language-markdown/parse/parse-markdown.js
@@ -13,4 +13,18 @@ import {
 } from "./micromark/micromark-extension-liquid.js";
 
+// `mdast-util-from-markdown` decodes character references in reference
+// labels, but we want to print the original label to keep references valid.
+const preserveRawLabelExtension = {
+  afterExit(token) {
+    if (token.type === "definitionLabelString") {
+      this.stack.at(-1).label = this.sliceSerialize(token);
+    } else if (token.type === "labelText") {
+      this.stack.at(-2).label = this.sliceSerialize(token);
+    } else if (token.type === "referenceString") {
+      this.stack.at(-1).label = this.sliceSerialize(token);
+    }
+  },
+};
+
 let markdownParseOptions;
 function getMarkdownParseOptions() {
@@ -33,4 +47,5 @@ function getMarkdownParseOptions() {
       wikiLinkFromMarkdown(),
       liquidFromMarkdown(),
+      preserveRawLabelExtension,
     ],
   });
diff --git a/src/language-markdown/print/mdast.js b/src/language-markdown/print/mdast.js
index 4cb22d8..e15ded7 100644
--- a/src/language-markdown/print/mdast.js
+++ b/src/language-markdown/print/mdast.js
@@ -435,13 +435,9 @@ function printTitle(title, options, printSpace = true) {
 }
 
-function printLinkReference(node, options) {
+function printLinkReference(node) {
   // `remark-parse` lowercase the `label` as `identifier`, we don't want do that
   // https://github.com/remarkjs/remark/blob/daddcb463af2d5b2115496c395d0571c0ff87d15/packages/remark-parse/lib/tokenize/reference.js
   const label = collapseWhiteSpace(node.label);
-  if (options?.parser === "mdx") {
-    return `[${label}]`;
-  }
-  const name = label.replaceAll(/[\\[\]]/g, (s) => `\\${s}`);
-  return `[${name}]`;
+  return `[${label}]`;
 }
 
````

</details>

---

## 7. issue with a nested unary (not) condition

Issue [#8879](https://github.com/prettier/prettier/issues/8879) · [PR 33](https://github.com/Techkeyy/prettier/pull/33) · options `{"parser":"babel","trailingComma":"es5"}`

**Verdict:** Wrong

**Why:** It only works because the reporter's example has a comment after the bracket, and that comment (`// <===`) was just an arrow pointing at the problem. Take the comment away and the output is the same as plain Prettier's: the bug is still there.

Input:

````js
if (veryFirstCondition ||
   (guardCondition1 &&
   guardCondition2 &&
   guardCondition3 &&
   !(negativeTestCondition1 &&
    looooooooooongNegativeTestCondition &&
    negativeCondition3)) // <===
) {
  doSOmething()
}
````

Plain Prettier:

````js
if (
  veryFirstCondition ||
  (guardCondition1 &&
    guardCondition2 &&
    guardCondition3 &&
    !(
      negativeTestCondition1 &&
      looooooooooongNegativeTestCondition &&
      negativeCondition3
    )) // <===
) {
  doSOmething();
}
````

With the fix:

````js
if (
  veryFirstCondition ||
  (guardCondition1 &&
    guardCondition2 &&
    guardCondition3 &&
    !(
      negativeTestCondition1 &&
      looooooooooongNegativeTestCondition &&
      negativeCondition3
    )
  ) // <===
) {
  doSOmething();
}
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/print/binaryish.js b/src/language-js/print/binaryish.js
index 40f9738..b7c6cb3 100644
--- a/src/language-js/print/binaryish.js
+++ b/src/language-js/print/binaryish.js
@@ -188,4 +188,22 @@ function printBinaryishExpression(path, options, print) {
   const groupId = Symbol("logicalChain-" + ++uid);
 
+  // If a parenthesized logical expression is a trailing operand of a logical
+  // expression inside a parenthesized statement with a trailing line comment,
+  // break before the closing parenthesis so the comment stays visually
+  // attached to it.
+  const shouldBreakBeforeClosingParen =
+    key === "right" &&
+    node.type === "LogicalExpression" &&
+    parent.type === "LogicalExpression" &&
+    parent.operator !== node.operator &&
+    (grandparent.type === "IfStatement" ||
+      grandparent.type === "WhileStatement" ||
+      grandparent.type === "WithStatement" ||
+      grandparent.type === "SwitchStatement" ||
+      grandparent.type === "DoWhileStatement" ||
+      grandparent.type === "MatchStatement" ||
+      grandparent.type === "MatchExpression") &&
+    hasComment(parent, CommentCheckFlags.Trailing | CommentCheckFlags.Line);
+
   const chain = group(
     [
@@ -195,4 +213,5 @@ function printBinaryishExpression(path, options, print) {
       ...headParts,
       indent(rest),
+      shouldBreakBeforeClosingParen ? softline : "",
     ],
     { id: groupId },
````

</details>

---

## 8. Poor readability in for loop with modified array

Issue [#10662](https://github.com/prettier/prettier/issues/10662) · [PR 36](https://github.com/Techkeyy/prettier/pull/36) · options `{"parser":"babel","trailingComma":"es5"}`

**Verdict:** Good

**Why:** The closing bracket gets its own line, so the loop body is easy to see. `for...in` and `for await` work too, and short loops stay on one line.

**Techkeyy's verdict:** Good, with one doubt. The `) {` moves to its own line as the reporter asked, and it passes the full suite. Prettier's maintainers might want the chain indented too, so expect style comments.

Input:

````js
for (const input_name of arr
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => path.basename(name, ".tsx"))) {
  config[input_name] = get_default();
}
````

Plain Prettier:

````js
for (const input_name of arr
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => path.basename(name, ".tsx"))) {
  config[input_name] = get_default();
}
````

With the fix:

````js
for (const input_name of arr
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => path.basename(name, ".tsx"))
) {
  config[input_name] = get_default();
}
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/print/for-x-statement.js b/src/language-js/print/for-x-statement.js
index 6c895d8..9567a85 100644
--- a/src/language-js/print/for-x-statement.js
+++ b/src/language-js/print/for-x-statement.js
@@ -1,3 +1,8 @@
-import { align, group, lineSuffixBoundary } from "../../document/index.js";
+import {
+  align,
+  group,
+  lineSuffixBoundary,
+  softline,
+} from "../../document/index.js";
 import { printForXStatementBody } from "./clause.js";
 
@@ -5,4 +10,5 @@ function printForXStatement(path, options, print) {
   const { node } = path;
   const isForOfStatement = node.type === "ForOfStatement";
+  const rightDoc = print("right");
   return group([
     "for",
@@ -14,5 +20,5 @@ function printForXStatement(path, options, print) {
     isForOfStatement ? "of" : "in",
     " ",
-    print("right"),
+    rightDoc.label?.memberChain ? group([rightDoc, softline]) : rightDoc,
     ")",
     printForXStatementBody(path, options, print),
````

</details>

---

## 9. Element after one with comment in number array can overrun print width

Issue [#15921](https://github.com/prettier/prettier/issues/15921) · [PR 39](https://github.com/Techkeyy/prettier/pull/39) · options `{"parser":"babel","printWidth":30}`

**Verdict:** Good

**Why:** The long number moves to its own line and fits the width. Several comments in a row also work, and arrays that were already right are unchanged.

Input:

````js
const x = [1_000_000, 2_000_000, 3_000_000, 4_000_000_000_000_000_000, 5_000_000, 6_000_000,
          // comment
           7_000_000, 8_000_000_000_000_000_000,
           9_000_000
          ]
````

Plain Prettier:

````js
const x = [
  1_000_000, 2_000_000,
  3_000_000,
  4_000_000_000_000_000_000,
  5_000_000, 6_000_000,
  // comment
  7_000_000, 8_000_000_000_000_000_000,
  9_000_000,
];
````

With the fix:

````js
const x = [
  1_000_000, 2_000_000,
  3_000_000,
  4_000_000_000_000_000_000,
  5_000_000, 6_000_000,
  // comment
  7_000_000,
  8_000_000_000_000_000_000,
  9_000_000,
];
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/print/array.js b/src/language-js/print/array.js
index 9dd3c10..b5df857 100644
--- a/src/language-js/print/array.js
+++ b/src/language-js/print/array.js
@@ -5,8 +5,12 @@ import {
   ifBreak,
   indent,
+  inheritLabel,
   line,
   softline,
 } from "../../document/index.js";
-import { printDanglingComments } from "../../main/comments/print.js";
+import {
+  printDanglingComments,
+  printLeadingComments,
+} from "../../main/comments/print.js";
 import hasNewline from "../../utilities/has-newline.js";
 import isNextLineEmptyAfterIndex from "../../utilities/is-next-line-empty.js";
@@ -14,5 +18,9 @@ import skipInlineComment from "../../utilities/skip-inline-comment.js";
 import skipTrailingComment from "../../utilities/skip-trailing-comment.js";
 import { locEnd, locStart } from "../location/index.js";
-import { CommentCheckFlags, hasComment } from "../utilities/comments.js";
+import {
+  CommentCheckFlags,
+  getComments,
+  hasComment,
+} from "../utilities/comments.js";
 import { isSignedNumericLiteral } from "../utilities/is-signed-numeric-literal.js";
 import {
@@ -201,6 +209,50 @@ function printArrayElementsConcisely(path, options, print, trailingComma) {
   const parts = [];
 
-  path.each(({ isLast, next }) => {
-    parts.push([print(), isLast ? trailingComma : ","]);
+  path.each(({ node, isLast, next }) => {
+    const printedComments = options[Symbol.for("printedComments")];
+    const leadingComments = getComments(node, CommentCheckFlags.Leading);
+    let elementDoc;
+    /** @type {Doc[]} */
+    const leadingParts = [];
+    /** @type {Doc[]} */
+    const pendingLeading = [];
+
+    if (leadingComments.length === 0) {
+      elementDoc = print();
+    } else {
+      // Print leading comments separately so that a line comment doesn't end
+      // up inside the element doc, where it would make `fill` think the
+      // following element fits on the same line.
+      for (const comment of leadingComments) {
+        printedComments.add(comment);
+      }
+      elementDoc = print();
+      for (const comment of leadingComments) {
+        printedComments.delete(comment);
+      }
+      const leadingDoc = printLeadingComments(path, options);
+      for (const comment of leadingComments) {
+        printedComments.add(comment);
+      }
+
+      for (const doc of leadingDoc) {
+        const [content, lines] = splitTrailingHardlines(doc);
+        if (lines.length > 0) {
+          leadingParts.push(
+            pendingLeading.length > 0 ? [...pendingLeading, content] : content,
+            lines.length === 1 ? lines[0] : lines,
+          );
+          pendingLeading.length = 0;
+        } else {
+          pendingLeading.push(content);
+        }
+      }
+    }
+
+    const doc =
+      pendingLeading.length > 0
+        ? inheritLabel(elementDoc, (doc) => [...pendingLeading, doc])
+        : elementDoc;
+    parts.push(...leadingParts, [doc, isLast ? trailingComma : ","]);
 
     if (!isLast) {
@@ -218,3 +270,36 @@ function printArrayElementsConcisely(path, options, print, trailingComma) {
 }
 
+function isHardlineDoc(doc) {
+  if (doc === hardline) {
+    return true;
+  }
+  return (
+    Array.isArray(doc) &&
+    doc.some((part) => part === hardline || (part?.type === "line" && part.hard)) &&
+    doc.every(
+      (part) =>
+        part === hardline ||
+        part?.type === "break-parent" ||
+        part?.type === "line",
+    )
+  );
+}
+
+function splitTrailingHardlines(doc) {
+  if (!Array.isArray(doc) || isHardlineDoc(doc)) {
+    return [doc, []];
+  }
+
+  const content = [...doc];
+  const lines = [];
+  while (content.length > 0 && isHardlineDoc(content.at(-1))) {
+    lines.unshift(content.pop());
+  }
+
+  return [
+    content.length === 0 ? "" : content.length === 1 ? content[0] : content,
+    lines,
+  ];
+}
+
 export { isConciselyPrintedArray, printArray };
````

</details>

---

## 10. Unexpected formatting with parenthesized ternary and `--experimental-ternaries`

Issue [#16955](https://github.com/prettier/prettier/issues/16955) · [PR 43](https://github.com/Techkeyy/prettier/pull/43) · options `{"parser":"babel","experimentalTernaries":true,"printWidth":72}`

**Verdict:** Partly

**Why:** The reporter's line is right. With names long enough to split the condition over several lines, or with `[0]` after the bracket, the closing bracket is still in the wrong place.

Input:

````js
const hexColor = (
  rawColor.startsWith("#") ? rawColor : `#${rawColor}`
).toLowerCase();
````

Plain Prettier:

````js
const hexColor = (
  rawColor.startsWith("#") ? rawColor : `#${rawColor}`).toLowerCase();
````

With the fix:

````js
const hexColor = (
  rawColor.startsWith("#") ? rawColor : `#${rawColor}`
).toLowerCase();
````

<details><summary>The change</summary>

````diff
diff --git a/src/language-js/print/ternary.js b/src/language-js/print/ternary.js
index 2b89f53..09b79a6 100644
--- a/src/language-js/print/ternary.js
+++ b/src/language-js/print/ternary.js
@@ -399,5 +399,14 @@ function printTernary(path, options, print, args) {
           ? group([
               indent([softline, parts]),
-              breakTSClosingParen ? softline : "",
+              breakTSClosingParen
+                ? softline
+                : breakClosingParen && shouldGroupTestAndConsequent
+                  ? ifBreak(
+                      ifBreak("", softline, {
+                        groupId: testAndConsequentId,
+                      }),
+                      "",
+                    )
+                  : "",
             ])
           : parent === firstNonConditionalParent
````

</details>
