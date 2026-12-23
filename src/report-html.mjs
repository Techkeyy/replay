// The morning report as one self-contained page: a TV that plays the night back, then plain lists.
// Styles, the player script and the fonts are read from src/report-page and written into the page,
// so it opens from disk and makes no external requests.
import fs from 'node:fs';

const PAGE_DIR = new URL('./report-page/', import.meta.url);
const FONTS = [
  ['Figtree', '300 900', 'figtree-latin-wght-normal.woff2'],
  ['IBM Plex Mono', '600', 'ibm-plex-mono-latin-600-normal.woff2'],
];
const OUTCOME_WORDS = {
  passed: 'passed',
  withdrawn: 'passed, then pulled by a human',
  'thrown-away': 'thrown away',
};

function pageFile(name, encoding) {
  return fs.readFileSync(new URL(name, PAGE_DIR), encoding);
}

function fontFaces() {
  return FONTS.map(([family, weight, file]) => {
    const data = pageFile(`fonts/${file}`, 'base64');
    return `@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
  }).join('\n');
}

function escapeText(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function hhmm(ms) {
  return new Date(ms).toISOString().slice(11, 16);
}

function longDate(day) {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(day);
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function outcomeOf(item) {
  return Object.hasOwn(OUTCOME_WORDS, item.outcome) ? item.outcome : 'thrown-away';
}

/** Start and end of the shift, falling back to the first and last fix. */
function spanOf(facts, tapes) {
  const from = Date.parse(facts.startedAt || '');
  const to = Date.parse(facts.endedAt || '');
  const start = Number.isFinite(from) ? from : Math.min(...tapes.map((tape) => tape.startMs));
  const end = Number.isFinite(to) ? to : Math.max(...tapes.map((tape) => tape.endMs));
  if (!Number.isFinite(start)) return { start: 0, end: 1 };
  return { start, end: end > start ? end : start + 1 };
}

function tapesOf(model) {
  const titles = new Map(
    [...model.needsYou, ...model.withdrawn, ...model.thrownAway].map((item) => [item.n, item.title]),
  );
  const timeline = Array.isArray(model.facts?.timeline) ? model.facts.timeline : [];
  return timeline.map((item) => ({
    n: item.n,
    title: String(titles.get(item.n) || '').replaceAll('`', ''),
    outcome: outcomeOf(item),
    startMs: Number(item.startMs) || 0,
    endMs: Number(item.endMs) || 0,
  }));
}

function pageKit(esc) {
  const text = (value) => esc(value).replace(/`([^`]*)`/g, '<code>$1</code>');
  const link = (href, label) => `<a href="${esc(href)}">${label}</a>`;
  const issue = (item) => link(item.issueUrl, `#${esc(item.n)}`);
  return { esc, text, link, issue };
}

function restartLines(facts, { esc }) {
  const restarts = Array.isArray(facts.restartDetails) ? facts.restartDetails : [];
  return restarts
    .map((restart) => {
      const killed = Number(restart.killedAtMs) || Date.parse(restart.at || '') || 0;
      const issue = restart.n === null || restart.n === undefined ? '' : ` Picked up #${restart.n}`;
      const where = issue && restart.next ? ` at the ${restart.next}` : '';
      const back = `Back on at ${restart.resumedTime || restart.time || hhmm(killed)}.`;
      const line = `${back}${issue}${where}${issue ? ', where it left off.' : ''}`;
      return `<span hidden data-killed="${killed}">${esc(line)}</span>`;
    })
    .join('');
}

function tvHtml(model, tapes, kit) {
  const { esc } = kit;
  const { start, end } = spanOf(model.facts || {}, tapes);
  const thrown = tapes.filter((tape) => tape.outcome === 'thrown-away').length;
  return `<div class="tv">
        <div class="screen">
          <div class="screen-top"><span class="mode">STOP ■</span><span>${esc(longDate(model.night))}, UTC</span></div>
          <div class="clock">${hhmm(end)}</div>
          <p class="now">Shift over. The report is below.</p>
          <div class="screen-foot"><span class="passed-count">Passed ${tapes.length - thrown}</span><span class="thrown-count">Thrown away ${thrown}</span></div>
        </div>
        <div class="controls" hidden>
          <button class="play" type="button">Play</button>
          <div class="scrub"><input type="range" min="${start}" max="${end}" value="${end}" step="60000" aria-label="Time of night"></div>
        </div>
        ${restartLines(model.facts || {}, kit)}
      </div>`;
}

