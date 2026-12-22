// Helpers for turning SonarQube failing gate conditions into actionable details.
import { stripProjectPrefix } from './sonar-issues.mjs';

const SONAR_FETCH_TIMEOUT_MS = 30000;

function sonarBase(config) {
  const base = String(config.sonarHost || 'https://sonarcloud.io');
  let end = base.length;
  while (end > 0 && base[end - 1] === '/') end -= 1;
  return base.slice(0, end);
}

function sonarHeaders(config) {
  const token = config.sonarToken || '';
  return {
    Authorization: `Basic ${Buffer.from(`${token}:`).toString('base64')}`,
  };
}

export function conditionComparatorSymbol(comparator) {
  const value = String(comparator ?? '').trim();
  switch (value.toUpperCase()) {
    case 'GT':
    case 'GREATER_THAN':
      return '>';
    case 'LT':
    case 'LESS_THAN':
      return '<';
    case 'GTE':
      return '>=';
    case 'LTE':
      return '<=';
    case 'EQ':
      return '=';
    case 'NE':
      return '!=';
    default:
      return value || '>';
  }
}

export function formatGateCondition(condition) {
  const source = condition && typeof condition === 'object' ? condition : {};
  const metricKey = source.metricKey !== undefined ? source.metricKey : 'condition';
  const actualValue = source.actualValue !== undefined ? source.actualValue : '?';
  const errorThreshold = source.errorThreshold !== undefined ? source.errorThreshold : '?';
  const comparator = conditionComparatorSymbol(source.comparator);
  return `${metricKey} ${actualValue} ${comparator} ${errorThreshold}`;
}

async function fetchSonarJson({ config, url, fetchImpl }) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: sonarHeaders(config),
      signal: AbortSignal.timeout(SONAR_FETCH_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  const ok =
    response && (response.ok === true || (response.ok === undefined && response.status === 200));
  if (!ok) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function measureValue(measure) {
  if (!measure || typeof measure !== 'object') return 0;
  let raw;
  if (Array.isArray(measure.periods) && measure.periods.length > 0 && measure.periods[0]) {
    raw = measure.periods[0].value;
  }
  if ((raw === undefined || raw === null) && measure.period && typeof measure.period === 'object') {
    raw = measure.period.value;
  }
  if (raw === undefined || raw === null) raw = measure.value;
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Fetch duplicated block groups for the files that add duplicated lines on a PR.
 * Fetch failures yield no blocks and never change the gate outcome.
 * @param {{config: object, prNumber: number, fetchImpl: Function}} params
 * @returns {Promise<Array<{file: string, from: number, to: number}>>}
 */
export async function fetchSonarDuplications({ config, prNumber, fetchImpl }) {
  const project = config.sonarProject;
  const treeUrl = `${sonarBase(config)}/api/measures/component_tree?component=${encodeURIComponent(project)}&pullRequest=${encodeURIComponent(String(prNumber))}&metricKeys=new_duplicated_lines&strategy=leaves&ps=500`;
  const tree = await fetchSonarJson({ config, url: treeUrl, fetchImpl });
  const components = Array.isArray(tree && tree.components) ? tree.components : [];
  const groups = [];
  for (const component of components) {
    if (!component || typeof component !== 'object' || !component.key) continue;
    const measures = Array.isArray(component.measures) ? component.measures : [];
    const measure = measures.find(
      (item) => item && String(item.metric) === 'new_duplicated_lines',
    );
    if (!(measureValue(measure) > 0)) continue;
    const duplicationsUrl = `${sonarBase(config)}/api/duplications/show?key=${encodeURIComponent(component.key)}&pullRequest=${encodeURIComponent(String(prNumber))}`;
    const data = await fetchSonarJson({ config, url: duplicationsUrl, fetchImpl });
    if (!data || !Array.isArray(data.duplications)) continue;
    const files = data.files && typeof data.files === 'object' ? data.files : {};
    for (const duplication of data.duplications) {
      const blocks = Array.isArray(duplication && duplication.blocks) ? duplication.blocks : [];
      for (const block of blocks) {
        if (!block || typeof block !== 'object') continue;
        const from = Number(block.from);
        const size = Number(block.size);
        if (!Number.isFinite(from) || !Number.isFinite(size) || size <= 0) continue;
        const ref = block._ref !== undefined && block._ref !== null ? String(block._ref) : null;
        const entry = ref !== null && files[ref] && typeof files[ref] === 'object' ? files[ref] : null;
        const rawName = entry ? entry.key ?? entry.name ?? component.key : component.key;
        groups.push({
          file: stripProjectPrefix(rawName, project),
          from,
          to: from + size - 1,
        });
      }
    }
  }
  return groups;
}
