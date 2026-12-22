// Small linear-time text helpers that replace backtracking-prone regexes.

/**
 * Split text into lines without a regex that can backtrack.
 * @param {string} text
 * @returns {string[]}
 */
export function splitLines(text) {
  return String(text).split(/\r\n|[\n\r\u2028\u2029]/);
}

/**
 * Whether a single character is whitespace (the same set as regex \s).
 * @param {string} ch
 * @returns {boolean}
 */
export function isSpaceChar(ch) {
  return typeof ch === 'string' && ch !== '' && ch.trim() === '';
}

/**
 * Drop trailing characters matching the predicate in a single backward pass.
 * @param {string} text
 * @param {(ch: string) => boolean} predicate
 * @returns {string}
 */
export function stripTrailing(text, predicate) {
  const value = String(text);
  let end = value.length;
  while (end > 0 && predicate(value[end - 1])) end -= 1;
  return value.slice(0, end);
}

/**
 * Drop trailing slashes only.
 * @param {string} text
 * @returns {string}
 */
export function stripTrailingSlashes(text) {
  return stripTrailing(text, (ch) => ch === '/');
}

/**
 * Drop trailing spaces and tabs only.
 * @param {string} text
 * @returns {string}
 */
export function stripTrailingSpacesTabs(text) {
  return stripTrailing(text, (ch) => ch === ' ' || ch === '\t');
}

/**
 * Drop trailing spaces, tabs, carriage returns and newlines only.
 * @param {string} text
 * @returns {string}
 */
export function stripTrailingLineWhitespace(text) {
  return stripTrailing(
    text,
    (ch) => ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n',
  );
}

/**
 * Capture the text after "Tests:" on one line, trimmed of leading whitespace,
 * like /^Tests:\s*(.+)$/ did for each line.
 * @param {string} line
 * @returns {string|null}
 */
export function testsSummaryCaptureFromLine(line) {
  const text = String(line);
  if (!text.startsWith('Tests:')) return null;
  const after = text.slice('Tests:'.length);
  if (after.length === 0) return null;
  let index = 0;
  while (index < after.length && isSpaceChar(after[index])) index += 1;
  if (index === after.length) return after.slice(-1);
  return after.slice(index);
}

/**
 * Return the capture of the last "Tests:" line, or null when there is none.
 * @param {string} output
 * @returns {string|null}
 */
export function lastTestsSummary(output) {
  let summary = null;
  for (const line of splitLines(output)) {
    const capture = testsSummaryCaptureFromLine(line);
    if (capture !== null) summary = capture;
  }
  return summary;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function isAllDigits(text) {
  if (!text) return false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

/**
 * Count the first number followed by whitespace and the given word, like
 * /(\d+)\s+<word>/ would on a Jest summary line.
 * @param {string} summary
 * @param {string} word
 * @returns {number|null}
 */
export function summaryCount(summary, word) {
  const text = String(summary);
  let index = 0;
  let previous = null;
  while (index < text.length) {
    while (index < text.length && isSpaceChar(text[index])) index += 1;
    const start = index;
    while (index < text.length && !isSpaceChar(text[index])) index += 1;
    if (index === start) break;
    const token = text.slice(start, index);
    if (previous !== null && token.startsWith(word) && isAllDigits(previous)) {
      return Number(previous);
    }
    previous = token;
  }
  return null;
}

/**
 * Parse a line of the form /^\s*<marker>\s+(.+?)\s*$/ as a trimmed test name.
 * @param {string} line
 * @param {string} marker
 * @returns {string|null}
 */
export function parseMarkerName(line, marker) {
  const text = String(line);
  let index = 0;
  while (index < text.length && isSpaceChar(text[index])) index += 1;
  if (!text.startsWith(marker, index)) return null;
  index += marker.length;
  if (index >= text.length || !isSpaceChar(text[index])) return null;
  const segment = text.slice(index);
  let start = 0;
  while (start < segment.length && isSpaceChar(segment[start])) start += 1;
  let end = segment.length;
  while (end > start && isSpaceChar(segment[end - 1])) end -= 1;
  if (start === end) {
    return segment.length >= 2 ? segment.slice(-1) : null;
  }
  return segment.slice(start, end);
}

/**
 * Wrap text in a Markdown code fence longer than any backtick run in it.
 * @param {string} text
 * @param {string} [language]
 * @returns {string}
 */
export function codeFence(text, language) {
  const value = String(text ?? '');
  let longest = 0;
  let run = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '`') {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const lang =
    typeof language === 'string' && /^[a-z0-9-]+$/i.test(language) ? language : 'text';
  return `${fence}${lang}\n${value}\n${fence}`;
}

const ZERO_WIDTH_SPACE = '\u200B';
const GITHUB_ISSUE_URL_RE =
  /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(issues|pull)\/(\d+)/gi;

/**
 * Make issue text safe for a PR title or commit message: strip control
 * characters, newlines and backticks, defuse mentions and issue references,
 * break GitHub issue/PR URLs and cap the length at 200 characters.
 * @param {string} text
 * @returns {string}
 */
export function sanitizeTitle(text) {
  const source = String(text ?? '');
  let cleaned = '';
  for (const ch of source) {
    const code = ch.codePointAt(0);
    if (ch === '`') continue;
    if (code === 0x2028 || code === 0x2029) continue;
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) continue;
    cleaned += ch;
  }
  cleaned = cleaned.replace(
    GITHUB_ISSUE_URL_RE,
    (_match, owner, repo, kind, number) =>
      `github.com/${ZERO_WIDTH_SPACE}${owner}/${ZERO_WIDTH_SPACE}${repo}/${ZERO_WIDTH_SPACE}${kind}/${ZERO_WIDTH_SPACE}${number}`,
  );
  let out = '';
  for (const ch of cleaned) {
    out += ch === '@' || ch === '#' ? `${ch}${ZERO_WIDTH_SPACE}` : ch;
  }
  return out.slice(0, 200);
}
