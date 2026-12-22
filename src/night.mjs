import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AgentWorkflowRunner,
  FileOmegaDurableTaskJournalStore,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  chatCompletionsModel,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
} from '@future-agi/omega-core';
import { functionModel } from '@future-agi/omega-core/testing';
import { loadConfig } from './config.mjs';
import { fetchOpenIssues, NotCheckedError } from './clerk.mjs';
import { cleanFinishedIssue, ensureDiskSpace } from './disk-care.mjs';
import { Ledger, writeJsonAtomic } from './ledger.mjs';
import { createLogger } from './log.mjs';
import { computeCounts, templateIntro, writeReports } from './reporter.mjs';
import { createRoleTools, factsFromRecord } from './roles.mjs';
import { isEligible, rankEligible } from './triager.mjs';

export const TOOL_JOURNAL_STATUS = 'file (state/tool-journal)';

export const NOTES_INSTRUCTIONS =
  'Write one or two plain sentences saying what happened to this issue. Copy every number and id exactly from the facts; do not add any number that is not in the facts.';

let notesSource = 'template';

export function getNotesSource() {
  return notesSource;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && part.type === 'text' && typeof part.value === 'string') return part.value;
        return '';
      })
      .join('');
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') return content.text;
  return '';
}

function lastUserText(request) {
  const messages = request && Array.isArray(request.messages) ? request.messages : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message && message.role === 'user') return textOf(message.content);
  }
  if (messages.length > 0) return textOf(messages[messages.length - 1]?.content);
  return '';
}

function factsFromRequest(request) {
  const text = lastUserText(request).trim();
  const stripped = text.replace(/^facts:\s*/i, '').trim();
  return stripped;
}

function safeErrorText(err, env) {
  let message = err && err.message ? String(err.message) : String(err);
  const key = env && env.DEEPSEEK_API_KEY ? String(env.DEEPSEEK_API_KEY) : '';
  if (key) message = message.split(key).join('[redacted]');
  return message;
}

function templateModel() {
  return functionModel({
    id: 'template',
    respond: (request) => {
      const facts = factsFromRequest(request);
      return `${facts} (template note: no model key)`;
    },
  });
}

function resilientDeepSeekModel(provider, { log, env }) {
  const base = provider && typeof provider === 'object' ? provider : {};
  const wrapped = {
    ...base,
    id: base.id ?? 'deepseek',
    supports: Array.isArray(base.supports) ? base.supports : ['text'],
    generate: async (request) => {
      try {
        if (typeof base.generate !== 'function') {
          throw new Error('DeepSeek provider has no generate method');
        }
        return await base.generate(request);
      } catch (err) {
        const message = safeErrorText(err, env);
        if (log && typeof log.warn === 'function') {
          log.warn(`notes: DeepSeek call failed, using ledger facts instead: ${message}`, {
            event: 'notes-warn',
            error: message,
          });
        }
        return { content: factsFromRequest(request) };
      }
    },
  };
  delete wrapped.stream;
  return wrapped;
}

/**
 * Wrap a notes provider so an empty fact sheet never calls the underlying
 * model; it answers with a ledger-derived sentence instead.
 * @param {object} provider
 * @param {{getFallback?: Function, log?: object}} [options]
 * @returns {object}
 */
export function guardNotesProvider(provider, { getFallback, log } = {}) {
  const base = provider && typeof provider === 'object' ? provider : {};
  const wrapped = {
    ...base,
    id: base.id ?? 'template',
    supports: Array.isArray(base.supports) ? base.supports : ['text'],
    generate: async (request) => {
      const facts = factsFromRequest(request);
      if (facts.trim() === '') {
        let sentence = typeof getFallback === 'function' ? getFallback(request) : '';
        sentence = sentence === null || sentence === undefined ? '' : String(sentence).trim();
        if (sentence === '') sentence = 'Issue unknown: no facts were recorded for this run.';
        if (log && typeof log.warn === 'function') {
          log.warn(`notes: empty fact sheet, using ledger-derived sentence: ${sentence}`, {
            event: 'notes-empty-facts',
          });
        }
        return { content: sentence };
      }
      if (typeof base.generate !== 'function') {
        throw new Error('notes provider has no generate method');
      }
      return base.generate(request);
    },
  };
  delete wrapped.stream;
  return wrapped;
}

/**
 * Choose the model provider for the Gatekeeper's note.
 * DeepSeek through Omega's OpenAI-compatible provider when DEEPSEEK_API_KEY is
 * set and REPLAY_NO_LLM is not '1'; otherwise a local deterministic template.
 * @param {object} config
 * @param {Record<string, string|undefined>} [env]
 * @returns {object} an Omega ModelProvider
 */
