import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import lzString from 'lz-string';
import {
  decodePlaygroundLink,
  extractBlocks,
  findPlaygroundLink,
  parseIssue,
  sanitizeOptions,
} from '../src/playground.mjs';

const FIXTURE_DIR = new URL('./fixtures/issues/', import.meta.url);
const loadFixture = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, FIXTURE_DIR), 'utf8'));
const fixtureNumbers = () =>
  fs
    .readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => Number(f.replace('.json', '')));

test('decodePlaygroundLink decodes real lz-string fixtures with content and options', () => {
  const cases = [
    {
      n: 18653,
      content: 'class A extends ({}).Foo {}',
      parser: 'typescript',
      option: ['trailingComma', 'all'],
    },
    {
      n: 17353,
      content: 'my_variable *italics*',
      parser: 'markdown',
      option: ['arrowParens', 'avoid'],
    },
    {
      n: 20691,
      content: 'type A = B\n  // c\n  & C;\n',
      parser: 'typescript',
      option: ['experimentalOperatorPosition', 'start'],
    },
  ];

  for (const { n, content, parser, option } of cases) {
    const state = decodePlaygroundLink(loadFixture(n).body);
    assert.ok(state, `issue ${n} should decode`);
    assert.equal(state.content, content);
    assert.equal(typeof state.options, 'object');
    assert.equal(state.options.parser, parser);
    assert.equal(state.options[option[0]], option[1]);
    for (const key of ['cursorOffset', 'rangeStart', 'rangeEnd']) {
      assert.equal(Object.hasOwn(state.options, key), false);
    }
  }
});

test('decodePlaygroundLink decodes real query-string and percent-encoded JSON links', () => {
  const cases = [
    [20591, 'para[^1]\n\n[^1]: foo\n    bar [[ ]] baz\n', 'markdown'],
    [20608, 'See [RFC&nbsp;9111][].\n\n[RFC&nbsp;9111]: https://example.com/\n', 'markdown'],
    [20674, 'x = <p>{aaaaa}Done. <b>bold</b> x</p>;', 'babel'],
    [20705, null, 'markdown'],
  ];

  for (const [n, content, parser] of cases) {
    const state = decodePlaygroundLink(loadFixture(n).body);
    assert.ok(state, `issue ${n} should decode`);
    assert.equal(typeof state.content, 'string');
    assert.ok(state.content.length > 0);
    if (content !== null) assert.equal(state.content, content);
    assert.equal(state.options.parser, parser);
  }
  assert.equal(decodePlaygroundLink(loadFixture(20674).body).options.printWidth, 15);
});

test('decodePlaygroundLink strips cursorOffset but keeps partial ranges', () => {
  const payload = JSON.stringify({
    content: 'const x = 1',
    options: {
      parser: 'babel',
      singleQuote: true,
      cursorOffset: 3,
      rangeStart: 0,
      rangeEnd: 5,
    },
  });
  const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  assert.ok(findPlaygroundLink(link));
  assert.deepEqual(decodePlaygroundLink(link), {
    content: 'const x = 1',
    options: { parser: 'babel', singleQuote: true, rangeStart: 0, rangeEnd: 5 },
  });
});

test('decodePlaygroundLink drops missing, non-finite and whole-input ranges', () => {
  const ranges = [
    { rangeStart: 0, rangeEnd: 12 },
    { rangeStart: 0, rangeEnd: 99 },
    { rangeStart: 0 },
    { rangeEnd: 5 },
    { rangeStart: '0', rangeEnd: 5 },
    { rangeStart: 0, rangeEnd: Infinity },
    { rangeStart: 0, rangeEnd: null },
  ];

  for (const range of ranges) {
    const payload = JSON.stringify({
      content: 'const x = 1',
      options: { parser: 'babel', ...range },
    });
    const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
    const decoded = decodePlaygroundLink(link);
    assert.ok(decoded);
    assert.equal(Object.hasOwn(decoded.options, 'rangeStart'), false);
    assert.equal(Object.hasOwn(decoded.options, 'rangeEnd'), false);
  }
});

