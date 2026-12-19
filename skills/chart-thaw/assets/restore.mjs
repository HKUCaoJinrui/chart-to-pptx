// One transaction per download. Copy the original parts, allocate new names,
// and only serialize the chart (or selected slide), its relationships and the manifest.
function canRestore(row) {
  return (
    !row.picture && !row.reason && ['missing', 'linked'].includes(row.state) && row.blocks.length === 0
  );
}
function patchNative(doc, generated, rid) {
  const old = under(doc, C, 'ser'),
    fresh = under(generated, C, 'ser');
  insist(old.length && old.length === fresh.length, 'Series count changed.');
  for (const [i, ser] of old.entries()) {
    for (const tag of ['tx', 'cat', 'val', 'xVal', 'yVal']) {
      const value = onePart(fresh[i], C, tag, true);
      if (!value) continue;
      const replacement = doc.importNode(value, true);
      const was = onePart(ser, C, tag, true);
      if (!was) {
        insist(tag === 'tx', 'Missing chart range.');
        ser.insertBefore(replacement, onePart(ser, C, 'order').nextSibling);
        continue;
      }
      const oldFormat = under(was, C, 'formatCode')[0],
        format = under(replacement, C, 'formatCode')[0];
      if (oldFormat && format) format.replaceWith(oldFormat.cloneNode(true));
      was.replaceWith(replacement);
    }
  }
  const root = doc.documentElement;
  const previous = onePart(root, C, 'externalData', true);
  const link = doc.importNode(onePart(generated.documentElement, C, 'externalData'), true);
  link.setAttributeNS(R, 'r:id', rid);
  if (previous) previous.replaceWith(link);
  else {
    const after = [...root.children].find(
      (el) => el.namespaceURI === C && ['printSettings', 'userShapes', 'extLst'].includes(el.localName),
    );
    root.insertBefore(link, after || null);
  }
  return asXML(doc);
}

function patchPicture(doc, row, spec, rid) {
  const tree = shapeList(doc);
  const found = childParts(tree, P, 'pic').filter(
    (el) => frameMeta(el)?.getAttribute('id') === String(row.id),
  );
  insist(found.length === 1, 'Picture selection changed.');
  const [x, y, cx, cy] = row.box;
  const markup = `<p:graphicFrame xmlns:p="${P}" xmlns:a="${A}" xmlns:c="${C}" xmlns:r="${R}">
    <p:nvGraphicFramePr><p:cNvPr id="${row.id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
    <p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm>
    <a:graphic><a:graphicData uri="${C}"><c:chart r:id="${rid}"/></a:graphicData></a:graphic>
    </p:graphicFrame>`;
  const frame = doc.importNode(officeXML(markup).documentElement, true);
  const meta = frameMeta(frame);
  meta.setAttribute('name', spec.title);
  meta.setAttribute(
    'descr',
    [spec.title, spec.unit, caveat(spec), spec.source].filter(Boolean).join('. '),
  );
  found[0].replaceWith(frame);
  return asXML(doc);
}

function chartWithNote(spec, showTitle = false, box = null) {
  const fit = box ? { width: box[2] / 12700, height: box[3] / 12700, caption: showTitle ? 36 : 18 } : {};
  const doc = officeXML(chartXML(spec, false, fit));
  const note = [spec.unit, caveat(spec)].filter(Boolean).join(' · ');
  if (note || showTitle) {
    const title = under(officeXML(chartXML(spec, true)), C, 'title')[0];
    const line = under(title, A, 'p')[0];
    if (showTitle) {
      const lead = line.cloneNode(true);
      under(lead, A, 't')[0].textContent = spec.title;
      line.before(lead);
    }
    if (note) {
      under(line, A, 't')[0].textContent = note;
      const style = under(line, A, 'rPr')[0];
      style.setAttribute('sz', '1100');
      style.removeAttribute('b');
      under(style, A, 'srgbClr')[0].setAttribute('val', '964E00');
    } else line.remove();
    const auto = under(doc, C, 'autoTitleDeleted')[0];
    auto.setAttribute('val', '0');
    auto.before(doc.importNode(title, true));
  }
  return asXML(doc);
}

