// Calibrate in original image pixels even on a scaled screen.
let pending,
  planePixels,
  settings,
  pickup = -1,
  moving = null,
  tickDrag = null,
  updating = false;
const edges = () => [0, 1, 2, 3].map((i) => $('edge' + i));
const alongX = () => ['bar', 'dots'].includes($('scanKind').value);
const anchors = () => [$('tickLow').valueAsNumber, $('tickHigh').valueAsNumber];
function setScalePixels(points) {
  $('internal').checked = Boolean(points);
  $('tickRow').hidden = !points;
  $('tickLow').value = points?.[0] ?? '';
  $('tickHigh').value = points?.[1] ?? '';
  directions();
  drawBounds();
}
function canvasLocation(event, canvas) {
  const box = canvas.getBoundingClientRect();
  return [
    ((event.clientX - box.left) * canvas.width) / box.width,
    ((event.clientY - box.top) * canvas.height) / box.height,
  ];
}
function setEdges(box) {
  settings.plot = box.map(Math.round);
  edges().forEach((el, i) => (el.value = settings.plot[i]));
  drawBounds();
}
function sampleXs([l, , r], count, mode) {
  if (mode === 'fixed') return settings.fixedXs || [];
  if (mode === 'centers')
    return Array.from({ length: count }, (_, i) => Math.round(l + ((r - l) * (i + 0.5)) / count));
  return Array.from({ length: count }, (_, i) =>
    count === 1 ? (l + r) / 2 : l + ((r - l) * i) / (count - 1),
  );
}
function drawBounds() {
  const canvas = $('calibration'),
    ctx = canvas.getContext('2d');
  const w = canvas.width,
    h = canvas.height;
  const [l, t, r, b] = settings.plot;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(pending.canvas, 0, 0);
  ctx.fillStyle = 'rgba(17,39,77,.17)';
  ctx.fillRect(0, 0, w, t);
  ctx.fillRect(0, b, w, h - b);
  ctx.fillRect(0, t, l, b - t);
  ctx.fillRect(r, t, w - r, b - t);
  const scale = w / Math.max(80, canvas.clientWidth);
  const ratio = Math.max(0.3, scale);
  ctx.lineWidth = ratio * 1.8;
  ctx.strokeStyle = '#104ce5';
  ctx.strokeRect(l, t, r - l, b - t);
  if ($('scanKind').value === 'line') {
    const input = $('categories').value.trim();
    const n = input ? input.split(/[,，]/, 101).length : 0;
    if (n > 0 && n <= 100) {
      const points = sampleXs(settings.plot, n, $('linePlacement').value);
      ctx.save();
      ctx.strokeStyle = 'rgba(18,70,187,.54)';
      ctx.lineWidth = ratio;
      ctx.setLineDash([3 * ratio, 4 * ratio]);
      for (const x of points) {
        if (!Number.isFinite(x) || x < l || x > r) continue;
        ctx.beginPath();
        ctx.moveTo(x, n <= 28 ? t : Math.max(t, b - 15 * ratio));
        ctx.lineTo(x, b);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  for (const x of [l, r])
    for (const y of [t, b]) {
      ctx.beginPath();
      ctx.arc(x, y, 6 * ratio, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.stroke();
    }
  if (!$('internal').checked) return;
  anchors().forEach((value, i) => {
    if (!Number.isFinite(value)) return;
    const vertical = alongX();
    const X = vertical ? value : l + (r - l) * 0.57;
    const Y = vertical ? t + (b - t) * 0.53 : value;
    ctx.save();
    ctx.lineWidth = 2 * ratio;
    ctx.setLineDash([6 * ratio, 4 * ratio]);
    ctx.strokeStyle = '#9E4800';
    ctx.beginPath();
    ctx.moveTo(vertical ? value : l, vertical ? t : value);
    ctx.lineTo(vertical ? value : r, vertical ? b : value);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#9E4800';
    ctx.fillRect(X - 18 * ratio, Y - 9 * ratio, 36 * ratio, 18 * ratio);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + 11 * ratio + 'px sans-serif';
    ctx.fillText(i === 0 ? (zh ? '低' : 'Low') : zh ? '高' : 'High', X, Y);
    ctx.restore();
  });
}
function directions() {
  const bar = ['bar', 'dots'].includes($('scanKind').value),
    line = $('scanKind').value === 'line';
  $('linePlacementRow').hidden = !line;
  $('lowName').textContent = bar ? t('Left tick', '左端刻度') : t('Bottom tick', '底部刻度');
  $('highName').textContent = bar ? t('Right tick', '右端刻度') : t('Top tick', '顶部刻度');
  $('scaleHint').textContent = bar
    ? t(
        'Enter the values at the left and right plot edges. List categories top to bottom.',
        '填写绘图区左右边界的刻度。类别从上到下排列。',
      )
    : t(
        'Enter the actual values at the bottom and top plot edges. Keep both ticks on the same scale.',
        '输入绘图区底部和顶部的实际刻度，两端需使用同一线性尺度。',
      );
  if ($('scanKind').value === 'dots')
    $('scaleHint').textContent = t(
      'For one colored marker per row, such as a mean. Set left and right tick values and list rows top to bottom. Output uses bars.',
      '每行取一个指定颜色的标记（例如均值），按从上到下列出类别，输入左右刻度。结果为条形图。',
    );
  if ($('internal').checked) {
    $('lowName').textContent = t('Low tick value', '较低刻度值');
    $('highName').textContent = t('High tick value', '较高刻度值');
    $('scaleHint').textContent = t(
      'Drag the amber lines onto two labeled ticks. Enter the values you see there. Keep the blue box around all data.',
      '拖动两条橙色虚线，对准有标注的刻度，填写对应数值。蓝框要覆盖所有数据。',
    );
  }
  $('calHint').textContent =
    pickup >= 0
      ? t('Click a solid part of the series to sample its color.', '请点击该系列的实色区域取色。')
      : line && $('linePlacement').value === 'centers'
        ? t(
            'Include the half-space at both ends. The dashed guides should run through the category centers.',
            '蓝框两侧各留半个类别的间距，让虚线对准各个类别中心。',
          )
        : line && $('linePlacement').value === 'fixed'
          ? t(
              'The dashed guides keep the original sample positions. Choose another spacing to change them.',
              '虚线保留原有采样位置。如需重排，请更改采样方式。',
            )
          : line
            ? t(
                'Drag the blue corners. Align the sides to the first and last samples. The traces must cross the sample positions.',
                '拖动蓝色圆点。左右边界须对准第一个和最后一个数据点。曲线要经过采样位置。',
              )
            : t(
                'Drag the blue corners to the plot edges. Include the full first and last category slots. Keep the legend outside.',
                '拖动四角对齐绘图区。首尾类别均需保留完整间距，图例留在范围外。',
              );
}
function colorRows() {
  const group = $('colors');
  group.replaceChildren();
  settings.series.forEach((s, j) => {
    const row = document.createElement('div');
    row.className = 'colorrow';
    const ink = document.createElement('input');
    ink.type = 'color';
    ink.value = s.color;
    ink.setAttribute('aria-label', t(`Series ${j + 1} swatch`, `系列 ${j + 1} 的颜色`));
    ink.oninput = () => (s.color = ink.value);
    const name = document.createElement('input');
    name.value = s.name;
    name.type = 'text';
    name.maxLength = 80;
    name.setAttribute('aria-label', t(`Trace ${j + 1} name`, `测量系列 ${j + 1} 的名称`));
    name.oninput = () => (s.name = name.value);
    const eyedrop = document.createElement('button');
    eyedrop.className = 'flat';
    eyedrop.innerHTML = icon('pick');
    eyedrop.title = t('Pick from image', '从图中取色');
    eyedrop.ariaLabel = eyedrop.title;
    eyedrop.setAttribute('aria-pressed', String(pickup === j));
    eyedrop.onclick = () => {
      pickup = pickup === j ? -1 : j;
      colorRows();
    };
    const remove = document.createElement('button');
    remove.className = 'flat';
    remove.innerHTML = icon('x');
    remove.title = t('Remove series', '删除系列');
    remove.ariaLabel = remove.title;
    remove.disabled = settings.series.length === 1;
    remove.onclick = () => {
      settings.series.splice(j, 1);
      pickup = -1;
      colorRows();
    };
    row.append(ink, name, eyedrop, remove);
    group.append(row);
  });
  $('plus').disabled = settings.series.length >= SCAN_LIMIT;
  directions();
}
function addColor(value) {
  const n = settings.series.length;
  if (n >= SCAN_LIMIT) return;
  settings.series.push({ color: value || palette[n], name: t('Series ', '系列 ') + (n + 1) });
  pickup = -1;
  colorRows();
}
function suggestedColors(suggestions) {
  $('suggested').replaceChildren();
  suggestions.forEach((s) => {
    const chip = document.createElement('button');
    chip.title = t('Use detected color ', '使用检测到的颜色 ') + s.color;
    chip.ariaLabel = chip.title;
    chip.style.setProperty('--chip', s.color);
    chip.onclick = () => {
      const idx = pickup >= 0 ? pickup : settings.series.length - 1;
      settings.series[idx].color = s.color;
      pickup = -1;
      colorRows();
    };
    $('suggested').append(chip);
  });
}
function beginTrace(src, existing = false) {
  pending = src;
  $('cropTrace').hidden = Boolean(src.deck);
  updating = existing;
  pickup = -1;
  planePixels = imagePixels(src.canvas);
  const seed = existing ? src.config : src.demoConfig;
  const guide = suggest(planePixels, ['bar', 'dots'].includes(seed?.kind));
  const c = $('calibration');
  c.width = planePixels.width;
  c.height = planePixels.height;
  $('scanKind').value = seed?.kind ?? 'column';
  $('fileCaption').textContent = src.name + ' · ' + c.width + ' × ' + c.height;
  $('low').value = seed?.range[0] ?? '';
  $('high').value = seed?.range[1] ?? '';
  $('categories').value = seed?.labels.join(', ') ?? '';
  $('digits').value = seed?.decimals ?? '';
  $('tol').value = seed?.tolerance ?? 44;
  settings = { series: seed ? structuredClone(seed.series) : [], plot: seed?.plot || guide.plot };
  const keep = seed?.kind === 'line' && Array.isArray(seed.xPixels) && seed.xPixels.length > 0;
  const placement = $('linePlacement');
  settings.fixedXs = keep ? seed.xPixels.slice() : null;
  placement.querySelector('[value=fixed]').hidden = !keep;
  placement.querySelector('[value=fixed]').disabled = !keep;
  placement.value = !keep
    ? 'ends'
    : seed.xPixels.every(
          (v, i) =>
            v ===
            Math.round(
              settings.plot[0] +
                ((settings.plot[2] - settings.plot[0]) * (i + 0.5)) / seed.xPixels.length,
            ),
        )
      ? 'centers'
      : 'fixed';
  if (!seed) {
    const [first, second] = initialColors(guide.colors);
    addColor(first?.color);
    if (second) addColor(second.color);
  }
  $('trace').returnValue = '';
  openDialog('trace');
  colorRows();
  suggestedColors(guide.colors);
  setEdges(settings.plot);
  setScalePixels(seed ? seed.scalePixels : guide.scalePixels);
  if (!guide.grid.length && !existing)
    issue(
      'trace',
      t(
        'No clear grid found. Adjust all four edges before tracing.',
        '未检测到清晰网格，请先调整四边。',
      ),
    );
}
function useTrace() {
  try {
    const rawLabels = $('categories').value.trim();
    insist(rawLabels, t('Type one category label per sample.', '请输入每个采样点的类别。'));
    const labels = rawLabels.split(/[,，]/).map((s) => s.trim());
    insist(labels.every(Boolean), t('Fill each category label.', '请补全类别名称。'));
    const range = [$('low'), $('high')].map((el) => el.valueAsNumber);
    insist(
      range.every(validNumber) && range[1] > range[0],
      t(
        'Enter the actual low and high ticks. The high value must be greater.',
        '请填写实际刻度，最大值必须大于最小值。',
      ),
    );
    const config = {
      title: updating
        ? current.title
        : pending.name.replace(/\.\w+$/, '').slice(0, 90) || t('Chart', '图表'),
      kind: $('scanKind').value,
      labels,
      range,
      source: updating
        ? current.source
        : pending.citation || t('Measured from chart image', '由图表截图测量'),
      axis: updating ? current.axis : pending.demoConfig?.axis || t('Category', '类别'),
      unit: updating ? current.unit : pending.demoConfig?.unit || '',
      series: structuredClone(settings.series),
      plot: edges().map((el) => el.valueAsNumber),
      ...($('internal').checked ? { scalePixels: anchors() } : {}),
      tolerance: $('tol').valueAsNumber,
      ...($('digits').value !== '' ? { decimals: $('digits').valueAsNumber } : {}),
    };
    if (config.kind === 'line' && $('linePlacement').value !== 'ends') {
      config.xPixels = sampleXs(config.plot, labels.length, $('linePlacement').value);
      insist(
        config.xPixels.length === labels.length,
        t(
          'The number of labels changed. Choose a new spacing for the line.',
          '标签数量已变化，请重新选择折线采样位置。',
        ),
      );
    }
    const next = styledScan(planePixels, config);
    if (updating && current.style) next.style = { ...current.style, image: next.style.image };
    if (pending.pdf || (updating && current.scan?.paper))
      next.scan.paper = pending.pdf || current.scan.paper;
    if (updating && current.series.length === next.series.length)
      next.series.forEach((s, i) => {
        if (current.series[i].format && Math.abs(config.range[1]) <= 1)
          s.format = current.series[i].format;
      });
    if (updating && current.scan?.sha256) next.scan.sha256 = current.scan.sha256;
    $('showDots').checked = true;
    adopt(next, { ...pending, config }, true);
    $('trace').close('accepted');
    if (next.scan.traces.some((row) => row.some((p) => p.gap === 'Bar beyond plot edge'))) {
      const msg = t(
        'A bar continues past the blue box. Its value is blank. Choose Adjust trace and expand the box.',
        '有柱形超出蓝框，相应数值已留空。请点「调整识别」扩大蓝框。',
      );
      warn(msg);
      message(msg);
      return;
    }
    message(
      t(
        'Review the points and change the titles before exporting.',
        '导出前请核对测量点并修改图表信息。',
      ),
    );
  } catch (e) {
    issue('trace', e.message);
  }
}
function setupTrace() {
  const c = $('calibration');
  $('trace').onclose = () => {
    const original = pending?.deck;
    if (
      original &&
      !updating &&
      $('trace').returnValue !== 'accepted' &&
      !document.querySelector('dialog[open]')
    )
      displayDeck(original);
    planePixels = null;
    pending = null;
    settings = null;
    moving = null;
    tickDrag = null;
    c.width = 1;
    c.height = 1;
  };
  $('plus').onclick = () => addColor();
  $('internal').onchange = () => {
    $('low').value = $('high').value = '';
    const [l, t, r, b] = settings.plot;
    const pair = alongX() ? [l, r] : [b, t];
    const shift = Math.trunc((pair[1] - pair[0]) * 0.1);
    setScalePixels($('internal').checked ? [pair[0] + shift, pair[1] - shift] : null);
  };
  $('tickLow').oninput = $('tickHigh').oninput = drawBounds;
  $('linePlacement').onchange = () => {
    directions();
    drawBounds();
  };
  $('categories').oninput = () => {
    if ($('scanKind').value === 'line') drawBounds();
  };
  $('scanKind').onchange = () => {
    $('low').value = $('high').value = '';
    if (!updating) $('guess').click();
    else setScalePixels(null);
  };
  $('guess').onclick = () => {
    try {
      const g = suggest(planePixels, ['bar', 'dots'].includes($('scanKind').value));
      $('low').value = $('high').value = '';
      setEdges(g.plot);
      setScalePixels(g.scalePixels);
      suggestedColors(g.colors);
      issue(
        'trace',
        g.grid.length
          ? ''
          : t('No clear grid. Align the edges by hand.', '未检测到清晰网格，请手动对齐。'),
      );
    } catch (e) {
      issue('trace', e.message);
    }
  };
  edges().forEach(
    (el) =>
      (el.onchange = () => {
        const box = edges().map((x) => x.valueAsNumber);
        try {
          setEdges(bounds(planePixels, box));
          issue('trace');
        } catch (e) {
          issue('trace', e.message);
        }
      }),
  );
  c.onpointerdown = (e) => {
    const [x, y] = canvasLocation(e, c);
    if (pickup >= 0) {
      try {
        settings.series[pickup].color = pick(planePixels, Math.floor(x), Math.floor(y));
        pickup = -1;
        colorRows();
        issue('trace');
      } catch (err) {
        issue('trace', err.message);
      }
      return;
    }
    const [l, t, r, b] = settings.plot;
    if ($('internal').checked) {
      const px = c.width / Math.max(1, c.clientWidth);
      const coord = alongX() ? x : y;
      const distance = anchors().map((v) => Math.abs(coord - v));
      const closest = distance[0] < distance[1] ? 0 : 1;
      const corner =
        Math.min(Math.abs(x - l), Math.abs(x - r)) < 11 * px &&
        Math.min(Math.abs(y - t), Math.abs(y - b)) < 11 * px;
      if (!corner && distance[closest] < 12 * px) {
        tickDrag = closest;
        c.setPointerCapture(e.pointerId);
        return;
      }
    }
    moving = [Math.abs(x - l) < Math.abs(x - r) ? 0 : 2, Math.abs(y - t) < Math.abs(y - b) ? 1 : 3];
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (tickDrag !== null) {
      const [x, y] = canvasLocation(e, c),
        [l, t, r, b] = settings.plot;
      const value = alongX() ? clamp(x, l, r) : clamp(y, t, b);
      $(tickDrag === 0 ? 'tickLow' : 'tickHigh').value = Math.round(value);
      drawBounds();
      return;
    }
    if (!moving) return;
    const [x, y] = canvasLocation(e, c);
    const [a, k] = moving;
    const q = [...settings.plot];
    q[a] = a === 0 ? clamp(x, 0, q[2] - 10) : clamp(x, q[0] + 10, c.width);
    q[k] = k === 1 ? clamp(y, 0, q[3] - 10) : clamp(y, q[1] + 10, c.height);
    setEdges(q);
  };
  c.onpointerup =
    c.onpointercancel =
    c.onlostpointercapture =
      () => {
        moving = null;
        tickDrag = null;
      };
  $('doScan').onclick = useTrace;
}
