// Shared model for the terminal, browser preview, XLSX and native PowerPoint chart.
import { normalizeAppearance } from './appearance.mjs';
export const palette = [
  '#1357DA',
  '#EA622D',
  '#07856E',
  '#8954C4',
  '#AF3845',
  '#B77A09',
  '#187D9D',
  '#3F4C62',
  '#257043',
  '#9F5DA9',
  '#C04B73',
  '#4969B5',
];
export const kinds = ['column', 'bar', 'line', 'scatter'];
export const origins = ['source', 'label', 'estimate', 'manual', 'missing', 'cache', 'cell'];
export const originText = {
  source: 'Source data',
  label: 'Printed label',
  estimate: 'Pixel estimate',
  manual: 'Manual edit',
  missing: 'Missing',
  cache: 'Saved chart value',
  cell: 'Embedded workbook cell',
};
export const MAX_ROWS = 500;
export const MAX_SERIES = 12;
export const SCAN_LIMIT = 8;
export const percentFormats = ['0%', '0.0%', '0.00%', '0.000%', '0.0000%'];

export function parsePercent(value, description) {
  const raw = String(value)
    .trim()
    .replace(/[%％]$/, '')
    .trim()
    .replace(/^−/, '-');
  insist(/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw), `Check ${description}. Use percentages like 12.5%.`);
  return parseNumber(raw + 'e-2', description);
}
export function displayValue(v, series) {
  if (v === null || !series.format) return v;
  const s = Number((v * 100).toPrecision(15));
  return String(s) + '%';
}

export function insist(condition, message) {
  if (!condition) throw new Error(message);
}

export function plain(value, name, limit = 128) {
  insist(
    typeof value === 'string' && value.trim().length && [...value].length <= limit,
    `${name} needs 1–${limit} characters.`
  );
  insist(
    !/[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u.test(value),
    `Remove control characters from ${name}.`
  );
  return value.trim();
}

export function validNumber(value) {
  return Number.isFinite(value) && Math.abs(value) <= 1e14 && (value === 0 || Math.abs(value) >= 1e-100);
}

// Excel's two calendars use an offset of 1,462 days. The fictional
// 29 February 1900 has no ISO equivalent, so never shift it silently.
const dayMs = 86400000;
export function serialToISO(value, system) {
  insist(
    [1900, 1904].includes(system) &&
      Number.isInteger(value) &&
      value < 3000000 &&
      (system === 1904 ? value >= 0 : value >= 1 && value !== 60),
    'Use whole calendar dates. Excel day 60 in 1900 is invalid.'
  );
  const date = new Date(
    (system === 1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, value < 60 ? 31 : 30)) + value * dayMs
  );
  insist(date.getUTCFullYear() <= 9999, 'Date exceeds the Excel calendar.');
  return date.toISOString().slice(0, 10);
}
export function isoToSerial(value, system) {
  insist(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value), 'Use YYYY-MM-DD date labels.');
  const time = Date.parse(value + 'T00:00:00Z');
  const base =
    system === 1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, time < Date.UTC(1900, 2, 1) ? 31 : 30);
  const serial = (time - base) / dayMs;
  insist(serialToISO(serial, system) === value, 'Invalid calendar date.');
  return serial;
}
export function dateStyle(code) {
  // Require a recognizable date format. Never infer calendar dates from magnitude.
  const s = String(code)
    .toLowerCase()
    .replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return !/[hs%]/.test(s) && ((/y/.test(s) && /[md]/.test(s)) || (/d/.test(s) && /m/.test(s)));
}

export function color(value, name = 'Series color') {
  insist(
    typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    `${name} must be a six-digit hex color like #1287A6.`
  );
  return value.toUpperCase();
}

export function parseNumber(input, description) {
  const s = String(input).trim().replace(/^−/, '-');
  const zeroLost = Number(s) === 0 && /[1-9]/.test(s.split(/[Ee]/, 1)[0]);
  insist(
    !zeroLost && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(s) && validNumber(Number(s)),
    `Check ${description}. Use a number with a decimal point, without units or thousands separators.`
  );
  return Number(s);
}

