// One local crop. Subsequent image reviews can contain the selected pixels
// only. Never serialize a paper page or other panels in a saved review.
let cropSource = null,
  cropBox = null,
  dragPanel = null;
function applyReading(spec, asset) {
  const s = spec.scan;
  const config = {
    kind: s.method,
    range: s.range,
    plot: s.plot,
    scalePixels: s.scalePixels,
    labels: spec.labels,
    decimals: s.decimals,
    tolerance: s.tolerance,
    xPixels: s.xPixels,
    series: spec.series.map((v, j) => ({ name: v.name, color: s.colors[j] })),
  };
  $('showDots').checked = true;
  adopt(spec, { ...asset, config }, true);
  message(t('Check the highlighted estimates and the category count.', '请核对标出的估计值和类别数。'));
}
function panelMeta(src, region) {
  if (!src.pdf) return null;
  return {
    ...src.pdf,
    selection: region.slice(),
    selectionUnits: 'pixels from upper left of rendered image',
  };
}
function drawPanel() {
  const c = $('panelCanvas'),
    ctx = c.getContext('2d'),
    a = cropSource.canvas;
  const [l, t0, r, b] = cropBox;
  ctx.drawImage(a, 0, 0);
  ctx.fillStyle = 'rgba(15,28,52,.46)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(a, l, t0, r - l, b - t0, l, t0, r - l, b - t0);
  const size = Math.max(2, c.width / 450);
  ctx.strokeStyle = '#1357da';
  ctx.lineWidth = size;
  ctx.strokeRect(l, t0, r - l, b - t0);
  ctx.fillStyle = '#fff';
  ctx.lineWidth = size * 0.8;
  for (const x of [l, r])
    for (const y of [t0, b]) {
      ctx.beginPath();
      ctx.arc(x, y, size * 2.4, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  for (const [j, v] of cropBox.entries()) $('box' + j).value = v;
}
function showPanel(src) {
  cropSource = src;
  dragPanel = null;
  const c = $('panelCanvas');
  c.width = src.canvas.width;
  c.height = src.canvas.height;
  cropBox = src.crop?.slice() || [0, 0, c.width, c.height];
  $('citation').value = src.citation || t('Selected image region · estimates', '所选图片区域 · 估算值');
  const fields = $('cropBounds');
  fields.replaceChildren();
  [t('Left', '左'), t('Top', '上'), t('Right', '右'), t('Bottom', '下')].forEach((label, j) => {
    const el = deckEl('label', '', label);
    const field = deckEl('input');
    field.type = 'number';
    field.id = 'box' + j;
    field.min = '0';
    field.max = j % 2 ? c.height : c.width;
    field.onchange = () => {
      const values = cropBox.slice();
      values[j] = field.valueAsNumber;
      if (
        values.every(Number.isInteger) &&
        values[j] >= 0 &&
        values[j] <= Number(field.max) &&
        values[2] > values[0] &&
        values[3] > values[1]
      )
        cropBox = values;
      drawPanel();
    };
    el.append(field);
    fields.append(el);
  });
  drawPanel();
  openDialog('panel');
}
function usePanel(auto) {
  try {
    const [x, y, r, b] = cropBox;
    insist(r - x >= 24 && b - y >= 24, t('Draw a larger rectangle.', '请扩大所选区域。'));
    const ctx = whiteSheet(r - x, b - y);
    ctx.drawImage(cropSource.canvas, x, y, r - x, b - y, 0, 0, r - x, b - y);
    const citation = plain($('citation').value, 'Source', 150);
    const panel = { ...cropSource, citation, crop: cropBox.slice() };
    const asset = {
      canvas: ctx.canvas,
      name: panel.name,
      citation,
      panel,
      pdf: panelMeta(panel, cropBox),
    };
    if (!auto) {
      $('panel').close();
      beginTrace(asset);
      return;
    }
    const s = styledRead(imagePixels(ctx.canvas), { source: citation, title: panel.name });
    if (asset.pdf) s.scan.paper = asset.pdf;
    $('panel').close();
    applyReading(s, asset);
  } catch (e) {
    issue('panel', t(e.message, '无法读取整幅图。请只框选一幅图，保留刻度与标签，或手动设置刻度。'));
  }
}
function setupPanels() {
  const c = $('panelCanvas'),
    dlg = $('panel');
  dlg.onclose = () => {
    cropSource = null;
    dragPanel = null;
    c.width = c.height = 1;
  };
  const pointInPage = (ev) => {
    const box = c.getBoundingClientRect();
    return [
      Math.max(0, Math.min(c.width, Math.round(((ev.clientX - box.left) * c.width) / box.width))),
      Math.max(0, Math.min(c.height, Math.round(((ev.clientY - box.top) * c.height) / box.height))),
    ];
  };
  c.onpointerdown = (e) => {
    const [x, y] = pointInPage(e),
      radius = (16 * c.width) / c.getBoundingClientRect().width;
    const [l, t, r, b] = cropBox;
    const dx = Math.min(Math.abs(x - l), Math.abs(x - r)),
      dy = Math.min(Math.abs(y - t), Math.abs(y - b));
    dragPanel =
      dx < radius && dy < radius
        ? [Math.abs(x - l) < Math.abs(x - r) ? r : l, Math.abs(y - t) < Math.abs(y - b) ? b : t]
        : [x, y];
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!dragPanel) return;
    const [x, y] = pointInPage(e),
      [u, v] = dragPanel;
    if (u === x || y === v) return;
    cropBox = [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
    drawPanel();
  };
  c.onpointerup =
    c.onpointercancel =
    c.onlostpointercapture =
      () => {
        dragPanel = null;
      };
  $('autoPanel').onclick = () => usePanel(true);
  $('manualPanel').onclick = () => usePanel(false);
  $('fullPanel').onclick = () => {
    cropBox = [0, 0, c.width, c.height];
    drawPanel();
  };
  $('cropTrace').onclick = () => {
    const from = pending;
    if (!from || from.deck) return;
    $('trace').close('accepted');
    showPanel(
      from.panel || {
        canvas: from.canvas,
        name: from.name.replace(/\.\w+$/, '').slice(0, 90) || 'Chart',
        citation: from.citation,
      },
    );
  };
  $('autoTrace').onclick = async () => {
    const src = pending;
    const b = $('autoTrace');
    b.disabled = true;
    issue('trace');
    try {
      await new Promise((resolve) => setTimeout(resolve, 12));
      if (!src || src !== pending || !$('trace').open) return;
      const spec = styledRead(planePixels, {
        title: src.name.replace(/\.\w+$/, '').slice(0, 90) || t('Chart', '图表'),
        source: src.citation,
      });
      if (src.pdf) spec.scan.paper = src.pdf;
      applyReading(spec, src);
      $('trace').close('accepted');
    } catch (e) {
      issue('trace', t(e.message, '无法可靠读取刻度或区分数据。请裁取单幅图表，或在下方手动设置刻度。'));
    } finally {
      b.disabled = false;
    }
  };
  $('tryRead').onclick = quickRead;
  $('tryPaper').onclick = () => showPanel(paperPractice());
  $('tryBatch').onclick = () => sampleBatch().catch((e) => message(e.message));
}