function shelfHtml(tapes, { esc }) {
  if (tapes.length === 0) return '<p class="intro">No fixes were tried.</p>';
  const items = tapes
    .map(
      (tape) =>
        `<a class="tape ${tape.outcome}" href="#i${esc(tape.n)}" data-start="${tape.startMs}" data-end="${tape.endMs}" title="${esc(`#${tape.n} ${tape.title}`.trim())}" aria-label="${esc(`#${tape.n}, ${OUTCOME_WORDS[tape.outcome]}`)}"><span>${esc(tape.n)}</span></a>`,
    )
    .join('\n      ');
  const count = (outcome) => tapes.filter((tape) => tape.outcome === outcome).length;
  const withdrawn = count('withdrawn');
  const pulled = withdrawn
    ? `\n      <li><span class="tape withdrawn" aria-hidden="true"></span>Passed, then pulled by a human: ${withdrawn}</li>`
    : '';
  return `<div class="shelf">
      ${items}
    </div>
    <ul class="legend">
      <li><span class="tape passed" aria-hidden="true"></span>Kept: ${count('passed')}</li>${pulled}
      <li><span class="tape thrown-away" aria-hidden="true"></span>Thrown away: ${count('thrown-away')}</li>
    </ul>`;
}

function statsHtml(stats, { esc }) {
  return stats
    .map(
      (stat) =>
        `<div class="stat"><div class="stat-value">${esc(stat.value)}</div><div class="stat-label">${esc(stat.label)}</div></div>`,
    )
    .join('\n    ');
}

function rowHtml(item, { text, issue }, { id = false, why = '', side = '', flag = '' } = {}) {
  const anchor = id ? ` id="i${text(item.n)}"` : '';
  const reason = why ? `<span class="why">${text(why)}</span>` : '';
  const end = side ? `<span class="side">${side}</span>` : '';
  return `<li${anchor}><span class="n">${issue(item)}</span><span class="what">${text(item.title)}${flag}${reason}</span>${end}</li>`;
}

function rowsHtml(rows, className = 'rows') {
  return `<ul class="${className}">\n      ${rows.join('\n      ')}\n    </ul>`;
}

/** Problems found after the night, from runs/<night>/corrections.json. */
function correctionsOf(model) {
  const known = new Map(model.needsYou.map((item) => [Number(item.n), item]));
  const items = (model.corrections?.items ?? [])
    .filter((entry) => known.has(Number(entry.n)))
    .map((entry) => ({ ...known.get(Number(entry.n)), ...entry, n: Number(entry.n) }));
  return {
    ...model.corrections,
    wrong: items.filter((item) => item.partial !== true),
    partial: items.filter((item) => item.partial === true),
  };
}

function correctionsHtml(corrections, standing, kit) {
  const { esc, text, link } = kit;
  const { wrong, partial } = corrections;
  if (wrong.length + partial.length === 0) return '';
  const row = (item) =>
    rowHtml(item, kit, { why: item.problem, side: item.prUrl ? link(item.prUrl, 'Pull request') : '' });
  const more = corrections.details
    ? ` ${link(corrections.details, 'How each one was found')}.`
    : '';
  const partly = partial.length
    ? `\n    <h3>${partial.length} more only fix part of the bug</h3>\n    ${rowsHtml(partial.map(row))}`
    : '';
  return `<section class="after" id="after">
    <h2>Update: ${wrong.length} of the ${standing} have a real problem</h2>
    <p class="lead">Added ${esc(longDate(corrections.date))}, after the shift. ${text(corrections.summary || '')}${more}</p>
    ${rowsHtml(wrong.map(row))}${partly}
  </section>`;
}

function catchHtml(model, corrections, kit) {
  if (model.bestCatch.length === 0) return '<p class="lead">None tonight.</p>';
  const flagged = new Set(corrections.wrong.map((item) => item.n));
  const rows = model.bestCatch.map((item) =>
    rowHtml(item, kit, {
      why: `SonarQube rejected the first fix${item.sonarRule ? ` (${item.sonarRule})` : ''}. Tirion rewrote it, and it passed everything.`,
      flag: flagged.has(item.n) ? '<span class="flag">Problem found later</span>' : '',
      side: item.prUrl ? kit.link(item.prUrl, 'Pull request') : '',
    }),
  );
  return rowsHtml(rows);
}

function needsYouHtml(model, corrections, kit) {
  if (model.needsYou.length === 0) return '<p class="lead">Nothing needs you.</p>';
  const flags = new Map([
    ...corrections.wrong.map((item) => [item.n, 'Has a problem']),
    ...corrections.partial.map((item) => [item.n, 'Fixes part of it']),
  ]);
  const rows = model.needsYou.map((item) => {
    const label = flags.get(item.n);
    const pr = item.prUrl ? kit.link(item.prUrl, 'Pull request') : 'no pull request';
    return rowHtml(item, kit, {
      id: true,
      flag: label ? `<span class="flag">${label}</span>` : '',
      side: `<span class="checks">${kit.esc(item.testsText)} tests, SonarQube ${kit.esc(item.sonar)}</span>${pr}`,
    });
  });
  return rowsHtml(rows);
}

