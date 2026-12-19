// Icons, the generated demonstration screenshot and the interactive SVG preview.
const icons = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1-1.5 2.4m0 3h.01"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 1 1 1h14q1 0 1-1v-5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4q0 1 1 1h14q1 0 1-1v-4"/>',
  shield: '<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8.6 12l2.3 2.3 4.5-4.7"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14.5h18M9 9v11m6-11v11"/>',
  photo:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m4 18 4-4 3 2 5-6 5 5"/><circle cx="8.5" cy="8.5" r="1.5"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 15v-3m4 3V8m4 7v-5"/>',
  sliders:
    '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pen: '<path d="M4 20l1-5L17 3l4 4L9 19zM14 6l4 4"/>',
  x: '<path d="M5 5l14 14M5 19 19 5"/>',
  undo: '<path d="M4 11h10a6 6 0 0 1 0 12" transform="translate(0 -3)"/><path d="M9 3 4 8l5 5"/>',
  replay: '<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
  chart: '<path d="M4 2v19h17M8 14l4-4 4 2 5-7"/>',
  target: '<circle cx="12" cy="12" r="8"/><path d="M12 2v6m0 8v6M2 12h6m8 0h6"/>',
  column: '<path stroke-width="3" d="M5 19V9m7 10V4m7 15v-6"/>',
  bar: '<path stroke-width="3" d="M5 5h12M5 12h15M5 19h7"/>',
  line: '<path stroke-width="2.3" d="m3 18 6-9 5 4 7-9"/>',
  scatter: '<path stroke-width="4" d="M5 18h.01M9 9h.01M15 14h.01M19 5h.01"/>',
  pick: '<path d="m13 6 4.5 4.5M15 8l4-4a2 2 0 0 1 3 3l-4 4M14 8 4 18l-1 4 4-1 10-10"/>',
};
function icon(key) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;
}

function sampleImage() {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 610;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1200, 610);
  ctx.fillStyle = '#263448';
  ctx.font = 'bold 33px Arial';
  ctx.fillText('Weekend trips by route', 64, 60);
  const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const names = ['River trail', 'Canal path'];
  const colors = ['#2459DD', '#EC692F'];
  const vals = [
    [29, 45, 38, 65, 59, 89],
    [17, 26, 52, 41, 37, 58],
  ];
  ctx.font = '25px Arial';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 5; i++) {
    const y = 506 - i * 80;
    ctx.fillStyle = i ? '#DFE5ED' : '#C1CBD9';
    ctx.fillRect(95, y, 1050, 2);
    ctx.fillStyle = '#637188';
    ctx.fillText(String(i * 20), 78, y + 8);
  }
  ctx.textAlign = 'center';
  labels.forEach((name, i) => {
    const x = 95 + 175 * (i + 0.5);
    ctx.fillStyle = '#59677C';
    ctx.fillText(name, x, 551);
    vals.forEach((vs, j) => {
      const height = 4 * vs[i];
      ctx.fillStyle = colors[j];
      ctx.fillRect(Math.round(x) - 58 + j * 62, 506 - height, 54, height);
    });
  });
  ctx.textAlign = 'left';
  names.forEach((name, i) => {
    ctx.fillStyle = colors[i];
    ctx.fillRect(394 + i * 228, 575, 20, 20);
    ctx.fillStyle = '#41536B';
    ctx.fillText(name, 425 + i * 228, 594);
  });
  return {
    canvas,
    name: 'rides.png',
    sample: true,
    config: {
      plot: [95, 106, 1145, 506],
      range: [0, 100],
      labels,
      kind: 'column',
      series: names.map((name, i) => ({ name, color: colors[i] })),
      decimals: 0,
      axis: 'Month',
      unit: 'Trips per day',
      title: 'Weekend trips by route',
      source: 'Illustrative data · riverside bike counters',
    },
  };
}
function imagePixels(canvas) {
  return canvas
    .getContext('2d', { willReadFrequently: true })
    .getImageData(0, 0, canvas.width, canvas.height);
}

