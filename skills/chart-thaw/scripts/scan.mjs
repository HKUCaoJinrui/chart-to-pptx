import {
  insist,
  color,
  normalize,
  validNumber,
  escapeXML as esc,
  MAX_ROWS,
  SCAN_LIMIT,
} from './model.mjs';

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const rgb = (s) => [1, 3, 5].map((i) => parseInt(color(s).slice(i, i + 2), 16));
const hex = (nums) =>
  '#' +
  nums
    .map((n) => Math.round(n).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const point = (image, x, y) => 4 * (y * image.width + x);

export function pick(image, x, y) {
  insist(
    Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      x < image.width &&
      y >= 0 &&
      y < image.height,
    'Pick a pixel inside the image.'
  );
  const k = point(image, x, y);
  insist(image.data[k + 3] > 64, 'Choose a solid color, away from the transparent background.');
  return hex([image.data[k], image.data[k + 1], image.data[k + 2]]);
}
function bounds(im, plot) {
  insist(
    Array.isArray(plot) && plot.length === 4 && plot.every(Number.isFinite),
    'Plot needs four pixel coordinates [left, top, right, bottom].'
  );
  const [l, t, r, b] = plot;
  insist(
    l >= 0 && t >= 0 && r <= im.width && b <= im.height && r - l >= 10 && b - t >= 10,
    'Set plot bounds inside the image, at least 10 pixels on each side.'
  );
  return [l, t, r, b];
}

// A grid line can stop at a tick, or be absent at an edge. Look for short,
// repeated marks perpendicular to each axis before changing the initial guess.
function regularSpacing(grid) {
  if (grid.length < 3) return null;
  const gaps = grid.slice(1).map((b, i) => b - grid[i]);
  const medianGap = [...gaps].sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 2)];
  const jumps = gaps.map((g) => Math.round(g / medianGap));
  if (medianGap < 9 || jumps.some((n) => n < 1 || n > 3)) return null;
  const spacing = (grid.at(-1) - grid[0]) / jumps.reduce((a, b) => a + b, 0);
  if (gaps.some((g, i) => Math.abs(g - spacing * jumps[i]) > 2)) return null;
  return spacing;
}
function tickGuide(data, at, u, v, horizontal, box, grid, spans) {
  const fallback = { plot: box, grid };
  let spacing = regularSpacing(grid);
  if (spacing === null) return fallback;
  const dark = (a, b) => {
    if (a < 0 || a >= u || b < 0 || b >= v) return false;
    const k = at(a, b);
    const hi = Math.max(data[k], data[k + 1], data[k + 2]);
    const lo = Math.min(data[k], data[k + 1], data[k + 2]);
    return hi < 164 && hi - lo < 57 && data[k + 3] > 140;
  };
  const near = horizontal ? box[3] : box[0];
  const votes = new Uint16Array(u);
  const radius = Math.min(42, Math.ceil(u * 0.067));
  for (let a = Math.max(0, near - radius); a < Math.min(u, near + radius + 1); a++) {
    for (const b of grid) {
      if ((dark(a, b) || dark(a, b + 1) || dark(a, b - 1)) && !dark(a, b - 3) && !dark(a, b + 3))
        votes[a]++;
    }
  }
  const ticks = segments(votes, Math.max(3, Math.ceil(grid.length * 0.65))).filter(
    ([a, z]) => z - a >= 2 && z - a < 24
  );
  if (!ticks.length) return fallback;
  const [first, last] = horizontal ? ticks[0] : ticks.at(-1);
  const length = last - first + 1;
  const extra = (guess) => {
    let best = -1,
      hits = 0;
    for (let b = Math.round(guess) - 2; b <= Math.round(guess) + 2; b++) {
      let n = 0;
      for (let a = first; a <= last; a++) if (dark(a, b)) n++;
      if (n > hits) {
        hits = n;
        best = b;
      }
    }
    return hits >= Math.max(3, length * 0.62) ? best : -1;
  };
  // Compression can join the tick and its label, extending one end of an
  // otherwise valid gridline. Require a matching far edge, a real tick in
  // the same band, and a regular grid before putting a rejected line back.
  const farEdge = horizontal ? box[1] : box[2] - 1;
  const additions = spans
    .filter(
      (s) =>
        !grid.includes(s.b) &&
        Math.abs((horizontal ? s.left : s.right) - farEdge) < u * 0.035 &&
        s.left <= first + 1 &&
        s.right >= last - 1 &&
        extra(s.b) === s.b
    )
    .map((s) => s.b);
  const expanded = [...grid, ...additions].sort((a, b) => a - b);
  const step = regularSpacing(expanded);
  const lines = step !== null ? expanded : [...grid];
  if (step !== null) spacing = step;
  const before = extra(lines[0] - spacing),
    after = extra(lines.at(-1) + spacing);
  if (before !== -1) lines.unshift(before);
  if (after !== -1) lines.push(after);
  let lo = horizontal ? box[1] : last;
  let hi = horizontal ? first : box[2];
  if (hi - lo < 10) return fallback;
  const side = horizontal ? -1 : 1;
  const edge = horizontal ? lines[0] : lines.at(-1);
  let start = lines[0],
    end = lines.at(-1);
  const tickEdge = new Map();
  // Identify regularly spaced category ticks on the perpendicular axis.
  // Scan outwards from the last guide and ignore other labels or text.
  const limit = Math.round(spacing * 0.7) + 2;
  for (let a = lo - 2; a <= hi + 2; a++) {
    for (let d = -2; d <= limit; d++) {
      const b = edge + d * side;
      if (!dark(a, b) || dark(a, b - side)) continue;
      let size = 1;
      while (size < length + 4 && dark(a, b + size * side)) size++;
      if (size < Math.max(3, length - 2) || size > length + 2) continue;
      if (dark(a + 3, b + side) || dark(a - 3, b + side)) continue;
      if (!tickEdge.has(b)) tickEdge.set(b, []);
      tickEdge.get(b).push(a);
    }
  }
  const ranked = [...tickEdge].sort((a, b) => b[1].length - a[1].length);
  for (const [position, marks] of ranked) {
    if (marks.length < 3 || marks.at(-1) - marks[0] < 0.55 * (hi - lo)) continue;
    const interval = (marks.at(-1) - marks[0]) / (marks.length - 1);
    if (interval < 6 || marks.some((a, i) => Math.abs(a - marks[0] - i * interval) > 2)) continue;
    const margin = Math.abs(marks[0] - lo) < interval * 0.25 ? 0 : interval / 2;
    const a = Math.round(marks[0] - margin),
      z = Math.round(marks.at(-1) + margin);
    if (
      Math.abs(a - lo) > Math.max(3, interval * 0.12) ||
      Math.abs(z - hi) > Math.max(4, interval * 0.18)
    )
      continue;
    lo = clamp(a, 0, u);
    hi = clamp(z, 0, u);
    // With a half-interval gap between the outer label and the axis,
    // suggest room for the data on either side. Keep the labeled ticks
    // as explicit scale references, independent of any guessed margin.
    const delta = (position - edge) * side;
    if (delta > 2 && Math.abs(delta - spacing / 2) <= Math.max(2, spacing * 0.08)) {
      start = Math.max(0, start - delta);
      end = Math.min(v, end + delta);
    }
    break;
  }
  const plot = horizontal ? [start, lo, end, hi] : [lo, start, hi, end];
  if (start === lines[0] && end === lines.at(-1)) return { plot, grid: lines };
  const scalePixels = horizontal ? [lines[0], lines.at(-1)] : [lines.at(-1), lines[0]];
  return { plot, grid: lines, scalePixels };
}

