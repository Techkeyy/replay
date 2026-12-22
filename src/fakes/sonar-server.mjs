// Fake SonarQube Cloud HTTP server for tests and the drill.
import http from 'node:http';

function sendJson(res, statusCode, body) {
  const text = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

/**
 * Start a fake SonarQube server on 127.0.0.1 port 0.
 * @param {{branches?: Record<string, string[]>, issues?: object[], defaultStatus?: string}} [options]
 * @returns {Promise<{url: string, close: () => Promise<void>, calls: object[]}>}
 */
export async function startFakeSonar({ branches = {}, issues = [], defaultStatus } = {}) {
  const fallbackStatus =
    typeof defaultStatus === 'string' && defaultStatus.trim() !== '' ? defaultStatus : null;
  const remaining = new Map();
  for (const [branch, statuses] of Object.entries(branches || {})) {
    remaining.set(branch, Array.isArray(statuses) ? [...statuses] : []);
  }
  const calls = [];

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
      branch: query.branch ?? null,
    };
    calls.push(call);

    if (req.method === 'GET' && urlObj.pathname === '/api/qualitygates/project_status') {
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^(?:Basic|Bearer)\s+\S+/i.test(auth)) {
        sendJson(res, 401, { errors: [{ msg: 'Unauthorized' }] });
        return;
      }
      const branch = query.branch;
      if (!remaining.has(branch)) {
        if (fallbackStatus) {
          sendJson(res, 200, { projectStatus: { status: fallbackStatus } });
          return;
        }
        sendJson(res, 404, { errors: [{ msg: 'Component not found' }] });
        return;
      }
      const statuses = remaining.get(branch);
      if (statuses.length === 0) {
        if (fallbackStatus) {
          sendJson(res, 200, { projectStatus: { status: fallbackStatus } });
          return;
        }
        sendJson(res, 404, { errors: [{ msg: 'Component not found' }] });
        return;
      }
      const status = statuses.length > 1 ? statuses.shift() : statuses[0];
      sendJson(res, 200, { projectStatus: { status } });
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/issues/search') {
      sendJson(res, 200, { issues: Array.isArray(issues) ? issues : [] });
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
    close() {
      return new Promise((resolve) => {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
  };
}
