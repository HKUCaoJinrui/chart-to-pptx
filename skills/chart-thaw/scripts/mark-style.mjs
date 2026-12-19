// Estimate physical styling from an already reviewed measurement. This pass
// reads pixels only and never contributes a value to a chart.
import { amedian } from './auto-geometry.mjs';
const boundedInk = (n, min, max) => Math.max(min, Math.min(n, max));
export const lookRound = (n) => Number(n.toFixed(3));
const rgbHex = (rgb) =>
  '#' +
  rgb
    .map((x) => Math.round(x).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const hexComponents = (ink) => [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16));
function colorDistance(data, i, rgb) {
  return (data[i] - rgb[0]) ** 2 + (data[i + 1] - rgb[1]) ** 2 + (data[i + 2] - rgb[2]) ** 2;
}
export function pictureInk(image) {
  const { width: w, height: h, data } = image;
  const index = (x, y) => 4 * (Math.floor(y) * w + Math.floor(x));
  const valid = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const match = (x, y, rgb, radius = 45) => {
    if (!valid(x, y)) return false;
    const i = index(x, y);
    return data[i + 3] >= 122 && colorDistance(data, i, rgb) <= radius ** 2;
  };
  const tone = (x, y) => {
    if (!valid(x, y)) return null;
    const k = index(x, y);
    const a = data[k + 3] / 255;
    return [data[k], data[k + 1], data[k + 2]].map((q) => Math.round(q * a + (1 - a) * 255));
  };
  // Measure text on the dark part of the antialiased strokes, not the box edges.
  function text(pieces) {
    const dark = [];
    let n = 0;
    for (const box of pieces.slice(0, 20)) {
      for (let y = Math.max(0, box.t); y < Math.min(h, box.b); y++)
        for (let x = Math.max(0, box.l); x < Math.min(w, box.r); x++) {
          if (++n > 56000) break;
          const rgb = tone(x, y);
          const sum = rgb[0] + 2 * rgb[1] + rgb[2];
          if (sum < 830 && Math.max(...rgb) - Math.min(...rgb) < 119) dark.push([sum, rgb]);
        }
    }
    if (!dark.length) return;
    dark.sort((a, b) => a[0] - b[0]);
    const strongest = dark.slice(0, Math.max(3, Math.ceil(dark.length * 0.19)));
    return rgbHex([0, 1, 2].map((j) => amedian(strongest.map((p) => p[1][j]))));
  }
  function field(rect) {
    const [l, t, r, b] = rect,
      bins = new Map();
    for (let j = 0; j < 21; j++)
      for (let i = 0; i < 23; i++) {
        const rgb = tone(l + ((r - l) * (i + 0.25)) / 23, t + ((b - t) * (j + 0.25)) / 21);
        if (!rgb || Math.min(...rgb) < 167) continue;
        const bin = rgb.map((x) => x >> 3).join();
        if (!bins.has(bin)) bins.set(bin, []);
        bins.get(bin).push(rgb);
      }
    const samples = [...bins.values()].sort((a, b) => b.length - a.length)[0];
    if (samples?.length > 146)
      return [0, 1, 2].map((j) => Math.round(amedian(samples.map((rgb) => rgb[j]))));
    return [255, 255, 255];
  }
  return { tone, text, field, match };
}
function styleAtRun(pixel, vertical, at, lo, hi, bg, reach) {
  const lengths = Math.floor(hi - lo);
  if (lengths < 24) return null;
  const stride = Math.max(1, Math.round(lengths / 1400));
  const lines = [];
  for (let k = Math.round(at) - reach; k <= Math.round(at) + reach; k++) {
    const hits = [];
    let starts = 0,
      start = false;
    for (let u = Math.ceil(lo) + 1; u < hi - 1; u += stride) {
      const rgb = vertical ? pixel.tone(k, u) : pixel.tone(u, k);
      const mark =
        rgb &&
        Math.max(...rgb) - Math.min(...rgb) < 62 &&
        bg[0] - rgb[0] + 2 * (bg[1] - rgb[1]) + (bg[2] - rgb[2]) > 36;
      if (mark) {
        if (!start) starts++;
        hits.push(rgb);
      }
      start = mark;
    }
    if (hits.length * stride < lengths * 0.13) continue;
    const ink = [0, 1, 2].map((i) => Math.round(amedian(hits.map((rgb) => rgb[i]))));
    const n = hits.filter(
      (rgb) => (rgb[0] - ink[0]) ** 2 + (rgb[1] - ink[1]) ** 2 + (rgb[2] - ink[2]) ** 2 <= 19 ** 2,
    ).length;
    const strength = (n * stride) / lengths;
    const opacity = Math.max(0.1, (3 * 255 - ink[0] - ink[1] - ink[2]) / 765);
    if (strength >= 0.145)
      lines.push({
        k,
        ink,
        starts,
        strength,
        opacity,
        rank: (strength * opacity ** 0.45) / (1 + Math.abs(k - at) * 0.095),
      });
  }
  if (!lines.length) return null;
  const best = lines.sort((a, b) => b.rank - a.rank)[0];
  const size = lines
    .filter((line) => Math.abs(line.k - best.k) <= 3 && line.strength >= best.strength * 0.65)
    .reduce((total, line) => total + Math.min(1, line.opacity / best.opacity), 0);
  return {
    ...best,
    size: lookRound(boundedInk(size, 0.5, 6)),
    pattern:
      best.starts >= Math.max(9, lengths / 25) && best.strength < 0.83
        ? lengths / best.starts < 7
          ? 'dot'
          : 'dash'
        : 'solid',
  };
}
function shortTicks(ink, locs, edge, move, vertical, background) {
  const size = boundedInk(Math.floor(Math.abs(locs.at(-1) - locs[0]) * 0.008), 3, 8);
  let score = 0;
  for (const u of locs) {
    let found = 0;
    for (let j = 2; j <= size + 1; j++) {
      const v = edge + j * move;
      for (let i = -2; i <= 2; i++) {
        const p = vertical ? ink.tone(u + i, v) : ink.tone(v, u + i);
        if (p && p.reduce((sum, a, k) => sum + background[k] - a, 0) >= 135) {
          found++;
          break;
        }
      }
    }
    if (found >= size * 0.67) score++;
  }
  return score >= Math.max(2, locs.length * 0.58);
}
export function measureGrid(image, spec, ink, ticks, high, centered) {
  const { width: w, height: h } = image;
  const bar = spec.kind === 'bar';
  const [l, t, r, b] = spec.scan.plot;
  const bg = ink.field([l, t, r, b]),
    paper = ink.field([0, 0, w, Math.max(2, Math.min(t, Math.floor(h * 0.06)))]);
  const u0 = bar ? t : l,
    u1 = bar ? b : r;
  const n = spec.labels.length;
  const first = bar ? l : b;
  const boundary = bar ? (high ? t : b) : high ? r : l;
  const eligible = ticks.filter((p) => Math.abs(p - first) > 4);
  const lines = eligible.map((p) => styleAtRun(ink, bar, p, u0, u1, bg, 3)).filter(Boolean);
  const present = lines.length && lines.length >= Math.max(1, eligible.length * 0.35);
  const x = styleAtRun(ink, bar, first, u0, u1, bg, 2);
  const y = styleAtRun(ink, !bar, boundary, bar ? l : t, bar ? r : b, bg, 2);
  const result = { grid: 'none', categoryLine: !!x, axisLine: !!y };
  if (present) {
    const pattern = lines
      .map((z) => z.pattern)
      .sort(
        (a, b) =>
          lines.filter((q) => q.pattern === b).length - lines.filter((q) => q.pattern === a).length,
      )[0];
    result.grid = pattern;
    result.gridColor = rgbHex([0, 1, 2].map((i) => amedian(lines.map((z) => z.ink[i]))));
    result.rule = lookRound(amedian(lines.map((z) => z.size)));
  }
  if (x) result.categoryColor = rgbHex(x.ink);
  if (y) result.axisColor = rgbHex(y.ink);
  if (Math.min(...paper) < 252) result.background = rgbHex(paper);
  if (Math.min(...bg) < 252 || result.background) result.plotColor = rgbHex(bg);
  result.ticks = shortTicks(ink, ticks, boundary, bar === high ? -1 : 1, bar, bg);
  const count = spec.kind === 'line' && !centered ? n : n + 1;
  const positions = Array.from(
    { length: count },
    (_, j) => u0 + ((u1 - u0) * j) / Math.max(1, count - 1),
  );
  result.categoryTicks = shortTicks(ink, positions, first, bar ? -1 : 1, !bar, bg);
  return result;
}
function measureGaps(ink, spec) {
  const { scan, series, labels, stacked } = spec;
  const bar = spec.kind === 'bar';
  const [l, t, r, b] = scan.plot,
    pitch = (bar ? b - t : r - l) / labels.length;
  if (pitch < 3) return {};
  const starts = scan.scalePixels || (bar ? [l, r] : [b, t]);
  const zero = starts[0] - ((starts[1] - starts[0]) * scan.range[0]) / (scan.range[1] - scan.range[0]);
  const spacing = [],
    widths = [];
  for (let i = 0; i < Math.min(48, labels.length); i++) {
    let before;
    for (let j = 0; j < series.length; j++) {
      const q = scan.traces[j]?.[i];
      if (!q?.xy) continue;
      const rgb = hexComponents(series[j].pointColors?.[i] || series[j].color);
      const [u, v] = bar ? [q.xy[1], q.xy[0]] : q.xy;
      const base = q.from ?? boundedInk(zero, bar ? l : t, bar ? r : b);
      const p = v * 0.61 + base * 0.39;
      const filled = (x) => (bar ? ink.match(p, x, rgb) : ink.match(x, p, rgb));
      let a = Math.floor(u),
        z = a;
      if (!filled(a)) continue;
      while (a > 0 && u - a < pitch && filled(a - 1)) a--;
      while (z - u < pitch && filled(z + 1)) z++;
      const width = z - a + 1;
      if (width < 2 || width >= pitch * 1.05) continue;
      const center = (a + z + 1) / 2;
      widths.push(width);
      if (before != null && center > before) spacing.push(center - before);
      before = center;
    }
  }
  if (!widths.length) return {};
  const width = amedian(widths);
  const m = stacked ? 1 : series.length;
  const delta = m > 1 && spacing.length ? amedian(spacing) : width;
  const overlap = stacked
    ? 100
    : m === 1
      ? 0
      : Math.round(boundedInk(100 * (1 - delta / width), -100, 98));
  const gap = Math.round(boundedInk(100 * ((pitch - (m - 1) * delta) / width - 1), 0, 500));
  return { gap, overlap };
}

