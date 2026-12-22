/**
 * All verdict values.
 */
export const VERDICTS = ['fixed', 'still-broken', 'unclear'];

/**
 * Non-verdict statuses (skipped or not checked).
 */
export const STATUSES = ['not-replayable', 'not-checked'];

/**
 * Normalise text for comparison: CRLF/CR to LF and trim ends; null -> ''.
 * @param {string|null|undefined} s
 * @returns {string}
 */
export function normalize(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

/**
 * Compute the deterministic verdict for one issue.
 * @param {{output: string|null, expected: string|null, secondOutput: string|null}} issue
 * @param {{output: string, secondOutput?: string|null, error?: string|null}|null} replay
 * @returns {{verdict: string, reason: string, message?: string}}
 */
export function computeVerdict({ output, expected, secondOutput, replay } = {}) {
  if (replay && replay.error !== null && replay.error !== undefined && replay.error !== '') {
    const message = String(replay.error);
    return { verdict: 'unclear', reason: `error: ${message}`, message };
  }

  if (!replay) {
    return notReplayable('no replay input');
  }

  if (replay.output === null || replay.output === undefined) {
    return { verdict: 'unclear', reason: 'error: replay produced no output' };
  }

  const hasOutput = output !== null && output !== undefined;
  const hasExpected = expected !== null && expected !== undefined;
  if (!hasOutput && !hasExpected) {
    return notReplayable('no output or expected block');
  }
  if (!hasOutput) {
    return { verdict: 'unclear', reason: 'no reported output to compare' };
  }

  const O = normalize(output);
  const E = hasExpected ? normalize(expected) : null;
  const S = secondOutput === null || secondOutput === undefined ? null : normalize(secondOutput);
  const R = normalize(replay.output);
  const R2 = replay.secondOutput === null || replay.secondOutput === undefined ? R : normalize(replay.secondOutput);

  if (O !== null && R !== O && E !== null && R === E && R2 === R) {
    return { verdict: 'fixed', reason: 'replay matches expected and is stable' };
  }

  if (O !== null && R === O) {
    if (S !== null && R2 !== R) {
      return {
        verdict: 'still-broken',
        reason: 'output still matches original and formatting is not idempotent',
        unstable: true,
      };
    }
    return { verdict: 'still-broken', reason: 'output still matches original' };
  }

  if (S !== null && R2 !== R) {
    return { verdict: 'still-broken', reason: 'formatting is not idempotent', unstable: true };
  }

  return { verdict: 'unclear', reason: 'changed' };
}

function errorText(err) {
  if (err && typeof err === 'object' && 'message' in err) return String(err.message);
  return String(err);
}

/**
 * Enforce the reporter-version rule on a fixed verdict: a fix is only trusted
 * when the same replay reproduces the reporter's Output on the reporter's
 * Prettier version and gives Expected on latest.
 * @param {{verdict: string, reason?: string}|null|undefined} verdict
 * @param {object} [params]
 * @param {string|null} [params.output]
 * @param {string|null} [params.reporterVersion]
 * @param {{output?: string|null, error?: string|null}|null} [params.reporterReplay]
 * @param {unknown} [params.installError]
 * @returns {object}
 */
export function applyReporterVersionRule({
  verdict,
  output,
  reporterVersion,
  reporterReplay,
  installError,
} = {}) {
  if (!verdict || verdict.verdict !== 'fixed') return verdict;

  if (!reporterVersion) {
    return { ...verdict, verdict: 'unclear', reason: 'reporter version unknown' };
  }

  if (installError) {
    return {
      ...verdict,
      verdict: 'unclear',
      reason: `could not install reporter version ${reporterVersion}: ${errorText(installError)}`,
    };
  }

  const hasError =
    !reporterReplay ||
    (reporterReplay.error !== null &&
      reporterReplay.error !== undefined &&
      reporterReplay.error !== '') ||
    reporterReplay.output === null ||
    reporterReplay.output === undefined ||
    normalize(reporterReplay.output) !== normalize(output);

  if (hasError) {
    return {
      ...verdict,
      verdict: 'unclear',
      reason: `did not reproduce on reporter's version ${reporterVersion}`,
    };
  }

  return { ...verdict, reporterVersion };
}

/**
 * Status for an issue that cannot be replayed.
 * @param {string} reason
 * @returns {{status: 'not-replayable', reason: string}}
 */
export function notReplayable(reason) {
  return { status: 'not-replayable', reason };
}

/**
 * Status for an issue that could not be checked.
 * @param {string} reason
 * @returns {{status: 'not-checked', reason: string}}
 */
export function notChecked(reason) {
  return { status: 'not-checked', reason };
}
