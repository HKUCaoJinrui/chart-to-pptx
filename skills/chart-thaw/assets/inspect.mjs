// Read slide order from the presentation, then inspect only direct picture and chart shapes.
// Only simple local ranges can be used for a workbook cross-check.
function treeView(root, local = false) {
  let visits = 0;
  function visit(node, depth) {
    insist(depth <= 96 && ++visits <= 85000, 'Chart is too large to read.');
    const prefix = node.namespaceURI === C ? 'c' : node.namespaceURI === A ? 'a' : 'other';
    const item = { t: prefix + ':' + node.localName };
    if (node.hasAttribute('val')) item.a = node.getAttribute('val');
    if (node.hasAttribute('idx')) item.i = node.getAttribute('idx');
    if (['a:t', 'c:v', 'c:formatCode'].includes(item.t)) item.v = node.textContent;
    if (
      local &&
      item.t === 'c:f' &&
      node.textContent.length <= 140 &&
      !/[\[\]/\\?()*]/.test(node.textContent)
    )
      item.v = node.textContent;
    if (node.children.length) item.c = [...node.children].map((x) => visit(x, depth + 1));
    return item;
  }
  return visit(root, 0);
}

function savedBook(parts, path, chart, rels) {
  const refs = childParts(chart, C, 'externalData');
  if (refs.length > 1) return 'ambiguous';
  const id = refs[0]?.getAttributeNS(R, 'id');
  const ref = id && rels.ids.get(id);
  if (!ref) return 'missing';
  if (![R + '/package', R + '/oleObject'].includes(ref.getAttribute('Type'))) return 'ambiguous';
  if (ref.getAttribute('TargetMode') === 'External') return 'linked';
  if (
    ref.getAttribute('Type') !== R + '/package' ||
    (ref.getAttribute('TargetMode') || 'Internal') !== 'Internal'
  )
    return 'ambiguous';
  const name = relatedName(path, ref.getAttribute('Target'));
  if (parts.has(name)) return 'embedded';
  return /^ppt\/embeddings\/[^/]+\.xlsx$/i.test(name) ? 'missing' : 'ambiguous';
}

function inspectPicture(parts, rels, pic, rec, targets) {
  const fill = onePart(pic, P, 'blipFill'),
    blip = onePart(fill, A, 'blip');
  insist(!blip.hasAttributeNS(R, 'link'), 'Linked picture. Copy the visible chart as an image first.');
  const media = rels.resolve(blip.getAttributeNS(R, 'embed'), 'image');
  const bytes = parts.get(media);
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  insist(
    (png && /\.png$/i.test(media)) || (jpeg && /\.jpe?g$/i.test(media)),
    'Only PNG and JPEG pictures are supported.'
  );
  const shape = onePart(pic, P, 'spPr');
  const pos = onePart(shape, A, 'xfrm', true);
  insist(
    pos && ['rot', 'flipH', 'flipV'].every((k) => [null, '0', 'false'].includes(pos.getAttribute(k))),
    'Rotated, flipped or inherited picture. Use a separate image.'
  );
  const off = onePart(pos, A, 'off'),
    ext = onePart(pos, A, 'ext');
  const geom = onePart(shape, A, 'prstGeom', true);
  insist(!geom || geom.getAttribute('prst') === 'rect', 'Masked picture. Use a visible crop.');
  const crop = onePart(fill, A, 'srcRect', true);
  insist(
    !crop || [...crop.attributes].every((a) => a.value === '0'),
    'Cropped picture. Use a visible crop.'
  );
  insist(
    ![...pic.getElementsByTagName('*')].some((n) =>
      [
        'ph',
        'hlinkClick',
        'hlinkHover',
        'videoFile',
        'audioFile',
        'custGeom',
        'svgBlip',
        'oleObj',
        'media',
        'tile',
        'audioCd',
        'wavAudioFile',
      ].includes(n.localName)
    ),
    'Picture placeholder, action or custom shape. Use a separate image.'
  );
  insist(!targets.has(String(rec.id)), 'Animated picture. Use a separate image.');
  const box = [
    off.getAttribute('x'),
    off.getAttribute('y'),
    ext.getAttribute('cx'),
    ext.getAttribute('cy'),
  ];
  insist(
    box.every((v) => /^-?\d+$/.test(v) && Number.isSafeInteger(Number(v))) && +box[2] > 0 && +box[3] > 0,
    'Picture has no visible area.'
  );
  return { media, box, mime: png ? 'image/png' : 'image/jpeg' };
}

function activeParts(parts) {
  return (
    [...parts.keys()].some((s) =>
      /vbaproject|activex\/|_xmlsignatures\/|macrosheets\/|oleobject/i.test(s)
    ) ||
    /macroenabled|vba|activex|oleobject|digital-signature/i.test(
      deckText.decode(parts.get('[Content_Types].xml'))
    )
  );
}