// Suggest only. A legend, frame or dark background can fool these guides.
// The caller must supply numeric tick values and confirm geometry.
export function suggest(image, horizontal = false) {
  const { width: w, height: h, data } = image;
  const [u, v] = horizontal ? [h, w] : [w, h];
  const at = (a, b) => (horizontal ? 4 * (a * w + b) : 4 * (b * w + a));
  const spans = [];
  for (let b = 0; b < v; b++) {
    let left = -1,
      right = -1,
      neutral = 0,
      best = 0,
      bestSpan = null;
    for (let a = 0; a <= u; a++) {
      const i = at(a, b),
        hi = Math.max(data[i], data[i + 1], data[i + 2]),
        lo = Math.min(data[i], data[i + 1], data[i + 2]);
      const ink = a < u && data[i + 3] > 46 && lo < 249;
      if (ink) {
        if (left < 0) left = a;
        right = a;
        if (hi - lo < 40) neutral++;
      }
      if ((a === u || a - right > 2) && left >= 0) {
        const span = right - left + 1;
        if (span > u * 0.36 && neutral > span * 0.16 && span > best) {
          best = span;
          bestSpan = { left, right, b };
        }
        left = -1;
        neutral = 0;
      }
    }
    if (bestSpan) spans.push(bestSpan);
  }
  const downsample = spans.filter((e, i) => !i || e.b - spans[i - 1].b > 1);
  const middle = (a) => a.sort((a, b) => a - b)[Math.floor(a.length / 2)];
  let box = [Math.round(w * 0.095), Math.round(h * 0.12), Math.round(w * 0.95), Math.round(h * 0.86)];
  let grid = [];
  if (downsample.length >= 2 && downsample.length <= 60) {
    const left = middle(downsample.map((s) => s.left)),
      right = middle(downsample.map((s) => s.right));
    const rows = downsample
      .filter((s) => Math.abs(s.left - left) < u * 0.035 && Math.abs(s.right - right) < u * 0.035)
      .map((s) => s.b);
    if (rows.length >= 2 && rows.at(-1) - rows[0] >= v * 0.27) {
      box = horizontal
        ? [rows[0], left, rows.at(-1), right + 1]
        : [left, rows[0], right + 1, rows.at(-1)];
      grid = rows;
    }
  }
  const guide = tickGuide(data, at, u, v, horizontal, box, grid, downsample);
  return { width: w, height: h, ...guide, colors: swatches(image, guide.plot) };
}

