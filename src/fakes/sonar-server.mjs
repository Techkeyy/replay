// Fake SonarQube Cloud HTTP server for tests and the drill.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

function sendJson(res, statusCode, body) {
  const text = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

function readGhRecords(ghDir) {
  if (!ghDir) return [];
  try {
    return fs
      .readFileSync(path.join(ghDir, 'gh.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '')
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((record) => record && typeof record === 'object');
  } catch {
    return [];
  }
}

function readRemoteHead(remoteDir, branch) {
  if (!remoteDir || !branch) return null;
  const rel = String(branch).replace(/^refs\/heads\//, '');
  const parts = rel.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  try {
    const value = fs
      .readFileSync(path.join(remoteDir, 'refs', 'heads', ...parts), 'utf8')
      .trim();
    if (value) return value;
  } catch {
    // fall through to packed-refs
  }
  try {
    const packed = fs.readFileSync(path.join(remoteDir, 'packed-refs'), 'utf8');
    const ref = `refs/heads/${rel}`;
    for (const line of packed.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('^')) continue;
      const [sha, name] = trimmed.split(/\s+/);
      if (name === ref && sha) return sha;
    }
  } catch {
    // ignore
  }
  return null;
}

function nextFromSequence(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.length > 1 ? list.shift() : list[0];
}

function normalizeStatusSnapshot(value) {
  if (typeof value === 'string') return { sha: null, status: value, statuses: null };
  if (!value || typeof value !== 'object') return { sha: null, status: null, statuses: null };
  const sha =
    value.sha ??
    value.headSha ??
    value.head_sha ??
    (value.commit && typeof value.commit === 'object' ? value.commit.sha : null) ??
    null;
  const statuses = Array.isArray(value.statuses) ? [...value.statuses] : null;
  const rawStatus =
    value.status && typeof value.status === 'object'
      ? value.status.qualityGateStatus
      : value.status;
  const status =
    typeof rawStatus === 'string'
      ? rawStatus
      : typeof value.qualityGateStatus === 'string'
        ? value.qualityGateStatus
        : null;
  return { sha, status, statuses };
}

/**
 * Start a fake SonarQube server on 127.0.0.1 port 0.
 *
 * Pull-request analysis uses `project_pull_requests/list` (with the analysed
 * head sha read from the fake remote git refs / fake gh records, or scripted)
 * and `pullRequest=` on `project_status` and `issues/search`.
 *
 * @param {object} [options]
 * @param {Record<string, string[]>|Record<string, string>} [options.pullRequests]
 * @param {Record<string, string[]>} [options.branches] legacy branch keyed statuses
 * @param {object[]} [options.issues]
 * @param {string} [options.defaultStatus]
 * @param {Record<string, string|string[]|object>} [options.headShas]
 * @param {string} [options.ghDir]
 * @param {string} [options.remoteDir]
 * @returns {Promise<{url: string, close: () => Promise<void>, calls: object[]}>}
 */
export async function startFakeSonar({
  branches = {},
  pullRequests = null,
  prs = null,
  issues = [],
  issuesByPr = null,
  defaultStatus,
  headShas = null,
  shas = null,
  ghDir = null,
  remoteDir = null,
  conditions = [],
  conditionsByPr = null,
  componentTree = [],
  duplications = null,
} = {}) {
  const fallbackStatus =
    typeof defaultStatus === 'string' && defaultStatus.trim() !== '' ? defaultStatus : null;
  const defaultIssues = Array.isArray(issues) ? issues : [];
  const prIssueMap =
    issuesByPr && typeof issuesByPr === 'object'
      ? issuesByPr
      : issues && !Array.isArray(issues) && typeof issues === 'object'
        ? issues
        : null;
  const branchScripts = new Map();
  for (const [branch, statuses] of Object.entries(branches || {})) {
    branchScripts.set(branch, Array.isArray(statuses) ? [...statuses] : [statuses]);
  }

  const statusScripts = new Map();
  const snapshotScripts = new Map();
  const snapshotNextIndex = new Map();
  const snapshotServed = new Map();
  const shaScripts = new Map();
  const staticShas = new Map();
  const staticQualityStatuses = new Map();
  const headOverrides = new Map();
  const lastQualityStatus = new Map();

  function addPrValue(key, value) {
    const k = String(key);
    if (typeof value === 'string') {
      statusScripts.set(k, [value]);
      staticQualityStatuses.set(k, value);
      return;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) return;
      if (value.every((item) => typeof item === 'string')) {
        statusScripts.set(k, [...value]);
        staticQualityStatuses.set(k, value[0]);
        return;
      }
      const snapshots = value.map((item) => normalizeStatusSnapshot(item));
      snapshotScripts.set(k, snapshots);
      snapshotNextIndex.set(k, 0);
      return;
    }
    if (value && typeof value === 'object') {
      const shasList = Array.isArray(value.shas)
        ? value.shas
        : Array.isArray(value.headShas)
          ? value.headShas
          : null;
      if (shasList) shaScripts.set(k, [...shasList]);
      const staticSha =
        value.sha ?? value.headSha ?? (value.commit && value.commit.sha) ?? null;
      if (typeof staticSha === 'string') staticShas.set(k, staticSha);
      if (Array.isArray(value.statuses)) {
        statusScripts.set(k, [...value.statuses]);
        if (typeof value.statuses[0] === 'string') {
          staticQualityStatuses.set(k, value.statuses[0]);
        }
      }
      const snap = normalizeStatusSnapshot(value);
      if (snap.status) {
        statusScripts.set(k, [snap.status]);
        staticQualityStatuses.set(k, snap.status);
      }
    }
  }

  const requested = pullRequests ?? prs;
  if (Array.isArray(requested)) {
    if (requested.every((item) => item && typeof item === 'object' && item.key !== undefined)) {
      for (const item of requested) {
        const k = String(item.key);
        const snap = normalizeStatusSnapshot(item);
        if (snap.sha) staticShas.set(k, snap.sha);
        if (snap.status) {
          statusScripts.set(k, [snap.status]);
          staticQualityStatuses.set(k, snap.status);
        }
      }
    }
  } else if (requested && typeof requested === 'object') {
    for (const [key, value] of Object.entries(requested)) addPrValue(key, value);
  }

  for (const source of [headShas, shas]) {
    if (!source || typeof source !== 'object') continue;
    for (const [key, value] of Object.entries(source)) {
      const k = String(key);
      if (Array.isArray(value)) shaScripts.set(k, [...value]);
      else if (typeof value === 'string') staticShas.set(k, value);
    }
  }

  function currentGhDir() {
    return ghDir || process.env.FAKE_GH_DIR || null;
  }

  function currentRemoteDir() {
    return (
      remoteDir ||
      process.env.FAKE_REMOTE_DIR ||
      (process.env.REPLAY_FORK_DIR
        ? path.resolve(process.env.REPLAY_FORK_DIR, '..', 'remote.git')
        : null)
    );
  }

  const calls = [];

  function conditionsFor(pr) {
    let list = conditions;
    if (pr !== undefined && pr !== null && conditionsByPr && typeof conditionsByPr === 'object') {
      const scoped = conditionsByPr[String(pr)];
      if (Array.isArray(scoped)) list = scoped;
    }
    if (!Array.isArray(list)) return [];
    return list
      .filter((condition) => condition && typeof condition === 'object')
      .map((condition) => ({ status: 'ERROR', ...condition }));
  }

  function duplicationsFor(key) {
    if (duplications && typeof duplications === 'function') {
      const result = duplications(key);
      return result && typeof result === 'object' ? result : { duplications: [], files: {} };
    }
    if (duplications && typeof duplications === 'object') {
      const direct = duplications[String(key)];
      if (direct && typeof direct === 'object') return direct;
      const fallback = duplications['*'];
      if (fallback && typeof fallback === 'object') return fallback;
    }
    return { duplications: [], files: {} };
  }

  function ghRecordFor(number) {
    const key = String(number);
    const records = readGhRecords(currentGhDir());
    return (
      records.find((record) => record && String(record.number) === key) || null
    );
  }

  function resolveListSha(number) {
    const key = String(number);
    if (headOverrides.has(key)) {
      const override = headOverrides.get(key);
      if (Array.isArray(override)) {
        const value = override.length > 1 ? override.shift() : override[0];
        if (typeof value === 'string' && value.trim() !== '') {
          return { sha: value.trim(), snapshot: null };
        }
      } else if (typeof override === 'string' && override.trim() !== '') {
        return { sha: override.trim(), snapshot: null };
      }
    }
    const snapshots = snapshotScripts.get(key);
    let snapshot = null;
    if (snapshots && snapshots.length > 0) {
      const idx = Math.min(snapshotNextIndex.get(key) ?? 0, snapshots.length - 1);
      snapshot = snapshots[idx];
      snapshotServed.set(key, snapshot);
      if (snapshots.length > 1) {
        snapshotNextIndex.set(key, Math.min(idx + 1, snapshots.length - 1));
      } else {
        snapshotNextIndex.set(key, idx);
      }
    }
    if (snapshot && snapshot.sha) {
      return { sha: snapshot.sha, snapshot };
    }
    if (shaScripts.has(key)) {
      const sha = nextFromSequence(shaScripts.get(key));
      if (sha) return { sha, snapshot };
    }
    if (staticShas.has(key)) return { sha: staticShas.get(key), snapshot };
    const record = ghRecordFor(key);
    if (record) {
      const recordSha =
        record.headSha ??
        record.headRefOid ??
        (record.commit && record.commit.sha) ??
        null;
      if (typeof recordSha === 'string' && recordSha.trim() !== '') {
        return { sha: recordSha.trim(), snapshot };
      }
      const branch = record.head || `replay/${key}`;
      const remoteSha = readRemoteHead(currentRemoteDir(), branch);
      if (remoteSha) return { sha: remoteSha, snapshot };
    }
    const remoteSha = readRemoteHead(currentRemoteDir(), `replay/${key}`);
    return { sha: remoteSha, snapshot };
  }

  function listPullRequests() {
    const numbers = new Set();
    for (const record of readGhRecords(currentGhDir())) {
      if (record && record.number !== undefined && record.number !== null) {
        numbers.add(String(record.number));
      }
    }
    for (const key of [
      ...statusScripts.keys(),
      ...snapshotScripts.keys(),
      ...shaScripts.keys(),
      ...staticShas.keys(),
    ]) {
      if (/^\d+$/.test(key)) numbers.add(key);
    }
    for (const key of branchScripts.keys()) {
      const match = /^replay\/(\d+)$/.exec(String(key));
      if (match) numbers.add(match[1]);
    }
    const sorted = [...numbers].sort((a, b) => Number(a) - Number(b));
    const pullRequestsList = sorted.map((key) => {
      const { sha, snapshot } = resolveListSha(key);
      let quality = null;
      if (snapshot) {
        if (snapshot.status) quality = snapshot.status;
        else if (snapshot.statuses && snapshot.statuses.length > 0) {
          quality = snapshot.statuses[0];
        }
      }
      if (!quality) {
        quality =
          lastQualityStatus.get(key) ?? staticQualityStatuses.get(key) ?? 'NONE';
      }
      return {
        key,
        commit: { sha: sha ?? '' },
        status: { qualityGateStatus: quality },
      };
    });
    return { pullRequests: pullRequestsList };
  }

  function resolvePrStatus(key) {
    const k = String(key);
    const snapshots = snapshotScripts.get(k);
    if (snapshots && snapshots.length > 0) {
      const served = snapshotServed.get(k) || snapshots[0];
      if (served.statuses && served.statuses.length > 0) {
        const status = nextFromSequence(served.statuses);
        if (status) return status;
      }
      if (served.status) return served.status;
    }
    if (statusScripts.has(k)) {
      const status = nextFromSequence(statusScripts.get(k));
      if (status) return status;
    }
    const branchKey = `replay/${k}`;
    if (branchScripts.has(branchKey)) {
      const status = nextFromSequence(branchScripts.get(branchKey));
      if (status) return status;
    }
    if (branchScripts.has(k)) {
      const status = nextFromSequence(branchScripts.get(k));
      if (status) return status;
    }
    if (fallbackStatus) return fallbackStatus;
    return null;
  }

  const server = http.createServer((req, res) => {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      sendJson(res, 400, { errors: [{ msg: 'Bad request' }] });
      return;
    }
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const call = {
      method: req.method,
      url: req.url,
      pathname: urlObj.pathname,
      query,
      headers: req.headers,
      projectKey: query.projectKey ?? null,
      project: query.project ?? null,
      branch: query.branch ?? null,
      pullRequest: query.pullRequest ?? null,
    };
    calls.push(call);

    if (req.method === 'GET' && urlObj.pathname === '/api/project_pull_requests/list') {
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^(?:Basic|Bearer)\s+\S+/i.test(auth)) {
        sendJson(res, 401, { errors: [{ msg: 'Unauthorized' }] });
        return;
      }
      sendJson(res, 200, listPullRequests());
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/qualitygates/project_status') {
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^(?:Basic|Bearer)\s+\S+/i.test(auth)) {
        sendJson(res, 401, { errors: [{ msg: 'Unauthorized' }] });
        return;
      }
      if (query.pullRequest !== undefined) {
        const status = resolvePrStatus(query.pullRequest);
        if (!status) {
          sendJson(res, 404, { errors: [{ msg: 'Component not found' }] });
          return;
        }
        lastQualityStatus.set(String(query.pullRequest), status);
        sendJson(res, 200, {
          projectStatus: { status, conditions: conditionsFor(query.pullRequest) },
        });
        return;
      }
      const branch = query.branch;
      if (!branchScripts.has(branch)) {
        if (fallbackStatus) {
          sendJson(res, 200, {
            projectStatus: { status: fallbackStatus, conditions: conditionsFor(query.pullRequest) },
          });
          return;
        }
        sendJson(res, 404, { errors: [{ msg: 'Component not found' }] });
        return;
      }
      const statuses = branchScripts.get(branch);
      if (statuses.length === 0) {
        if (fallbackStatus) {
          sendJson(res, 200, {
            projectStatus: { status: fallbackStatus, conditions: conditionsFor(query.pullRequest) },
          });
          return;
        }
        sendJson(res, 404, { errors: [{ msg: 'Component not found' }] });
        return;
      }
      const status = nextFromSequence(statuses);
      sendJson(res, 200, {
        projectStatus: { status: status ?? 'NONE', conditions: conditionsFor(query.pullRequest) },
      });
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/measures/component_tree') {
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^(?:Basic|Bearer)\s+\S+/i.test(auth)) {
        sendJson(res, 401, { errors: [{ msg: 'Unauthorized' }] });
        return;
      }
      sendJson(res, 200, {
        components: Array.isArray(componentTree) ? componentTree : [],
      });
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/duplications/show') {
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^(?:Basic|Bearer)\s+\S+/i.test(auth)) {
        sendJson(res, 401, { errors: [{ msg: 'Unauthorized' }] });
        return;
      }
      sendJson(res, 200, duplicationsFor(query.key));
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/issues/search') {
      const key = query.pullRequest !== undefined ? String(query.pullRequest) : null;
      const scoped =
        prIssueMap && key !== null && Array.isArray(prIssueMap[key]) ? prIssueMap[key] : defaultIssues;
      sendJson(res, 200, { issues: scoped });
      return;
    }

    sendJson(res, 404, { errors: [{ msg: 'Not found' }] });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    setHeadSha(number, value) {
      const key = String(number);
      if (value === undefined || value === null) headOverrides.delete(key);
      else headOverrides.set(key, Array.isArray(value) ? [...value] : value);
    },
    close() {
      return new Promise((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
  };
}
