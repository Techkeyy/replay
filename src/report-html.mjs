// Self-contained HTML for the short morning report: no scripts, no external requests.

const HOUR_MS = 3600000;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function percentOf(ms, spanStart, span) {
  if (!Number.isFinite(ms)) return 0;
  return clamp(((ms - spanStart) / span) * 100, 0, 100);
}

function durationLabel(ms) {
  const value = Math.max(0, Number(ms) || 0);
  if (value < 60000) return `${Math.max(1, Math.round(value / 1000))}s`;
  return `${Math.round(value / 60000)}m`;
}

function timelineMarkup(facts, esc) {
  const timeline = Array.isArray(facts.timeline) ? facts.timeline : [];
  const startedMs = Date.parse(facts.startedAt || '');
  const endedMs = Date.parse(facts.endedAt || '');
  const starts = timeline.map((item) => Number(item.startMs)).filter(Number.isFinite);
  const ends = timeline.map((item) => Number(item.endMs)).filter(Number.isFinite);
  const spanStart = Number.isFinite(startedMs)
    ? startedMs
    : starts.length > 0
      ? Math.min(...starts)
      : 0;
  let spanEnd = Number.isFinite(endedMs)
    ? endedMs
    : ends.length > 0
      ? Math.max(...ends)
      : spanStart;
  if (!(spanEnd > spanStart)) spanEnd = spanStart + 1;
  const span = spanEnd - spanStart;

  const blocks = timeline
    .map((item) => {
      const start = Number(item.startMs);
      const end = Number(item.endMs);
      const safeStart = Number.isFinite(start) ? start : spanStart;
      const safeEnd = Number.isFinite(end) ? Math.max(end, safeStart) : safeStart;
      const left = percentOf(safeStart, spanStart, span);
      const width = clamp(((safeEnd - safeStart) / span) * 100, 0, 100 - left);
      const outcome =
        item.outcome === 'passed' || item.outcome === 'withdrawn'
          ? item.outcome
          : 'thrown-away';
      const word =
        outcome === 'passed'
          ? 'passed'
          : outcome === 'withdrawn'
            ? 'withdrawn'
            : 'thrown away';
      const title = `#${item.n} — ${word} — ${durationLabel(safeEnd - safeStart)}`;
      return `<span class="timeline-block ${outcome}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(title)}"></span>`;
    })
    .join('\n');

  const hourMarks = [];
  let mark = Math.ceil(spanStart / HOUR_MS) * HOUR_MS;
  while (mark <= spanEnd && hourMarks.length < 48) {
    hourMarks.push(mark);
    mark += HOUR_MS;
  }
  if (hourMarks.length === 0) hourMarks.push(spanStart, spanEnd);
  const hourLabels = hourMarks
    .map((ms) => {
      const pct = percentOf(ms, spanStart, span);
      const shift = pct < 7 ? 0 : pct > 93 ? -100 : -50;
      const label = new Date(ms).toISOString().slice(11, 16);
      return `<span class="hour-label" style="left:${pct.toFixed(2)}%;transform:translateX(${shift}%)">${esc(label)}</span>`;
    })
    .join('\n');

  const restartMarks = (Array.isArray(facts.restartDetails) ? facts.restartDetails : [])
    .map((restart) => {
      const killedMs = Number.isFinite(Number(restart.killedAtMs))
        ? Number(restart.killedAtMs)
        : Date.parse(restart.at || '');
      const base = Number.isFinite(killedMs) ? killedMs : spanStart;
      const pct = percentOf(base, spanStart, span);
      const shift = pct < 25 ? 0 : pct > 75 ? -100 : -50;
      const issue = restart.n === null || restart.n === undefined ? '' : ` #${restart.n}`;
      const where = restart.next ? ` at the ${restart.next}` : '';
      const detail = `${restart.time || ''} killed, resumed${issue}${where}`.trim();
      return `<span class="restart-mark" style="left:${pct.toFixed(2)}%;transform:translateX(${shift}%)" title="${esc(detail)}">⚡ killed, resumed</span>`;
    })
    .join('\n');

  const startLabel = new Date(spanStart).toISOString().slice(11, 16);
  const endLabel = new Date(spanEnd).toISOString().slice(11, 16);
  const darkBlocks = blocks === '' ? `<span class="timeline-empty">No fixes were tried.</span>` : '';
  return `
      <div class="timeline-wrap">
        <div class="timeline-title">Shift timeline</div>
        <div class="timeline" role="img" aria-label="Shift timeline from ${esc(startLabel)} to ${esc(endLabel)}">
          <div class="timeline-track">
            ${restartMarks}
            ${blocks}
            ${darkBlocks}
          </div>
          <div class="timeline-hours">${hourLabels}</div>
        </div>
        <ul class="legend" aria-label="Timeline legend">
          <li><span class="swatch passed" aria-hidden="true"></span>Passed</li>
          <li><span class="swatch thrown-away" aria-hidden="true"></span>Thrown away</li>
          <li><span class="swatch withdrawn" aria-hidden="true"></span>Withdrawn</li>
          <li><span class="bolt" aria-hidden="true">⚡</span>Killed, resumed</li>
        </ul>
      </div>`;
}

