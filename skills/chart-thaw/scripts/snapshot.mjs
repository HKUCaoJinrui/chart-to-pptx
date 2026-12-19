// The CLI uses Python's XML parser. The editor uses DOMParser. Both send a
// compact, namespace-aware tree here. Formulas and link destinations stay out.
import {
  insist,
  normalize,
  parseNumber,
  MAX_ROWS,
  MAX_SERIES,
  percentFormats,
  serialToISO,
  dateStyle,
} from './model.mjs';

function nodes(node, tag) {
  return (node?.c || []).filter((n) => n.t === tag);
}
function single(node, tag, required = false) {
  const list = nodes(node, tag);
  insist(
    list.length <= 1 && (!required || list.length === 1),
    'Missing or duplicate chart field ' + tag + '.'
  );
  return list[0];
}
function allTags(node, out = []) {
  if (!node) return out;
  out.push(node);
  for (const child of node.c || []) allTags(child, out);
  return out;
}
function wholeNumber(raw, name, bound) {
  insist(/^\d+$/.test(raw) && Number(raw) < bound, 'Invalid ' + name + '.');
  return Number(raw);
}
function storedPoints(node, role, allowText, allowBlank, used) {
  const branches = (node.c || []).filter((n) =>
    ['c:strRef', 'c:numRef', 'c:strLit', 'c:numLit', 'c:multiLvlStrRef'].includes(n.t)
  );
  insist(branches.length === 1, 'Need a single saved range for ' + role + '.');
  const ref = branches[0];
  const levels = ref.t === 'c:multiLvlStrRef';
  insist(!levels || role === 'category', 'Only one-level category labels are supported.');
  const numeric = ref.t.startsWith('c:num');
  insist(numeric || allowText, 'The chart has no numeric values for ' + role + '.');
  const store = levels
    ? single(ref, 'c:multiLvlStrCache')
    : ref.t.endsWith('Ref')
      ? single(ref, numeric ? 'c:numCache' : 'c:strCache')
      : ref;
  insist(store, 'No saved values for ' + role + '. Use the workbook or trace an image.');
  used.push(...nodes(ref, 'c:f'));
  const n = wholeNumber(single(store, 'c:ptCount', true).a, 'point count', MAX_ROWS + 1);
  insist(n >= 1, 'The chart has an empty ' + role + ' range.');
  const rows = new Array(n).fill(null);
  const seen = new Set();
  if (levels) insist(nodes(store, 'c:lvl').length === 1, 'Use the source table for multi-level labels.');
  for (const pt of nodes(levels ? single(store, 'c:lvl') : store, 'c:pt')) {
    const idx = wholeNumber(pt.i, 'point index', n);
    insist(!seen.has(idx), 'Duplicate chart point at row ' + (idx + 1) + '.');
    seen.add(idx);
    const txt = (single(pt, 'c:v')?.v ?? '').trim();
    if (!txt) continue;
    if (numeric && txt === '#N/A' && allowBlank) continue;
    rows[idx] = numeric ? parseNumber(txt, role + ' at row ' + (idx + 1)) : txt;
  }
  insist(allowBlank || rows.every((v) => v !== null), 'Some ' + role + ' labels are missing.');
  return { rows, format: single(store, 'c:formatCode')?.v || '', numeric };
}
function snapshotTitle(doc, fallback) {
  const title = single(doc, 'c:title');
  const text = allTags(title)
    .filter((v) => v.t === 'a:t' || v.t === 'c:v')
    .map((v) => v.v)
    .join('')
    .trim();
  return [...(text || fallback)].slice(0, 96).join('');
}
function snapshotColor(ser) {
  const ink = single(ser, 'c:spPr');
  const solid = single(ink, 'a:solidFill') || single(single(ink, 'a:ln'), 'a:solidFill');
  const rgb = single(solid, 'a:srgbClr')?.a;
  if (/^[a-fA-F0-9]{6}$/.test(rgb)) return '#' + rgb;
}