test('sanitizeOptions keeps allowlisted names and safe primitive values only', () => {
  const source = {
    parser: 'babel',
    printWidth: 40,
    semi: false,
    trailingComma: 'all',
    useTabs: null,
    plugins: ['data:text/javascript,globalThis.__pwned=1'],
    plugin: 'evil',
    config: 'evil',
    filepath: 'file.ts',
    tabWidth: Infinity,
    rangeStart: NaN,
    endOfLine: 'lf;rm',
    quoteProps: 'a'.repeat(41),
  };
  const cleaned = sanitizeOptions(source);
  assert.deepEqual(cleaned, {
    parser: 'babel',
    printWidth: 40,
    semi: false,
    trailingComma: 'all',
  });
  assert.notEqual(cleaned, source);
  assert.equal(Object.getPrototypeOf(cleaned), Object.prototype);

  const withProto = JSON.parse('{"__proto__":{"polluted":true},"semi":true}');
  const protoCleaned = sanitizeOptions(withProto);
  assert.deepEqual(protoCleaned, { semi: true });
  assert.equal(Object.hasOwn(protoCleaned, '__proto__'), false);
  assert.equal({}.polluted, undefined);

  const inherited = Object.create({ printWidth: 10 });
  inherited.tabWidth = 4;
  assert.deepEqual(sanitizeOptions(inherited), { tabWidth: 4 });
});

test('decodePlaygroundLink drops plugin, config, filepath, hostile parser and __proto__ options', () => {
  const payload = JSON.stringify({
    content: 'const x = 1',
    options: JSON.parse(
      '{"parser":"babel;globalThis.__pwned=1","plugins":["data:text/javascript,globalThis.__pwned=1"],"plugin":"evil","config":"evil","filepath":"file.ts","printWidth":40,"__proto__":{"polluted":true}}',
    ),
  });
  const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  const decoded = decodePlaygroundLink(link);
  assert.ok(decoded);
  assert.deepEqual(decoded.options, { printWidth: 40 });
  for (const key of ['parser', 'plugins', 'plugin', 'config', 'filepath', '__proto__']) {
    assert.equal(Object.hasOwn(decoded.options, key), false);
  }
});

test('decodePlaygroundLink rejects content longer than 200000 characters', () => {
  const makeLink = (length) => {
    const payload = JSON.stringify({ content: 'x'.repeat(length), options: { parser: 'babel' } });
    return `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  };
  assert.equal(decodePlaygroundLink(makeLink(200001)), null);
  const boundary = decodePlaygroundLink(makeLink(200000));
  assert.ok(boundary);
  assert.equal(boundary.content.length, 200000);
});

test('decodePlaygroundLink returns null for no link and garbage hashes', () => {
  assert.equal(decodePlaygroundLink(loadFixture(20825).body), null);
  assert.equal(decodePlaygroundLink('no link at all'), null);
  assert.equal(decodePlaygroundLink('https://prettier.io/playground/#garbage!!'), null);
  assert.equal(decodePlaygroundLink('https://prettier.io/playground/#%7Bnot-json'), null);
  assert.equal(decodePlaygroundLink('https://prettier.io/playground/#'), null);
  assert.equal(decodePlaygroundLink(null), null);
  assert.equal(decodePlaygroundLink(''), null);
});

test('extractBlocks extracts Output, Expected and Second Output from issue 17353', () => {
  const blocks = extractBlocks(loadFixture(17353).body);
  assert.equal(blocks.output.trim(), 'my_variable _italics_');
  assert.equal(blocks.expected.trim(), 'my_variable _italics_');
  assert.ok(blocks.secondOutput !== null);
  assert.equal(blocks.secondOutput.trim(), 'my*variable \\_italics*');
  assert.notEqual(blocks.secondOutput, blocks.output);
});

test('extractBlocks extracts issue 18653 blocks across prettier-ignore lines', () => {
  const body = loadFixture(18653).body;
  assert.match(body, /\*\*Output:\*\*\n<!-- prettier-ignore -->\n```/);
  const blocks = extractBlocks(body);
  assert.equal(blocks.output.trim(), 'class A extends {}.Foo {}');
  assert.equal(blocks.expected.trim(), 'class A extends ({}).Foo {}');
  assert.ok(blocks.secondOutput.trim().startsWith('SyntaxError: Declaration or statement expected.'));
});