function issueAnchor(item, esc) {
  return `<a href="${esc(item.issueUrl)}">#${esc(item.n)}</a>`;
}

function prAnchor(url, esc) {
  return `<a href="${esc(url)}">PR</a>`;
}

function listHtml(items) {
  if (items.length === 0) return '';
  return `<ul class="lines">\n${items.map((item) => `  <li>${item}</li>`).join('\n')}\n</ul>`;
}

function statsHtml(stats, esc) {
  return `<div class="stats">\n${stats
    .map(
      (stat) =>
        `  <div class="stat"><div class="stat-value">${esc(stat.value)}</div><div class="stat-label">${esc(stat.label)}</div></div>`,
    )
    .join('\n')}\n</div>`;
}

function bestCatchHtml(items, esc) {
  if (items.length === 0) return '<p class="muted">None tonight.</p>';
  const lines = items.map((item) => {
    const parts = [issueAnchor(item, esc)];
    if (item.title) parts.push(`— ${esc(item.title)}`);
    if (item.prUrl) parts.push(`· ${prAnchor(item.prUrl, esc)}`);
    const rule = item.sonarRule
      ? ` · SonarQube rule <code>${esc(item.sonarRule)}</code>`
      : '';
    return `${parts.join(' ')} — SonarQube rejected the first fix, Tirion rewrote it, all gates passed${rule}.`;
  });
  return listHtml(lines);
}

function needsYouHtml(model, esc) {
  if (model.needsYou.length === 0) return '<p class="muted">Nothing needs you.</p>';
  const rows = model.needsYou
    .map((item) => {
      const pr = item.prUrl ? prAnchor(item.prUrl, esc) : 'none';
      return `  <tr><td>${issueAnchor(item, esc)} — ${esc(item.title)}</td><td class="num">${esc(item.testsText)}</td><td>${esc(item.sonar)}</td><td>${pr}</td></tr>`;
    })
    .join('\n');
  return `<div class="table-wrap"><table>\n  <thead><tr><th>Issue</th><th class="num">Tests passed</th><th>SonarQube</th><th>PR</th></tr></thead>\n  <tbody>\n${rows}\n  </tbody>\n</table></div>`;
}

function withdrawnHtml(model, esc) {
  if (model.withdrawn.length === 0) return '';
  const lines = model.withdrawn.map(
    (item) => `${issueAnchor(item, esc)} — ${esc(item.title)} — ${esc(item.reason)}`,
  );
  return `\n    <section class="section" id="withdrawn">\n      <h2>Passed, then pulled by a human</h2>\n      ${listHtml(lines)}\n    </section>`;
}

function thrownAwayHtml(model, esc) {
  if (model.thrownAway.length === 0) {
    return '<p class="muted">Nothing was thrown away tonight.</p>';
  }
  const rows = model.thrownAway
    .map((item) => {
      const patch = item.patchUrl
        ? `<a href="${esc(item.patchUrl)}">${esc(item.patchUrl)}</a>`
        : '—';
      return `  <tr><td>${issueAnchor(item, esc)} — ${esc(item.title)}</td><td>${esc(item.reason)}</td><td>${patch}</td></tr>`;
    })
    .join('\n');
  return `<div class="table-wrap"><table>\n  <thead><tr><th>Issue</th><th>Why</th><th>Patch</th></tr></thead>\n  <tbody>\n${rows}\n  </tbody>\n</table></div>`;
}

function fixedHtml(model, esc) {
  if (model.fixed.length === 0) return '<p class="muted">None.</p>';
  const lines = model.fixed.map((item) => `${issueAnchor(item, esc)} — ${esc(item.title)}`);
  return listHtml(lines);
}

/**
 * Render the short morning report HTML.
 * @param {object} model
 * @param {(value: unknown) => string} escapeHtml existing reporter escape helper
 * @returns {string}
 */
