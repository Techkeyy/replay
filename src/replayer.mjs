import { spawn } from 'node:child_process';

const FORMAT_TIMEOUT_MS = 30000;

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

function kebabCase(name) {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

function buildModuleOptions(options) {
  const opts = options && typeof options === 'object' ? { ...options } : {};
  if (!opts.parser) {
    opts.filepath = opts.filepath || 'file.js';
  }
  return opts;
}

function buildCliArgs(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const args = [];
  if (opts.parser !== undefined && opts.parser !== null && opts.parser !== '') {
    args.push('--parser', String(opts.parser));
  } else {
    args.push('--stdin-filepath', opts.filepath ? String(opts.filepath) : 'file.js');
  }
  for (const [key, value] of Object.entries(opts)) {
    if (key === 'parser' || key === 'filepath') continue;
    if (value === null || value === undefined) continue;
    const flag = `--${kebabCase(key)}`;
    if (typeof value === 'boolean') {
      args.push(value ? flag : `--no-${kebabCase(key)}`);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== null && item !== undefined) args.push(flag, String(item));
      }
    } else if (typeof value === 'object') {
      args.push(flag, JSON.stringify(value));
    } else {
      args.push(flag, String(value));
    }
  }
  return args;
}

function runSpawn(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore kill failure
      }
      reject(new Error(`prettier process timed out after ${FORMAT_TIMEOUT_MS}ms`));
    }, FORMAT_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
      } else {
        const message = stderr.trim() || `prettier exited with code ${code}`;
        reject(new Error(message));
      }
    });

    if (input !== undefined && input !== null) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

async function formatWithModule(prettier, content, options, label) {
  const opts = buildModuleOptions(options);
  return withTimeout(
    Promise.resolve().then(() => prettier.format(content, opts)),
    FORMAT_TIMEOUT_MS,
    label,
  );
}

async function formatWithPath(prettierPath, content, options, label) {
  const args = [prettierPath, ...buildCliArgs(options)];
  return withTimeout(runSpawn(args, content), FORMAT_TIMEOUT_MS, label);
}

function moduleVersion(prettier) {
  if (!prettier) return null;
  if (typeof prettier.version === 'string') return prettier.version;
  if (prettier.version !== undefined && prettier.version !== null) return String(prettier.version);
  return null;
}

/**
 * Format an issue's content with Prettier, optionally with a local bin/prettier.cjs.
 * Never throws for prettier errors; returns them in `error`.
 * @param {{state: {content: string, options?: object}, prettier?: {format: Function, version?: string}, prettierPath?: string}} params
 * @returns {Promise<{output: string|null, secondOutput: string|null, version: string|null, error: string|null}>}
 */
export async function replay({ state, prettier, prettierPath } = {}) {
  const content = state && typeof state.content === 'string' ? state.content : '';
  const options = state && state.options && typeof state.options === 'object' ? { ...state.options } : {};
  let version = null;

  try {
    let formatOnce;
    if (prettier && typeof prettier.format === 'function') {
      version = moduleVersion(prettier);
      formatOnce = (text, label) => formatWithModule(prettier, text, options, label);
    } else if (prettierPath) {
      try {
        version = (await runSpawn([prettierPath, '--version'])).trim();
      } catch {
        version = null;
      }
      formatOnce = (text, label) => formatWithPath(prettierPath, text, options, label);
    } else {
      const mod = await import('prettier');
      const formatter = mod.default && typeof mod.default.format === 'function' ? mod.default : mod;
      version = moduleVersion(formatter);
      formatOnce = (text, label) => formatWithModule(formatter, text, options, label);
    }

    const output = await formatOnce(content, 'prettier format');
    let secondOutput;
    try {
      secondOutput = await formatOnce(output, 'prettier second format');
    } catch (err) {
      return { output, secondOutput: null, version, error: errorMessage(err) };
    }
    return { output, secondOutput, version, error: null };
  } catch (err) {
    return { output: null, secondOutput: null, version, error: errorMessage(err) };
  }
}
