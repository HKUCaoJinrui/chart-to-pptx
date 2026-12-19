// Preview the same visual properties used for native Office output. Geometry
// is illustrative. PowerPoint and Excel do their own text and tick layout.
function stylePreview(spec, el) {
  const { labels, kind } = spec,
    n = labels.length;
  const bar = kind === 'bar',
    line = kind === 'line',
    xy = kind === 'scatter';
  const calendar = spec.dates?.scale === 'calendar';
  const source = spec.style?.mode === 'faithful' ? spec.style.image : null;
  const same = source?.kind === kind;
  const box = same ? exportBox(spec, null, {}) : { width: 600, height: 300 };
  const W = box.width,
    H = box.height;
  const look = chartAppearance(spec, box);
  const { series } = look,
    m = series.length;
  const multi = spec.stacked ? 1 : m;
  const place = look.legend;
  const horizontal = ['b', 't'].includes(place),
    side = ['l', 'r'].includes(place);
  const title = !spec.style.image || look.hasTitle;
  const ratios = look.plot;
  el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  el.classList.toggle('matched', !!same);
  const fontScale = Math.min(1, H / 270, W / 410);
  const numSize = Math.min(H * 0.095, look.valueSize * (same ? 1 : fontScale));
  const labSize = Math.min(H * 0.095, look.size * (same ? 1 : fontScale));
  const labelSize = Math.min(
    H * 0.085,
    (xy || line ? pointLabelSize(spec, look) : look.labelSize) * (same ? 1 : fontScale),
  );
  const legendSize = Math.min(H * 0.09, look.legendSize * (same ? 1 : fontScale));
  const pointTitle =
    look.mode === 'faithful' ? look.titleSize : Math.max(16, look.titleSize * 1.26) * fontScale;
  const titleSize = Math.min(pointTitle, H * 0.13);
  const legendBlock = legendSize * (m > 6 ? 3.6 : 2.1);
  const valRoom = spec.showValues ? labelSize * 2.7 : 0;
  const xGap = labSize * 1.6 + (look.angle ? labSize * 1.25 : 0);
  const room = side ? Math.min(W * 0.23, legendSize * 9) : 0;
  const cap = (value, min, max) => Math.max(min, Math.min(max, value));
  const L = ratios
    ? ratios[0] * W
    : cap((bar ? labSize * 5.7 : numSize * 3.6) + (place === 'l' ? room : 0), W * 0.075, W * 0.33);
  const T = ratios
    ? ratios[1] * H
    : Math.min(
        H * 0.35,
        (title ? titleSize * 1.94 : H * 0.055) +
          (place === 't' ? legendBlock : 0) +
          (bar && look.high ? xGap : 0) +
          (bar ? 0 : valRoom / 2),
      );
  const R = ratios
    ? ratios[2] * W
    : W -
      Math.min(
        W * 0.34,
        (place === 'r' ? room : 0) +
          Math.max(W * 0.05, bar ? valRoom + numSize : numSize * 1.85) +
          (!bar && look.high ? numSize * 3 : 0),
      );
  const B = ratios
    ? ratios[3] * H
    : H -
      Math.min(
        H * 0.38,
        (bar && look.high ? labSize * 0.6 : xGap) + (place === 'b' ? legendBlock : 0) + H * 0.033,
      );
  const w = R - L,
    h = B - T;
  const cut = (str, count) =>
    [...str].length <= count ? str : [...str].slice(0, Math.max(1, count - 1)).join('') + '…';
  const short = (str, width, fs) => cut(String(str), Math.max(2, Math.floor(width / (fs * 0.58))));
  const tx = (x, y, s, size, ink, anchor = 'middle', strong = look.bold, face = look.font, deg = 0) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="central" ${deg ? 'transform="rotate(' + deg + ' ' + x + ' ' + y + ')"' : ''} style="font-family:'${face}',Arial,sans-serif;font-size:${size}px;fill:${ink};font-weight:${strong ? 700 : 400}">${escapeXML(s)}</text>`;
  const styleDash = (d) =>
    d === 'solid'
      ? ''
      : ` stroke-dasharray="${d === 'dot' ? '1.4 3' : d === 'dashDot' ? '7 3 2 3' : d === 'lgDash' ? '12 4' : '6 4'}"`;
  const stroke = (x, y, u, v, color, thick = look.rule, dash = 'solid') =>
    `<path d="M${x} ${y}L${u} ${v}" fill="none" stroke="${color}" stroke-width="${thick}"${styleDash(dash)}/>`;
  let svg = `<title>${escapeXML(spec.title)}</title><rect width="${W}" height="${H}" fill="${look.background || '#FFFFFF'}"/>`;
  if (look.plotColor)
    svg += `<rect x="${L}" y="${T}" width="${w}" height="${h}" fill="${look.plotColor}"/>`;
  const center = ratios && source?.titleCenter;
  const titleTop = title ? (center ? center * H : Math.min(T * 0.44, titleSize * 0.95)) : 0;
  if (title) {
    const align = look.titleAlign;
    const at =
      align === 'left'
        ? W * (source?.inset?.[0] || 0.04)
        : align === 'right'
          ? W * (1 - (source?.inset?.[1] || 0.04))
          : W / 2;
    svg += tx(
      at,
      titleTop,
      short(spec.title, W * 0.87, titleSize),
      titleSize,
      look.titleText,
      align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle',
      look.titleBold,
      look.titleFont,
    );
  }
  const [a, z] = styleBounds(spec);
  const step0 = (Math.max(z, 0) - Math.min(a, 0) || 1) / 5;
  const q = 10 ** Math.floor(Math.log10(step0));
  const nice = ([1, 2, 2.5, 5, 10].find((v) => v * q >= step0) || 10) * q;
  const [lo, hi, step] = look.scale || [
    Math.floor(Math.min(a, 0) / nice) * nice,
    Math.ceil(Math.max(z, 0) / nice) * nice || (!a ? nice * 5 : 0),
    nice,
  ];
  const rounds = cap(Math.floor((hi - lo) / step + 1e-6), 1, 100);
  const base = cap(0, lo, hi);
  const xAt = (v) => L + (w * (v - lo)) / (hi - lo),
    yAt = (v) => B - (h * (v - lo)) / (hi - lo);
  // Calendar and XY charts keep the distance between observations.
  const xs = calendar
    ? labels.map((v) => isoToSerial(v, spec.dates.system))
    : xy
      ? labels
      : labels.map((_, i) => i);
  const startX = Math.min(...xs),
    rangeX = Math.max(...xs) - startX;
  const gap = calendar && n > 1 ? Math.min(...xs.slice(1).map((x, i) => x - xs[i])) : 1;
  const span = bar ? h : w;
  const pitch = xy ? w / n : (span * gap) / (rangeX + gap);
  const category = (i) =>
    (bar ? T : L) +
    (xy || (line && !look.centered)
      ? rangeX === 0
        ? span / 2
        : (span * (xs[i] - startX)) / rangeX
      : ((xs[i] - startX + gap / 2) * span) / (rangeX + gap));
  function number(v) {
    const percent = look.unit === '%';
    const raw = Math.abs(v) < step * 1e-9 ? 0 : Number((v * (percent ? 100 : 1)).toPrecision(9));
    const text =
      look.scale && Math.abs(raw) < 1e12 && (!raw || Math.abs(raw) >= 1e-8)
        ? raw.toFixed(look.digits)
        : Math.abs(raw) >= 1e7
          ? raw.toExponential(1)
          : String(raw);
    const grouped =
      look.comma && !text.includes('e') ? text.replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ',') : text;
    return (look.unit.startsWith('$') ? '$' : '') + grouped + look.unit.replace('$', '');
  }
  const inkWidth = Math.max(0.32, look.rule);
  const interval = Math.max(1, Math.ceil((rounds * (bar ? 3.4 : 1.15) * numSize) / (bar ? w : h)));
  const xEdge = look.high ? R : L,
    yEdge = look.high ? T : B;
  for (let i = 0; i <= rounds; i++) {
    const v = lo + i * step,
      offset = look.high ? -1 : 1;
    if (look.grid !== 'none')
      svg += bar
        ? stroke(xAt(v), T, xAt(v), B, look.gridColor, inkWidth, look.grid)
        : stroke(L, yAt(v), R, yAt(v), look.gridColor, inkWidth, look.grid);
    if (look.ticks)
      svg += bar
        ? stroke(xAt(v), yEdge, xAt(v), yEdge + offset * numSize * 0.28, look.axisColor)
        : stroke(xEdge, yAt(v), xEdge - offset * numSize * 0.28, yAt(v), look.axisColor);
    if (i % interval) continue;
    const pad = (look.ticks ? 1.25 : 1.02) * numSize;
    svg += bar
      ? tx(xAt(v), yEdge + offset * pad, number(v), numSize, look.valueText)
      : tx(
          xEdge - offset * pad * 0.76,
          yAt(v),
          number(v),
          numSize,
          look.valueText,
          look.high ? 'start' : 'end',
        );
  }
  if (look.axisLine)
    svg += bar ? stroke(L, yEdge, R, yEdge, look.axisColor) : stroke(xEdge, T, xEdge, B, look.axisColor);
  if (look.categoryLine)
    svg += bar
      ? stroke(xAt(base), T, xAt(base), B, look.categoryColor)
      : stroke(L, yAt(base), R, yAt(base), look.categoryColor);
  const every = Math.max(
    1,
    Math.ceil(((bar ? 1.2 : calendar ? 6.3 : look.angle ? 1.7 : 2.5) * labSize) / pitch),
  );
  const marks = xy
    ? Array.from({ length: rangeX ? 5 : 1 }, (_, i) => [
        rangeX ? L + (i * w) / 4 : L + w / 2,
        Number((startX + (i * rangeX) / 4).toPrecision(7)),
      ])
    : [];
  for (const [x, tick] of marks)
    svg += tx(x, B + labSize, short(tick, w / 4, labSize), labSize, look.text);
  for (let i = 0; !xy && i < n; i += every) {
    const label = short(
      labels[i],
      bar ? Math.max(L - labSize * 1.08, labSize * 2) : pitch * every * (look.angle ? 2.1 : 1.04),
      labSize,
    );
    const sep = labSize * (look.categoryTicks ? 1.18 : 0.99);
    if (bar) svg += tx(L - sep * 0.75, category(i), label, labSize, look.text, 'end');
    else
      svg += tx(
        category(i),
        B + sep,
        label,
        labSize,
        look.text,
        look.angle < 0 ? 'end' : look.angle > 0 ? 'start' : 'middle',
        look.bold,
        look.font,
        look.angle,
      );
  }
  if (look.categoryTicks && !xy && !calendar) {
    const count = line && !look.centered ? n : n + 1;
    for (let i = 0; i < count; i++) {
      const p = (bar ? T : L) + (i * (bar ? h : w)) / Math.max(1, count - 1);
      svg += bar
        ? stroke(L, p, L - labSize * 0.3, p, look.categoryColor)
        : stroke(p, B, p, B + labSize * 0.3, look.categoryColor);
    }
  }
  const bw = pitch / (multi + look.gap / 100 - ((multi - 1) * look.overlap) / 100);
  const stride = bw * (1 - look.overlap / 100);
  const pos = Array(n).fill(0),
    neg = Array(n).fill(0);
  const totals = labels.map((_, i) =>
    spec.stacked === 'percent' ? series.reduce((v, s) => v + s.values[i], 0) : 1,
  );
  const point = (x, y, k, ink, attr, hint) => {
    const size = look.marker === 'none' ? Math.max(5, k) : k;
    const attrs =
      attr + ` transform="translate(${x} ${y})" fill="${look.marker === 'none' ? 'transparent' : ink}"`;
    if (['plus', 'x', 'star', 'dash'].includes(look.marker)) {
      const plus = `M${-k} 0H${k}M0 ${-k}V${k}`,
        r = k * 0.79;
      const cross = `M${-r} ${-r}L${r} ${r}M${-r} ${r}L${r} ${-r}`;
      const d =
        look.marker === 'dash'
          ? `M${-k} 0H${k}`
          : look.marker === 'star'
            ? plus + cross
            : look.marker === 'x'
              ? cross
              : plus;
      return `<path ${attrs} d="${d}" stroke="${ink}" stroke-width="${Math.max(0.45, k * 0.42)}" stroke-linecap="round">${hint}</path>`;
    }
    if (look.marker === 'square')
      return `<rect ${attrs} x="${-k}" y="${-k}" width="${k * 2}" height="${k * 2}">${hint}</rect>`;
    if (look.marker === 'triangle' || look.marker === 'diamond')
      return `<path ${attrs} d="M0 ${-k}L${k} ${look.marker === 'diamond' ? 0 : k}L0 ${k}L${-k} ${look.marker === 'diamond' ? 0 : k}Z">${hint}</path>`;
    return `<circle ${attrs} r="${size}">${hint}</circle>`;
  };
  const positions = pointLabelPlan(spec, look);
  series.forEach((s, j) => {
    if (line) {
      let d = '',
        newSegment = true;
      s.values.forEach((v, i) => {
        if (v === null) {
          newSegment = true;
          return;
        }
        d += (newSegment ? 'M' : 'L') + category(i) + ' ' + yAt(v) + ' ';
        newSegment = false;
      });
      svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${look.stroke}" stroke-linecap="round" stroke-linejoin="round"${styleDash(look.dash)}/>`;
    }
    s.values.forEach((raw, i) => {
      if (raw === null) return;
      const attr = `class="mark" data-idx="${i}" data-series="${j}"`;
      const hint = `<title>${escapeXML(labels[i] + ' · ' + s.name + ' · ' + displayValue(raw, s))}</title>`;
      if (line || xy) {
        const x = category(i),
          y = yAt(raw);
        svg += point(x, y, look.markerSize / 2, s.color, attr, hint);
        if (positions) {
          const p = positions[j][i];
          const distance =
            labelSize * 0.95 + (look.marker === 'none' ? look.stroke / 2 : look.markerSize / 2);
          const offset = p === 't' ? -distance : p === 'b' ? distance : 0;
          const side = p === 'r' ? 1 : p === 'l' ? -1 : 0;
          svg += tx(
            x + side * distance * 0.8,
            cap(y + offset, labelSize * 0.62, H - labelSize * 0.62),
            displayValue(raw, s),
            labelSize,
            look.labelText,
            side === 1 ? 'start' : side === -1 ? 'end' : 'middle',
          );
        }
        return;
      }
      const v = raw / totals[i],
        acc = v >= 0 ? pos : neg;
      const start = spec.stacked ? acc[i] : base,
        end = spec.stacked ? acc[i] + v : v;
      acc[i] += v;
      const axis = category(i) + (spec.stacked ? 0 : (j - (multi - 1) / 2) * stride);
      const paint = s.pointColors?.[i] || s.color;
      const x = bar ? Math.min(xAt(start), xAt(end)) : axis - bw / 2;
      const y = bar ? axis - bw / 2 : Math.min(yAt(start), yAt(end));
      const sizeX = bar ? Math.abs(xAt(end) - xAt(start)) : bw,
        sizeY = bar ? bw : Math.abs(yAt(end) - yAt(start));
      svg += `<rect ${attr} x="${x}" y="${y}" width="${sizeX}" height="${sizeY}" fill="${paint}">${hint}</rect>`;
      if (spec.showValues) {
        const sign = raw < 0 ? -1 : 1,
          shown = String(displayValue(raw, s));
        const outside = bar ? xAt(end) + sign * labelSize * 0.42 : yAt(end) - sign * labelSize * 0.84;
        const position = cap(outside, labelSize * 0.56, (bar ? W : H) - labelSize * 0.66);
        const right = bar ? position : axis;
        const alignment =
          bar && sign > 0 && right + shown.length * labelSize * 0.58 > W - 2
            ? 'end'
            : bar && sign > 0
              ? 'start'
              : bar
                ? 'end'
                : 'middle';
        svg += tx(right, bar ? axis : position, shown, labelSize, look.labelText, alignment);
      }
    });
  });
  if (place !== 'none') {
    const k = Math.min(
      legendSize,
      Math.max(4, horizontal ? (W * 0.91) / Math.min(m, 6) / 5 : h / (m * 1.3)),
    );
    const perLine = horizontal ? (m > 6 ? Math.ceil(m / 2) : m) : 1;
    const spacing = Math.min(
      (W * 0.92) / perLine,
      Math.max(...series.map((s) => [...s.name].length * 0.54 + 2.5)) * k,
    );
    const desc = horizontal
      ? (look.legendAt ?? (place === 't' ? (T + titleTop) / 2 / H : 1 - (legendBlock * 0.47) / H)) * H
      : (T + B - m * k * 1.35) * 0.5 + k * 0.68;
    series.forEach((s, j) => {
      const x = horizontal
        ? W * 0.5 + ((j % perLine) - perLine / 2) * spacing + 0.22 * k
        : place === 'l'
          ? k * 0.4
          : R + k * 0.7;
      const y = desc + k * 1.32 * (Math.floor(j / perLine) - (horizontal && m > 6 ? 0.5 : 0));
      svg += line
        ? stroke(x, y, x + k * 1.12, y, s.color, look.stroke, look.dash)
        : xy
          ? point(x + k * 0.32, y, k * 0.32, s.color, '', '')
          : `<rect x="${x}" y="${y - k * 0.31}" width="${k * 0.62}" height="${k * 0.62}" fill="${s.color}"/>`;
      svg += tx(
        x + (line ? 1.35 : 0.87) * k,
        y,
        short(s.name, (horizontal ? spacing : room) - 1.62 * k, k),
        k,
        look.legendText,
        'start',
      );
    });
  }
  el.innerHTML = svg;
}