export function readSnapshot(tree, meta) {
  insist(tree?.t === 'c:chartSpace', 'Use an ordinary PowerPoint chart.');
  const doc = single(tree, 'c:chart', true);
  const plot = single(doc, 'c:plotArea', true);
  const groups = (plot.c || []).filter((e) => e.t.startsWith('c:') && e.t.endsWith('Chart'));
  insist(groups.length === 1, 'Combination charts need a separate check.');
  const group = groups[0];
  const axis = single(group, 'c:barDir')?.a;
  const kind =
    group.t === 'c:barChart'
      ? axis === 'col'
        ? 'column'
        : axis === 'bar'
          ? 'bar'
          : null
      : group.t === 'c:lineChart'
        ? 'line'
        : group.t === 'c:scatterChart'
          ? 'scatter'
          : null;
  insist(kind, 'Use a 2D column, bar, line or XY scatter chart.');
  const mode = single(group, 'c:grouping')?.a;
  const stacked =
    group.t === 'c:barChart' && (mode === 'percentStacked' ? 'percent' : mode === 'stacked');
  insist(
    stacked || ['clustered', 'standard', undefined].includes(mode),
    'Stacked line charts need the source table.'
  );
  const tags = allTags(tree);
  insist(
    !tags.some((n) => ['c:pivotSource', 'c:pivotFmts', 'c:logBase'].includes(n.t)),
    'Pivot and logarithmic charts need the source table.'
  );
  const calendar = Boolean(single(plot, 'c:dateAx'));
  const dateField = single(tree, 'c:date1904');
  const clock = dateField ? (dateField.a ?? '1') : '0';
  insist(['0', '1', 'false', 'true'].includes(clock), 'Unknown Excel calendar.');
  const system = ['1', 'true'].includes(clock) ? 1904 : 1900;
  const items = nodes(group, 'c:ser');
  const xy = kind === 'scatter';
  insist(items.length > 0 && items.length <= MAX_SERIES, 'Use a chart with one to twelve series.');
  insist(
    tags.filter((n) => n.t === 'c:ser').length === items.length,
    'Extra series are hidden in this chart.'
  );
  const seen = new Set(),
    used = [],
    hints = new Set(),
    blocks = new Set();
  function oneLine(value) {
    if (/[\r\n\t]/.test(value)) {
      hints.add('Line breaks and tabs in labels become spaces in the export.');
      return value.replace(/[ \r\n\t]*[\r\n\t][ \r\n\t]*/g, ' ').trim();
    }
    return value;
  }
  let labels, dates;
  if (stacked === 'percent')
    hints.add('The chart displays shares. The table preserves the underlying values.');
  const series = items.map((item, j) => {
    const ordinal = single(item, 'c:idx', true).a;
    const id = wholeNumber(ordinal, 'series ID', 2 ** 32);
    insist(!seen.has(id), 'Duplicate chart series.');
    seen.add(id);
    const tx = single(item, 'c:tx');
    let name = single(tx, 'c:v')?.v?.trim();
    if (tx && !name) {
      const cache = storedPoints(tx, 'series name', true, false, used);
      insist(cache.rows.length === 1, 'Series title has more than one cell.');
      name = String(cache.rows[0]);
    }
    if (!name) {
      name = 'Series ' + (j + 1);
      hints.add('Unnamed series use their order in the chart.');
    }
    const cats = storedPoints(
      single(item, xy ? 'c:xVal' : 'c:cat', true),
      xy ? 'X' : 'category',
      !xy,
      false,
      used
    );
    const values = storedPoints(single(item, xy ? 'c:yVal' : 'c:val', true), name, false, true, used);
    insist(
      cats.rows.length === values.rows.length,
      'Category and value counts differ. Check the source.'
    );
    const isDate = Boolean(!xy && cats.numeric && (calendar || dateStyle(cats.format)));
    insist(!calendar || isDate, 'A calendar axis needs numeric date references.');
    if (j) insist(isDate === Boolean(dates), 'The series use different date scales.');
    if (isDate) {
      dates = { system, scale: calendar ? 'calendar' : 'category' };
      hints.add('Whole-day Excel dates. Labels use YYYY-MM-DD.');
    }
    if (cats.numeric && !xy && !isDate && !['', 'General', '0'].includes(cats.format))
      throw new Error('Use the original table for formatted numeric categories.');
    const xs = xy
      ? cats.rows
      : isDate
        ? cats.rows.map((v) => serialToISO(v, system))
        : cats.rows.map((v) => oneLine(String(v)));
    if (labels === undefined) labels = xs;
    else
      insist(
        JSON.stringify(xs) === JSON.stringify(labels),
        'The series have different X values or categories.'
      );
    if (values.format.includes('%'))
      hints.add('These are the stored fractions. For example, 0.25 represents 25%.');
    if (values.rows.some((v) => v === null)) hints.add('Absent chart points stay blank.');
    return {
      name: oneLine(name),
      color: snapshotColor(item),
      values: values.rows,
      origin: 'cache',
      ...(percentFormats.includes(values.format) ? { format: values.format } : {}),
    };
  });
  if (tags.some((n) => n.t === 'c:f' && !used.includes(n)))
    blocks.add('This chart also links a title, label or calculation.');
  // Desktop Office records a theme style in two namespaces for older readers.
  // Only allow a style-only alternate, never another data range or chart.
  const unsupportedAlternate = tags.some(
    (n) =>
      n.t === 'other:AlternateContent' &&
      allTags(n).some(
        (item) =>
          ![
            'other:AlternateContent',
            'other:Choice',
            'other:Fallback',
            'other:style',
            'c:style',
          ].includes(item.t)
      )
  );
  if (
    unsupportedAlternate ||
    tags.some(
      (n) =>
        n.t === 'other:f' ||
        n.t === 'other:externalData' ||
        /filtered.*Series|dataLabelsRange|externalReference/i.test(n.t)
    )
  )
    blocks.add('The chart contains additional linked or filtered data.');
  if (tags.filter((n) => n.t === 'c:externalData').length > 1)
    blocks.add('More than one workbook reference.');
  const frame = safeFrameName(meta.title);
  const subtitle =
    series.length < 3
      ? series.map((s) => s.name).join(' / ')
      : series[0].name + ' + ' + (series.length - 1);
  const generic = !frame || /^(?:chart|graph|图表|圖表|diagramm|graphique|gráfico)\s*\d*$/i.test(frame);
  const fallback = generic ? 'Slide ' + meta.slide + ' · ' + subtitle : frame;
  const spec = normalize({
    kind,
    labels,
    series,
    dates,
    stacked,
    title: snapshotTitle(doc, fallback),
    axis: xy ? 'X' : dates ? 'Date' : 'Category',
    source:
      'Saved chart values · Slide ' +
      meta.slide +
      ' · Object ' +
      meta.id +
      '. Check for changes since the deck was saved. Original workbook formulas are unavailable.',
  });
  return { spec, hints: [...hints], blocks: [...blocks] };
}

export function safeFrameName(name) {
  if (!name || /[\\/:?*\u0000-\u001f]|\.xlsx?\b|\.xls[mba]\b/i.test(name)) return '';
  return name.trim();
}