function makeDeckCopy(deck, jobs) {
  const parts = new Map(deck.parts);
  const types = officeXML(parts.get('[Content_Types].xml')).documentElement;
  insist(
    types.namespaceURI === deckTYPES && types.localName === 'Types',
    'Invalid content type manifest.',
  );
  const taken = new Set([...parts.keys()].map((k) => k.toLowerCase()));
  for (const node of childParts(types, deckTYPES, 'Override'))
    taken.add(node.getAttribute('PartName').slice(1).toLowerCase());
  function reserve(prefix, ext, mime) {
    let i = 1,
      path;
    do {
      path = prefix + i++ + ext;
    } while (taken.has(path.toLowerCase()) || taken.has(relFile(path).toLowerCase()));
    taken.add(path.toLowerCase());
    addOfficeNode(types, deckTYPES, 'Override', {
      PartName: '/' + path,
      ContentType: 'application/vnd.openxmlformats-officedocument.' + mime,
    });
    return path;
  }
  const touched = new Set();
  insist(jobs.length, 'Select at least one object.');
  for (const { row, edited } of jobs) {
    insist(deck.rows.includes(row) && !row.reason && !touched.has(row), 'Check the selected object.');
    touched.add(row);
    const spec = normalize(edited ?? row.spec);
    const book = reserve(
      'ppt/embeddings/' + (row.picture ? 'ChartData' : 'Recovered'),
      '.xlsx',
      'spreadsheetml.sheet',
    );
    const dest = '../embeddings/' + book.split('/').pop();
    parts.set(book, workbook(spec));
    if (row.picture) {
      const sheet = officeXML(parts.get(row.path));
      const input = relationships(parts, row.path);
      const chart = reserve('ppt/charts/chart', '.xml', 'drawingml.chart+xml');
      const id = input.attach('chart', '../charts/' + chart.split('/').pop());
      parts.set(row.path, asBytes(patchPicture(sheet, row, spec, id)));
      parts.set(relFile(row.path), asBytes(asXML(input.doc)));
      parts.set(chart, asBytes(chartWithNote(spec, row.titleOnSlide === true, row.box)));
      parts.set(relFile(chart), asBytes(rels(['package', dest])));
    } else {
      insist(
        canRestore(row) && spec.kind === row.spec.kind,
        'Use the original chart type for this deck.',
      );
      insist(
        spec.labels.length === row.spec.labels.length && spec.series.length === row.spec.series.length,
        'Table size changed.',
      );
      const path = row.chartPath;
      const doc = officeXML(parts.get(path)),
        input = relationships(parts, path, true);
      const oldId = onePart(doc.documentElement, C, 'externalData', true)?.getAttributeNS(R, 'id');
      input.ids.get(oldId)?.remove();
      const id = input.attach('package', dest);
      parts.set(path, asBytes(patchNative(doc, officeXML(chartXML(spec)), id)));
      parts.set(relFile(path), asBytes(asXML(input.doc)));
      // Round-trip our serialized chart before offering this copy for download.
      const checked = readNative(parts, row, path);
      const readings = (chart) =>
        JSON.stringify([chart.kind, chart.labels, chart.series.map((s) => [s.name, s.values])]);
      insist(
        checked.state === 'embedded' && readings(checked.spec) === readings(spec),
        'Failed to verify the saved values.',
      );
    }
  }
  parts.set('[Content_Types].xml', asBytes(asXML(types.ownerDocument)));
  insist(
    parts.size <= 4000 && [...parts.values()].reduce((n, v) => n + v.length, 0) <= 128 * deckMiB,
    'The new copy is too large for this browser. Try fewer charts or use deck.py.',
  );
  return zip(Object.fromEntries(parts), deck.preserved);
}
function asBytes(value) {
  return utf8.encode(value);
}