function previewChart(spec, el, comparison = null) {
  if (!comparison && spec.style) return stylePreview(spec, el);
  el.classList.remove('matched');
  el.setAttribute('viewBox', '0 0 570 290');
  const { kind, series, labels } = spec;
  const bar = kind === 'bar',
    xy = kind === 'scatter',
    line = kind === 'line';
  const pos = labels.map(() => 0),
    neg = labels.map(() => 0);
  const asShares = spec.stacked === 'percent';
  const totals = labels.map((_, i) => (asShares ? series.reduce((sum, s) => sum + s.values[i], 0) : 1));
  const offsets = series.map((s) =>
    s.values.map((v, i) => {
      if (!spec.stacked || v === null) return 0;
      const acc = v < 0 ? neg : pos;
      const before = acc[i];
      acc[i] += v / totals[i];
      return before;
    }),
  );
  const values = asShares
    ? [0, 1]
    : spec.stacked
      ? [...pos, ...neg]
      : series.flatMap((s) => s.values).filter((v) => v !== null);
  if (comparison && !asShares) {
    if (spec.stacked) {
      for (const [i] of comparison.labels.entries()) {
        const same = comparison.series.map((s) => s.values[i] ?? 0);
        values.push(
          same.reduce((n, v) => n + Math.max(0, v), 0),
          same.reduce((n, v) => n + Math.min(0, v), 0),
        );
      }
    } else {
      for (const s of comparison.series) for (const v of s.values) if (v !== null) values.push(v);
    }
  }
  const min = Math.min(...values, 0),
    max = Math.max(...values, 0);
  const stride = (max - min || 1) / 5;
  const unit = 10 ** Math.floor(Math.log10(stride));
  const step = ([1, 2, 2.5, 5, 10].find((d) => d * unit >= stride) ?? 10) * unit;
  const lo = Math.floor(min / step) * step,
    hi = Math.ceil(max / step) * step || (!min ? step * 5 : 0);
  const rounds = Math.max(1, Math.round((hi - lo) / step));
  const [left, top, right, bottom] = [
    bar ? 92 : 58,
    spec.showValues && !bar ? 59 : 52,
    bar && spec.showValues ? 507 : 546,
    227,
  ];
  const w = right - left,
    h = bottom - top;
  const text = (x, y, str, anchor = 'middle', cls = '') =>
    `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${escapeXML(str)}</text>`;
  const stroke = (x, y, x2, y2, c = '#DFE6F0') =>
    `<path d="M${x} ${y}L${x2} ${y2}" fill="none" stroke="${c}"/>`;
  const fmt = (v) =>
    (Math.abs(v) < 1e-6 && v !== 0) || Math.abs(v) >= 1e6
      ? v.toExponential(1)
      : String(Number(v.toPrecision(6)));
  const magnitudeText = asShares || series.every((s) => s.format) ? (v) => fmt(v * 100) + '%' : fmt;
  const cut = (str, n) =>
    [...String(str)].length > n ? [...String(str)].slice(0, n - 1).join('') + '…' : String(str);
  const yAt = (v) => bottom - (h * (v - lo)) / (hi - lo),
    xAt = (v) => left + (w * (v - lo)) / (hi - lo);
  const n = labels.length,
    m = series.length;
  const calendar = spec.dates?.scale === 'calendar';
  const xs = calendar
    ? labels.map((v) => isoToSerial(v, spec.dates.system))
    : xy
      ? labels
      : labels.map((_, i) => i);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const gap = calendar && n > 1 ? Math.min(...xs.slice(1).map((v, i) => v - xs[i])) : 1;
  const span = maxX - minX + gap;
  const slot = (i) => (xs[i] - minX + gap / 2) / span;
  const category = (i) =>
    n === 1 || minX === maxX ? left + w / 2 : left + (w * (xs[i] - minX)) / (maxX - minX);
  const name = spec.title;
  let svg =
    `<title>${escapeXML(name)}</title>` +
    text(
      15,
      24,
      cut(name, Math.max(18, Math.floor(47 - 0.8 * spec.unit.length))),
      'start',
      'chartHeading',
    ) +
    text(554, 24, cut(spec.unit, 17), 'end');
  for (let j = 0; j <= rounds; j++) {
    const v = (Math.round(lo / step) + j) * step,
      tint = v === 0 ? '#B6C4D7' : '#E3E8F0';
    if (bar)
      svg += stroke(xAt(v), top, xAt(v), bottom, tint) + text(xAt(v), bottom + 19, magnitudeText(v));
    else
      svg +=
        stroke(left, yAt(v), right, yAt(v), tint) + text(left - 10, yAt(v) + 4, magnitudeText(v), 'end');
  }
  const slots = spec.dates && !bar ? 5 : bar ? 8 : 9,
    every = Math.max(1, Math.ceil(n / slots));
  let lastPosition = -Infinity;
  if (xy) {
    for (let j = 0; j <= (maxX === minX ? 0 : 4); j++) {
      const v = minX + ((maxX - minX) * j) / 4;
      svg += text(maxX === minX ? left + w / 2 : left + (w * j) / 4, bottom + 20, fmt(v));
    }
  } else
    labels.forEach((s, i) => {
      if (i % every) return;
      const position = bar ? top + h * slot(i) : line ? category(i) : left + w * slot(i);
      if (spec.dates && position - lastPosition < (bar ? 18 : 83)) return;
      lastPosition = position;
      if (bar) svg += text(left - 10, position + 4, cut(s, 10), 'end');
      else
        svg += text(
          spec.dates ? Math.min(530, position) : position,
          bottom + 20,
          spec.dates ? s : cut(s, Math.min(9, Math.floor((w * every) / n / 7))),
        );
    });
  series.forEach((s, j) => {
    if (line) {
      let path = '',
        newPart = true;
      s.values.forEach((v, i) => {
        if (v === null) {
          newPart = true;
          return;
        }
        path += `${newPart ? 'M' : 'L'}${category(i)} ${yAt(v)} `;
        newPart = false;
      });
      svg += `<path d="${path}" stroke="${s.color}" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width="3.3"/>`;
    }
    s.values.forEach((v, i) => {
      if (v === null) return;
      const label = escapeXML(`${labels[i]} · ${s.name} · ${displayValue(v, s)}`);
      const attr = `class="mark" data-idx="${i}" data-series="${j}" fill="${(!line && !xy && s.pointColors?.[i]) || s.color}"`;
      const hint = `<title>${label}</title>`;
      if (line || xy) {
        svg += `<circle ${attr} cx="${category(i)}" cy="${yAt(v)}" r="${n > 60 ? 2.4 : 5.5}" stroke="#fff" stroke-width="${n > 60 ? 0.4 : 2}">${hint}</circle>`;
      } else {
        const pitch = ((bar ? h : w) * gap) / span,
          bw = (pitch * 0.68) / (spec.stacked ? 1 : m);
        const start = (bar ? h : w) * slot(i) - pitch * 0.34 + (spec.stacked ? 0 : bw * j);
        const base = offsets[j][i],
          end = base + v / totals[i];
        if (bar)
          svg += `<rect ${attr} x="${Math.min(xAt(base), xAt(end))}" y="${top + start}" width="${Math.abs(xAt(end) - xAt(base))}" height="${bw * 0.9}" rx="${spec.stacked ? 0 : 1.5}">${hint}</rect>`;
        else
          svg += `<rect ${attr} x="${left + start}" y="${Math.min(yAt(end), yAt(base))}" width="${bw * 0.9}" height="${Math.abs(yAt(end) - yAt(base))}" rx="${spec.stacked ? 0 : 1.5}">${hint}</rect>`;
        if (spec.showValues) {
          const shown = String(displayValue(v, s));
          svg += bar
            ? text(
                xAt(end) + (v < 0 ? -5 : 5),
                top + start + 0.45 * bw + 3.5,
                shown,
                v < 0 ? 'end' : 'start',
                'valueTag',
              )
            : text(left + start + 0.45 * bw, yAt(end) + (v < 0 ? 13 : -4), shown, 'middle', 'valueTag');
        }
      }
    });
  });
  const perRow = m > 6 ? Math.ceil(m / 2) : m;
  const legendWidth = Math.min(153, 536 / perRow);
  if (spec.showLegend !== false)
    series.forEach((s, j) => {
      const x = 285 + ((j % perRow) - perRow / 2) * legendWidth + 14;
      const y = m > 6 ? 263 + 17 * Math.floor(j / perRow) : 272;
      svg +=
        `<circle cx="${x}" cy="${y}" r="5" fill="${s.color}"/>` +
        text(x + 12, y + 4, cut(s.name, Math.max(3, Math.floor((legendWidth - 26) / 7.2))), 'start');
    });
  el.innerHTML = svg;
}
function drawSource(canvas, source, spec, active, show) {
  const original = source.canvas;
  if (!original) return;
  const ctx = canvas.getContext('2d');
  canvas.width = original.width;
  canvas.height = original.height;
  ctx.drawImage(original, 0, 0);
  if (!show || !spec.scan) return;
  const r = Math.max(2, Math.min(canvas.width * 0.008, canvas.height * 0.016));
  spec.scan.traces.forEach((points, j) =>
    points.forEach((point, i) => {
      if (!point.xy) return;
      const [x, y] = point.xy;
      const selected = active && active.i === i && active.j === j;
      ctx.beginPath();
      ctx.arc(x, y, r * (selected ? 1.44 : 1), 0, Math.PI * 2);
      ctx.fillStyle = selected ? '#102643' : spec.series[j]?.pointColors?.[i] || spec.scan.colors[j];
      ctx.fill();
      ctx.lineWidth = r * 0.4;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      if (selected) {
        ctx.beginPath();
        ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
        ctx.strokeStyle = '#19304a';
        ctx.lineWidth = r * 0.24;
        ctx.stroke();
      }
    }),
  );
}
