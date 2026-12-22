import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeFence, sanitizeTitle } from '../src/text.mjs';

test('codeFence picks a fence longer than any backtick run and validates the language', () => {
  assert.equal(codeFence('hello'), '```text\nhello\n```');
  assert.equal(codeFence('hello', 'js'), '```js\nhello\n```');
  assert.equal(codeFence('hello', 'bad lang'), '```text\nhello\n```');
  assert.equal(codeFence('hello', '__js_expression'), '```text\nhello\n```');
  assert.equal(codeFence('hello', 'babel-ts'), '```babel-ts\nhello\n```');

  const tricky = 'before\n```\ninside\n```\nafter';
  const fenced = codeFence(tricky, 'js');
  assert.ok(fenced.startsWith('````js\n'));
  assert.ok(fenced.endsWith('\n````'));
  assert.ok(fenced.includes(tricky));
  assert.equal(fenced.split('\n')[0], '````js');
});

test('sanitizeTitle neutralises mentions, issue refs, URLs, newlines and control characters', () => {
  const input =
    '@user see prettier/prettier#1 and github.com/prettier/prettier/issues/1\n\r\t`code`\u0007 end';
  const safe = sanitizeTitle(input);
  assert.ok(safe.startsWith('@\u200Buser see prettier/prettier#\u200B1'));
  assert.ok(safe.includes('github.com/\u200Bprettier/\u200Bprettier/\u200Bissues/\u200B1'));
  assert.equal(/\n|\r|\t|\u0007/.test(safe), false);
  assert.equal(safe.includes('`'), false);
  assert.equal(safe.includes('@user'), false);
  assert.equal(safe.includes('prettier/prettier#1'), false);
  assert.equal(/github\.com\/[^/\s]+\/[^/\s]+\/(?:issues|pull)\/\d+/.test(safe), false);

  const long = sanitizeTitle('@'.repeat(300));
  assert.equal(long.length, 200);
  assert.equal(sanitizeTitle(''), '');
  assert.equal(sanitizeTitle(null), '');
});
