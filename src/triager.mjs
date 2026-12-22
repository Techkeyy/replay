import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  branchName,
  ensureWorktree,
  removeWorktree,
  worktreePath,
} from './gitops.mjs';
import { runJest } from './jest.mjs';
import { sanitizeOptions } from './playground.mjs';
import { stripTrailingLineWhitespace } from './text.mjs';

export const SKIP_LABELS = [
  'status:needs discussion',
  'type:intended',
  'status:wontfix',
  'status:has pr',
];

const SKIP_LABEL_SET = new Set(SKIP_LABELS.map((label) => label.toLowerCase()));
const EXCLUDED_OPTION_KEYS = new Set(['parser', 'filepath', 'rangeStart', 'rangeEnd']);

const PARSERS = {
  babel: { dir: 'js', ext: '.js' },
  acorn: { dir: 'js', ext: '.js' },
  espree: { dir: 'js', ext: '.js' },
  meriyah: { dir: 'js', ext: '.js' },
  'babel-flow': { dir: 'js', ext: '.js' },
  __js_expression: { dir: 'js', ext: '.js' },
  __vue_expression: { dir: 'js', ext: '.js' },
  flow: { dir: 'flow', ext: '.js' },
  typescript: { dir: 'typescript', ext: '.ts' },
  'babel-ts': { dir: 'typescript', ext: '.ts' },
  css: { dir: 'css', ext: '.css' },
  scss: { dir: 'scss', ext: '.scss' },
  less: { dir: 'less', ext: '.less' },
  json: { dir: 'json', ext: '.json' },
  json5: { dir: 'json', ext: '.json5' },
  jsonc: { dir: 'json', ext: '.jsonc' },
  yaml: { dir: 'yaml', ext: '.yml' },
  markdown: { dir: 'markdown', ext: '.md' },
  mdx: { dir: 'mdx', ext: '.mdx' },
  html: { dir: 'html', ext: '.html' },
  vue: { dir: 'vue', ext: '.vue' },
  angular: { dir: 'angular', ext: '.component.html' },
  lwc: { dir: 'lwc', ext: '.html' },
  graphql: { dir: 'graphql', ext: '.graphql' },
  glimmer: { dir: 'handlebars', ext: '.hbs' },
};

function labelName(label) {
  if (typeof label === 'string') return label;
  if (label && typeof label === 'object' && typeof label.name === 'string') return label.name;
  return null;
}

/**
 * Decide whether a ledger record is eligible for the Triager/Fixer.
 * @param {object} record
 * @returns {{eligible: boolean, reason?: string}}
 */
export function isEligible(record) {
  if (!record || typeof record !== 'object') {
    return { eligible: false, reason: 'missing record' };
  }
  if (record.verdict !== 'still-broken') {
    return { eligible: false, reason: `not still-broken (${record.verdict ?? 'missing'})` };
  }
  if (typeof record.expected !== 'string' || record.expected.trim() === '') {
    return { eligible: false, reason: 'missing expected output' };
  }
  const labels = (Array.isArray(record.labels) ? record.labels : [])
    .map(labelName)
    .filter((name) => typeof name === 'string')
    .map((name) => name.trim().toLowerCase());
  const skippedBy = labels.find((name) => SKIP_LABEL_SET.has(name));
  if (skippedBy) {
    return { eligible: false, reason: `skip label ${skippedBy}` };
  }
  const options = record.options && typeof record.options === 'object' ? record.options : {};
  const parser = options.parser === undefined || options.parser === null ? 'babel' : options.parser;
  if (!langFor(parser)) {
    return { eligible: false, reason: `unsupported parser ${parser}` };
  }
  return { eligible: true };
}

function normalizedLines(text) {
  const normalized = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (normalized === '') return [];
  return normalized.split('\n');
}

/**
 * Number of differing lines between two texts using an LCS over trimmed lines.
 * @param {string|null|undefined} a
 * @param {string|null|undefined} b
 * @returns {number}
 */
export function lineDiffSize(a, b) {
  const left = normalizedLines(a);
  const right = normalizedLines(b);
  const n = left.length;
  const m = right.length;
  if (n === 0) return m;
  if (m === 0) return n;

  let previous = new Uint32Array(m + 1);
  let current = new Uint32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (left[i - 1] === right[j - 1]) {
        current[j] = previous[j - 1] + 1;
      } else {
        current[j] = previous[j] >= current[j - 1] ? previous[j] : current[j - 1];
      }
    }
    const swap = previous;
    previous = current;
    current = swap;
    current.fill(0);
  }
  return n + m - 2 * previous[m];
}

function inputLengthOf(record) {
  const value = Number(record?.inputLength);
  return Number.isFinite(value) ? value : 0;
}