export function swatches(image, plot) {
  const [l, t, r, b] = bounds(image, plot).map(Math.round);
  const bins = new Map(),
    { data } = image;
  const step = Math.max(1, Math.floor(Math.sqrt(((r - l) * (b - t)) / 800000)));
  for (let y = t; y < b; y += step) {
    for (let x = l; x < r; x += step) {
      const k = point(image, x, y);
      if (data[k + 3] < 180) continue;
      const a = data[k],
        d = data[k + 1],
        e = data[k + 2];
      if (Math.max(a, d, e) - Math.min(a, d, e) < 32 || Math.min(a, d, e) > 218) continue;
      const key = (a >> 4) * 256 + (d >> 4) * 16 + (e >> 4);
      if (!bins.has(key)) bins.set(key, [0, 0, 0, 0]);
      const bin = bins.get(key);
      bin[0] += 1;
      bin[1] += a;
      bin[2] += d;
      bin[3] += e;
    }
  }
  const chosen = [];
  // Tiny markers contain few pixels. Rank colored ink above pale JPEG halos
  // even when the halo occupies a larger part of the image.
  const minimum = Math.max(4, (((r - l) * (b - t)) / (step * step)) * 0.000008);
  const ranked = [];
  for (const [n, ...sums] of bins.values()) {
    if (n < minimum) continue;
    const mean = sums.map((n1) => n1 / n);
    const chroma = Math.max(...mean) - Math.min(...mean);
    ranked.push({ n, mean, score: n * Math.min(1.35, chroma / 130) ** 2 });
  }
  for (const { n, mean } of ranked.sort((a, b) => b.score - a.score)) {
    if (chosen.every((s) => d2(rgb(s.color), mean) > 72 ** 2))
      chosen.push({ color: hex(mean), samples: n });
    if (chosen.length >= SCAN_LIMIT) break;
  }
  return chosen;
}

