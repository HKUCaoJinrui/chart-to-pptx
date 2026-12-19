import { amedian } from './auto-geometry.mjs';

// Where visible dots recur at the ticks, a vertical slice through a bend
// can be biased toward the adjoining stroke. Locate the center of the
// thicker mark using its distance to the nearest differently colored pixel.
function markerAt(x, plot, mask, steps, radius) {
  const [l, t, r, b] = plot;
  const nearby = [];
  let best = 0;
  for (let u = Math.max(l, Math.floor(x - radius)); u < Math.min(r, x + radius); u++) {
    for (let v = t; v < b; v++) {
      if (!mask(u, v)) continue;
      let score = 0;
      for (const [dx, dy, s] of steps) {
        score = s;
        if (!mask(u + dx, v + dy)) break;
      }
      if (score >= 6.25) {
        nearby.push({ x: u + 0.5, y: v + 0.5, d: Math.sqrt(score) });
        best = Math.max(best, score);
      }
    }
  }
  if (!nearby.length) return null;
  const core = nearby.filter((p) => p.d >= Math.sqrt(best) - 0.48);
  const width = Math.sqrt(best);
  if (core.length > width * width * 1.9) return null;
  const mx = core.reduce((sum, p) => sum + p.x, 0) / core.length;
  const my = core.reduce((sum, p) => sum + p.y, 0) / core.length;
  if (Math.abs(mx - x) > radius * 0.82 || core.some((p) => Math.hypot(p.x - mx, p.y - my) > width))
    return null;
  return { x: mx, y: my, r: width };
}

export function locateMarkers(image, spec) {
  const { scan: rec } = spec;
  const { xPixels: xs, plot, scalePixels, range } = rec;
  const [l, t, r, b] = plot;
  const { width: w, height: h, data } = image;
  const pitch = (xs.at(-1) - xs[0]) / (xs.length - 1);
  if (pitch < 13 || xs.length < 4) return 0;
  const radius = Math.max(3, Math.min(8, Math.round(pitch * 0.15)));
  const steps = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const q = dx * dx + dy * dy;
      if (q > 0 && q <= (radius + 0.5) ** 2) steps.push([dx, dy, q]);
    }
  steps.sort((a, b) => a[2] - b[2]);
  let count = 0;
  for (const [index, series] of spec.series.entries()) {
    const color = [1, 3, 5].map((i) => parseInt(series.color.slice(i, i + 2), 16));
    const mask = (u, v) => {
      if (u < 0 || v < 0 || u >= w || v >= h) return false;
      const p = (v * w + u) * 4;
      return (
        data[p + 3] > 127 &&
        (data[p] - color[0]) ** 2 + (data[p + 1] - color[1]) ** 2 + (data[p + 2] - color[2]) ** 2 <=
          40 ** 2
      );
    };
    const marks = xs.map((x) => markerAt(x, [l, t, r, b], mask, steps, radius));
    const present = marks.filter(Boolean);
    if (present.length < Math.max(3, xs.length * 0.6)) continue;
    const typical = amedian(present.map((p) => p.r));
    if (present.filter((p) => Math.abs(p.r - typical) < 1).length < present.length * 0.8) continue;
    for (const [i, m] of marks.entries()) {
      if (!m || Math.abs(m.r - typical) >= 1) continue;
      const prior = rec.traces[index][i];
      // Do not fill a missing point or pick between ambiguous segments.
      if (!prior.xy || Math.abs(m.y - prior.xy[1]) > m.r * 4) continue;
      const raw =
        range[0] + ((range[1] - range[0]) * (m.y - scalePixels[0])) / (scalePixels[1] - scalePixels[0]);
      const measured = Number(raw.toFixed(rec.decimals));
      series.values[i] = measured;
      rec.traces[index][i] = { xy: [m.x, m.y], measured, marker: true };
      count++;
    }
  }
  return count;
}
