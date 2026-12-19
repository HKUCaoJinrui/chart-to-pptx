// Theme and style-only reference import. Never open an embedded workbook
// when the file is being used only as a design reference.
const styleSkipTags = new Set(
  'strRef numRef numLit strLit f v t externalData extLst dPt multiLvlStrRef numCache strCache pt dataTable userShapes txBody fmtScheme objectDefaults extraClrSchemeLst font sp3d pictureOptions blipFill gradFill layout min max majorUnit minorUnit formatCode dLbl'.split(
    ' ',
  ),
);
function themeNode(root) {
  let count = 0;
  function visit(el, level) {
    insist(level <= 60 && ++count <= 12000, 'Reference chart is too complex.');
    if (![C, A].includes(el.namespaceURI) || styleSkipTags.has(el.localName)) return;
    const result = { t: el.localName };
    for (const key of ['val', 'typeface', 'sz', 'b', 'w', 'lastClr', 'rot']) {
      const value = el.getAttribute(key);
      if (value && value.length <= 70) result[key] = value;
    }
    const children = Array.from(el.children, (h) => visit(h, level + 1)).filter(Boolean);
    if (children.length) result.c = children;
    return result;
  }
  return visit(root, 0);
}
function presentationStyles(parts) {
  const path = 'ppt/presentation.xml';
  const main = officeXML(parts.get(path)),
    refs = relationships(parts, path);
  const list = onePart(main.documentElement, P, 'sldIdLst');
  const pages = childParts(list, P, 'sldId').map((id) =>
    refs.resolve(id.getAttributeNS(R, 'id'), 'slide'),
  );
  insist(
    pages.length && pages.length <= 300 && new Set(pages).size === pages.length,
    'Choose a deck with 1–300 slides.',
  );
  const charts = [];
  const cache = new Map();
  function theme(n) {
    let key = pages[n - 1];
    try {
      for (const kind of ['slideLayout', 'slideMaster', 'theme']) {
        const rel = relationships(parts, key);
        const ids = Array.from(rel.ids.keys()).filter(
          (id) => rel.ids.get(id).getAttribute('Type') === R + '/' + kind,
        );
        insist(ids.length === 1, 'Theme reference missing or ambiguous.');
        key = rel.resolve(ids[0], kind);
      }
    } catch {
      const possible = Array.from(parts.keys()).filter((name) =>
        /^ppt\/theme\/theme\d+\.xml$/.test(name),
      );
      insist(
        possible.length === 1,
        t('Select a slide with an identifiable PowerPoint theme.', '请选择主题明确的幻灯片。'),
      );
      key = possible[0];
    }
    if (!cache.has(key)) cache.set(key, themeNode(officeXML(parts.get(key)).documentElement));
    return cache.get(key);
  }
  for (const [i, key] of pages.entries()) {
    const doc = officeXML(parts.get(key));
    const tree = shapeList(doc);
    const shapes = childParts(tree, P, 'graphicFrame');
    if (!shapes.length) continue;
    const ids = new Map();
    for (const meta of under(doc, P, 'cNvPr')) {
      const id = meta.getAttribute('id');
      ids.set(id, (ids.get(id) || 0) + 1);
    }
    const rels = relationships(parts, key, true);
    for (const shape of shapes) {
      const id = frameMeta(shape)?.getAttribute('id');
      if (!/^[1-9]\d{0,9}$/.test(id) || ids.get(id) !== 1) continue;
      try {
        const node = onePart(onePart(onePart(shape, A, 'graphic'), A, 'graphicData'), C, 'chart');
        const chartPath = rels.resolve(node.getAttributeNS(R, 'id'), 'chart');
        const root = officeXML(parts.get(chartPath)).documentElement;
        const area = onePart(onePart(root, C, 'chart'), C, 'plotArea');
        const plots = Array.from(area.children).filter(
          (child) => child.namespaceURI === C && child.localName.endsWith('Chart'),
        );
        if (plots.length !== 1) continue;
        const layer = plots[0];
        const kind =
          layer.localName === 'lineChart'
            ? 'line'
            : layer.localName === 'scatterChart'
              ? 'scatter'
              : layer.localName === 'barChart'
                ? childParts(layer, C, 'barDir')[0]?.getAttribute('val') === 'bar'
                  ? 'bar'
                  : 'column'
                : null;
        if (kind) charts.push({ reference: i + 1 + ':' + id, kind, n: i + 1, path: chartPath });
      } catch {
        continue;
      }
      insist(charts.length <= 500, 'Use a smaller template.');
    }
  }
  function choose(kind, ref = 'auto', page = 1) {
    const rec =
      ref === 'auto'
        ? charts
            .filter((q) => q.kind === kind)
            .sort((a, b) => Math.abs(a.n - page) - Math.abs(b.n - page) || a.n - b.n)[0]
        : charts.find((q) => q.reference === ref);
    if (!['auto', 'theme'].includes(ref))
      insist(rec, t('The selected reference chart is missing.', '找不到所选的参考图表。'));
    if (!rec) return templateStyle({ theme: theme(page) });
    const chart = themeNode(officeXML(parts.get(rec.path)).documentElement);
    return templateStyle({ theme: theme(rec.n), reference: rec.reference, chart });
  }
  return { charts, choose };
}
async function loadStyleFile(file) {
  insist(
    /\.pptx$/i.test(file.name) && file.size <= deckInputLimit,
    t('Choose a .pptx up to 64 MiB.', '请选择小于 64 MiB 的 .pptx 文件。'),
  );
  const { parts } = await unpackDeck(new Uint8Array(await file.arrayBuffer()));
  insist(
    !activeParts(parts),
    t('Skip signed, macro-enabled or active-content files.', '不支持签名、宏或活动内容。'),
  );
  return presentationStyles(parts);
}
function designsIn(deck) {
  if (!deck) return;
  if (!deck.appearances) deck.appearances = presentationStyles(deck.parts);
  return deck.appearances;
}