// Pick a conservative starting set. JPEG halos often mimic a second series
// with the same hue. Leave all swatches available for manual selection.
export function initialColors(colors) {
  const [first, second] = colors;
  if (!first) return [];
  if (!second || second.samples < first.samples * 0.2) return [first];
  const hue = ({ color }) => {
    const v = rgb(color);
    const center = (v[0] + v[1] + v[2]) / 3;
    const offsets = v.map((c) => c - center);
    const length = Math.hypot(...offsets);
    return offsets.map((c) => c / (length || 1));
  };
  return d2(hue(first), hue(second)) < 0.11 ? [first] : [first, second];
}

function segments(hits, min, gap = 0) {
  const runs = [];
  let start = -1,
    end = -1;
  for (let j = 0; j <= hits.length; j++) {
    if (hits[j] >= min) {
      if (start < 0) start = j;
      end = j;
    } else if (start >= 0 && (j - end > gap || j === hits.length)) {
      runs.push([start, end]);
      start = -1;
    }
  }
  return runs;
}

// Work in a common plane. 'u' goes across categories; 'v' rises away from the
// small end of the value axis. A bar is a broad contiguous run touching zero.
function barPoint(i, n, plane) {
  const { u0, u1, v0, v1, baseline, match, xy } = plane;
  const stride = (u1 - u0) / n;
  const first = Math.round(u0 + stride * i);
  const end = Math.round(u0 + stride * (i + 1));
  const width = end - first,
    size = v1 - v0;
  const cols = new Uint32Array(width);
  for (let u = first; u < end; u++) for (let v = v0; v < v1; v++) if (match(u, v)) cols[u - first]++;
  const groups = segments(cols, Math.max(2, Math.max(...cols) * 0.17), 1)
    .filter(([a, b]) => b - a + 1 >= Math.max(2, width * 0.025))
    .map(([a, b]) => {
      const hits = new Uint32Array(size);
      for (let u = first + a; u <= first + b; u++)
        for (let v = v0; v < v1; v++) if (match(u, v)) hits[v - v0]++;
      const vertical = segments(
        hits,
        Math.max(1, (b - a + 1) * 0.48),
        Math.max(1, Math.floor(size * 0.006))
      );
      return { a, b, vertical };
    });
  const bars = [];
  for (const { a, b, vertical } of groups) {
    for (const [start, end] of vertical) {
      const low = start + v0,
        high = end + v0 + 1;
      const tol = Math.max(3, size * 0.025);
      if (low > baseline + tol || high < baseline - tol || high - low < 2) continue;
      if (low < baseline - tol && high > baseline + tol) return { reason: 'Crosses baseline' };
      const valuePixel = high - baseline >= baseline - low ? high : low;
      // A clipped bar can otherwise look like an exact hit on the end tick.
      // Require an actual band outside the chosen box, not just one noisy pixel.
      const beyond = valuePixel === v1 ? v1 : valuePixel === v0 ? v0 - 1 : -1;
      if (beyond >= 0 && beyond < plane.valueExtent) {
        let extra = 0;
        for (let u = first + a; u <= first + b; u++) if (match(u, beyond)) extra++;
        if (extra >= Math.max(2, (b - a + 1) * 0.48)) return { reason: 'Bar beyond plot edge' };
      }
      bars.push({ v: valuePixel, xy: xy(first + (a + b + 1) / 2, valuePixel) });
    }
  }
  return bars.length === 1
    ? bars[0]
    : { reason: bars.length ? 'Multiple bars in slot' : 'No bar at baseline' };
}

