import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPrettierVersion, parseReporterVersion } from '../src/versions.mjs';

function makeTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-versions-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeInstalledPackage(prefixDir, version) {
  const target = path.join(prefixDir, 'node_modules', 'prettier');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(
    path.join(target, 'package.json'),
    JSON.stringify({ name: 'prettier', version }),
  );
  fs.writeFileSync(
    path.join(target, 'index.mjs'),
    [
      `export const version = ${JSON.stringify(version)};`,
      'export function format(text) { return String(text).trim().toUpperCase(); }',
      'export default { version, format };',
      '',
    ].join('\n'),
  );
}

test('parseReporterVersion handles bold, v-prefixed, plain and prerelease headers', () => {
  assert.equal(parseReporterVersion('**Prettier 3.9.10**\nbody'), '3.9.10');
  assert.equal(parseReporterVersion('**Prettier v3.9.10**\r\nbody'), '3.9.10');
  assert.equal(parseReporterVersion('Prettier 3.8.0\nbody'), '3.8.0');
  assert.equal(parseReporterVersion('### Prettier v3.0.0-alpha.1\ntext'), '3.0.0-alpha.1');
  assert.equal(
    parseReporterVersion('Some prose mentioning Prettier is here.\n**Prettier 3.10.1**'),
    '3.10.1',
  );
});

test('parseReporterVersion returns null for hash, non-semver, missing', () => {
  assert.equal(parseReporterVersion('**Prettier 32ea339b5**'), null);
  assert.equal(parseReporterVersion('**Prettier main**'), null);
  assert.equal(parseReporterVersion('**Prettier 3.9**'), null);
  assert.equal(parseReporterVersion('**Prettier 3.9.10.1**'), null);
  assert.equal(parseReporterVersion('no version header here'), null);
  assert.equal(parseReporterVersion(''), null);
  assert.equal(parseReporterVersion(null), null);
});

test('parseReporterVersion rejects tarball-like versions', () => {
  assert.equal(parseReporterVersion('**Prettier 3.0.0-alpha.tgz**'), null);
  assert.equal(parseReporterVersion('**Prettier 3.0.0-alpha.tar**'), null);
  assert.equal(parseReporterVersion('**Prettier 3.0.0-alpha.tar.gz**'), null);
  assert.equal(parseReporterVersion('**Prettier 3.0.0+build.tgz**'), null);
});

test('loadPrettierVersion installs on demand with the expected npm args and loads the module', async (t) => {
  const cacheDir = makeTmp(t);
  const version = '1.2.3';
  const calls = [];
  const run = async (cmd, args) => {
    calls.push({ cmd, args });
    const prefixIndex = args.indexOf('--prefix');
    writeInstalledPackage(args[prefixIndex + 1], version);
  };

  const mod = await loadPrettierVersion(version, { cacheDir, npmBin: 'fake-npm', run });
  assert.equal(mod.version, version);
  assert.equal(mod.format('  hi  '), 'HI');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'fake-npm');
  assert.deepEqual(calls[0].args, [
    'install',
    `prettier@${version}`,
    '--prefix',
    path.join(cacheDir, version),
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
  ]);

  // Memoized per version in this process.
  let rerun = 0;
  const again = await loadPrettierVersion(version, {
    cacheDir,
    npmBin: 'fake-npm',
    run: async () => {
      rerun += 1;
    },
  });
  assert.equal(again.version, version);
  assert.equal(rerun, 0);
});

test('loadPrettierVersion skips install when the version is already cached', async (t) => {
  const cacheDir = makeTmp(t);
  const version = '2.3.4';
  writeInstalledPackage(path.join(cacheDir, version), version);
  let runCalls = 0;
  const mod = await loadPrettierVersion(version, {
    cacheDir,
    run: async () => {
      runCalls += 1;
    },
  });
  assert.equal(mod.version, version);
  assert.equal(mod.format(' x '), 'X');
  assert.equal(runCalls, 0);
});

test('loadPrettierVersion rejects tarball versions before installing', async (t) => {
  const cacheDir = makeTmp(t);
  let calls = 0;
  await assert.rejects(
    () =>
      loadPrettierVersion('3.0.0-alpha.tgz', {
        cacheDir,
        run: async () => {
          calls += 1;
        },
      }),
    /invalid prettier version/,
  );
  await assert.rejects(
    () => loadPrettierVersion('3.0.0-alpha.tar.gz', { cacheDir, run: async () => {} }),
    /invalid prettier version/,
  );
  assert.equal(calls, 0);
});

test('loadPrettierVersion throws with the npm error message on install failure', async (t) => {
  const cacheDir = makeTmp(t);
  const version = '9.8.7';
  await assert.rejects(
    () =>
      loadPrettierVersion(version, {
        cacheDir,
        run: async () => {
          throw new Error('npm ERR! code E404 not found');
        },
      }),
    /npm ERR! code E404 not found/,
  );
});
