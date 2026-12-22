// Builds a tiny hermetic fork/worktree world shared by tests and the drill.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import lzString from 'lz-string';

function fakePath(name) {
  return fileURLToPath(new URL(`./fakes/${name}`, import.meta.url));
}

let resolvedGitBinary = null;

function gitBinary() {
  if (resolvedGitBinary) return resolvedGitBinary;
  const pathValue = process.env.PATH || process.env.Path || '';
  const dirs = pathValue.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32'
      ? String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
          .split(';')
          .filter(Boolean)
      : [''];
  for (const dir of dirs) {
    let cleanDir = dir;
    if (cleanDir.startsWith('"')) cleanDir = cleanDir.slice(1);
    if (cleanDir.endsWith('"')) cleanDir = cleanDir.slice(0, -1);
    for (const ext of exts) {
      const candidate = path.join(cleanDir, `git${ext}`);
      if (process.platform === 'win32') {
        if (fs.existsSync(candidate)) {
          resolvedGitBinary = candidate;
          return candidate;
        }
      } else {
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
          resolvedGitBinary = candidate;
          return candidate;
        } catch {
          // try the next PATH entry
        }
      }
    }
  }
  resolvedGitBinary = 'git';
  return resolvedGitBinary;
}

function explicitGitEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    env[key] = value;
  }
  // Keep PATH in the explicit env: git resolves hooks and remote helpers through it.
  return env;
}

function git(cwd, args) {
  const result = spawnSync(gitBinary(), args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: explicitGitEnv(),
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} failed (${result.status}): ${detail}`);
  }
  return String(result.stdout || '');
}

function makeIssueBody(content, output, expected) {
  const payload = JSON.stringify({ content, options: { parser: 'babel' } });
  const link = `https://prettier.io/playground/#${lzString.compressToEncodedURIComponent(payload)}`;
  return [
    '**Prettier 3.10.3**',
    '',
    link,
    '',
    '**Input:**',
    '```babel',
    content,
    '```',
    '',
    '**Output:**',
    '```babel',
    output,
    '```',
    '',
    '**Expected output:**',
    '```babel',
    expected,
    '```',
    '',
  ].join('\n');
}

export const PRETTIER_BIN_SOURCE = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('3.10.3');
  process.exit(0);
}