export function notesModel(config, env = process.env) {
  const sourceEnv = env && typeof env === 'object' ? env : {};
  const useDeepSeek =
    typeof sourceEnv.DEEPSEEK_API_KEY === 'string' &&
    sourceEnv.DEEPSEEK_API_KEY.length > 0 &&
    String(sourceEnv.REPLAY_NO_LLM) !== '1';
  notesSource = useDeepSeek ? 'deepseek' : 'template';
  if (useDeepSeek) {
    return chatCompletionsModel({
      id: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiKey: sourceEnv.DEEPSEEK_API_KEY,
    });
  }
  return templateModel();
}

function modelIdOf(model) {
  if (typeof model === 'string') return model;
  if (model && typeof model === 'object' && typeof model.id === 'string') return model.id;
  return 'template';
}

/**
 * Agent spec for the Gatekeeper's note.
 * @param {object|string} model
 * @returns {{id: string, name: string, instructions: string, model: string, tools: object[]}}
 */
export function notesAgentSpec(model) {
  return {
    id: 'gatekeepers-note',
    name: "Gatekeeper's note",
    instructions: NOTES_INSTRUCTIONS,
    model: modelIdOf(model),
    tools: [],
  };
}

/**
 * Deterministic guard against invented numbers: return the note only when every
 * number/id token in it also appears in the fact sheet; otherwise return facts.
 * @param {unknown} note
 * @param {unknown} facts
 * @returns {string}
 */