test('extractBlocks handles prettier-ignore lines between heading and fence', () => {
  const body20705 = loadFixture(20705).body;
  assert.match(body20705, /\*\*Output:\*\*\n<!-- prettier-ignore -->\n```/);
  const blocks20705 = extractBlocks(body20705);
  assert.ok(blocks20705.output);
  assert.ok(blocks20705.expected);
  assert.ok(blocks20705.output.includes('| Normal        |'));
  assert.ok(blocks20705.expected.includes('| Simler |'));

  const body20674 = loadFixture(20674).body;
  assert.match(body20674, /## Output\n\n<!-- prettier-ignore -->\n```jsx/);
  const blocks20674 = extractBlocks(body20674);
  assert.ok(blocks20674.output);
  assert.ok(blocks20674.secondOutput);
  assert.ok(blocks20674.output.includes('{aaaaa}'));
  assert.ok(blocks20674.secondOutput.includes('<b>'));
  assert.notEqual(blocks20674.output, blocks20674.secondOutput);
  assert.equal(blocks20674.expected, null);
});

test('Output does not match inside Second Output or Expected output', () => {
  const body = [
    '**Second Output:**',
    '```js',
    'second',
    '```',
    '',
    '**Expected output:**',
    '```js',
    'expected',
    '```',
  ].join('\n');
  const blocks = extractBlocks(body);
  assert.equal(blocks.output, null);
  assert.equal(blocks.secondOutput, 'second');
  assert.equal(blocks.expected, 'expected');

  const ordered = [
    '**Output:**',
    '```js',
    'out',
    '```',
    '**Second Output:**',
    '```js',
    'sec',
    '```',
    '**Expected output:**',
    '```js',
    'exp',
    '```',
  ].join('\n');
  const all = extractBlocks(ordered);
  assert.equal(all.output, 'out');
  assert.equal(all.secondOutput, 'sec');
  assert.equal(all.expected, 'exp');
});

test('a heading with no fence before the next bold heading yields null', () => {
  const body = [
    '**Output:**',
    'No fence here.',
    '',
    '**Expected output:**',
    '```js',
    'ok',
    '```',
  ].join('\n');
  const blocks = extractBlocks(body);
  assert.equal(blocks.output, null);
  assert.equal(blocks.expected, 'ok');

  const adjacent = [
    '**Output:**',
    '**Expected output:**',
    '```js',
    'ok',
    '```',
  ].join('\n');
  const adjacentBlocks = extractBlocks(adjacent);
  assert.equal(adjacentBlocks.output, null);
  assert.equal(adjacentBlocks.expected, 'ok');
});

test('extractBlocks normalises CRLF input', () => {
  const lf = extractBlocks(loadFixture(17353).body);
  const crlf = extractBlocks(loadFixture(17353).body.replace(/\r?\n/g, '\r\n'));
  assert.deepEqual(crlf, lf);

  const inline = extractBlocks(
    '**Output:**\r\n<!-- prettier-ignore -->\r\n```js\r\nx\r\n```\r\n**Expected output:**\r\n```js\r\nx\r\n```',
  );
  assert.equal(inline.output, 'x');
  assert.equal(inline.expected, 'x');
});

test('parseIssue accepts labels as strings and as {name} objects', () => {
  const parsed = parseIssue({
    number: 42,
    body: '**Output:**\n```js\nx\n```\n**Expected output:**\n```js\nx\n```',
    labels: ['bug', { name: 'lang:javascript' }, { other: true }, null, 'help wanted'],
  });
  assert.equal(parsed.number, 42);
  assert.deepEqual(parsed.labels, ['bug', 'lang:javascript', 'help wanted']);
  assert.equal(parsed.link, null);
  assert.equal(parsed.state, null);
  assert.equal(parsed.output, 'x');
  assert.equal(parsed.expected, 'x');
  assert.equal(parsed.secondOutput, null);

  const real = parseIssue(loadFixture(18653));
  assert.deepEqual(real.labels, ['lang:javascript']);
  assert.ok(real.link);
  assert.ok(real.state);
  assert.ok(real.output);
  assert.ok(real.expected);

  const withObjectLabels = parseIssue(loadFixture(20705));
  assert.deepEqual(withObjectLabels.labels, ['status:needs discussion', 'lang:markdown']);

  const noLink = parseIssue(loadFixture(20825));
  assert.equal(noLink.number, 20825);
  assert.equal(noLink.link, null);
  assert.equal(noLink.state, null);
  assert.equal(noLink.output, null);
  assert.equal(noLink.expected, null);
  assert.equal(noLink.secondOutput, null);
});
