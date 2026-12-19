import { readType } from './lettering.mjs';

// Look for an extra series in the key even when the plot itself shows
// only a hairline, or the colored area is obscured by printed values.
export function missingKey(image, plot, colors) {
  const { data: d, width: w, height: h } = image;
  const known = colors.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const same = (a, b, t) => a.reduce((z, n, i) => z + (n - b[i]) ** 2, 0) < t * t;
  const keys = [];
  for (let y = 2; y < h - 4; y += 2) {
    if (y >= plot[1] - 4 && y <= plot[3] + 4) continue;
    for (let x = 0; x < w - 6; ) {
      const i = (y * w + x) * 4,
        red = d[i],
        green = d[i + 1],
        blue = d[i + 2];
      if (d[i + 3] < 180 || Math.min(red, green, blue) > 200 || Math.max(red, green, blue) < 23) {
        x++;
        continue;
      }
      const match = (a, b) => {
        const j = (b * w + a) * 4;
        return (
          d[j + 3] > 180 &&
          (d[j] - red) ** 2 + (d[j + 1] - green) ** 2 + (d[j + 2] - blue) ** 2 <= 14 ** 2
        );
      };
      const l = x;
      while (x < w && match(x, y)) x++;
      if (x - l < 6 || x - l > Math.min(70, w * 0.1)) continue;
      const mid = (l + x) >> 1;
      let t = y,
        b = y;
      while (t > 0 && match(mid, t - 1)) t--;
      while (b < h && match(mid, b)) b++;
      if (b - t < 6 || b - t > Math.min(46, h * 0.07) || x - l < 0.72 * (b - t) || x - l > 3 * (b - t))
        continue;
      if (keys.some((p) => Math.abs(p.x - mid) < 3 && Math.abs(p.y - (t + b) / 2) < 3)) continue;
      let area = 0;
      for (let a = l; a < x; a++) for (let c = t; c < b; c++) if (match(a, c)) area++;
      if (area < 0.67 * (b - t) * (x - l)) continue;
      const rgb = [red, green, blue];
      const key = { rgb, x: mid, y: (t + b) / 2, h: b - t, known: known.some((c) => same(c, rgb, 56)) };
      if (
        keys.some(
          (k) =>
            k.known !== key.known &&
            Math.abs(k.y - key.y) <= 2.5 &&
            Math.abs(k.h - key.h) <= Math.max(2, key.h * 0.18) &&
            Math.abs(k.x - key.x) > key.h * 2.5 &&
            !same(k.rgb, key.rgb, 56)
        )
      )
        return true;
      keys.push(key);
      if (keys.length > 260) return false;
    }
  }
  return false;
}
// Recognize an isolated horizontal legend, never infer a name from color
// alone. With no unambiguous key, leave the default editable series names.
export function readLegend(image, reader, plot, colors, lines = false) {
  if (colors.length < 2 || colors.length > 6) return null;
  const { width: w, height: h, data } = image;
  const swatches = [];
  for (const color of colors) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const match = (x, y) => {
      const i = (y * w + x) * 4;
      return (
        data[i + 3] >= 150 &&
        (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2 < 35 ** 2
      );
    };
    let best = null;
    for (let y = 0; y < h; y++) {
      if (y >= plot[1] - 4 && y <= plot[3] + 4) continue;
      for (let x = 0; x < w; ) {
        if (!match(x, y)) {
          x++;
          continue;
        }
        const l = x;
        while (x < w && match(x, y)) x++;
        if (x - l < 6 || x - l > w * 0.1) continue;
        const mid = (l + x) >> 1;
        let a = y,
          z = y;
        while (a > 0 && match(mid, a - 1)) a--;
        while (z < h && match(mid, z)) z++;
        const span = x - l,
          thickness = z - a;
        // Some keys consist of a short line and a centered point, or
        // only a line. Size the text window by length in that case.
        const line =
          lines &&
          span >= 10 &&
          span >= 2.1 * thickness &&
          thickness >= 1 &&
          span <= Math.min(w * 0.075, 90);
        if (
          !line &&
          (thickness < 5 || thickness > h * 0.1 || span < 0.72 * thickness || span > 3 * thickness)
        )
          continue;
        const area = span * thickness;
        const height = line ? Math.max(thickness, Math.round(span * 0.57)) : thickness;
        if (!best || area > best.area) best = { l, r: x, y: (a + z) / 2, h: height, area };
      }
    }
    if (!best) return null;
    swatches.push(best);
  }
  if (!swatches.every((p) => Math.abs(p.y - swatches[0].y) < p.h * 0.4)) return null;
  const names = [];
  for (const p of swatches) {
    const start = p.r + 1,
      stop = Math.min(
        w,
        start + Math.round(15 * p.h),
        ...swatches.filter((q) => q.l > p.r).map((q) => q.l - 1)
      );
    const top = Math.max(0, Math.floor(p.y - p.h * 0.77)),
      bottom = Math.min(h, Math.ceil(p.y + p.h * 0.84));
    const words = [];
    let l = stop,
      t = bottom,
      r = start,
      b = top;
    for (let x = start; x <= stop; x++) {
      let found = false;
      if (x < stop)
        for (let y = top; y < bottom; y++) {
          if (reader.ink[y * w + x] < 60) continue;
          l = Math.min(l, x);
          r = x + 1;
          t = Math.min(t, y);
          b = Math.max(b, y + 1);
          found = true;
        }
      if (!found && l < r && (x === stop || x - r >= Math.max(3, p.h * 0.31))) {
        if (b - t > p.h * 0.4) words.push(readType(reader.ink, w, [l, t, r, b]));
        l = stop;
        t = bottom;
        b = top;
      }
      if (x - r > p.h * (words.length ? 1.1 : 1.7)) break;
    }
    let name = words
      .map((t) => t.text)
      .join(' ')
      .trim();
    if (/^\d{3} \d$/.test(name)) name = name.replace(' ', '');
    if (!name || name.length > 55 || words.some((t) => t.score < 0.61)) return null;
    names.push(name);
  }
  if (new Set(names.map((n) => n.toLowerCase())).size !== colors.length) return null;
  // A line's ink area is unrelated to its order in the legend.
  if (lines)
    return { names, order: names.map((_, i) => i).sort((a, b) => swatches[a].l - swatches[b].l) };
  return names;
}
