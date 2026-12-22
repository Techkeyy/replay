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
import { Ledger, writeJsonAtomic } from './ledger.mjs';
import { createRoleTools, factsFromRecord } from './roles.mjs';

export const TOOL_JOURNAL_STATUS = 'file (state/tool-journal)';

export const NOTES_INSTRUCTIONS =
  'Write one or two plain sentences saying what happened to this issue. Copy every number and id exactly from the facts; do not add any number that is not in the facts.';

export let notesSource = 'template';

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
  const { onSaved, getIssueNumber, n: fixedN } = options || {};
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
    const payload = {
      n,
      workflowRunId: event.workflowRunId,
      savedAt,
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

  const runtimeModel =
    source === 'deepseek' ? resilientDeepSeekModel(resolvedModel, { log, env: sourceEnv }) : resolvedModel;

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

  let activeIssueNumber = null;
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [agentSpec],
    onEvent: checkpointSaver(stateDir, { getIssueNumber: () => activeIssueNumber }),
    journal: { store: journalStore, runId: 'replay-issue' },
  });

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
        run = await runner.resume(workflow, { input: { n } }, { checkpoint });
      } else {
        run = await runner.run(workflow, { input: { n } });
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
    runner,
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