function issueNumber(record) {
  const value = Number(record?.number);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Rank records by smallest line diff, shortest input, then issue number.
 * @param {object[]} records
 * @returns {object[]}
 */
export function rankEligible(records) {
  const list = Array.isArray(records) ? records : [];
  return [...list].sort((a, b) => {
    const diff =
      lineDiffSize(a?.replayOutput, a?.expected) - lineDiffSize(b?.replayOutput, b?.expected);
    if (diff !== 0) return diff;
    const lengthDiff = inputLengthOf(a) - inputLengthOf(b);
    if (lengthDiff !== 0) return lengthDiff;
    return issueNumber(a) - issueNumber(b);
  });
}

/**
 * Map a playground parser name to its tests/format directory and input extension.
 * @param {string|undefined|null} parser
 * @returns {{dir: string, ext: string, parser: string}|null}
 */
export function langFor(parser) {
  const name =
    parser === undefined || parser === null || parser === '' ? 'babel' : parser;
  if (typeof name !== 'string') return null;
  const entry = Object.prototype.hasOwnProperty.call(PARSERS, name) ? PARSERS[name] : null;
  if (!entry) return null;
  return { dir: entry.dir, ext: entry.ext, parser: name };
}

function optionDefault(option) {
  if (!option) return undefined;
  const value = option.default;
  if (Array.isArray(value)) {
    if (value.length === 0) return undefined;
    const first = value[0];
    if (first && typeof first === 'object' && 'value' in first) return first.value;
    return first;
  }
  return value;
}

function valuesEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!valuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!valuesEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

function computeNonDefaultOptions(options, supportInfo) {
  const optionList = supportInfo && Array.isArray(supportInfo.options) ? supportInfo.options : [];
  const defaults = new Map();
  for (const option of optionList) {
    if (option && typeof option.name === 'string') {
      defaults.set(option.name, optionDefault(option));
    }
  }

  const source = options && typeof options === 'object' ? options : {};
  const result = {};
  const keys = Object.keys(source).sort((a, b) => a.localeCompare(b));
  for (const key of keys) {
    if (EXCLUDED_OPTION_KEYS.has(key)) continue;
    const value = source[key];
    if (value === undefined) continue;
    const hasDefault = defaults.has(key);
    const defaultValue = defaults.get(key);
    if (hasDefault && valuesEqual(value, defaultValue)) continue;
    if (!hasDefault && defaultValue === undefined && value === undefined) continue;
    result[key] = value;
  }
  return result;
}

/**
 * Return only options that differ from Prettier's defaults, sorted by key.
 * Supports both a synchronous support-info fake and Prettier 3's promise.
 * @param {object} options
 * @param {{getSupportInfo?: Function}} prettier
 * @returns {object|Promise<object>}
 */
export function nonDefaultOptions(options, prettier) {
  if (!prettier || typeof prettier.getSupportInfo !== 'function') {
    return computeNonDefaultOptions(options, null);
  }
  const info = prettier.getSupportInfo();
  if (info && typeof info.then === 'function') {
    return info.then((resolved) => computeNonDefaultOptions(options, resolved));
  }
  return computeNonDefaultOptions(options, info);
}

/**
 * Source of a format.test.js using runFormatTest.
 * @param {string} parser
 * @param {object} [options]
 * @returns {string}
 */
export function makeFormatTestJs(parser, options) {
  const parserName = parser === undefined || parser === null || parser === '' ? 'babel' : parser;
  const safeOptions = sanitizeOptions(options);
  const hasOptions = Object.keys(safeOptions).length > 0;
  const optionsPart = hasOptions ? `, ${JSON.stringify(safeOptions)}` : '';
  return `runFormatTest(import.meta, ${JSON.stringify([parserName])}${optionsPart});\n`;
}

const OUTPUT_MARKER_RE = /^=+output=+[ \t]*\r?$/m;
const CLOSING_RULE_RE = /^={80}[ \t]*\r?$/m;

/**
 * Replace the output section of a Jest snapshot with the expected output.
 * @param {string} snapshotText
 * @param {string} expected
 * @returns {string|null}
 */
export function substituteSnapshotOutput(snapshotText, expected) {
  if (typeof snapshotText !== 'string') return null;
  const marker = OUTPUT_MARKER_RE.exec(snapshotText);
  if (!marker) return null;
  const afterMarker = marker.index + marker[0].length;
  const rest = snapshotText.slice(afterMarker);
  const closing = CLOSING_RULE_RE.exec(rest);
  if (!closing) return null;
  const closingIndex = afterMarker + closing.index;
  const escaped = stripTrailingLineWhitespace(
    String(expected ?? '').replace(/\r\n?/g, '\n'),
  ).replace(/`|\\|\$\{/g, '\\$&');
  const before = snapshotText.slice(0, afterMarker);
  const after = snapshotText.slice(closingIndex);
  return `${before}\n${escaped}\n\n${after}`;
}

function relativeImport(fromDir, targetFile) {
  let rel = path.relative(fromDir, targetFile).split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel;
}

function makePlainTestJs({ worktree, testDir, inputName, lang, options, expected, n }) {
  const prettierEntry = path.join(worktree, 'tests', 'config', 'prettier-entry.js');
  const importPath = relativeImport(testDir, prettierEntry);
  const formatOptions = { ...sanitizeOptions(options), parser: lang.parser };
  const expectedText = stripTrailingLineWhitespace(
    String(expected ?? '').replace(/\r\n?/g, '\n'),
  );
  return [
    'import assert from "node:assert/strict";',
    'import fs from "node:fs";',
    `import prettier from ${JSON.stringify(importPath)};`,
    '',
    `const input = fs.readFileSync(new URL(${JSON.stringify(`./${inputName}`)}, import.meta.url), "utf8");`,
    `const expected = ${JSON.stringify(expectedText)};`,
    `const options = ${JSON.stringify(formatOptions)};`,
    '',
    `test("replay ${n} formats input as expected", async () => {`,
    '  const output = await prettier.format(input, options);',
    '  const actual = String(output).replace(/\\r\\n?/g, "\\n").trimEnd();',
    '  assert.equal(actual, expected);',
    '});',
    '',
  ].join('\n');
}

/**
 * Compute a sha256 digest over the sorted relative paths and contents of a
 * generated test folder, normalising CRLF to LF.
 * @param {string} testDir
 * @returns {string}
 */
export function testFolderDigest(testDir) {
  const files = [];
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(childAbs, childRel);
      } else if (entry.isFile()) {
        files.push({ rel: childRel, abs: childAbs });
      }
    }
  };
  walk(path.resolve(testDir), '');
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const hash = createHash('sha256');
  for (const file of files) {
    const content = fs.readFileSync(file.abs, 'utf8').replace(/\r\n/g, '\n');
    hash.update(file.rel);
    hash.update('\0');
    hash.update(content);
    hash.update('\0');
  }
  return hash.digest('hex');
}

function stageStatusFor(resultStatus) {
  if (resultStatus === 'ready') return 'done';
  if (resultStatus === 'skipped') return 'skipped';
  return 'failed';
}

function writeOutcome({ ledger, log, n, result, detail, logMessage, extraPatch }) {
  if (ledger) {
    if (typeof ledger.setStage === 'function') {
      ledger.setStage(n, 'triager', stageStatusFor(result.status), detail);
    }
    if (typeof ledger.upsert === 'function') {
      const patch = { ...(extraPatch || {}), triage: { ...result } };
      if (typeof result.testDigest === 'string' && result.testDigest !== '') {
        patch.testDigest = result.testDigest;
      }
      ledger.upsert(n, patch);
    }
  }
  if (log && typeof log.agent === 'function') {
    log.agent('triager', logMessage ?? detail);
  }
}

function existingTestMode(testDir) {
  const snapshotPath = path.join(testDir, '__snapshots__', 'format.test.js.snap');
  return fs.existsSync(snapshotPath) ? 'snapshot' : 'plain';
}

async function loadPrettier(prettier) {
  if (prettier) return prettier;
  const mod = await import('prettier');
  return mod.default || mod;
}

/**
 * Turn one still-broken issue into a failing test inside a fork worktree.
 * @param {{config: object, issue: number|string|object, content: string, options?: object, expected?: string, title?: string, prettier?: object, ledger: object, log?: object}} params
 */
export async function triageIssue({
  config,
  issue,
  content,
  options,
  expected,
  title,
  prettier,
  ledger,
  log,
} = {}) {
  const issueObj = issue && typeof issue === 'object' ? issue : {};
  let n = typeof issue === 'object' ? issue?.number : issue;
  if (n === undefined || n === null) n = issueObj.number;
  const key = String(n);

  const ledgerRecord = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  const record = { ...(ledgerRecord || {}), ...(issueObj || {}) };
  if (options !== undefined) record.options = options;
  if (expected !== undefined) record.expected = expected;
  if (title !== undefined) record.title = title;
  if (options === undefined && record.options === undefined && issueObj.options !== undefined) {
    record.options = issueObj.options;
  }

  const eligibility = isEligible(record);
  if (!eligibility.eligible) {
    const result = { status: 'skipped', reason: eligibility.reason };
    writeOutcome({
      ledger,
      log,
      n,
      result,
      detail: eligibility.reason,
      logMessage: `#${key} skipped (${eligibility.reason})`,
    });
    return result;
  }

  const rawOpts = record.options && typeof record.options === 'object' ? { ...record.options } : {};
  const lang = langFor(rawOpts.parser);
  const opts = sanitizeOptions(rawOpts);
  if (!lang) {
    const reason = `unsupported parser ${opts.parser}`;
    const result = { status: 'skipped', reason };
    writeOutcome({
      ledger,
      log,
      n,
      result,
      detail: reason,
      logMessage: `#${key} skipped (${reason})`,
    });
    return result;
  }

  const branch = branchName(n);
  const worktree = worktreePath(config, n);
  const ensured = await ensureWorktree(config, n);
  if (!ensured.ok) {
    const reason =
      ensured.reason === 'branch-exists'
        ? `branch ${branch} already exists in the fork`
        : ensured.reason || 'could not create worktree';
    const result = { status: 'skipped', reason };
    writeOutcome({
      ledger,
      log,
      n,
      result,
      detail: reason,
      logMessage: `#${key} skipped (${reason})`,
    });
    return result;
  }

  const testRel = `tests/format/${lang.dir}/replay-${key}`;
  const testDir = path.join(worktree, 'tests', 'format', lang.dir, `replay-${key}`);
  const testFile = path.join(testDir, 'format.test.js');
  const inputFile = path.join(testDir, `input${lang.ext}`);
  const snapshotPath = path.join(testDir, '__snapshots__', 'format.test.js.snap');

  if (ensured.reused && fs.existsSync(testDir)) {
    const proof = await runJest({
      cwd: worktree,
      paths: [testRel],
      workers: config.maxWorkers,
      config,
    });
    if (!proof.timedOut && proof.code !== 0 && proof.tests.failed >= 1) {
      const testMode = existingTestMode(testDir);
      const testDigest = testFolderDigest(testDir);
      const result = {
        status: 'ready',
        worktree,
        branch,
        testDir,
        testMode,
        testDigest,
        failingProof: { failed: proof.tests.failed, tail: proof.tail },
      };
      const detail = `failing test ready (${testRel}, ${testMode}, fails on main)`;
      writeOutcome({ ledger, log, n, result, detail, logMessage: `#${key} ${detail}` });
      return result;
    }
    fs.rmSync(testDir, { recursive: true, force: true });
  } else if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }

  fs.mkdirSync(testDir, { recursive: true });
  const inputText = content === undefined || content === null ? '' : content;
  fs.writeFileSync(inputFile, inputText);

  const prettierMod = await loadPrettier(prettier);
  const ndOptions = await nonDefaultOptions(opts, prettierMod);
  fs.writeFileSync(testFile, makeFormatTestJs(lang.parser, ndOptions), 'utf8');

  const expectedText = record.expected;
  const scaffold = await runJest({
    cwd: worktree,
    paths: [testRel],
    workers: config.maxWorkers,
    update: true,
    config,
  });

  let testMode = 'snapshot';
  let snapshotReady = scaffold.code === 0 && !scaffold.timedOut && fs.existsSync(snapshotPath);
  if (snapshotReady) {
    const original = fs.readFileSync(snapshotPath, 'utf8');
    const replaced = substituteSnapshotOutput(original, expectedText);
    if (replaced === null) {
      snapshotReady = false;
    } else {
      fs.writeFileSync(snapshotPath, replaced, 'utf8');
    }
  }

  if (!snapshotReady) {
    testMode = 'plain';
    fs.rmSync(path.join(testDir, '__snapshots__'), { recursive: true, force: true });
    const plain = makePlainTestJs({
      worktree,
      testDir,
      inputName: `input${lang.ext}`,
      lang,
      options: ndOptions,
      expected: expectedText,
      n: key,
    });
    fs.writeFileSync(testFile, plain, 'utf8');
  }

  const proof = await runJest({
    cwd: worktree,
    paths: [testRel],
    workers: config.maxWorkers,
    config,
  });
  const failingProofValid = !proof.timedOut && proof.code !== 0 && proof.tests.failed >= 1;

  if (!failingProofValid) {
    await removeWorktree(config, n);
    const reason =
      proof.code === 0 ? 'generated test passes on main' : 'generated test did not fail on main';
    const result = { status: 'unclear', reason };
    writeOutcome({
      ledger,
      log,
      n,
      result,
      detail: reason,
      logMessage: `#${key} unclear (${reason})`,
      extraPatch: { verdict: 'unclear', status: 'unclear', reason },
    });
    return result;
  }

  const testDigest = testFolderDigest(testDir);
  const result = {
    status: 'ready',
    worktree,
    branch,
    testDir,
    testMode,
    testDigest,
    failingProof: { failed: proof.tests.failed, tail: proof.tail },
  };
  const detail = `failing test ready (${testRel}, ${testMode}, fails on main)`;
  writeOutcome({ ledger, log, n, result, detail, logMessage: `#${key} ${detail}` });
  return result;
}
