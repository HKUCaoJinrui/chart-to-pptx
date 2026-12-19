// Match the Data sheet. Send only headers, categories and numbers to the
// clipboard. Workbook contents and per-cell evidence stay in the editor.
import {
  displayValue,
  insist,
  normalize,
  parseNumber,
  parsePercent,
  percentFormats,
  MAX_ROWS,
  MAX_SERIES,
} from './model.mjs';

function clipboardLabel(value) {
  if (typeof value === 'number') return String(value);
  // The model has already disallowed ASCII control characters. Quote
  // text which a spreadsheet might treat as a formula or a quoted cell.
  const text = String(value);
  insist(
    !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/u.test(text),
    'Download the Excel workbook to keep line breaks in labels.'
  );
  return /^[\s\p{Cf}]*[=+\-@＝＋－＠"']/u.test(text) ? "'" + text : text;
}
export function excelText(spec) {
  const data = [[clipboardLabel(spec.axis), ...spec.series.map((s) => clipboardLabel(s.name))]];
  spec.labels.forEach((x, i) =>
    data.push([clipboardLabel(x), ...spec.series.map((s) => displayValue(s.values[i], s) ?? '')])
  );
  return data.map((row) => row.join('\t')).join('\r\n') + '\r\n';
}

export function changeNumber(spec, i, j, raw, requirePercent = false, zh = false) {
  const series = spec.series[j],
    key = series.name + ' · ' + spec.labels[i];
  const text = raw.trim();
  const previous = series.values[i];
  if (text === String(displayValue(previous, series) ?? '')) return false;
  let v = null;
  if (text) {
    if (series.format) {
      insist(
        !requirePercent || /[%％]$/.test(text),
        zh ? '请在每个百分数后保留 %。' : 'Include % on every percentage, including zero.'
      );
      v = parsePercent(text, key);
      const places = (text.match(/\.(\d+)/)?.[1] || '').length;
      insist(
        places <= 4,
        zh ? '百分数请保留四位以内小数。' : 'Use up to four decimal places for percentages.'
      );
      if (places > percentFormats.indexOf(series.format)) series.format = percentFormats[places];
    } else v = parseNumber(text, key);
  }
  if (v === previous) return false;
  series.values[i] = v;
  series.origins[i] = v === null ? 'missing' : 'manual';
  return true;
}

// Either paste an entire named Data sheet in exactly the same order, or
// paste a rectangle of values at a specific cell. Never align by guessed names.
// Drop one clipboard row terminator only. Preserve interior blank rows.
export function previewEdits(spec, raw, start, transpose = false, zh = false) {
  const say = (en, cn) => (zh ? cn : en);
  insist(
    raw.length > 0 && raw.length <= 512000,
    say('Paste a smaller range of cells.', '请缩小粘贴范围。')
  );
  const lines = raw
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
    .split('\n');
  const limit = Math.max(MAX_ROWS, MAX_SERIES) + 1;
  const exceeds = say(
    'The values do not fit. Check the starting cell or switch rows and columns.',
    '数值超出范围。请检查起始单元格，或交换行列。'
  );
  insist(lines.length <= limit, exceeds);
  const rows = lines.map((line) => line.split('\t'));
  const w = rows[0].length,
    h = rows.length;
  insist(w <= limit && w * h <= (MAX_ROWS + 1) * (MAX_SERIES + 1), exceeds);
  insist(
    rows.every((row) => row.length === w),
    say('Copy a rectangular range from Excel.', '请从 Excel 中复制完整的矩形区域。')
  );
  const match = (v, item) => v === String(item) || v === clipboardLabel(item);
  const table = h === spec.labels.length + 1 && w === spec.series.length + 1 && !transpose;
  if (table) {
    insist(
      match(rows[0][0], spec.axis) &&
        spec.series.every((s, j) => match(rows[0][j + 1], s.name)) &&
        spec.labels.every((x, i) => match(rows[i + 1][0], x)),
      say(
        'The names or their order changed. Restore the headings and row order, or paste numbers only.',
        '名称或顺序有变化。请恢复表头及原来的行序，或只粘贴数值。'
      )
    );
  }
  const { i, j } = table ? { i: 0, j: 0 } : start;
  const n = (transpose ? w : h) - Number(table),
    m = (transpose ? h : w) - Number(table);
  insist(
    [i, j].every((q) => Number.isInteger(q) && q >= 0) &&
      i + n <= spec.labels.length &&
      j + m <= spec.series.length,
    exceeds
  );
  const next = structuredClone(spec),
    edits = [];
  let gaps = 0;
  for (let a = 0; a < n; a++)
    for (let b = 0; b < m; b++) {
      const cell = table ? rows[a + 1][b + 1] : transpose ? rows[b][a] : rows[a][b];
      if (!changeNumber(next, i + a, j + b, cell, true, zh)) continue;
      if (next.series[j + b].values[i + a] === null) gaps++;
      edits.push({ i: i + a, j: j + b });
    }
  return { next: normalize(next), edits, gaps, table };
}