export function renderReportHtml(model, escapeHtml) {
  const esc =
    typeof escapeHtml === 'function'
      ? escapeHtml
      : (value) =>
          String(value ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;');
  const facts = model.facts || {};
  const limits = model.limits.map((limit) => `    <li>${esc(limit)}</li>`).join('\n');
  const wrong = model.whatWentWrong.map((line) => `      <li>${esc(line)}</li>`).join('\n');
  const title = `Night shift handover, ${model.night}`;
  const styles = `
    * { box-sizing: border-box; }
    html { background: #FBF7EF; }
    body { margin: 0; background: #FBF7EF; color: #161A2B; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.5; }
    a { color: #1D2F6F; text-decoration: underline; text-underline-offset: 2px; }
    .morning-band { background: linear-gradient(110deg, #0B1026 0%, #3B2A6B 38%, #F2785C 72%, #FFC857 100%); color: #FFFFFF; padding: 30px 0 28px; }
    .band-inner, main { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
    h1 { margin: 0 0 12px; color: #FFFFFF; font-family: Georgia, serif; font-weight: 700; font-size: clamp(1.9rem, 5vw, 3.1rem); line-height: 1.08; letter-spacing: -0.01em; }
    .intro { margin: 0 0 22px; max-width: 780px; font-size: 1.05rem; color: rgba(255,255,255,0.94); }
    .timeline-title { font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.82); margin-bottom: 5px; }
    .timeline-track { position: relative; height: 50px; border-radius: 8px; background: rgba(255,255,255,0.16); }
    .timeline-block { position: absolute; bottom: 6px; height: 26px; min-width: 4px; border-radius: 3px; }
    .timeline-block.passed, .swatch.passed { background: #2FBF71; }
    .timeline-block.thrown-away, .swatch.thrown-away { background: #E5484D; }
    .timeline-block.withdrawn, .swatch.withdrawn { background: #8B8FA3; }
    .restart-mark { position: absolute; top: 4px; white-space: nowrap; font-size: 0.68rem; font-weight: 700; color: #FFF7D6; }
    .timeline-empty { position: absolute; left: 10px; bottom: 13px; font-size: 0.8rem; color: rgba(255,255,255,0.85); }
    .timeline-hours { position: relative; height: 18px; margin-top: 3px; }
    .hour-label { position: absolute; top: 2px; white-space: nowrap; font-size: 0.7rem; color: rgba(255,255,255,0.82); font-variant-numeric: tabular-nums; }
    .legend { display: flex; flex-wrap: wrap; gap: 8px 18px; list-style: none; margin: 10px 0 0; padding: 0; font-size: 0.8rem; color: rgba(255,255,255,0.92); }
    .legend li { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { display: inline-block; width: 12px; height: 12px; border-radius: 3px; }
    .bolt { font-size: 0.85rem; }
    main { padding-top: 22px; padding-bottom: 44px; }
    .section { margin: 0 0 28px; }
    h2 { margin: 0 0 10px; font-size: 1.3rem; line-height: 1.2; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
    .stat { background: #FFFFFF; border: 1px solid #E5DDCC; border-radius: 8px; padding: 12px 14px; }
    .stat-value { font-size: 1.9rem; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }
    .stat-label { margin-top: 4px; font-size: 0.78rem; color: #4B5066; }
    .lines { list-style: none; margin: 0; padding: 0; }
    .lines li { margin: 0 0 7px; padding-left: 14px; position: relative; }
    .lines li::before { content: ""; position: absolute; left: 0; top: 0.62em; width: 5px; height: 5px; border-radius: 50%; background: #3B2A6B; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
    th, td { padding: 7px 9px; text-align: left; vertical-align: top; border-bottom: 1px solid #DDD4C2; overflow-wrap: anywhere; }
    thead th { border-bottom: 2px solid #BDB29C; font-size: 0.78rem; letter-spacing: 0.03em; text-transform: uppercase; color: #4B5066; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    th:not(:first-child), td:not(:first-child) { white-space: nowrap; overflow-wrap: normal; }
    .muted { color: #5C6074; }
    p { margin: 0 0 10px; }
    @media (max-width: 560px) {
      .morning-band { padding: 22px 0 20px; }
      .band-inner, main { padding-left: 15px; padding-right: 15px; }
      h2 { font-size: 1.15rem; }
      .stat-value { font-size: 1.55rem; }
      th, td { padding: 6px 7px; }
      table { font-size: 0.84rem; }
    }
    @media print {
      @page { margin: 12mm; }
      body { background: #FFFFFF; }
      .morning-band { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .stat, .section, tr { break-inside: avoid; }
      h2 { break-after: avoid; }
      thead { display: table-header-group; }
      a { color: #161A2B; }
    }`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${styles}
</style>
</head>
<body>
<header class="morning-band">
  <div class="band-inner">
    <h1>Night shift handover, ${esc(model.night)}</h1>
    <p class="intro">${esc(model.intro)}</p>${timelineMarkup(facts, esc)}
  </div>
</header>
<main>
  <section class="section" id="numbers">
    <h2>Numbers</h2>
    ${statsHtml(model.stats, esc)}
  </section>
  <section class="section" id="best-catch">
    <h2>Best catch</h2>
    ${bestCatchHtml(model.bestCatch, esc)}
  </section>
  <section class="section" id="needs-you">
    <h2>${esc(model.needsYouHeading)}</h2>
    ${needsYouHtml(model, esc)}
  </section>${withdrawnHtml(model, esc)}
  <section class="section" id="thrown-away">
    <h2>Thrown away</h2>
    ${thrownAwayHtml(model, esc)}
  </section>
  <section class="section" id="what-went-wrong">
    <h2>What went wrong</h2>
    <ul class="lines">
${wrong}
    </ul>
  </section>
  <section class="section" id="already-fixed">
    <h2>Already fixed, safe to close</h2>
    ${fixedHtml(model, esc)}
  </section>
  <section class="section" id="still-in-the-pile">
    <h2>Still in the pile</h2>
    <p>${esc(model.pileSummary)} Full details: <a href="${esc(model.fullReport)}">${esc(model.fullReport)}</a>.</p>
  </section>
  <section class="section" id="honest-limits">
    <h2>Honest limits</h2>
    <ul class="lines">
${limits}
    </ul>
  </section>
</main>
</body>
</html>
`;
}
