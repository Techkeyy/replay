// Helpers for compacting and describing SonarQube issues fetched for a PR.

export const KNOWN_SONAR_TAG =
  "known: Prettier's snapshot-test convention, not a real smell";

export function stripProjectPrefix(component, projectKey) {
  let value = String(component ?? '').trim();
  if (!value) return '';
  if (projectKey) {
    const prefix = `${projectKey}:`;
    if (value.startsWith(prefix)) value = value.slice(prefix.length);
  } else {
    const colon = value.indexOf(':');
    if (colon > 0 && !value.slice(0, colon).includes('/')) {
      value = value.slice(colon + 1);
    }
  }
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function sonarIssueFile(issue, projectKey) {
  if (!issue || typeof issue !== 'object') return '';
  const raw = issue.file ?? issue.component ?? '';
  return stripProjectPrefix(raw, projectKey);
}

export function isKnownSonarIssue(issue, projectKey) {
  if (!issue || typeof issue !== 'object') return false;
  if (String(issue.rule ?? '') !== 'javascript:S2187') return false;
  const file = sonarIssueFile(issue, projectKey);
  return /^tests\/format\/(?:.*\/)?format\.test\.js$/.test(file);
}

/**
 * Store only the fields the reports need for one Sonar issue.
 * @param {object} issue
 * @param {string} [projectKey]
 * @returns {{rule: string, severity: string, message: string, file: string, line: number|null}}
 */
export function compactSonarIssue(issue, projectKey) {
  const source = issue && typeof issue === 'object' ? issue : {};
  const lineNumber = Number(source.line);
  return {
    rule: String(source.rule ?? ''),
    severity: String(source.severity ?? ''),
    message: String(source.message ?? ''),
    file: sonarIssueFile(source, projectKey),
    line: Number.isFinite(lineNumber) && source.line !== null && source.line !== '' ? lineNumber : null,
  };
}

export function compactSonarIssues(issues, projectKey) {
  return (Array.isArray(issues) ? issues : []).map((issue) => compactSonarIssue(issue, projectKey));
}

export function formatSonarIssue(issue, projectKey) {
  const source = issue && typeof issue === 'object' ? issue : {};
  const rule = source.rule ? String(source.rule) : 'unknown-rule';
  const severity = source.severity ? String(source.severity) : 'UNKNOWN';
  const file = sonarIssueFile(source, projectKey);
  const line = source.line;
  const location = `${file}${line !== undefined && line !== null && String(line) !== '' ? `:${line}` : ''}`;
  const message = source.message ? String(source.message) : '';
  let text = `[${severity}] ${rule} ${location}`.trim();
  if (message) text += ` — ${message}`;
  if (isKnownSonarIssue(source, projectKey)) text += ` — ${KNOWN_SONAR_TAG}`;
  return text;
}