function withdrawnHtml(model, kit) {
  if (model.withdrawn.length === 0) return '';
  const rows = model.withdrawn.map((item) => rowHtml(item, kit, { id: true, why: item.reason }));
  return `\n  <section class="section" id="withdrawn">
    <h2>Passed, then pulled by a human</h2>
    ${rowsHtml(rows)}
  </section>`;
}

function thrownAwayHtml(model, kit) {
  if (model.thrownAway.length === 0) return '<p class="lead">Nothing was thrown away tonight.</p>';
  const groups = Map.groupBy(model.thrownAway, (item) => item.reason);
  return [...groups]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([reason, items]) => {
      const rows = items.map((item) =>
        rowHtml(item, kit, {
          id: true,
          side: item.patchUrl ? kit.link(item.patchUrl, 'Saved patch') : '',
        }),
      );
      return `<h3>${kit.text(reason)}: ${items.length}</h3>\n    ${rowsHtml(rows)}`;
    })
    .join('\n    ');
}

function dotsHtml(lines, { text }) {
  return `<ul class="dots">\n      ${lines.map((line) => `<li>${text(line)}</li>`).join('\n      ')}\n    </ul>`;
}

/**
 * Render the short morning report HTML.
 * @param {object} model
 * @param {(value: unknown) => string} [escapeHtml] existing reporter escape helper
 * @returns {string}
 */
export function renderReportHtml(model, escapeHtml = escapeText) {
  const kit = pageKit(escapeHtml);
  const { esc, link } = kit;
  const tapes = tapesOf(model);
  const corrections = correctionsOf(model);
  const standing = model.needsYou.length;
  const update = corrections.wrong.length
    ? `\n        <p class="update"><strong>Update, ${esc(longDate(corrections.date))}:</strong> ${corrections.wrong.length} of those ${standing} turned out to have a real problem. ${link('#after', 'See which')}.</p>`
    : '';
  const fixed = model.fixed.length
    ? rowsHtml(model.fixed.map((item) => rowHtml(item, kit)), 'rows two')
    : '<p class="lead">None.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Night shift handover, ${esc(model.night)}</title>
<style>
${fontFaces()}
${pageFile('style.css', 'utf8')}</style>
</head>
<body>
<header class="hero">
  <div class="wrap">
    <p class="kicker">Replay. Night shift handover, ${esc(longDate(model.night))}</p>
    <div class="hero-grid">
      <div>
        <h1>Good morning.</h1>
        <p class="intro">${esc(model.intro)}</p>${update}
      </div>
      ${tvHtml(model, tapes, kit)}
    </div>
    ${shelfHtml(tapes, kit)}
  </div>
</header>
<section class="numbers" aria-label="Numbers">
  <div class="wrap stats" id="numbers">
    ${statsHtml(model.stats, kit)}
  </div>
</section>
<main class="wrap">
  ${correctionsHtml(corrections, standing, kit)}
  <section class="section" id="best-catch">
    <h2>Best catch</h2>
    ${catchHtml(model, corrections, kit)}
  </section>
  <section class="section" id="needs-you">
    <h2>${esc(model.needsYouHeading)}</h2>
    ${needsYouHtml(model, corrections, kit)}
  </section>${withdrawnHtml(model, kit)}
  <section class="section" id="thrown-away">
    <h2>Thrown away: ${model.thrownAway.length}</h2>
    ${thrownAwayHtml(model, kit)}
  </section>
  <section class="section" id="what-went-wrong">
    <h2>What went wrong</h2>
    ${dotsHtml(model.whatWentWrong, kit)}
  </section>
  <section class="section" id="already-fixed">
    <h2>Already fixed, safe to close</h2>
    ${fixed}
  </section>
  <section class="section" id="still-in-the-pile">
    <h2>Still in the pile</h2>
    <p>${esc(model.pileSummary)} ${link(model.fullReport, 'Full details')}.</p>
  </section>
  <section class="section" id="honest-limits">
    <h2>Honest limits</h2>
    ${dotsHtml(model.limits, kit)}
  </section>
</main>
<footer>
  <div class="wrap">Written by Replay from its own log. ${esc(corrections.footnote || '')}</div>
</footer>
<script>
${pageFile('player.js', 'utf8')}</script>
</body>
</html>
`;
}
