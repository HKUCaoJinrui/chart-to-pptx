// Resolve a small, local A1 range. Do not evaluate formulas, named ranges,
// external references, indirect addresses or references to hidden data.
import { insist, MAX_ROWS, dateStyle } from './model.mjs';
import { readSnapshot, safeFrameName } from './snapshot.mjs';

function rangeInBook(text, tables, positions) {
  const match =
    /^(?:'((?:[^'[\]!:\\/?*]|'')+)'|([^'[\]!:\\/?*\s]+))!\$?([A-Z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Z]{1,3})\$?([1-9]\d{0,6}))?$/iu.exec(
      text
    );
  insist(match, 'Only direct ranges in this workbook can be read.');
  const [, quoted, unquoted, first, row, last = first, end = row] = match;
  const name = (unquoted || quoted.replaceAll("''", "'")).toLowerCase();
  const tabs = tables.filter((s) => s.name.toLowerCase() === name);
  insist(tabs.length === 1, 'Missing or hidden worksheet.');
  const columnIndex = (letters) =>
    [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const address = (n) => {
    let a = '';
    while (n) {
      a = String.fromCharCode(65 + ((n - 1) % 26)) + a;
      n = Math.floor((n - 1) / 26);
    }
    return a;
  };
  const from = columnIndex(first),
    to = columnIndex(last);
  const length = to - from + +end - +row + 1;
  insist(
    (from === to || row === end) &&
      from <= to &&
      to <= 16384 &&
      +row <= +end &&
      +end <= 1048576 &&
      length <= MAX_ROWS,
    'Use a single row or column of up to 500 cells.'
  );
  const values = tabs[0].values;
  const label = tabs[0].name;
  const sheet = /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(label)
    ? label
    : "'" + label.replaceAll("'", "''") + "'";
  return Array.from({ length }, (_, i) => {
    const key = address(from === to ? from : from + i) + (row === end ? row : +row + i);
    positions.push(sheet + '!' + key);
    const entry = values.get(key);
    if (!entry) return null;
    const [kind, value, format] = entry;
    insist(
      kind === 'n' || kind === 's',
      'A chart range includes a formula, a hidden cell, a date or an unsupported format.'
    );
    return { kind, value, format };
  });
}

function cellTree(tree, tables, locations) {
  const source = tables.map((tab) => ({
    name: tab.name,
    values: new Map(tab.rows.map(([key, ...data]) => [key, data])),
  }));
  const copy = structuredClone(tree);
  const child = (node, tag) => node?.c?.find((e) => e.t === 'c:' + tag);
  function populate(node, tag) {
    const container = child(node, tag);
    if (!container && tag === 'tx') return;
    insist(container, 'Missing series range.');
    const refs =
      container.c?.filter((e) => ['c:strRef', 'c:numRef', 'c:multiLvlStrRef'].includes(e.t)) || [];
    if (tag === 'tx' && child(container, 'v') && !refs.length) return;
    insist(refs.length === 1, 'The chart has a literal or calculated series.');
    const ref = refs[0],
      formula = child(ref, 'f');
    insist(formula?.v, 'Need a local workbook range.');
    const positions = [];
    const range = rangeInBook(formula.v, source, positions);
    const map = locations[locations.length - 1];
    map[tag === 'tx' ? 'series' : tag === 'cat' || tag === 'xVal' ? 'category' : 'value'] = positions;
    const numeric = tag === 'cat' ? ref.t === 'c:numRef' : tag !== 'tx';
    if (tag === 'tx') insist(range.length === 1, 'Series names must be single cells.');
    const typed = numeric ? 'num' : 'str';
    const points = [],
      fmts = new Set();
    for (const [i, cell] of range.entries()) {
      if (!cell || cell.value === '') continue;
      insist(!numeric || cell.kind === 'n', 'A plotted value is text in the workbook.');
      if (cell.kind === 'n') fmts.add(cell.format || 'General');
      points.push({ t: 'c:pt', i: String(i), c: [{ t: 'c:v', v: cell.value }] });
    }
    insist(fmts.size < 2, 'The cells use different number formats.');
    const format = [...fmts][0] || 'General';
    insist(!dateStyle(format) || tag === 'cat', 'Dates are supported only on the category axis.');
    insist(numeric || format === 'General' || format === '0', 'Use plain category labels.');
    const cache = {
      t: 'c:' + typed + 'Cache',
      c: [
        ...(numeric ? [{ t: 'c:formatCode', v: format }] : []),
        { t: 'c:ptCount', a: String(range.length) },
        ...points,
      ],
    };
    container.c = [{ t: 'c:' + typed + 'Ref', c: [formula, cache] }];
  }
  function walk(node, parent) {
    if (node.t === 'c:ser') {
      locations.push({});
      const tags = parent?.t === 'c:scatterChart' ? ['tx', 'xVal', 'yVal'] : ['tx', 'cat', 'val'];
      for (const t of tags) populate(node, t);
    } else for (const item of node.c || []) walk(item, node);
  }
  walk(copy, null);
  return copy;
}