// A categorical dot plot can encode a mean with a single symbol surrounded
// by differently colored observations. Never silently average multiple symbols.
function dotRow(i, n, plane) {
  const { u0, u1, v0, v1, match, xy } = plane;
  const stride = (u1 - u0) / n;
  const start = Math.round(u0 + stride * i),
    end = Math.round(u0 + stride * (i + 1));
  const columns = new Uint32Array(v1 - v0),
    rows = new Uint32Array(end - start);
  let sumU = 0,
    sumV = 0,
    hits = 0;
  for (let u = start; u < end; u++)
    for (let v = v0; v < v1; v++) {
      if (!match(u, v)) continue;
      columns[v - v0]++;
      rows[u - start]++;
      sumU += u + 0.5;
      sumV += v + 0.5;
      hits++;
    }
  if (hits < 4) return { reason: 'No isolated dot' };
  const xRuns = segments(columns, 1),
    yRuns = segments(rows, 1);
  if (xRuns.length !== 1 || yRuns.length !== 1) return { reason: 'Multiple dots in row' };
  const [[x0, x1]] = xRuns,
    [[y0, y1]] = yRuns;
  const w = x1 - x0 + 1,
    h = y1 - y0 + 1;
  if (
    x0 === 0 ||
    x1 === columns.length - 1 ||
    w / h > 2 ||
    h / w > 2 ||
    hits < w * h * 0.29 ||
    Math.max(w, h) > stride * 0.88
  )
    return { reason: 'Clipped or ambiguous dot' };
  return { v: sumV / hits, xy: xy(sumU / hits, sumV / hits) };
}

function linePoint(i, n, plane, positions) {
  const { u0, u1, v0, v1, match, xy } = plane;
  const u = positions?.[i] ?? (n === 1 ? (u0 + u1) / 2 : u0 + (i * (u1 - u0)) / (n - 1));
  const start = clamp(Math.floor(u), u0, u1 - 1);
  const hits = new Uint8Array(v1 - v0);
  for (let v = v0; v < v1; v++) {
    hits[v - v0] = Number(match(start, v));
    if (start > u0 && Number.isInteger(u)) hits[v - v0] += Number(match(start - 1, v));
  }
  const found = segments(hits, 1, 1);
  if (found.length !== 1) return { reason: found.length ? 'Multiple matches' : 'Color absent' };
  const [a, b] = found[0];
  if (b - a > Math.max(14, (v1 - v0) * 0.14)) return { reason: 'Vertical or ambiguous segment' };
  const v = v0 + (a + b + 1) / 2;
  return { v, xy: xy(u, v) };
}

