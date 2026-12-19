// Read a small embedded .xlsx only to compare chart ranges. No scripts,
// external links, calculations, hidden worksheets or arbitrary named ranges.
function visibleText(node) {
  const text = childParts(node, S, 't');
  for (const rich of childParts(node, S, 'r')) text.push(...childParts(rich, S, 't'));
  return text.map((e) => e.textContent).join('');
}
function cellFormats(parts) {
  const bytes = parts.get('xl/styles.xml');
  if (!bytes) return ['General'];
  const root = officeXML(bytes).documentElement;
  const known = new Map(
    Object.entries({ 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%' })
  );
  for (const i of [14, 15, 16, 17]) known.set(String(i), 'yyyy-mm-dd');
  for (const fmt of childParts(onePart(root, S, 'numFmts', true), S, 'numFmt')) {
    const style = fmt.getAttribute('formatCode');
    if (/^0(?:\.0{1,4})?%?$/.test(style)) known.set(fmt.getAttribute('numFmtId'), style);
    else if (/^[ymd /.\-]+$/i.test(style) && /[dy]/i.test(style))
      known.set(fmt.getAttribute('numFmtId'), 'yyyy-mm-dd');
  }
  return childParts(onePart(root, S, 'cellXfs'), S, 'xf').map((e) =>
    known.get(e.getAttribute('numFmtId') || '0')
  );
}
function readOneCell(cell, formats, strings) {
  if (childParts(cell, S, 'f').length) return ['x'];
  const value = onePart(cell, S, 'v', true)?.textContent ?? '';
  const type = cell.getAttribute('t') || 'n';
  if (type === 's') {
    insist(/^\d+$/.test(value) && +value < strings.length, 'Invalid Excel shared string.');
    return ['s', strings[+value]];
  }
  if (type === 'inlineStr') return ['s', visibleText(onePart(cell, S, 'is', true))];
  if (type === 'n') {
    const style = cell.getAttribute('s') || '0';
    if (/^\d+$/.test(style) && formats[+style]) return ['n', value, formats[+style]];
  }
  return ['x'];
}
async function tableViews(bytes) {
  if (bytes.length > 8 * deckMiB) return [];
  const { parts } = await unpackDeck(bytes, true);
  if (activeParts(parts)) return [];
  const main = 'xl/workbook.xml';
  const root = officeXML(parts.get(main)).documentElement;
  const tabs = childParts(onePart(root, S, 'sheets'), S, 'sheet');
  const system = ['1', 'true'].includes(onePart(root, S, 'workbookPr', true)?.getAttribute('date1904'))
    ? 1904
    : 1900;
  if (tabs.length > 32) return [];
  const rels = relationships(parts, main);
  const ss = parts.get('xl/sharedStrings.xml');
  const strings = ss ? childParts(officeXML(ss).documentElement, S, 'si').map(visibleText) : [];
  const formats = cellFormats(parts);
  const tables = [];
  let total = 0;
  for (const tab of tabs) {
    if ((tab.getAttribute('state') || 'visible') !== 'visible') continue;
    const path = rels.resolve(tab.getAttributeNS(R, 'id'), 'worksheet');
    const worksheet = officeXML(parts.get(path)).documentElement;
    if (worksheet.localName !== 'worksheet' || worksheet.namespaceURI !== S) continue;
    const hidden = (el) => !['false', '0', null].includes(el.getAttribute('hidden'));
    const rows = childParts(onePart(worksheet, S, 'sheetData'), S, 'row');
    if (
      under(worksheet, S, 'col').some(hidden) ||
      rows.some(hidden) ||
      under(worksheet, S, 'mergeCells').length
    )
      continue;
    const entries = [],
      seen = new Set();
    for (const row of rows) {
      for (const cell of childParts(row, S, 'c')) {
        const addr = cell.getAttribute('r');
        insist(/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(addr) && !seen.has(addr), 'Ambiguous Excel cell.');
        seen.add(addr);
        if (++total > 50000) return [];
        entries.push([addr, ...readOneCell(cell, formats, strings)]);
      }
    }
    tables.push({ name: tab.getAttribute('name'), rows: entries, system });
  }
  return tables;
}
async function localCells(parts, path, books) {
  try {
    const root = officeXML(parts.get(path)).documentElement;
    const rels = relationships(parts, path, true);
    if (savedBook(parts, path, root, rels) !== 'embedded') return null;
    const link = onePart(root, C, 'externalData');
    const name = rels.resolve(link.getAttributeNS(R, 'id'), 'package');
    if (!name.toLowerCase().endsWith('.xlsx')) return [];
    if (!books.has(name)) {
      if (books.size >= 4) books.delete(books.keys().next().value);
      books.set(name, await tableViews(parts.get(name)));
    }
    return books.get(name);
  } catch {
    return []; // The secondary check is optional. Retain access to cached points.
  }
}
