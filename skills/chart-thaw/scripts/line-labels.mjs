import { amedian } from './auto-geometry.mjs';
import { diagonalLabels } from './angled.mjs';
import { numericWord } from './word-boxes.mjs';
import { fitGraduations } from './auto-scale.mjs';

// A 45-degree row of tick labels forms disjoint bands in x+y. Estimate
// their pitch without assuming that every observation has a printed tick.
export function slantedAxis(reader, plot) {
  const { w, h, ink } = reader;
  const [l, , r, b] = plot;
  const depth = Math.min(h - b, Math.round(h * 0.09), 100);
  if (depth < 17) return null;
  const hist = new Uint16Array(w + depth);
  const y0 = new Uint16Array(hist.length).fill(65535);
  for (let dy = 3; dy < depth; dy++)
    for (let x = Math.max(l - depth, 0); x < Math.min(r + 12, w); x++) {
      if (ink[(b + dy) * w + x] < 58) continue;
      const z = x + dy;
      hist[z]++;
      y0[z] = Math.min(y0[z], dy);
    }
  const bands = [];
  for (let i = 0; i < hist.length; i++) {
    if (hist[i] < 2) continue;
    const last = bands.at(-1);
    if (!last || i - last.end >= 3) bands.push({ a: i, end: i, up: y0[i] });
    else {
      last.end = i;
      last.up = Math.min(last.up, y0[i]);
    }
  }
  const runs = bands.filter((e) => e.end - e.a >= 6);
  const n = runs.length;
  if (n < 3 || n > 50) return null;
  const centers = runs.map((e) => (e.a + e.end) * 0.5);
  const step = (centers.at(-1) - centers[0]) / (n - 1);
  const pad = amedian(runs.map((e) => e.up));
  if (
    step < 18 ||
    pad < 6 ||
    pad > depth * 0.63 ||
    runs.some(
      (e, i) =>
        Math.abs(e.up - pad) > Math.max(4, pad * 0.3) ||
        e.end - e.a > Math.min(step * 0.85, pad * 1.65) ||
        Math.abs(centers[i] - centers[0] - i * step) > Math.max(3, step * 0.08)
    )
  )
    return null;
  const side = r - centers.at(-1) + pad;
  // Some axes print every second tick. Use the two ends of the
  // plotting rectangle to distinguish full and half category pitches.
  const inset = [0, 0.25, 0.5].sort((a, b) => Math.abs(side - a * step) - Math.abs(side - b * step))[0];
  if (Math.abs(side - inset * step) > step * 0.19) return null;
  const length = step * (n - 1 + 2 * inset);
  if (Math.abs(length - (r - l)) > Math.max(6, (r - l) * 0.047)) return null;
  const left = Math.max(0, Math.round(r - length));
  const dx = (r - left) / (n - 1 + 2 * inset),
    start = left + dx * inset;
  const row = diagonalLabels(reader, { bar: false, count: n, dx, start, base: b });
  if (!row || row.labels.filter((s) => s.startsWith('#')).length > n * 0.25) return null;
  return { ...row, left, xs: row.labels.map((_, i) => start + i * dx) };
}

// Dotted grids can touch the ink in a tick. Read a bounded strip beside
// each gridline when the regular word grouping misses a tick.
export function sideScale(reader, g, left) {
  const { w, h, ink } = reader;
  const span = g.plot[3] - g.plot[1];
  const gap = amedian(g.grid.slice(1).map((y, i) => y - g.grid[i]));
  const radius = Math.min(Math.max(7, Math.round(h * 0.022)), Math.floor(gap * 0.39));
  if (radius < 5) return null;
  const nums = [];
  for (const y of g.grid) {
    const top = Math.max(y - radius, 0),
      bottom = Math.min(h, y + radius + 1);
    let l = left,
      t = bottom,
      r = 0,
      b = top;
    for (let x = left - 4; x >= Math.max(0, Math.floor(left - 0.14 * w)); x--) {
      if (r && l - x > Math.max(8, b - t)) break;
      let low = bottom,
        high = top,
        hits = 0;
      for (let j = top; j < bottom; j++)
        if (ink[j * w + x] >= 61) {
          low = Math.min(low, j);
          high = j + 1;
          hits++;
        }
      if (hits > 1 || (hits && r && l - x <= 4)) {
        if (!r) r = x + 1;
        l = x;
        t = Math.min(t, low);
        b = Math.max(b, high);
      }
    }
    if (
      r <= l ||
      b - t < 5 ||
      left - r > Math.max(30, 0.045 * w) ||
      Math.abs((b + t) / 2 - y) > Math.max(4, (b - t) * 0.4)
    )
      continue;
    const p = { l, t, r, b, h: b - t, w: r - l, x: (l + r) / 2, y: (t + b) / 2 };
    const parts = reader.words
      .filter((q) => q.l >= l - 1 && q.r <= r + 1 && q.y >= t && q.y < b)
      .sort((a, b) => a.l - b.l);
    if (parts.length > 1 && parts[0].l <= l + 1 && parts.at(-1).r >= r - 1) p.fragments = parts;
    const value = numericWord(p, reader.read);
    if (value && value.score >= 0.55) nums.push({ ...value, p: y });
  }
  const fit = fitGraduations(nums, false, span, 2, 0.7);
  if (!fit || fit.anchors.length < Math.max(3, g.grid.length * 0.6)) return null;
  return fit;
}
