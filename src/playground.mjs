import lzString from 'lz-string';
import { parseReporterVersion } from './versions.mjs';

const { decompressFromEncodedURIComponent } = lzString;

const PLAYGROUND_LINK_RE = /https:\/\/prettier\.io\/playground\/?(?:\?[^#\s)]*)?#([A-Za-z0-9+\-_$%.!~*']+)/;

const BOLD_HEADING_RE = /^(?:\*\*|#{1,6}\s+\S)/;
const FENCE_RE = /^```/;
const CLOSING_FENCE_RE = /^```\s*$/;
const MAX_NON_FENCE_LINES = 3;
const HEADING_PREFIX = '(?:\\*\\*|#{1,6}\\s+)';

const HEADINGS = {
  output: new RegExp(`^${HEADING_PREFIX}output\\b`, 'i'),
  secondOutput: new RegExp(`^${HEADING_PREFIX}second output\\b`, 'i'),
  expected: new RegExp(`^${HEADING_PREFIX}expected (?:output|behavior)\\b`, 'i'),
  input: new RegExp(`^${HEADING_PREFIX}input\\b`, 'i'),
};

const ALLOWED_OPTION_NAMES = new Set([
  'parser',
  'arrowParens',
  'bracketSameLine',
  'jsxBracketSameLine',
  'bracketSpacing',
  'embeddedLanguageFormatting',
  'endOfLine',
  'experimentalOperatorPosition',
  'experimentalTernaries',
  'htmlWhitespaceSensitivity',
  'insertPragma',
  'checkIgnorePragma',
  'requirePragma',
  'jsxSingleQuote',
  'objectWrap',
  'printWidth',
  'proseWrap',
  'quoteProps',
  'rangeStart',
  'rangeEnd',
  'semi',
  'singleAttributePerLine',
  'singleQuote',
  'tabWidth',
  'trailingComma',
  'useTabs',
  'vueIndentScriptAndStyle',
]);

const OPTION_STRING_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
const MAX_CONTENT_LENGTH = 200000;

/**
 * Copy only allowed Prettier option names with safe primitive values.
 * Drops arrays, objects, null, non-finite numbers and arbitrary strings.
 * @param {object} options
 * @returns {object}
 */
export function sanitizeOptions(options) {
  const result = {};
  if (!options || typeof options !== 'object' || Array.isArray(options)) return result;
  for (const key of Object.keys(options)) {
    if (!Object.prototype.hasOwnProperty.call(options, key)) continue;
    if (!ALLOWED_OPTION_NAMES.has(key)) continue;
    const value = options[key];
    if (typeof value === 'boolean') {
      result[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = value;
    } else if (typeof value === 'string' && OPTION_STRING_VALUE_RE.test(value)) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Find the first prettier playground URL in a string.
 * @param {string} text
 * @returns {string|null}
 */
export function findPlaygroundLink(text) {
  if (typeof text !== 'string') return null;
  const m = PLAYGROUND_LINK_RE.exec(text);
  return m ? m[0] : null;
}

/**
 * Decode a prettier playground link into its content and options.
 * Returns null when there is no link, decoding/JSON fails, or content is missing.
 * @param {string} text
 * @returns {{content: string, options: object}|null}
 */
export function decodePlaygroundLink(text) {
  if (typeof text !== 'string') return null;
  const m = PLAYGROUND_LINK_RE.exec(text);
  if (!m) return null;

  const candidates = [];
  try {
    const decompressed = decompressFromEncodedURIComponent(m[1]);
    if (typeof decompressed === 'string') candidates.push(decompressed);
  } catch {
    // fall through to percent-decoding
  }
  try {
    candidates.push(decodeURIComponent(m[1]));
  } catch {
    // ignore malformed percent-encoding
  }

  let json = null;
  for (const candidate of candidates) {
    try {
      json = JSON.parse(candidate);
      break;
    } catch {
      // try the next decoding
    }
  }

  if (!json || typeof json !== 'object') return null;
  if (typeof json.content !== 'string' || json.content.length === 0) return null;
  if (json.content.length > MAX_CONTENT_LENGTH) return null;

  const options = sanitizeOptions(json.options);

  const rangeStart = options.rangeStart;
  const rangeEnd = options.rangeEnd;
  const hasFiniteRange =
    typeof rangeStart === 'number' &&
    Number.isFinite(rangeStart) &&
    typeof rangeEnd === 'number' &&
    Number.isFinite(rangeEnd);
  const coversWholeInput = hasFiniteRange && rangeStart === 0 && rangeEnd >= json.content.length;
  if (!hasFiniteRange || coversWholeInput) {
    delete options.rangeStart;
    delete options.rangeEnd;
  }

  return { content: json.content, options };
}

/**
 * Extract the first fenced code block following a bold heading, without
 * running past the next bold heading.
 * @param {string[]} lines
 * @param {number} start index of the line after the heading
 * @returns {string|null}
 */
function blockAfterHeading(lines, start) {
  let nonFenceLines = 0;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    if (BOLD_HEADING_RE.test(line)) return null;
    if (FENCE_RE.test(line)) {
      const body = [];
      for (let j = i + 1; j < lines.length; j++) {
        if (CLOSING_FENCE_RE.test(lines[j])) break;
        body.push(lines[j]);
      }
      return body.join('\n');
    }
    nonFenceLines += 1;
    if (nonFenceLines > MAX_NON_FENCE_LINES) return null;
  }
  return null;
}

/**
 * Extract Output, Second Output and Expected blocks from an issue body.
 * @param {string} body
 * @returns {{output: string|null, expected: string|null, secondOutput: string|null}}
 */
export function extractBlocks(body) {
  const normalized = typeof body === 'string' ? body.replace(/\r\n/g, '\n') : '';
  const lines = normalized.split('\n');

  const result = { output: null, expected: null, secondOutput: null };

  for (const [key, pattern] of Object.entries(HEADINGS)) {
    if (key === 'input') continue;
    for (let i = 0; i < lines.length; i++) {
      if (pattern.test(lines[i])) {
        result[key] = blockAfterHeading(lines, i + 1);
        break;
      }
    }
  }

  return result;
}

/**
 * Extract the first fenced block following a bold or heading Input header.
 * @param {string} body
 * @returns {string|null}
 */
export function extractInput(body) {
  const normalized = typeof body === 'string' ? body.replace(/\r\n/g, '\n') : '';
  const lines = normalized.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (HEADINGS.input.test(lines[i])) {
      return blockAfterHeading(lines, i + 1);
    }
  }
  return null;
}

/**
 * Turn a GitHub issue into the fields the pipeline needs.
 * @param {{number: number, body?: string, labels?: Array<string|{name?: string}>, createdAt?: string}} issue
 * @returns {{number: number, labels: string[], link: string|null, state: {content: string, options: object}|null, output: string|null, expected: string|null, secondOutput: string|null, inputBlock: string|null, reporterVersion: string|null}}
 */
export function parseIssue(issue) {
  const body = typeof issue?.body === 'string' ? issue.body : '';
  const rawLabels = Array.isArray(issue?.labels) ? issue.labels : [];
  const labels = rawLabels
    .map((l) => (typeof l === 'string' ? l : l && typeof l.name === 'string' ? l.name : null))
    .filter((l) => typeof l === 'string');
  const link = findPlaygroundLink(body);
  const state = decodePlaygroundLink(body);
  const blocks = extractBlocks(body);

  return {
    number: issue?.number,
    labels,
    link,
    state,
    output: blocks.output,
    expected: blocks.expected,
    secondOutput: blocks.secondOutput,
    inputBlock: extractInput(body),
    reporterVersion: parseReporterVersion(body),
  };
}