const root = path.resolve(__dirname, '..');
let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  stdin += chunk;
});
process.stdin.on('end', () => {
  const normalizedStdin = stdin.replace(/\\r\\n?/g, '\\n');
  let issueNumber = null;
  for (const folderName of ['fake-input', 'fake-output', 'fake-expected']) {
    const folderDir = path.join(root, folderName);
    let names = [];
    try {
      names = fs.readdirSync(folderDir).filter((name) => name.endsWith('.txt'));
    } catch {
      names = [];
    }
    for (const name of names) {
      const content = fs.readFileSync(path.join(folderDir, name), 'utf8');
      const normalizedContent = content.replace(/\\r\\n?/g, '\\n');
      if (normalizedContent === normalizedStdin || normalizedContent.trim() === normalizedStdin.trim()) {
        issueNumber = name.replace(/\\.txt$/, '');
        break;
      }
    }
    if (issueNumber !== null) break;
  }
  if (issueNumber === null) {
    process.stderr.write('fake prettier: no matching fake-input for stdin\\n');
    process.exitCode = 1;
    return;
  }
  const fixed = fs.existsSync(path.join(root, 'src', '.fixed'));
  const folder = fixed ? 'fake-expected' : 'fake-output';
  process.stdout.write(fs.readFileSync(path.join(root, folder, issueNumber + '.txt'), 'utf8'));
});
`;

/**
 * Create a fake fork, bare remote, worktrees dir and issues file under dir.
 * @param {string} dir
 * @param {{issues?: number}} [options]
 * @returns {{dir: string, forkDir: string, remoteDir: string, worktreesDir: string, issuesFile: string, env: Record<string,string>}}
 */
export function buildFakeWorld(dir, { issues = 2 } = {}) {
  const root = path.resolve(dir);
  const forkDir = path.join(root, 'fork');
  const remoteDir = path.join(root, 'remote.git');
  const worktreesDir = path.join(root, 'worktrees');
  const issuesFile = path.join(root, 'issues.json');

  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(forkDir, { recursive: true });
  fs.mkdirSync(remoteDir, { recursive: true });
  fs.mkdirSync(worktreesDir, { recursive: true });

  const issueList = [];
  for (let n = 1; n <= issues; n++) {
    const content = `const  v${n}  =  { b:1 }`;
    const output = `const v${n} = { b: 1 };`;
    const expected = `const v${n} = {b:1};`;

    fs.mkdirSync(path.join(forkDir, 'fake-input'), { recursive: true });
    fs.mkdirSync(path.join(forkDir, 'fake-output'), { recursive: true });
    fs.mkdirSync(path.join(forkDir, 'fake-expected'), { recursive: true });
    fs.writeFileSync(path.join(forkDir, 'fake-input', `${n}.txt`), content, 'utf8');
    fs.writeFileSync(path.join(forkDir, 'fake-output', `${n}.txt`), `${output}\n`, 'utf8');
    fs.writeFileSync(path.join(forkDir, 'fake-expected', `${n}.txt`), `${expected}\n`, 'utf8');

    issueList.push({
      number: n,
      title: `fake issue ${n}`,
      body: makeIssueBody(content, output, expected),
      labels: [{ name: 'bug' }],
      createdAt: '2026-12-22T00:00:00.000Z',
    });
  }

  fs.writeFileSync(
    path.join(forkDir, 'package.json'),
    `${JSON.stringify({ name: 'fake-prettier', version: '3.10.3', private: true, type: 'module' }, null, 2)}\n`,
    'utf8',
  );
  fs.mkdirSync(path.join(forkDir, 'tests', 'format', 'typescript'), { recursive: true });
  fs.mkdirSync(path.join(forkDir, 'tests', 'format', 'js'), { recursive: true });
  fs.mkdirSync(path.join(forkDir, 'tests', 'format', 'misc'), { recursive: true });
  fs.writeFileSync(path.join(forkDir, 'tests', 'format', 'typescript', '.gitkeep'), '', 'utf8');
  fs.writeFileSync(path.join(forkDir, 'tests', 'format', 'js', '.gitkeep'), '', 'utf8');
  fs.writeFileSync(path.join(forkDir, 'tests', 'format', 'misc', '.gitkeep'), '', 'utf8');
  fs.mkdirSync(path.join(forkDir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(forkDir, 'bin', 'prettier.cjs'), PRETTIER_BIN_SOURCE, 'utf8');

  git(forkDir, ['init', '-b', 'main']);
  git(forkDir, ['config', 'user.name', 'Techkeyy']);
  git(forkDir, ['config', 'user.email', 'techkeyy@users.noreply.github.com']);
  git(forkDir, ['add', '-A']);
  git(forkDir, ['commit', '-m', 'initial fake prettier fork']);

  git(remoteDir, ['init', '--bare']);
  git(forkDir, ['remote', 'add', 'origin', remoteDir]);
  git(forkDir, ['push', 'origin', 'main']);
  git(remoteDir, ['symbolic-ref', 'HEAD', 'refs/heads/main']);

  fs.writeFileSync(issuesFile, `${JSON.stringify(issueList, null, 2)}\n`, 'utf8');

  const env = {
    REPLAY_FORK_DIR: forkDir,
    REPLAY_WORKTREES_DIR: worktreesDir,
    REPLAY_BASE_REF: 'main',
    REPLAY_ISSUES_FILE: issuesFile,
    REPLAY_GH_BIN: fakePath('gh.mjs'),
    REPLAY_TIRION_BIN: fakePath('tirion.mjs'),
    REPLAY_JEST_BIN: fakePath('jest.mjs'),
    REPLAY_NPM_BIN: fakePath('npm.mjs'),
    FAKE_TIRION_DIR: path.join(root, 'fake-tirion'),
    FAKE_GH_DIR: path.join(root, 'fake-gh'),
    FAKE_REMOTE_DIR: remoteDir,
    FAKE_JEST_DIR: path.join(root, 'fake-jest'),
    FAKE_GH_ALLOWED_REPO: 'Techkeyy/prettier',
    REPLAY_STATE_DIR: path.join(root, 'state'),
    REPLAY_FORK: 'Techkeyy/prettier',
    REPLAY_COOLDOWN_SEC: '0',
    REPLAY_NO_LLM: '1',
    REPLAY_NO_DOTENV: '1',
  };

  return { dir: root, forkDir, remoteDir, worktreesDir, issuesFile, env };
}
