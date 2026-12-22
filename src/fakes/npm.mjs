// Fake npm CLI shared by tests and the drill.
// `npm install prettier@X --prefix DIR ...` writes a tiny prettier package
// into DIR/node_modules/prettier that re-exports the repo's real Prettier.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REAL_PRETTIER_PACKAGE = fileURLToPath(
  new URL('../../node_modules/prettier/package.json', import.meta.url),
);
const REAL_PRETTIER_INDEX_URL = pathToFileURL(
  fileURLToPath(new URL('../../node_modules/prettier/index.mjs', import.meta.url)),
).href;

/**
 * "Install" prettier@version under prefix/node_modules/prettier.
 * @param {string} version
 * @param {string} prefix
 * @returns {string} the created package directory
 */
export function installFakePrettier(version, prefix) {
  const target = path.join(prefix, 'node_modules', 'prettier');
  fs.mkdirSync(target, { recursive: true });
  const pkg = JSON.parse(fs.readFileSync(REAL_PRETTIER_PACKAGE, 'utf8'));
  pkg.version = version;
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(pkg, null, 2), 'utf8');
  const lines = [
    `import real from ${JSON.stringify(REAL_PRETTIER_INDEX_URL)};`,
    `export const version = ${JSON.stringify(version)};`,
    'export function format(text, options) { return real.format(text, options); }',
    'export default { version, format };',
    '',
  ];
  fs.writeFileSync(path.join(target, 'index.mjs'), lines.join('\n'), 'utf8');
  return target;
}

function main(argv) {
  const spec = argv.find((arg) => arg.startsWith('prettier@'));
  if (!spec) {
    process.stderr.write('fake npm: missing prettier@<version> spec\n');
    process.exit(1);
  }
  const version = spec.slice('prettier@'.length);
  const prefixIndex = argv.indexOf('--prefix');
  const prefix = prefixIndex === -1 ? null : argv[prefixIndex + 1];
  if (!prefix) {
    process.stderr.write('fake npm: missing --prefix DIR\n');
    process.exit(1);
  }
  installFakePrettier(version, prefix);
}

const entry = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (entry.toLowerCase() === import.meta.url.toLowerCase()) {
  main(process.argv.slice(2));
}
