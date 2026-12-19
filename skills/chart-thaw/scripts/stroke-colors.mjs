import { amedian } from './auto-geometry.mjs';

// Compression scatters a stroke's RGB values and can make its pale
// edges look like extra series. Try the saturated colors at repeated
// markers. Require evidence for each candidate and check that extra
// colored strokes do not run independently of the selected ones.
const colorRGB = (s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16));
const norm = (x, y, z) => x * x + y * y + z * z;
export function recurringColors(image, guide, xs) {
  const [l, t, r, b] = guide.plot;
  const { data, width } = image;
  if (
    !guide.colors.length ||
    xs.length < 4 ||
    xs.length > 50 ||
    (xs.at(-1) - xs[0]) / (xs.length - 1) < 24
  )
    return null;
  const tones = [];
  const spread = (a) => Math.max(...a) - Math.min(...a);
  // Restrict the alternate read to pictures without a stable flat color.
  const primary = colorRGB(guide.colors[0].color);
  if (spread(primary) < 75 || Math.min(...primary) > 150) return null;
  const widthPx = r - l,
    heightPx = b - t;
  if (widthPx < 90 || heightPx < 60) return null;
  let exact = 0,
    near = 0;
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 160) continue;
      const d = norm(data[i] - primary[0], data[i + 1] - primary[1], data[i + 2] - primary[2]);
      if (d < 44 ** 2) near++;
      if (d < 6 ** 2) exact++;
    }
  if (near < 0.4 * (r - l) || exact > near * 0.12) return null;
  for (const swatch of guide.colors) {
    const ref = colorRGB(swatch.color);
    if (swatch.samples < (r - l) * 0.06 || spread(ref) < 70 || Math.min(...ref) > 150) continue;
    // A thick point has a small solid center. Take a local mean at
    // the strongest patch beside each labeled x position.
    const good = [];
    for (const cx of xs) {
      let best = 0,
        selected;
      for (let x = Math.max(1, Math.round(cx) - 2); x <= Math.min(width - 2, Math.round(cx) + 2); x++)
        for (let y = Math.max(1, t); y < Math.min(image.height - 1, b); y++) {
          const i = (y * width + x) * 4;
          if (
            data[i + 3] < 160 ||
            norm(data[i] - ref[0], data[i + 1] - ref[1], data[i + 2] - ref[2]) > 70 ** 2
          )
            continue;
          const avg = [0, 0, 0];
          let hits = 0;
          for (let v = y - 1; v <= y + 1; v++)
            for (let p = (v * width + x - 1) * 4; p <= (v * width + x + 1) * 4; p += 4) {
              if (
                data[p + 3] < 160 ||
                norm(data[p] - ref[0], data[p + 1] - ref[1], data[p + 2] - ref[2]) > 72 ** 2
              )
                continue;
              hits++;
              for (let k = 0; k < 3; k++) avg[k] += data[p + k];
            }
          if (hits < 8) continue;
          const rgb = avg.map((z) => z / hits);
          const score = spread(rgb);
          if (score > best) {
            best = score;
            selected = rgb;
          }
        }
      if (selected && best >= Math.max(84, 0.93 * spread(ref))) good.push(selected);
    }
    if (good.length < Math.max(3, xs.length * 0.6)) continue;
    const tone = ref.map((_, i) => Math.round(amedian(good.map((rgb) => rgb[i]))));
    if (
      good.filter((v) => norm(v[0] - tone[0], v[1] - tone[1], v[2] - tone[2]) <= 44 ** 2).length <
      good.length * 0.78
    )
      continue;
    if (tones.some((c) => norm(c[0] - tone[0], c[1] - tone[1], c[2] - tone[2]) < 48 ** 2)) continue;
    tones.push(tone);
  }
  if (!tones.length || tones.length > 4) return null;
  const map = new Uint8Array(widthPx * heightPx);
  const cols = tones.map(() => new Set());
  let covered = 0;
  const rest = [];
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      const i = (y * width + x) * 4;
      const red = data[i],
        green = data[i + 1],
        blue = data[i + 2];
      if (data[i + 3] < 160 || Math.max(red, green, blue) - Math.min(red, green, blue) < 35) continue;
      let matched = false;
      for (let k = 0; k < tones.length; k++) {
        const c = tones[k];
        if (norm(red - c[0], green - c[1], blue - c[2]) <= 68 ** 2) {
          cols[k].add(x);
          matched = true;
          break;
        }
      }
      if (matched) {
        map[(y - t) * widthPx + x - l] = 1;
        covered++;
      } else rest.push(y * width + x);
      if (rest.length > widthPx * heightPx * 0.09 || covered > widthPx * heightPx * 0.07) return null;
    }
  if (cols.some((c) => c.size < (r - l) * 0.25)) return null;
  const stray = new Set();
  for (const pos of rest) {
    const x = pos % width,
      y = (pos - x) / width;
    let seen = false;
    for (let v = Math.max(y - 3, t); v <= Math.min(y + 3, b - 1) && !seen; v++)
      for (let u = Math.max(x - 3, l); u <= Math.min(x + 3, r - 1); u++) {
        if (map[(v - t) * (r - l) + u - l]) {
          seen = true;
          break;
        }
      }
    if (!seen) stray.add(x);
    if (stray.size > Math.max(8, widthPx * 0.08)) return null;
  }

  return tones.map((c) => ({
    color:
      '#' +
      c
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase(),
    samples: 0,
  }));
}
