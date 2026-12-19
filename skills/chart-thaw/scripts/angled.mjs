import { readType, slashName } from './lettering.mjs';
import { amedian } from './auto-geometry.mjs';

// Deskewing blends narrow punctuation into the background. Estimate a
// lighter cutoff from the strip itself, so slashes and footnote symbols
// survive even when they are too faint to form their own word.
export function fullStrip(ink, w, h) {
  let peak = 0;
  for (const v of ink) peak = Math.max(peak, v);
  if (peak < 65) return null;
  const cutoff = Math.max(24, peak * 0.29);
  let left = w,
    top = h,
    right = 0,
    bottom = 0;
  for (let x = w - 1; x >= 0; x--) {
    let hit = false;
    for (let y = 0; y < h; y++)
      if (ink[y * w + x] >= cutoff) {
        hit = true;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    if (hit) {
      left = x;
      if (!right) right = x + 1;
    } else if (left < w && left - x > h * 0.76) break;
  }
  return bottom - top >= 5 && right - left >= 3 ? [left, top, right, bottom] : null;
}

// Look for a line of ink at -45 degrees repeated once per category.
// Rotate small text strips only. Unresolved words stay flagged for review.
export function diagonalLabels(reader, geo) {
  const { ink, w, h } = reader,
    { base, count, start, dx } = geo;
  if (geo.bar || dx < 18 || count < 3 || count > 60) return null;
  const heights = [];
  for (let k = 0; k < count; k++) {
    const cx = Math.round(start + k * dx);
    for (let y = base + 3; y < Math.min(h, base + Math.min(88, dx * 1.45)); y++) {
      let n = 0;
      for (
        let x = Math.max(0, cx - Math.min(18, Math.round(dx * 0.44)));
        x <= Math.min(cx + 4, w - 1);
        x++
      )
        if (ink[y * w + x] > 68) n++;
      if (n >= 2) {
        heights.push(y - base);
        break;
      }
    }
  }
  if (heights.length < count * 0.65) return null;
  const center = amedian(heights),
    band = Math.min(dx * 0.31, Math.max(5, center * 0.42));
  const lines = [];
  for (let k = 0; k < count; k++) {
    const cx = start + dx * k;
    let inside = 0,
      outside = 0,
      lower = 0;
    for (let dy = 3; dy < Math.min(105, h - base); dy++)
      for (let i = -Math.floor(2 * band); i <= 2 * band; i++) {
        const x = Math.round(cx - dy + center) + i;
        if (x < 0 || x >= w) continue;
        if (ink[(base + dy) * w + x] < 62) continue;
        if (Math.abs(i) < band) {
          inside++;
          if (dy > center + band * 1.8) lower++;
        } else outside++;
      }
    if (inside > 20 && inside > (outside + 1) * 2 && lower >= 0.23 * inside) lines.push(k);
  }
  if (lines.length < count * 0.6) return null;
  const out = [],
    weak = [],
    labelBoxes = [],
    strips = [];
  const q = Math.SQRT1_2;
  for (let i = 0; i < count; i++) {
    const cx = start + dx * i;
    const width = 320,
      height = Math.max(12, Math.round(1.9 * band)),
      data = new Uint8Array(width * height);
    const stride = width - 10;
    for (let y = 0; y < height; y++) {
      const v = center * q + y - height / 2 + 0.5;
      for (let x = 0; x < width; x++) {
        const u = x - stride + 0.5;
        const ix = cx + (u + v) * q - 0.5,
          iy = base + (v - u) * q - 0.5;
        if (ix < 0 || ix >= w - 1 || iy <= base + 2 || iy >= h - 1) continue;
        const x0 = Math.floor(ix),
          y0 = Math.floor(iy),
          u0 = ix - x0,
          v0 = iy - y0;
        const p = y0 * w + x0;
        data[y * width + x] = Math.round(
          (1 - v0) * (ink[p] * (1 - u0) + ink[p + 1] * u0) +
            v0 * (ink[p + w] * (1 - u0) + ink[p + w + 1] * u0)
        );
      }
    }
    const boxes = [];
    let end = width,
      t = height,
      b = 0,
      l = width;
    for (let x = width - 1; x >= -1; x--) {
      let top = height,
        bottom = 0;
      if (x >= 0)
        for (let y = 0; y < height; y++)
          if (data[y * width + x] > 70) {
            top = Math.min(top, y);
            bottom = y + 1;
          }
      if (bottom) {
        if (l === width) end = x + 1;
        l = x;
        t = Math.min(t, top);
        b = Math.max(b, bottom);
      } else if (l < width && (x < 0 || l - x > Math.max(2, (b - t) * 0.4))) {
        if (b - t >= 4) boxes.unshift([l, t, end, b]);
        if (x < 0 || boxes.length > 9) break;
        l = width;
        b = 0;
        t = height;
      }
      if (boxes.length && l === width && boxes[0][0] - x > height * 0.92) break;
    }
    const full = fullStrip(data, width, height);
    const depth = (stride - (full?.[0] ?? boxes[0]?.[0] ?? stride - dx * 0.72)) * q;
    // Keep the source coordinates of the narrow upright review strip.
    // A rectangular crop of angled names can include both neighbors.
    const x0 = Math.max(0, Math.floor(stride - depth / q - 5));
    const ua = x0 - stride,
      va = center * q - height / 2;
    const x1 = full ? Math.min(width, full[2] + 5) : width;
    strips.push([cx + (ua + va) * q, base + (va - ua) * q, x1 - x0, height]);
    labelBoxes.push([
      Math.max(0, Math.floor(cx - depth + center * 0.5 - band)),
      base + 3,
      Math.min(w, Math.ceil(cx + center * 0.5 + band)),
      Math.min(h, Math.ceil(base + center * 0.5 + depth + band)),
    ]);
    let parts = boxes.map((box) => readType(data, width, box));
    if (parts.length > 1 && /^[0-9lIZO/]+$/.test(parts.map((p) => p.text).join(''))) {
      const merged = readType(data, width, [
        boxes[0][0],
        Math.min(...boxes.map((b) => b[1])),
        boxes.at(-1)[2],
        Math.max(...boxes.map((b) => b[3])),
      ]);
      if (merged.score > 0.5 && /^\d{3,}(?:\/\d+)?$/.test(merged.text)) parts = [merged];
    }
    if (boxes.length > 1 && boxes.at(-1)[2] - boxes[0][0] < 140) {
      const phrase = readType(data, width, [
        boxes[0][0],
        Math.min(...boxes.map((b) => b[1])),
        boxes.at(-1)[2],
        Math.max(...boxes.map((b) => b[3])),
      ]);
      if (phrase.score > 0.58 && /^(?:[A-Za-z]{1,9}\d? '?\d{2,4}|\d{2,4}\/\d{2})\*?$/.test(phrase.text))
        parts = [phrase];
    }
    let word = parts
      .map((z) => z.text)
      .join(' ')
      .trim();
    if (parts.length > 1 && /^[0-9]+(?: [0-9]+)+$/.test(word)) word = word.replaceAll(' ', '');
    const whole = full && readType(data, width, full);
    const disagree = whole && whole.text !== word;
    if (
      whole &&
      whole.score >= 0.58 &&
      whole.text.length >= 2 &&
      whole.text.length <= 70 &&
      (whole.text.match(/\(/g) || []).length === (whole.text.match(/\)/g) || []).length
    ) {
      parts = [whole];
      word = whole.text.trim();
    }
    const pair = full && slashName(data, width, full, word);
    if (pair) word = pair;
    const ok = word.length >= 2 && word.length <= 70 && parts.every((p) => p.score > 0.32);
    out.push(ok ? word : '#' + (i + 1));
    if (!ok || disagree || pair || parts.some((p) => p.score < 0.88)) weak.push(i);
  }
  return { labels: out, weak, labelBoxes, angle: -45, strips };
}