function readNative(parts, rec, chartPath, tables = null) {
  const root = officeXML(parts.get(chartPath)).documentElement;
  const rels = relationships(parts, chartPath, true);
  const state = savedBook(parts, chartPath, root, rels);
  const result = snapshotFrom(treeView(root, Boolean(tables?.length)), rec, tables, false, true);
  const { blocks } = result;
  const oldId = childParts(root, C, 'externalData')[0]?.getAttributeNS(R, 'id');
  for (const [id, ref] of rels.ids) {
    if (
      id !== oldId &&
      (ref.getAttribute('TargetMode') === 'External' ||
        [R + '/package', R + '/oleObject'].includes(ref.getAttribute('Type')))
    ) {
      blocks.push('Another workbook or an external dependency is present.');
      break;
    }
  }
  if (!/^ppt\/charts\/[^/]+\.xml$/i.test(chartPath)) blocks.push('Non-standard chart location.');
  return { chartPath, state, ...result };
}
function frameMeta(shape) {
  return childParts(shape.firstElementChild, P, 'cNvPr')[0];
}
function shapeList(doc) {
  return onePart(onePart(doc.documentElement, P, 'cSld'), P, 'spTree');
}
async function inspectDeck(file) {
  insist(
    file.size <= deckInputLimit,
    t(
      'Choose a .pptx up to 64 MiB. Larger decks can use deck.py.',
      '请选择不超过 64 MiB 的 .pptx。大文件可使用 deck.py。'
    )
  );
  const { parts, preserved } = await unpackDeck(new Uint8Array(await file.arrayBuffer()));
  insist(
    !activeParts(parts),
    t(
      'Skip signed, macro-enabled or active-content files. Use a picture or table.',
      '不支持签名、宏或活动内容。请使用图片或表格。'
    )
  );
  const path = 'ppt/presentation.xml',
    main = officeXML(parts.get(path)),
    master = relationships(parts, path);
  const ids = childParts(onePart(main.documentElement, P, 'sldIdLst'), P, 'sldId');
  insist(ids.length && ids.length <= 300, 'Choose a deck with 1–300 slides.');
  const names = ids.map((id) => master.resolve(id.getAttributeNS(R, 'id'), 'slide'));
  insist(new Set(names).size === names.length, 'Duplicate slide reference.');
  const rows = [],
    owners = new Map(),
    books = new Map();
  let hidden = 0,
    uncertain = false,
    points = 0;
  for (const [index, path] of names.entries()) {
    const doc = officeXML(parts.get(path)),
      tree = shapeList(doc),
      rels = relationships(parts, path, true);
    const counts = new Map();
    for (const shape of under(doc, P, 'cNvPr')) {
      const id = shape.getAttribute('id');
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    const targets = new Set([...doc.querySelectorAll('[spid]')].map((el) => el.getAttribute('spid')));
    for (const item of under(tree, C, 'chart')) {
      try {
        const part = rels.resolve(item.getAttributeNS(R, 'id'), 'chart');
        owners.set(part, (owners.get(part) || 0) + 1);
      } catch {
        uncertain = true;
      }
    }
    hidden +=
      under(tree, P, 'pic').filter((el) => el.parentNode !== tree).length +
      under(tree, C, 'chart').filter((el) => el.parentNode?.parentNode?.parentNode?.parentNode !== tree)
        .length;
    for (const shape of tree.children) {
      if (shape.namespaceURI !== P) continue;
      const picture = shape.localName === 'pic';
      if (!picture && (shape.localName !== 'graphicFrame' || !under(shape, C, 'chart').length)) continue;
      insist(rows.length < 500, 'This deck has more than 500 chart and picture shapes. Try deck.py.');
      const meta = frameMeta(shape);
      const id = meta?.getAttribute('id');
      const rec = {
        slide: index + 1,
        path,
        id: Number(id),
        picture,
        title: meta?.getAttribute('name') || '',
      };
      try {
        insist(
          /^[1-9]\d*$/.test(id) && Number(id) < 2 ** 32 && counts.get(id) === 1,
          'Ambiguous object ID.'
        );
        insist(/^ppt\/slides\/[^/]+\.xml$/i.test(path), 'Non-standard slide location.');
        if (picture) Object.assign(rec, inspectPicture(parts, rels, shape, rec, targets));
        else {
          const graphical = onePart(onePart(shape, A, 'graphic'), A, 'graphicData');
          const chart = onePart(graphical, C, 'chart');
          const dest = rels.resolve(chart.getAttributeNS(R, 'id'), 'chart');
          if (!rows.some((x) => x.chartPath === dest)) {
            Object.assign(rec, readNative(parts, rec, dest, await localCells(parts, dest, books)));
            points += rec.spec.series.length * rec.spec.labels.length;
          } else throw new Error('This chart is also used on another slide.');
        }
      } catch (e) {
        rec.reason = e.message;
      }
      rows.push(rec);
    }
    insist(points <= 100000, 'Choose a smaller deck or use deck.py.');
    if (index % 12 === 11) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  for (const row of rows)
    if (row.chartPath && (uncertain || owners.get(row.chartPath) !== 1))
      row.blocks.push('Shared or unresolved chart references. Export the values separately.');
  return { name: file.name, rows, parts, preserved, hidden, pages: names.length };
}