export function normalize(raw) {
  insist(raw && typeof raw === 'object' && !Array.isArray(raw), 'Expected a chart object.');
  const { kind, labels, series } = raw;
  if (raw.stacked !== undefined)
    insist(
      [true, false, 'percent'].includes(raw.stacked) &&
        (!raw.stacked || ['column', 'bar'].includes(kind)),
      'Stacking requires a column or bar chart.'
    );
  if (raw.dates !== undefined) {
    insist(
      raw.dates &&
        [1900, 1904].includes(raw.dates.system) &&
        ['calendar', 'category'].includes(raw.dates.scale) &&
        kind !== 'scatter',
      'Use the original calendar or category date scale.'
    );
  }
  insist(kinds.includes(kind), `Choose a chart type from ${kinds.join(', ')}.`);
  insist(
    Array.isArray(labels) && labels.length >= 1 && labels.length <= MAX_ROWS,
    `Provide 1–${MAX_ROWS} categories or x values.`
  );
  const x = labels.map((v, i) => {
    if (kind === 'scatter') {
      insist(validNumber(v), `X value ${i + 1} must be numeric for scatter plots.`);
      return v;
    }
    if (raw.dates) isoToSerial(v, raw.dates.system);
    return plain(v, `Label ${i + 1}`, 80);
  });
  insist(
    Array.isArray(series) && series.length && series.length <= MAX_SERIES,
    `Provide 1–${MAX_SERIES} series.`
  );
  const y = series.map((s, i) => {
    const name = plain(s?.name, `Series ${i + 1}`, 80);
    insist(
      Array.isArray(s.values) && s.values.length === x.length,
      `${name} needs exactly ${x.length} values. Use null for gaps.`
    );
    if (s.origins !== undefined)
      insist(Array.isArray(s.origins) && s.origins.length === x.length, `Check origins for ${name}.`);
    if (s.origin !== undefined) insist(origins.includes(s.origin), `Unknown origin for ${name}.`);
    const evidence = s.values.map((v, j) => {
      const tag = s.origins ? s.origins[j] : v === null ? 'missing' : s.origin || raw.origin;
      insist(
        origins.includes(tag),
        `Mark ${name}, row ${j + 1} as source, label, estimate, manual, cache, cell or missing.`
      );
      insist(
        v === null ? tag === 'missing' : tag !== 'missing' && validNumber(v),
        `Check ${name}, row ${j + 1}. Only a missing value can be null.`
      );
      return tag;
    });
    insist(
      s.values.some((v) => v !== null),
      `${name} has no observations. Check the color, scale and plot edges.`
    );
    if (s.pointColors !== undefined)
      insist(
        Array.isArray(s.pointColors) && s.pointColors.length === x.length,
        'Give one color per bar.'
      );
    // Both automatic and hand-calibrated readings have an immutable
    // measurement. A later value change needs its own evidence label.
    if (Array.isArray(raw.scan?.traces?.[i])) {
      for (let j = 0; j < x.length; j++) {
        const measured = raw.scan.traces[i][j]?.measured;
        if (evidence[j] === 'estimate' && Number.isFinite(measured) && s.values[j] !== measured)
          evidence[j] = 'manual';
      }
    }
    if (s.format !== undefined)
      insist(percentFormats.includes(s.format), 'Unrecognized percentage format.');
    return {
      name,
      color: color(s.color ?? palette[i]),
      values: [...s.values],
      origins: evidence,
      ...(s.pointColors ? { pointColors: s.pointColors.map((c) => color(c, 'Point color')) } : {}),
      ...(s.format ? { format: s.format } : {}),
    };
  });
  insist(
    new Set(y.map((s) => s.name.toLowerCase())).size === y.length,
    'Give each series a distinct name.'
  );
  const spec = {
    title: plain(raw.title, 'Title', 96),
    kind,
    axis: plain(raw.axis ?? (kind === 'scatter' ? 'X' : 'Category'), 'X header', 60),
    unit: raw.unit ? plain(raw.unit, 'Unit', 28) : '',
    source: plain(raw.source, 'Source note', 150),
    labels: x,
    series: y,
  };
  // Keep the calibration record with a saved scan, independent of later table edits.
  if (raw.stacked === 'percent') {
    insist(
      y.every((s) => s.values.every((v) => v !== null && v >= 0)) &&
        x.every((_, i) => y.some((s) => s.values[i] > 0)),
      'Percentage stacks need complete nonnegative data and a positive total per category.'
    );
  }
  if (raw.stacked) spec.stacked = raw.stacked;
  for (const k of ['showLegend', 'showValues'])
    if (raw[k] !== undefined) insist(typeof raw[k] === 'boolean', k + ' must be a boolean.');
  if (raw.showLegend === false) spec.showLegend = false;
  if (raw.style !== undefined) spec.style = normalizeAppearance(raw.style);
  if (raw.showValues && !spec.stacked) spec.showValues = true;
  if (raw.dates) {
    if (raw.dates.scale === 'calendar')
      insist(
        x.every((v, i) => !i || x[i - 1] < v),
        'Calendar dates must increase in time order.'
      );
    spec.dates = { system: raw.dates.system, scale: raw.dates.scale };
  }
  if (raw.scan !== undefined) {
    insist(
      raw.scan &&
        typeof raw.scan === 'object' &&
        !Array.isArray(raw.scan) &&
        JSON.stringify(raw.scan).length < 1000000,
      'Invalid scan record.'
    );
    spec.scan = raw.scan;
  }
  return spec;
}

