// Styles describe the drawing only. Values, evidence, chart type, names and
// measurement coordinates never come from a reference deck or style preset.
import { insist, color, validNumber } from './model.mjs';

export const appearanceModes = ['faithful', 'polished', 'template'];
const appearanceNums = {
  size: [3, 240],
  valueSize: [3, 240],
  legendSize: [3, 240],
  labelSize: [3, 240],
  titleSize: [3, 240],
  stroke: [0.1, 64],
  markerSize: [2, 100],
  gap: [0, 500],
  overlap: [-100, 100],
  angle: [-90, 90],
  rule: [0.05, 16],
  digits: [0, 8],
};
const appearanceEnums = {
  legend: ['t', 'b', 'l', 'r', 'none'],
  marker: ['none', 'circle', 'square', 'diamond', 'triangle', 'plus', 'x', 'star', 'dash'],
  grid: ['solid', 'dash', 'dot', 'none'],
  dash: ['solid', 'dash', 'dot', 'dashDot', 'lgDash'],
  titleAlign: ['left', 'center', 'right'],
  unit: ['', '%', '$', 'k', 'K', 'M', 'B', '$k', '$K', '$M', '$B'],
};
const appearanceTones = [
  'text',
  'valueText',
  'legendText',
  'labelText',
  'titleText',
  'gridColor',
  'categoryColor',
  'axisColor',
  'background',
  'plotColor',
];
const appearanceFlags = [
  'bold',
  'titleBold',
  'centered',
  'high',
  'ticks',
  'categoryTicks',
  'axisLine',
  'categoryLine',
  'hasTitle',
  'comma',
];
export function faceAllowed(face) {
  return (
    typeof face === 'string' &&
    face.trim() === face &&
    /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,55}$/u.test(face)
  );
}
function appearancePart(raw, source) {
  insist(raw && typeof raw === 'object' && !Array.isArray(raw), 'Choose a chart appearance.');
  const part = {};
  for (const [key, v] of Object.entries(raw)) {
    if (Object.hasOwn(appearanceNums, key)) {
      const [lo, hi] = appearanceNums[key];
      insist(
        Number.isFinite(v) &&
          v >= lo &&
          v <= hi &&
          (!['gap', 'overlap', 'digits'].includes(key) || Number.isInteger(v)),
        'Check style.' + key + '.',
      );
    } else if (Object.hasOwn(appearanceEnums, key)) {
      insist(appearanceEnums[key].includes(v), 'Check style.' + key + '.');
    } else if (appearanceTones.includes(key)) {
      part[key] = color(v, key);
      continue;
    } else if (appearanceFlags.includes(key)) {
      insist(typeof v === 'boolean', 'Check style.' + key + '.');
    } else if (key === 'font' || key === 'titleFont') {
      insist(faceAllowed(v), 'Use a font family name, such as Arial.');
    } else if (key === 'scale' && source !== 'template') {
      if (v === 'auto' && source === 'override') {
        part.scale = 'auto';
        continue;
      }
      insist(
        Array.isArray(v) &&
          v.length === 3 &&
          v.every(validNumber) &&
          v[1] > v[0] &&
          v[2] > 0 &&
          (v[1] - v[0]) / v[2] <= 100 &&
          (v[1] - v[0]) / v[2] >= 0.9999,
        'Use [minimum, maximum, step] with 1–100 intervals.',
      );
      part.scale = [...v];
      continue;
    } else if (key === 'colors' && (source === 'template' || source === 'override')) {
      insist(Array.isArray(v) && v.length >= 1 && v.length <= 12, 'Check template colors.');
      part.colors = v.map((x) => color(x, 'Template color'));
      continue;
    } else if (key === 'reference' && source === 'template') {
      insist(
        typeof v === 'string' && /^(?:theme|[1-9]\d{0,4}:[1-9]\d{0,9})$/.test(v),
        'Invalid chart reference.',
      );
    } else if (key === 'kind' && source !== 'override') {
      insist(['line', 'bar', 'column', 'scatter', 'theme'].includes(v), 'Invalid chart style kind.');
    } else if ((key === 'width' || key === 'height') && source === 'image') {
      insist(Number.isInteger(v) && v >= 24 && v <= 12000, 'Invalid source dimensions.');
    } else if (key === 'plot' && source === 'image') {
      insist(
        Array.isArray(v) &&
          v.length === 4 &&
          v.every((x) => Number.isFinite(x) && x >= 0 && x <= 1) &&
          v[2] - v[0] >= 0.04 &&
          v[3] - v[1] >= 0.04,
        'Invalid plot layout.',
      );
      part.plot = [...v];
      continue;
    } else if (key === 'fontConfidence' && source === 'image') {
      insist(['weak', 'fair', 'strong'].includes(v), 'Invalid font evidence.');
    } else if (key === 'legendAt' && source === 'image') {
      insist(Number.isFinite(v) && v > 0 && v < 1, 'Invalid legend position.');
    } else if (key === 'titleCenter' && source === 'image') {
      insist(Number.isFinite(v) && v > 0 && v < 0.6, 'Invalid title location.');
    } else if (key === 'inset' && source === 'image') {
      insist(
        Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && n >= 0 && n <= 0.12),
        'Invalid chart inset.',
      );
      part.inset = [...v];
      continue;
    } else {
      throw Error('Unknown ' + source + ' style setting.');
    }
    part[key] = v;
  }
  if (source === 'image')
    insist(
      part.width && part.height && part.kind && part.kind !== 'theme',
      'Missing image style measurements.',
    );
  if (source === 'template')
    insist(
      part.colors?.length && part.font && part.reference && part.kind,
      'Select a PowerPoint theme or reference chart.',
    );
  return part;
}
export function normalizeAppearance(raw) {
  insist(
    raw && typeof raw === 'object' && !Array.isArray(raw) && appearanceModes.includes(raw.mode),
    'Choose faithful, polished or template.',
  );
  const result = { mode: raw.mode };
  for (const k of Object.keys(raw))
    insist(['mode', 'image', 'template', 'override'].includes(k), 'Unknown style field.');
  for (const k of ['image', 'template', 'override'])
    if (raw[k] !== undefined) result[k] = appearancePart(raw[k], k);
  if (raw.mode === 'faithful')
    insist(result.image, 'Faithful needs a measured image. Read the picture again.');
  if (raw.mode === 'template') insist(result.template, 'Choose a template presentation.');
  return result;
}
export function switchStyle(spec, mode, reference, override) {
  const style = { ...(spec.style || {}), mode };
  if (reference) style.template = reference;
  if (mode !== spec.style?.mode || reference) {
    const show = style.override?.hasTitle;
    if (show === undefined) delete style.override;
    else style.override = { hasTitle: show };
  }
  if (override) style.override = override;
  return { ...spec, style: normalizeAppearance(style) };
}
export function styleBounds(spec) {
  if (spec.stacked === 'percent') return [0, 1];
  if (spec.stacked) {
    const sums = spec.labels.map((_, i) => {
      let up = 0,
        down = 0;
      for (const s of spec.series) {
        const v = s.values[i] ?? 0;
        if (v < 0) down += v;
        else up += v;
      }
      return [down, up];
    });
    return [Math.min(...sums.map((a) => a[0])), Math.max(...sums.map((a) => a[1]))];
  }
  const numbers = spec.series.flatMap((s) => s.values).filter(Number.isFinite);
  return [Math.min(...numbers), Math.max(...numbers)];
}
// A changed value must never be clipped by the screenshot's old display scale.
// Grow on the same tick lattice, or give control back to Office on a large edit.
export function fitScale(request, spec) {
  if (!Array.isArray(request)) return null;
  const [a, b, d] = request;
  const [lo, hi] = styleBounds(spec);
  const left = a - Math.max(0, Math.ceil((a - lo) / d - 1e-9)) * d;
  const right = b + Math.max(0, Math.ceil((hi - b) / d - 1e-9)) * d;
  if (
    !Number.isFinite(left + right) ||
    right <= left ||
    (right - left) / d > 100 ||
    Math.abs(left / d) > 1e12 ||
    Math.abs(right / d) > 1e12
  )
    return null;
  const round = (x) => Number(x.toPrecision(13));
  return [round(left), round(right), round(d)];
}
export function chartAppearance(spec, box = {}) {
  const raw = spec.style;
  const mode = raw?.mode ?? 'polished',
    image = raw?.image;
  const faithful = mode === 'faithful',
    template = mode === 'template';
  const compatible = faithful && image.kind === spec.kind;
  const bar = spec.kind === 'bar',
    line = spec.kind === 'line',
    xy = spec.kind === 'scatter';
  const scalePx = faithful
    ? Math.min((box.width || 882) / image.width, (box.height || 376) / image.height)
    : 1;
  const family = template ? raw.template : faithful ? image : {};
  const f = (n, def) => (n != null ? n * scalePx : def);
  const main = f(family.size, spec.labels.length > 14 ? 10.5 : 13);
  const dense = spec.labels.length > 32;
  const same = template && family.kind === spec.kind;
  const override = raw?.override || {};
  const suggested = compatible ? image.scale : null;
  const range = override.scale ?? suggested;
  const actual = fitScale(range, spec);
  const derived = {
    mode,
    hasTitle: !!image?.hasTitle,
    font: family.font || 'Calibri',
    bold: family.bold || false,
    text: family.text || '#47566B',
    valueText: family.valueText || family.text || '#47566B',
    legendText: family.legendText || family.text || '#47566B',
    labelText: family.labelText || family.text || '#47566B',
    titleText: family.titleText || family.text || '#183759',
    titleFont: family.titleFont || family.font || 'Calibri',
    titleBold: family.titleBold ?? true,
    titleAlign: family.titleAlign || 'center',
    titleSize: f(family.titleSize, 15),
    size: main,
    valueSize: f(family.valueSize, family.size != null ? main : 12.5),
    legendSize: f(family.legendSize, family.size != null ? main : 13.5),
    labelSize: f(family.labelSize, family.size != null ? main : 11),
    centered: line && (compatible || same) ? (family.centered ?? false) : false,
    high: compatible || same ? !!family.high : false,
    gap: family.gap ?? 65,
    overlap: spec.stacked ? 100 : (family.overlap ?? -12),
    marker: xy
      ? family.marker || 'circle'
      : line
        ? (family.marker ?? (dense ? 'none' : 'circle'))
        : 'none',
    stroke: f(family.stroke, 2.64),
    markerSize: f(family.markerSize, xy ? 7 : 6),
    dash: family.dash || 'solid',
    grid: family.grid || 'solid',
    gridColor: family.gridColor || '#DFE5EC',
    rule: f(family.rule, 0.65),
    axisLine: family.axisLine ?? false,
    categoryLine: family.categoryLine ?? true,
    categoryColor: family.categoryColor || '#C4CDD8',
    axisColor: family.axisColor || '#65758B',
    ticks: !!family.ticks,
    categoryTicks: !!family.categoryTicks,
    angle: compatible || same ? (family.angle ?? 0) : 0,
    legend:
      spec.showLegend === false
        ? 'none'
        : family.legend === 'none' && template && spec.series.length > 1
          ? 'b'
          : family.legend || 'b',
    background: family.background,
    plotColor: family.plotColor,
    ...override,
  };
  if (override.font && !override.titleFont) derived.titleFont = override.font;
  if (override.size)
    for (const key of ['valueSize', 'legendSize', 'labelSize'])
      if (!override[key]) derived[key] = override.size;
  if (spec.stacked) derived.overlap = 100;
  // Moving a legend or growing the type needs a fresh text layout. Let the
  // Office renderer allocate space rather than covering the plot with a key.
  const reflow =
    compatible &&
    ((override.hasTitle && !image.hasTitle) ||
      (override.legend != null && override.legend !== (image.legend || 'b')) ||
      (override.size != null && override.size > main * 1.1) ||
      (override.angle != null && override.angle !== (image.angle || 0)) ||
      (override.high != null && override.high !== !!image.high));
  if (xy && derived.marker === 'none') derived.marker = 'circle';
  const bound = (n, a, b) => Math.max(a, Math.min(n, b));
  for (const key of ['size', 'titleSize', 'valueSize', 'labelSize', 'legendSize'])
    derived[key] = Math.round(bound(derived[key], 5, 64) * 100) / 100;
  derived.rule = bound(derived.rule, 0.18, 6);
  derived.stroke = bound(derived.stroke, 0.35, 16);
  derived.markerSize = Math.round(bound(derived.markerSize, 2, 72));
  const colors = override.colors || (template ? raw.template.colors : null);
  derived.series = spec.series.map((s, i) => {
    if (!colors) return s;
    const ink = colors[i % colors.length];
    const out = { ...s, color: ink };
    if (s.pointColors) {
      const distinct = [...new Set(s.pointColors)];
      out.pointColors = s.pointColors.map((x) => colors[distinct.indexOf(x) % colors.length]);
    }
    return out;
  });
  derived.scale = actual;
  derived.expanded = Array.isArray(range) && (!actual || actual[0] < range[0] || actual[1] > range[1]);
  derived.request = Array.isArray(range) ? range : null;
  const pct = spec.stacked === 'percent' || spec.series.every((s) => s.format);
  derived.unit = pct ? '%' : compatible && image.unit !== '%' ? image.unit || '' : '';
  const decimals = actual
    ? Math.max(
        ...actual.map((x) => {
          const v = x * (pct ? 100 : 1);
          for (let i = 0; i <= 8; i++) if (Math.abs(v - Number(v.toFixed(i))) < 1e-8) return i;
          return 8;
        }),
      )
    : 0;
  derived.digits = Math.max(decimals, compatible ? image.digits || 0 : 0);
  derived.comma = compatible && image.comma;
  // Keep original plot proportions only when there is space to display the labels.
  // Excel's workbook chart has a separate title and a different aspect ratio.
  if (compatible && image.plot && !box.excel && !xy && !spec.dates && !reflow) {
    const [l, t, r, b] = image.plot;
    if (r - l > 0.24 && b - t > 0.19) {
      const top = box.caption ? Math.max(t, Math.min(0.28, (box.caption + 5) / (box.height || 376))) : t;
      if (b - top >= 0.19) derived.plot = [l, top, r, b];
    }
  }
  if (derived.plot && image.legendAt && derived.legend === image.legend && !box.caption)
    derived.legendAt = image.legendAt;
  return derived;
}