export function groundedNote(note, facts) {
  const factsText = facts === null || facts === undefined ? '' : String(facts);
  if (typeof note !== 'string' || note.trim() === '') return factsText;
  const tokens = note.match(/sess_\w+|#\d+|\d+/g) || [];
  for (const token of tokens) {
    if (!factsText.includes(token)) return factsText;
  }
  return note;
}

function toolCallOptions() {
  return {
    arguments: { n: '{{input.n}}' },
    // Retries are handled by the ledger/idempotency keys, not by Omega.
    retry: { maxAttempts: 1 },
  };
}

/**
 * The single-issue Omega workflow: input -> replayer -> triager -> fixer ->
 * gatekeeper -> notes (DeepSeek or template agent) -> output.
 * @param {object|string} model
 * @returns {object} Omega workflow graph
 */
export function issueWorkflow(model) {
  const spec = notesAgentSpec(model);
  return defineWorkflow({
    id: 'replay-issue',
    name: 'Replay one issue',
    steps: [
      inputStep(),
      toolStep('replayer', 'replayer', toolCallOptions()),
      toolStep('triager', 'triager', toolCallOptions()),
      toolStep('fixer', 'fixer', toolCallOptions()),
      toolStep('gatekeeper', 'gatekeeper', toolCallOptions()),
      agentStep('notes', spec, { input: 'Facts: {{nodes.gatekeeper.content.facts}}' }),
      outputStep('final', { inputFrom: 'nodes.notes.content' }),
    ],
  }).workflow;
}

/**
 * Build the onEvent checkpoint handler. On every workflow.checkpointed event it
 * writes state/checkpoints/<n>.json atomically before returning, so the next
 * superstep starts only after the checkpoint is on disk.
 * @param {string} stateDir
 * @param {{onSaved?: Function, getIssueNumber?: Function, n?: number|string}} [options]
 * @returns {(event: object) => void}
 */
export function checkpointSaver(stateDir, options = {}) {
  const { onSaved, getIssueNumber, getJournalRunId, n: fixedN } = options || {};
  return (event) => {
    if (!event || event.kind !== 'workflow.checkpointed') return;
    const checkpoint = event.checkpoint || {};
    const inputN = checkpoint.state && checkpoint.state.input ? checkpoint.state.input.n : undefined;
    const n =
      inputN !== undefined && inputN !== null
        ? inputN
        : typeof getIssueNumber === 'function'
          ? getIssueNumber()
          : fixedN;
    if (n === undefined || n === null) return;
    const savedAt = new Date().toISOString();
    const journalRunId =
      typeof getJournalRunId === 'function' ? getJournalRunId() : options && options.journalRunId;
    const payload = {
      n,
      workflowRunId: event.workflowRunId,
      savedAt,
      ...(typeof journalRunId === 'string' && journalRunId !== '' ? { journalRunId } : {}),
      checkpoint,
    };
    const filePath = path.join(stateDir, 'checkpoints', `${n}.json`);
    writeJsonAtomic(filePath, payload);
    if (typeof onSaved === 'function') {
      onSaved({ ...payload, event });
    }
  };
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

function extractOutputNote(run) {
  if (!run) return '';
  const output = run.output;
  if (typeof output === 'string') return output;
  if (output && typeof output === 'object') {
    if (typeof output.content === 'string') return output.content;
    if (Array.isArray(output.content)) return textOf(output.content);
  }
  if (Array.isArray(output)) return textOf(output);
  if (run.steps && Array.isArray(run.steps)) {
    const notes = run.steps.find((step) => step && step.nodeId === 'notes');
    if (notes && notes.output && typeof notes.output.content === 'string') {
      return notes.output.content;
    }
  }
  return '';
}

/**
 * Create the Omega crew for one night.
 * @param {object} params
 * @returns {object}
 */
export function createCrew({
  config,
  ledger,
  log,
  env = process.env,
  model,
  ghIssues = [],
  latestPrettier,
  night,
  runsDir,
  hooks,
  sleep,
  now,
} = {}) {
  if (!config || typeof config !== 'object') {
    throw new TypeError('createCrew requires a config object');
  }
  const stateDir = config.stateDir || process.env.REPLAY_STATE_DIR || 'state';
  const activeLedger =
    ledger && typeof ledger.get === 'function' ? ledger : Ledger.load(stateDir);
  const nightName = night || new Date().toISOString().slice(0, 10);
  const resolvedRunsDir = runsDir || config.runsDir || 'runs';
  const sourceEnv = env && typeof env === 'object' ? env : process.env;

  let resolvedModel = model;
  let source;
  if (!resolvedModel) {
    resolvedModel = notesModel(config, sourceEnv);
    source = notesSource;
  } else {
    source = modelIdOf(resolvedModel) === 'deepseek' ? 'deepseek' : 'template';
  }
  notesSource = source;

  if (log && typeof log.info === 'function') {
    if (source === 'deepseek') {
      log.info('notes: using DeepSeek deepseek-chat');
    } else {
      log.info(
        'notes: DeepSeek not configured (no DEEPSEEK_API_KEY) or disabled, using the scripted template model',
      );
    }
  }

  let activeIssueNumber = null;
  let activeJournalRunId = null;
  let runtimeModel =
    source === 'deepseek' ? resilientDeepSeekModel(resolvedModel, { log, env: sourceEnv }) : resolvedModel;
  runtimeModel = guardNotesProvider(runtimeModel, {
    log,
    getFallback: () => {
      if (activeIssueNumber === null || activeIssueNumber === undefined) {
        return 'Issue unknown: no facts were recorded for this run.';
      }
      return factsFromRecord(activeIssueNumber, activeLedger.get(activeIssueNumber) || {});
    },
  });

  function loadIssue(n) {
    const key = String(n);
    const issuePath = path.join(stateDir, 'issues', `${key}.json`);
    if (fs.existsSync(issuePath)) {
      return JSON.parse(fs.readFileSync(issuePath, 'utf8'));
    }
    if (Array.isArray(ghIssues)) {
      const found = ghIssues.find((issue) => issue && String(issue.number) === key);
      if (found) return found;
    } else if (ghIssues && typeof ghIssues === 'object') {
      if (ghIssues[key]) return ghIssues[key];
      if (Array.isArray(ghIssues.issues)) {
        const found = ghIssues.issues.find((issue) => issue && String(issue.number) === key);
        if (found) return found;
      }
    } else if (typeof ghIssues === 'function') {
      const found = ghIssues(n);
      if (found) return found;
    }
    throw new Error(`issue #${n} was not found in state/issues or ghIssues`);
  }

  const ctx = {
    config,
    ledger: activeLedger,
    log,
    progress: { n: null, role: null, attempt: null, since: null },
    loadIssue,
    latestPrettier,
    hooks: hooks && typeof hooks === 'object' ? hooks : {},
    runsDir: resolvedRunsDir,
    night: nightName,
    sleep,
    now,
  };

  const roleTools = createRoleTools(ctx);
  const toolRegistry = new ToolRegistry({ validateInput: true });
  for (const definition of roleTools) toolRegistry.register(definition);
  const tools = Object.assign([...roleTools], {
    list: (names) => toolRegistry.list(names),
    get: (name) => toolRegistry.get(name),
    registry: toolRegistry,
  });

  const providerRegistry = new ProviderRegistry().register(runtimeModel);
  const runtime = new OmegaRuntime({ tools: toolRegistry, providers: providerRegistry });
  const workflow = issueWorkflow(runtimeModel);
  const agentSpec = notesAgentSpec(runtimeModel);
  const journalPath = path.join(stateDir, 'tool-journal', 'journal.jsonl');
  const journalStore = new FileOmegaDurableTaskJournalStore(journalPath);

  function makeRunner(runId) {
    return new AgentWorkflowRunner({
      runtime,
      agents: [agentSpec],
      onEvent: checkpointSaver(stateDir, {
        getIssueNumber: () => activeIssueNumber,
        getJournalRunId: () => activeJournalRunId,
      }),
      journal: { store: journalStore, runId },
    });
  }
  let activeRunner = makeRunner('replay-issue-bootstrap');

  async function processIssue(rawIssueOrNumber) {
    let rawIssue = rawIssueOrNumber;
    if (typeof rawIssueOrNumber === 'number' || typeof rawIssueOrNumber === 'string') {
      rawIssue = loadIssue(rawIssueOrNumber);
    }
    const n = rawIssue && rawIssue.number;
    if (n === undefined || n === null) {
      throw new Error('processIssue requires a raw issue with a number');
    }
    const issuePath = path.join(stateDir, 'issues', `${n}.json`);
    if (!fs.existsSync(issuePath)) {
      writeJsonAtomic(issuePath, rawIssue);
    }

    if (activeLedger.isFinal(n)) {
      const record = activeLedger.get(n) || {};
      if (log && typeof log.info === 'function') {
        log.info(`#${n} skipped (already final)`, { event: 'skip', n });
      }
      return {
        skipped: true,
        n,
        status: record.status ?? record.verdict ?? null,
        outcome: record.outcome ?? null,
      };
    }

    activeIssueNumber = n;
    const before = activeLedger.get(n) || {};
    const errorsBefore = Number(before.errors) || 0;
    const checkpointPath = path.join(stateDir, 'checkpoints', `${n}.json`);
    let run;
    try {
      let saved = null;
      if (fs.existsSync(checkpointPath)) {
        try {
          saved = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
        } catch {
          saved = null;
        }
      }
      const checkpoint = saved && saved.checkpoint ? saved.checkpoint : null;
      const completed =
        Boolean(checkpoint) &&
        (checkpoint.phase === 'finished' || saved.completed === true);
      if (checkpoint && !completed) {
        const next = Array.isArray(checkpoint.nextNodeIds)
          ? checkpoint.nextNodeIds.join(', ')
          : '';
        if (log && typeof log.info === 'function') {
          log.info(`resuming #${n} from checkpoint (next: ${next})`, { event: 'resume', n });
        }
        const runId =
          saved && typeof saved.journalRunId === 'string' && saved.journalRunId !== ''
            ? saved.journalRunId
            : `replay-issue-${nightName}-${n}-${randomUUID()}`;
        activeJournalRunId = runId;
        activeRunner = makeRunner(runId);
        run = await activeRunner.resume(workflow, { input: { n } }, { checkpoint });
      } else {
        const runId = `replay-issue-${nightName}-${n}-${Date.now()}-${randomUUID()}`;
        activeJournalRunId = runId;
        activeRunner = makeRunner(runId);
        run = await activeRunner.run(workflow, { input: { n } });
      }
    } catch (err) {
      const message = errorMessage(err);
      const record = activeLedger.get(n) || {};
      const errors = (Number(record.errors) || 0) + 1;
      activeLedger.upsert(n, {
        number: record.number ?? n,
        errors,
        lastError: { role: 'night', message },
      });
      if (log && typeof log.error === 'function') {
        log.error(`issue-error #${n} workflow: ${message}`, {
          event: 'issue-error',
          n,
          role: 'night',
          error: message,
        });
      }
      const updated = activeLedger.get(n) || {};
      return {
        n,
        status: updated.status ?? updated.verdict ?? null,
        outcome: 'error',
        error: message,
      };
    }

    const record = activeLedger.get(n) || {};
    const facts = factsFromRecord(n, record);
    const rawNote = extractOutputNote(run);
    const note = groundedNote(rawNote, facts);
    const errorsAfter = Number(record.errors) || 0;
    const newErrors = errorsAfter - errorsBefore;

    let final = true;
    let outcome =
      record.outcome ?? record.gatekeeper?.outcome ?? record.status ?? record.verdict ?? null;

    if (errorsAfter >= 2) {
      final = true;
      outcome = 'error';
    } else if (record.status === 'not-checked' || record.verdict === 'not-checked') {
      final = false;
      outcome = 'not-checked';
    } else if (newErrors > 0) {
      final = false;
      outcome = 'error';
    } else if (run && run.status !== 'succeeded') {
      const incremented = errorsAfter + 1;
      activeLedger.upsert(n, { errors: incremented });
      if (log && typeof log.error === 'function') {
        log.error(`issue-error #${n} workflow: ${run.status ?? 'failed'}`, {
          event: 'issue-error',
          n,
          role: 'night',
          error: run.status ?? 'failed',
        });
      }
      if (incremented >= 2) {
        final = true;
        outcome = 'error';
      } else {
        final = false;
        outcome = 'error';
      }
    } else {
      final = true;
    }

    const updated = activeLedger.upsert(n, {
      number: record.number ?? n,
      note,
      final,
      ...(outcome !== null && outcome !== undefined ? { outcome } : {}),
    });
    if (log && typeof log.agent === 'function') {
      log.agent('notes', `#${n} ${note}`);
    }
    return {
      n,
      status: updated.status ?? updated.verdict ?? null,
      outcome: updated.outcome ?? outcome,
    };
  }

  return {
    get runner() {
      return activeRunner;
    },
    tools,
    registry: toolRegistry,
    processIssue,
    progress: ctx.progress,
    notesSource: source,
    toolJournal: 'file',
    journalPath,
    workflow,
    ctx,
  };
}

function defaultDriverSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJsonIfExists(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function isNotCheckedError(err) {
  return Boolean(err && (err instanceof NotCheckedError || err.name === 'NotCheckedError'));
}

function checkpointIsLeftover(stateDir, n) {
  const checkpointPath = path.join(stateDir, 'checkpoints', `${n}.json`);
  let raw;
  try {
    raw = fs.readFileSync(checkpointPath, 'utf8');
  } catch {
    return false;
  }
  try {
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object' && saved.completed === true) return false;
    const checkpoint =
      saved && typeof saved === 'object' && saved.checkpoint && typeof saved.checkpoint === 'object'
        ? saved.checkpoint
        : saved;
    if (
      checkpoint &&
      typeof checkpoint === 'object' &&
      (checkpoint.phase === 'finished' || checkpoint.completed === true || checkpoint.finished === true)
    ) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function countsFactsText(counts) {
  const c = counts && typeof counts === 'object' ? counts : {};
  return Object.entries(c)
    .map(([key, value]) => `${key}: ${Number.isFinite(Number(value)) ? Number(value) : 0}`)
    .join(', ');
}

function hasTirionAttempt(ledger, n) {
  const record = ledger && typeof ledger.get === 'function' ? ledger.get(n) : null;
  const attempts =
    record && record.fixer && Array.isArray(record.fixer.attempts) ? record.fixer.attempts : [];
  return attempts.length > 0;
}

/**
 * Plan the phase-2 work queue: leftover checkpoints first (number order), then
 * eligible still-broken non-final issues ranked by rankEligible.
 * @param {{ledger: object, stateDir: string, issuesByNumber: Map<string, object>}} params
 * @returns {Array<{n: number|string, rawIssue: object, resumed: boolean}>}
 */
export function planNightQueue({ ledger, stateDir, issuesByNumber } = {}) {
  const queue = [];
  const queued = new Set();
  const checkpointDir = path.join(stateDir, 'checkpoints');
  let checkpointFiles = [];
  try {
    checkpointFiles = fs.readdirSync(checkpointDir);
  } catch {
    checkpointFiles = [];
  }
  const checkpointNumbers = checkpointFiles
    .map((name) => /^(\d+)\.json$/.exec(name))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b);

  for (const n of checkpointNumbers) {
    const key = String(n);
    if (queued.has(key)) continue;
    if (ledger.isFinal(n)) continue;
    if (!checkpointIsLeftover(stateDir, n)) continue;
    const rawIssue = issuesByNumber.get(key);
    if (!rawIssue) continue;
    queue.push({ n, rawIssue, resumed: true });
    queued.add(key);
  }

  const eligibleRecords = [];
  for (const record of ledger.all()) {
    if (!record || record.number === undefined || record.number === null) continue;
    const key = String(record.number);
    if (queued.has(key)) continue;
    if (record.final === true) continue;
    if (!issuesByNumber.has(key)) continue;
    if (!isEligible(record).eligible) continue;
    eligibleRecords.push(record);
  }
  for (const record of rankEligible(eligibleRecords)) {
    const key = String(record.number);
    if (queued.has(key)) continue;
    const rawIssue = issuesByNumber.get(key);
    if (!rawIssue) continue;
    queue.push({ n: record.number, rawIssue, resumed: false });
    queued.add(key);
  }
  return queue;
}

/**
 * Run one night: night identity, phase 1 replay, phase 2 fix queue, heartbeat,
 * reports after every issue, and a final morning report.
 * @param {object} [params]
 * @returns {Promise<{night: string, counts: object, worked: Array<number|string>, exitCode: number}>}
 */
export async function runNight({
  config,
  env,
  hours = 6.5,
  maxIssues,
  cooldownSec,
  maxWorkers,
  now = Date.now,
  sleep,
  fetchIssues,
  model: injectedModel,
  deps = {},
} = {}) {
  const sourceEnv = env && typeof env === 'object' ? env : process.env;
  const baseConfig = config && typeof config === 'object' ? config : loadConfig(sourceEnv);
  const overrides = {};
  if (cooldownSec !== undefined && cooldownSec !== null) overrides.cooldownSec = Number(cooldownSec);
  if (maxWorkers !== undefined && maxWorkers !== null) overrides.maxWorkers = Number(maxWorkers);
  const nightConfig = Object.freeze({ ...baseConfig, ...overrides });
  const stateDir = nightConfig.stateDir || sourceEnv.REPLAY_STATE_DIR || 'state';
  const runsDir = nightConfig.runsDir || sourceEnv.REPLAY_RUNS_DIR || 'runs';
  const clock = () => {
    const value = typeof now === 'function' ? Number(now()) : Date.now();
    return Number.isFinite(value) ? value : Date.now();
  };
  const isoNow = () => new Date(clock()).toISOString();
  const wait = typeof sleep === 'function' ? sleep : defaultDriverSleep;
  const nightFile = path.join(stateDir, 'night.json');
  const progressFile = path.join(stateDir, 'progress.json');

  let nightState = null;
  let resumedNight = false;
  const existingNight = readJsonIfExists(nightFile, null);
  const nowAtStart = clock();
  if (existingNight && typeof existingNight === 'object' && existingNight.finished !== true) {
    const existingEndMs = Date.parse(existingNight.endsAt);
    if (
      typeof existingNight.night === 'string' &&
      Number.isFinite(existingEndMs) &&
      existingEndMs > nowAtStart &&
      typeof existingNight.startedAt === 'string'
    ) {
      nightState = {
        night: existingNight.night,
        startedAt: existingNight.startedAt,
        endsAt: existingNight.endsAt,
        finished: false,
      };
      resumedNight = true;
    }
  }
  if (!nightState) {
    const startIso = new Date(nowAtStart).toISOString();
    const endMs = nowAtStart + Number(hours || 0) * 3600 * 1000;
    nightState = {
      night: startIso.slice(0, 10),
      startedAt: startIso,
      endsAt: new Date(endMs).toISOString(),
      finished: false,
    };
    writeJsonAtomic(nightFile, nightState);
  }
  const night = nightState.night;
  const startedMs = Date.parse(nightState.startedAt);
  const endsMs = Date.parse(nightState.endsAt);
  const timeUp = () => clock() >= endsMs;
  const loggerFactory = deps.createLogger || createLogger;
  const log = loggerFactory({
    dir: runsDir,
    night,
    logName: 'shift',
    now: () => new Date(clock()),
  });

  if (resumedNight) {
    log.info(`night resumed after restart (started ${nightState.startedAt})`, {
      event: 'resume',
      night,
    });
  } else {
    log.info(`night ${night} started`, { event: 'night-start', night });
  }

  let progressObj = { n: null, role: null, attempt: null, since: null };
  function writeProgressSnapshot() {
    const p = progressObj && typeof progressObj === 'object' ? progressObj : {};
    writeJsonAtomic(progressFile, {
      n: p.n ?? null,
      role: p.role ?? null,
      attempt: p.attempt ?? null,
      since: p.since ?? null,
      updatedAt: isoNow(),
      night,
    });
  }
  writeProgressSnapshot();

  const ledgerFactory = deps.Ledger || Ledger;
  const ledger = ledgerFactory.load(stateDir);
  const cleanFinishedIssueFn = deps.cleanFinishedIssue || cleanFinishedIssue;
  const ensureDiskSpaceFn = deps.ensureDiskSpace || ensureDiskSpace;
  const computeCountsFn = deps.computeCounts || computeCounts;
  const templateIntroFn = deps.templateIntro || templateIntro;
  const writeReportsFn = deps.writeReports || writeReports;

  const fetchFn =
    typeof fetchIssues === 'function'
      ? fetchIssues
      : typeof deps.fetchIssues === 'function'
        ? deps.fetchIssues
        : (options = {}) => fetchOpenIssues({ ...options, env: sourceEnv });

  let issues = null;
  try {
    const fetched = await fetchFn({ env: sourceEnv });
    if (!Array.isArray(fetched)) {
      throw new NotCheckedError('issue source returned a non-array');
    }
    issues = fetched;
  } catch (err) {
    const message = safeErrorText(err, sourceEnv);
    const cached = readJsonIfExists(path.join(stateDir, 'issues-cache.json'), null);
    if (Array.isArray(cached)) {
      issues = cached;
      log.warn('GitHub unreachable, using the cached issue list', {
        event: 'issues-cache',
        error: message,
        cached: cached.length,
      });
    } else {
      log.error(`not-checked: ${message}`, { event: 'not-checked', error: message });
      const counts = computeCountsFn(ledger);
      return { night, counts, worked: [], exitCode: 3 };
    }
  }

  writeJsonAtomic(path.join(stateDir, 'issues-cache.json'), issues);
  const issuesByNumber = new Map();
  for (const issue of issues) {
    if (!issue || typeof issue !== 'object') continue;
    if (issue.number === undefined || issue.number === null) continue;
    issuesByNumber.set(String(issue.number), issue);
  }

  const modelFactory = deps.notesModel || notesModel;
  const model = injectedModel || deps.model || modelFactory(nightConfig, sourceEnv);
  const baseHooks = deps.hooks && typeof deps.hooks === 'object' ? deps.hooks : {};
  const hooks = {
    ...baseHooks,
    onProgress(progress) {
      progressObj = progress;
      try {
        writeProgressSnapshot();
      } catch {
        // progress reporting must never break the night
      }
      if (typeof baseHooks.onProgress === 'function') {
        try {
          baseHooks.onProgress(progress);
        } catch {
          // ignore hook failure
        }
      }
    },
  };
  const crewFactory = deps.createCrew || createCrew;
  const crew = crewFactory({
    config: nightConfig,
    ledger,
    log,
    env: sourceEnv,
    model,
    ghIssues: issues,
    latestPrettier: deps.latestPrettier,
    night,
    runsDir,
    hooks,
    sleep: wait,
    now: clock,
  });
  if (crew && crew.progress && typeof crew.progress === 'object') {
    progressObj = crew.progress;
  }
  progressObj.n = null;
  progressObj.role = null;
  progressObj.attempt = null;
  progressObj.since = null;
  writeProgressSnapshot();

  let queueRemaining = 0;
  const cleanedIssues = new Set();
  const rawHeartbeat = sourceEnv.REPLAY_HEARTBEAT_SEC;
  let heartbeatMs = 600000;
  if (rawHeartbeat !== undefined && rawHeartbeat !== null && rawHeartbeat !== '') {
    const parsed = Number(rawHeartbeat);
    if (Number.isFinite(parsed) && parsed >= 0) heartbeatMs = parsed * 1000;
  } else if (Number.isFinite(Number(nightConfig.heartbeatSec)) && Number(nightConfig.heartbeatSec) > 0) {
    heartbeatMs = Number(nightConfig.heartbeatSec) * 1000;
  }
  let heartbeatTimer = null;
  if (heartbeatMs > 0) {
    heartbeatTimer = setInterval(() => {
      const p = progressObj && typeof progressObj === 'object' ? progressObj : {};
      const minutes = Math.max(0, Math.floor((clock() - startedMs) / 60000));
      let message;
      if (p.n !== null && p.n !== undefined) {
        let detail = `issue #${p.n}`;
        if (p.role !== null && p.role !== undefined && p.role !== '') detail += `, ${p.role}`;
        if (p.attempt !== null && p.attempt !== undefined) detail += ` attempt ${p.attempt}`;
        message = `still working: ${detail}, ${minutes} min into the night`;
      } else {
        message = `still working: queue has ${queueRemaining} issues left, ${minutes} min into the night`;
      }
      try {
        log.info(message, { event: 'heartbeat' });
      } catch {
        // ignore logging failure
      }
      try {
        writeProgressSnapshot();
      } catch {
        // ignore progress write failure
      }
    }, heartbeatMs);
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
  }

  const worked = [];
  let endReason = null;
  try {
    // Phase 1 (cheap): replay every open issue whose replayer stage is not done.
    let replayerTool = null;
    if (Array.isArray(crew.tools)) {
      replayerTool = crew.tools.find((item) => item && item.name === 'replayer') || null;
    }
    let phase1TimeUp = false;
    for (const rawIssue of issues) {
      if (!rawIssue || typeof rawIssue !== 'object') continue;
      if (rawIssue.number === undefined || rawIssue.number === null) continue;
      const n = rawIssue.number;
      if (ledger.stageDone(n, 'replayer')) continue;
      if (Number(hours) > 0 && timeUp()) {
        phase1TimeUp = true;
        break;
      }
      try {
        if (replayerTool && typeof replayerTool.execute === 'function') {
          await replayerTool.execute({ n });
        } else {
          const fallbackCtx = crew.ctx || {};
          const { replayIssue } = await import('./replayer.mjs');
          const fallbackLatest = fallbackCtx.latestPrettier;
          const latest = !fallbackLatest
            ? {}
            : typeof fallbackLatest.format === 'function'
              ? { prettier: fallbackLatest }
              : fallbackLatest;
          const outcome = await replayIssue(rawIssue, { latest });
          ledger.upsert(n, {
            ...(outcome.record || {}),
            number: (outcome.record && outcome.record.number) ?? n,
            status: (outcome.record && outcome.record.status) ?? outcome.label,
            final: outcome.label !== 'still-broken' && outcome.label !== 'not-checked',
          });
        }
      } catch (err) {
        const message = safeErrorText(err, sourceEnv);
        log.error(`issue-error #${n} replayer: ${message}`, {
          event: 'issue-error',
          n,
          role: 'replayer',
          error: message,
        });
      }
      if (Number(hours) > 0 && timeUp()) {
        phase1TimeUp = true;
        break;
      }
    }
    if (phase1TimeUp) endReason = 'time up';

    // Phase 2 (the queue).
    const queue = planNightQueue({ ledger, stateDir, issuesByNumber });
    queueRemaining = queue.length;
    let workedCount = 0;
    for (let i = 0; i < queue.length; i += 1) {
      if (maxIssues !== undefined && maxIssues !== null && workedCount >= Number(maxIssues)) {
        endReason = 'max-issues';
        break;
      }
      if (timeUp()) {
        endReason = 'time up';
        break;
      }
      let diskOk = true;
      try {
        diskOk = await ensureDiskSpaceFn({
          config: nightConfig,
          finishedIssues: ledger
            .all()
            .filter(
              (record) =>
                record && record.final === true && record.number !== undefined && record.number !== null,
            )
            .map((record) => record.number),
          log,
          home: deps.home,
          statfs: deps.statfs,
          ledger,
          cleanedIssues,
        });
      } catch (err) {
        log.warn(`disk: warning: disk space check failed: ${safeErrorText(err, sourceEnv)}`, {
          event: 'disk-warn',
          error: safeErrorText(err, sourceEnv),
        });
      }
      if (diskOk === false) {
        endReason = 'low disk';
        break;
      }
      const item = queue[i];
      queueRemaining = queue.length - i - 1;
      try {
        await crew.processIssue(item.rawIssue);
      } catch (err) {
        const message = safeErrorText(err, sourceEnv);
        log.error(`issue-error #${item.n} ${message}`, {
          event: 'issue-error',
          n: item.n,
          error: message,
        });
        try {
          const record = ledger.get(item.n) || {};
          ledger.upsert(item.n, {
            number: record.number ?? item.n,
            errors: (Number(record.errors) || 0) + 1,
            lastError: { role: 'night', message },
          });
        } catch {
          // ignore ledger update failure
        }
      }
      if (ledger.isFinal(item.n)) {
        const key = String(item.n);
        if (!cleanedIssues.has(key)) {
          try {
            await cleanFinishedIssueFn({
              config: nightConfig,
              n: item.n,
              log,
              home: deps.home,
              statfs: deps.statfs,
              ledger,
            });
          } catch (err) {
            log.warn(`disk: warning: clean #${item.n} failed: ${safeErrorText(err, sourceEnv)}`, {
              event: 'disk-warn',
              n: item.n,
              error: safeErrorText(err, sourceEnv),
            });
          }
          cleanedIssues.add(key);
        }
      }
      if (hasTirionAttempt(ledger, item.n)) {
        workedCount += 1;
        worked.push(item.n);
      }
      progressObj.n = null;
      progressObj.role = null;
      progressObj.attempt = null;
      progressObj.since = null;
      writeProgressSnapshot();
      const countsNow = computeCountsFn(ledger);
      await writeReportsFn({
        runsDir,
        night,
        ledger,
        introText: templateIntroFn(countsNow),
        toolJournal: TOOL_JOURNAL_STATUS,
      });
    }
    if (!endReason) endReason = 'queue empty';
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }

  log.info(`night ended (${endReason})`, { event: 'night-end', reason: endReason, night });
  writeJsonAtomic(nightFile, { ...nightState, finished: true });

  const finalCounts = computeCountsFn(ledger);
  let introText = templateIntroFn(finalCounts);
  const source = (crew && crew.notesSource) || notesSource;
  if (source === 'deepseek' && model && typeof model.generate === 'function') {
    const countsText = countsFactsText(finalCounts);
    try {
      const reply = await model.generate({
        agent: notesAgentSpec(model),
        messages: [
          {
            role: 'system',
            content:
              'Write one or two plain sentences summarizing the night for the morning report. Copy every number exactly from the counts; do not add any number that is not in the counts.',
          },
          { role: 'user', content: `Counts: ${countsText}` },
        ],
        tools: [],
        modalities: ['text'],
      });
      const rawNote =
        typeof reply === 'string'
          ? reply
          : reply && (typeof reply.content === 'string' || Array.isArray(reply.content))
            ? textOf(reply.content)
            : reply && typeof reply.text === 'string'
              ? reply.text
              : textOf(reply && reply.content);
      introText = groundedNote(rawNote, countsText);
    } catch (err) {
      const message = safeErrorText(err, sourceEnv);
      log.warn(`notes: DeepSeek report intro failed, using the template: ${message}`, {
        event: 'notes-warn',
        error: message,
      });
      introText = templateIntroFn(finalCounts);
    }
  }

  progressObj.n = null;
  progressObj.role = null;
  progressObj.attempt = null;
  progressObj.since = null;
  queueRemaining = 0;
  try {
    writeProgressSnapshot();
  } catch {
    // ignore progress write failure
  }

  const report = await writeReportsFn({
    runsDir,
    night,
    ledger,
    introText,
    toolJournal: TOOL_JOURNAL_STATUS,
  });

  const summaryLines = [
    `Night ${night} finished (${endReason})`,
    `  replayed: ${finalCounts.replayed}`,
    `  fixed: ${finalCounts.fixedSinceReported}`,
    `  still-broken: ${finalCounts.stillBroken}`,
    `  unclear: ${finalCounts.unclear}`,
    `  not-replayable: ${finalCounts.notReplayable}`,
    `  not-checked: ${finalCounts.notChecked}`,
    `  fixes attempted: ${finalCounts.fixesAttempted}`,
    `  PRs opened: ${finalCounts.prsOpened}`,
    `  worked: ${worked.length > 0 ? worked.join(', ') : 'none'}`,
    `report: ${report.mdPath}`,
    `report: ${report.htmlPath}`,
  ];
  process.stdout.write(`${summaryLines.join('\n')}\n`);

  return { night, counts: finalCounts, worked, exitCode: 0 };
}