export function counts(spec) {
  const n = { source: 0, label: 0, estimate: 0, manual: 0, missing: 0 };
  for (const s of spec.series) for (const origin of s.origins) n[origin] = (n[origin] ?? 0) + 1;
  return n;
}

export function caveat(spec) {
  const { estimate, missing, label, source, manual, cache, cell } = counts(spec);
  const warnings = [];
  if (cell) warnings.push('Embedded workbook cells');
  if (cache) warnings.push('Saved chart values');
  if (estimate) warnings.push(`${estimate} estimate${estimate === 1 ? '' : 's'} from image`);
  if (missing) warnings.push(`${missing} gap${missing === 1 ? '' : 's'}`);
  if (manual) warnings.push(`${manual} manual edit${manual === 1 ? '' : 's'}`);
  if (!warnings.length && label)
    warnings.push(source ? 'Source data + printed labels' : 'From printed labels');
  return warnings.join('  ·  ');
}

// RFC 4180 style quoting. Deliberately reject partial row parses and ambiguous numbers.
export function parseTable(text) {
  text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const delim = text.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [],
    field = '',
    quoted = false,
    closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = i === text.length ? '\n' : text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === delim || ch === '\n') {
      row.push(field.trim());
      field = '';
      closed = false;
      if (ch === '\n') {
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
        insist(rows.length <= MAX_ROWS + 1, `At most ${MAX_ROWS} data rows are supported.`);
      } else insist(row.length <= MAX_SERIES, `At most ${MAX_SERIES} series are supported.`);
    } else if (ch === '"' && field === '' && !closed) quoted = true;
    else {
      insist(!closed && ch !== '"', `Malformed quotes in row ${rows.length + 1}.`);
      field += ch;
    }
  }
  insist(
    !quoted && rows.length >= 2 && rows[0].length >= 2,
    'Paste a header and at least one row with two columns. Use commas or tabs.'
  );
  rows.forEach((r, i) =>
    insist(
      r.length === rows[0].length,
      `Row ${i + 1} has ${r.length} cells. Expected ${rows[0].length}.`
    )
  );
  return rows;
}

export function fromTable(text, settings = {}) {
  insist(
    settings.origin === undefined || ['source', 'label', 'estimate'].includes(settings.origin),
    'For a table, use source, label or estimate. Keep per-cell origins in chart JSON.'
  );
  const [header, ...rows] = parseTable(text);
  const kind = settings.kind ?? 'column';
  const labels = rows.map((r, i) =>
    kind === 'scatter' ? parseNumber(r[0], `x at row ${i + 2}`) : r[0]
  );
  const filled = rows.flatMap((row) => row.slice(1)).filter(Boolean);
  const percent = filled.some((s) => /[%％]$/.test(s));
  if (percent)
    insist(
      filled.every((s) => /[%％]$/.test(s)),
      'Mixed units. Put a % on every percentage, including zero, or use a table of plain numbers.'
    );
  const series = header.slice(1).map((name, j) => {
    const places = Math.max(
      0,
      ...rows.map((r) => (r[j + 1].match(/\.(\d+)\s*[%％]$/)?.[1] || '').length)
    );
    if (percent) insist(places <= 4, 'Use up to four decimal places before the percent sign.');
    const parse = percent ? parsePercent : parseNumber;
    return {
      name,
      origin: settings.origin ?? 'source',
      values: rows.map((r, i) => (r[j + 1] === '' ? null : parse(r[j + 1], `${name} at row ${i + 2}`))),
      ...(percent ? { format: percentFormats[places] } : {}),
    };
  });
  return normalize({
    kind,
    title: settings.title,
    source: settings.source,
    unit: settings.unit,
    labels,
    axis: header[0] || 'Category',
    series,
  });
}

export function tableCSV(spec) {
  // Excel interprets several leading characters as formulas in CSV. Protect text cells only.
  const field = (v) => {
    if (typeof v === 'number') return String(v);
    const s = v == null ? '' : String(v);
    return '"' + (/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  };
  const data = [
    [spec.axis, ...spec.series.map((s) => s.name), ...spec.series.map((s) => s.name + ' · origin')],
  ];
  spec.labels.forEach((x, i) =>
    data.push([x, ...spec.series.map((s) => s.values[i]), ...spec.series.map((s) => s.origins[i])])
  );
  return '\ufeff' + data.map((r) => r.map(field).join(',')).join('\r\n') + '\r\n';
}

export function escapeXML(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