export function scan(image, cfg) {
  const [l, t, r, b] = bounds(image, cfg?.plot).map(Math.round);
  const { kind, range, labels, series, xPixels, scalePixels } = cfg;
  insist(
    ['line', 'column', 'bar', 'dots'].includes(kind),
    'Trace a line, unstacked column/bar chart or dot rows. For XY data, import a table.'
  );
  insist(
    Array.isArray(labels) && labels.length && labels.length <= MAX_ROWS,
    'Supply one label per category or line sample.'
  );
  insist(
    Array.isArray(range) && range.length === 2 && range.every(validNumber) && range[1] > range[0],
    'Set the value scale [low, high] read from the reference ticks.'
  );
  insist(
    Array.isArray(series) && series.length >= 1 && series.length <= SCAN_LIMIT,
    'Select the colors and names of the series.'
  );
  const tolerance = cfg.tolerance ?? 44;
  insist(
    Number.isFinite(tolerance) && tolerance >= 0 && tolerance <= 115,
    'Color tolerance must be 0–115.'
  );
  const horizontal = kind === 'bar' || kind === 'dots';
  const [u0, u1, v0, v1] = horizontal ? [t, b, l, r] : [l, r, image.height - b, image.height - t];
  const xy = (u, v) => (horizontal ? [v, u] : [u, image.height - v]);
  let lowPixel = v0,
    highPixel = v1;
  if (scalePixels !== undefined) {
    insist(
      Array.isArray(scalePixels) && scalePixels.length === 2 && scalePixels.every(Number.isFinite),
      'Supply two tick positions for the lower and higher values.'
    );
    [lowPixel, highPixel] = scalePixels.map((v) => (horizontal ? v : image.height - v));
    insist(
      lowPixel >= v0 && highPixel <= v1 && highPixel - lowPixel >= 8,
      'Place the low and high ticks inside the plot in the correct order, at least 8 pixels apart.'
    );
  }
  const step = (range[1] - range[0]) / (highPixel - lowPixel);
  const low = range[0] + (v0 - lowPixel) * step;
  const baseline = clamp(v0 - low / step, v0, v1);
  insist(
    kind === 'line' || (u1 - u0) / labels.length >= 3,
    'Too many categories for this picture width.'
  );
  if (xPixels !== undefined) {
    insist(
      kind === 'line' &&
        Array.isArray(xPixels) &&
        xPixels.length === labels.length &&
        xPixels.every((x, i) => Number.isFinite(x) && x >= u0 && x <= u1 && (!i || x > xPixels[i - 1])),
      'xPixels must be increasing pixel positions inside the line plot, one per label.'
    );
  }
  const digits = cfg.decimals ?? clamp(Math.ceil(-Math.log10(step)), 0, 6);
  insist(Number.isInteger(digits) && digits >= 0 && digits <= 8, 'Choose 0–8 decimals.');
  const { width, height, data } = image;
  const colors = series.map((s) => (s.pick ? pick(image, ...s.pick) : color(s.color)));
  const tones = colors.map(rgb);
  const traces = [];
  const values = series.map((s, j) => {
    const tone = tones[j];
    insist(
      tones.slice(0, j).every((t) => d2(t, tone) > tolerance ** 2),
      'Two series colors are too similar. Choose distinct pixels or reduce tolerance.'
    );
    const match = (u, v) => {
      const k = horizontal ? (u * width + v) * 4 : ((height - 1 - v) * width + u) * 4;
      if (data[k + 3] < 72) return false;
      return (
        (data[k] - tone[0]) ** 2 + (data[k + 1] - tone[1]) ** 2 + (data[k + 2] - tone[2]) ** 2 <=
        tolerance ** 2
      );
    };
    const plane = { u0, u1, v0, v1, baseline, xy, match, valueExtent: horizontal ? width : height };
    const trace = labels.map((_, i) =>
      kind === 'line'
        ? linePoint(i, labels.length, plane, xPixels)
        : kind === 'dots'
          ? dotRow(i, labels.length, plane)
          : barPoint(i, labels.length, plane)
    );
    if (trace.every((p) => p.reason) && trace.some((p) => p.reason === 'Bar beyond plot edge'))
      throw new Error('A bar extends beyond the plot. Expand the box and check both scale ticks.');
    traces.push(
      trace.map((p) =>
        p.reason
          ? { gap: p.reason }
          : { xy: p.xy, measured: Number((low + (p.v - v0) * step).toFixed(digits)) }
      )
    );
    return {
      name: s.name,
      color: colors[j],
      origin: 'estimate',
      values: trace.map((p) => (p.reason ? null : Number((low + (p.v - v0) * step).toFixed(digits)))),
    };
  });
  return normalize({
    title: cfg.title,
    kind: kind === 'dots' ? 'bar' : kind,
    axis: cfg.axis,
    unit: cfg.unit,
    source: cfg.source,
    labels,
    series: values,
    scan: {
      method: kind,
      width,
      height,
      plot: [l, t, r, b],
      range: [...range],
      ...(scalePixels ? { scalePixels: [...scalePixels] } : {}),
      unitsPerPixel: step,
      decimals: digits,
      tolerance,
      colors,
      traces,
      ...(xPixels ? { xPixels } : {}),
    },
  });
}

// Render original pixels under hit markers. No external resources, scripts or paths.
export function overlay(spec, imageURL) {
  const {
    width,
    height,
    plot: [l, t, r, b],
    traces,
  } = spec.scan;
  const radius = Math.max(2, Math.min(width, height) / 125);
  const dots = traces
    .map((series, j) =>
      series
        .map(({ xy }, i) =>
          xy
            ? `<circle cx="${xy[0]}" cy="${xy[1]}" r="${radius}" fill="${spec.series[j].pointColors?.[i] || spec.series[j].color}" stroke="white" stroke-width="${radius * 0.45}"><title>${esc(spec.labels[i])} · ${esc(spec.series[j].name)} · ${spec.series[j].values[i]}</title></circle>`
            : ''
        )
        .join('')
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <image width="${width}" height="${height}" xlink:href="${imageURL}"/>
  <rect x="${l}" y="${t}" width="${r - l}" height="${b - t}" fill="none" stroke="#008674" stroke-width="2" stroke-dasharray="6,4"/>
  ${dots}</svg>`;
}