export function measureMarks(ink, spec) {
  if (spec.kind !== 'line') return measureGaps(ink, spec);
  const { scan, labels, series } = spec;
  const [l, t, r, b] = scan.plot;
  const xs = scan.xPixels || labels.map((_, i) => l + (i * (r - l)) / Math.max(1, labels.length - 1));
  const pitch = (r - l) / labels.length;
  const centered = xs.length >= 2 && xs[0] - l > 0.25 * pitch && r - xs.at(-1) > 0.25 * pitch;
  const weights = [],
    markers = [];
  for (const [j, s] of series.entries()) {
    const rgb = hexComponents(s.color);
    const filled = (x, y) => ink.match(x, y, rgb, 57);
    for (const point of scan.traces[j].slice(0, 64)) {
      if (!point.xy) continue;
      const [x, y] = point.xy;
      if (!filled(x, y)) continue;
      const radii = [];
      for (const dir of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        let n = 1;
        while (n < 60 && filled(x + dir[0] * n, y + dir[1] * n)) n++;
        radii.push(n - 0.5);
      }
      if (point.marker || Math.min(...radii) >= 2) markers.push(Math.min(...radii) * 2);
    }
    const pts = scan.traces[j];
    for (let k = 1; k < pts.length && k <= 64; k++) {
      if (!pts[k - 1].xy || !pts[k].xy) continue;
      const [x1, y1] = pts[k - 1].xy,
        [x2, y2] = pts[k].xy;
      if (x2 - x1 < 4) continue;
      const slope = (y2 - y1) / (x2 - x1);
      for (const f of [0.25, 0.35, 0.45, 0.55, 0.65, 0.75]) {
        const x = x1 + (x2 - x1) * f;
        const center = y1 + (y2 - y1) * f;
        let seed = null;
        for (let i = 0; i <= Math.min(32, Math.round((b - t) * 0.075 + 2)); i++) {
          if (filled(x, center + i)) {
            seed = Math.floor(center + i);
            break;
          }
          if (filled(x, center - i)) {
            seed = Math.floor(center - i);
            break;
          }
        }
        if (seed === null) continue;
        let a = seed,
          z = a;
        while (z - a < 70 && filled(x, a - 1)) a--;
        while (z - a < 70 && filled(x, z + 1)) z++;
        if (z - a >= 69) continue;
        weights.push((z - a + 1) / Math.hypot(1, slope));
      }
    }
  }
  const stroke = weights.length
    ? boundedInk(amedian(weights) + 0.36, 0.7, 16)
    : Math.max(1, (b - t) / 135);
  const marker =
    markers.length >= Math.max(2, Math.min(64, labels.length) * 0.46) &&
    amedian(markers) >= stroke * 1.45;
  return {
    centered,
    marker: marker ? 'circle' : 'none',
    stroke: lookRound(stroke),
    ...(marker ? { markerSize: lookRound(boundedInk(amedian(markers) + 1.2, 2, 60)) } : {}),
  };
}
export function findLegend(image, spec, ink) {
  if (spec.series.length < 2 && spec.showLegend === false) return null;
  const { width: w, height: h } = image;
  const [l, t, r, b] = spec.scan.plot;
  const buckets = { b: [], t: [], r: [], l: [] };
  const inc = Math.max(1, Math.floor(Math.sqrt((w * h) / 1200000)));
  for (const s of spec.series.slice(0, 6)) {
    const rgb = hexComponents(s.color);
    const sides = { b: [], t: [], r: [], l: [] };
    for (let y = 0; y < h; y += inc) {
      for (let x = 0; x < w; x += inc) {
        if (y >= t - 4 && y <= b + 4 && x >= l - 4 && x <= r + 4) {
          x = Math.floor((r + 4) / inc) * inc;
          continue;
        }
        if (!ink.match(x, y, rgb, 26)) continue;
        const side = y < t - 4 ? 't' : y > b + 4 ? 'b' : x < l - 4 ? 'l' : 'r';
        sides[side].push([x, y]);
      }
    }
    for (const side of Object.keys(sides)) {
      const hits = sides[side];
      if (hits.length < Math.max(6, 12 / inc ** 2) || hits.length * inc ** 2 > w * h * 0.016) continue;
      const x = amedian(hits.map((a) => a[0])),
        y = amedian(hits.map((a) => a[1]));
      buckets[side].push({ x, y });
    }
  }
  const name = Object.keys(buckets).sort((a, b) => buckets[b].length - buckets[a].length)[0];
  const keys = buckets[name];
  if (!keys.length || keys.length < Math.min(2, spec.series.length)) return null;
  return { side: name, keys };
}