function fromCells(tree, meta, tables) {
  insist(tables?.length, 'No supported local workbook cells.');
  const locations = [];
  const result = readSnapshot(cellTree(tree, tables, locations), meta);
  result.locations = locations;
  if (result.spec.dates)
    insist(
      tables.every((sheet) => sheet.system === result.spec.dates.system),
      'Chart and workbook use different date systems.'
    );
  result.spec.source = `Embedded workbook · Slide ${meta.slide} · Object ${meta.id}. Only static cells referenced by this chart are included.`;
  for (const series of result.spec.series)
    series.origins = series.origins.map((code) => (code === 'cache' ? 'cell' : code));
  result.basis = 'embedded workbook cells';
  return result;
}

export function differences(plotted, book, locations, limit = 12) {
  const examples = [];
  let count = 0;
  function add(field, series, row, chart, cell) {
    if (chart === cell) return;
    if (
      typeof chart === 'number' &&
      typeof cell === 'number' &&
      Math.abs(chart - cell) <= 1e-13 * Math.max(Math.abs(chart), Math.abs(cell))
    )
      return;
    count++;
    if (examples.length < limit) {
      const change = { field, series, row, chart: chart ?? null, cell: cell ?? null };
      if (series) change.seriesName = plotted.series[series - 1].name;
      if (row) change.category = plotted.labels[row - 1] ?? book.labels[row - 1];
      const address = locations[Math.max(series - 1, 0)]?.[field]?.[Math.max(row - 1, 0)];
      if (address) change.address = address;
      examples.push(change);
    }
  }
  const rows = Math.max(plotted.labels.length, book.labels.length);
  for (let j = 0; j < plotted.series.length; j++) {
    const older = plotted.series[j],
      newer = book.series[j];
    add('series', j + 1, 0, older.name, newer.name);
    for (let i = 0; i < rows; i++) {
      if (!j) add('category', 0, i + 1, plotted.labels[i], book.labels[i]);
      add('value', j + 1, i + 1, older.values[i], newer.values[i]);
    }
  }
  return { count, examples };
}

export function snapshotFrom(tree, meta, tables = null, preferCells = false, includeReport = false) {
  let plotted, book, plotError, bookError;
  try {
    plotted = readSnapshot(tree, meta);
    plotted.basis = 'saved chart values';
  } catch (e) {
    plotError = e;
  }
  if (tables) {
    try {
      book = fromCells(tree, meta, tables);
    } catch (e) {
      bookError = e;
    }
  }
  if (preferCells && !book)
    throw bookError || new Error('No supported local workbook. No external links were opened.');
  if (!plotted && !book) throw new Error(plotError.message + (bookError ? ' ' + bookError.message : ''));
  // Only the explicit deck report uses cell-level details. Keep them
  // outside the chart spec so a normal export or review cannot inherit them.
  if (includeReport) {
    const name = safeFrameName(meta.title);
    if (name && !/^(?:chart|graph|图表|圖表|diagramm|graphique|gráfico)\s*\d*$/i.test(name))
      (plotted || book).objectName = [...name].slice(0, 96).join('');
  }
  if (includeReport && book) {
    (plotted || book).comparison = { cells: book.spec, locations: book.locations };
  }
  if (!plotted) {
    delete book.locations;
    book.hints.unshift(
      'The chart cache was unavailable. Reading only the referenced static workbook cells.'
    );
    return book;
  }
  const changes = book ? differences(plotted.spec, book.spec, book.locations) : null;
  if (book) delete book.locations;
  if (changes?.count) {
    const message = 'The chart and its workbook disagree. Verify which numbers to use.';
    plotted.hints.unshift(message);
    book.hints.unshift(message);
    plotted.differs = true;
    book.differs = true;
    plotted.changes = book.changes = changes;
    if (preferCells) return book;
    return { ...plotted, cellAlternative: book.spec };
  }
  if (book && preferCells) return { ...book, cellsChecked: true };
  if (book) plotted.cellsChecked = true;
  else if (tables) plotted.hints.push('The embedded cells could not be checked independently.');
  return plotted;
}
