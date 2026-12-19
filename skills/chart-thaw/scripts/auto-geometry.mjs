import { swatches } from './scan.mjs';
import { flatTones, inspectLayers } from './bar-layers.mjs';

// Work with repeated rectangles rather than assuming the supplied image
// fills a precise plot. This also works for dotted grids and missing frames.
export const amedian = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
function colorMask(image, color, tolerance = 42) {
  const { width: w, height: h, data: d } = image;
  const [a, b, c] = [1, 3, 5].map((n) => parseInt(color.slice(n, n + 2), 16));
  const mask = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < mask.length; i++, k += 4) {
    if (d[k + 3] > 125 && (a - d[k]) ** 2 + (b - d[k + 1]) ** 2 + (c - d[k + 2]) ** 2 <= tolerance ** 2)
      mask[i] = 1;
  }
  return mask;
}
function rectBands(mask, w, h, bar, minimum = 2, anchor = null) {
  const [nx, ny] = bar ? [h, w] : [w, h];
  const counts = new Uint32Array(nx);
  if (anchor === null) {
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (mask[i * w + j]) counts[bar ? i : j]++;
  } else
    for (let u = 0; u < nx; u++)
      for (let v = Math.max(0, anchor - 5); v < Math.min(ny, anchor + 5); v++)
        if (mask[bar ? u * w + v : v * w + u]) counts[u]++;
  const groups = [];
  for (let i = 0; i < nx; ) {
    if (counts[i] < minimum) {
      i++;
      continue;
    }
    const l = i;
    while (i < nx && counts[i] >= minimum) i++;
    const r = i;
    if (r - l < 3 || r - l > nx * 0.38) continue;
    let end = -1,
      start = 0,
      hits = 0,
      best = null;
    const keep = () => {
      if (end < start) return;
      const span = end + 1 - start,
        quality = hits / ((r - l) * span);
      if (quality >= 0.68 && span >= 1 && (!best || hits > best.area))
        best = { a: l, z: r, u: (l + r) / 2, width: r - l, lo: start, hi: end + 1, area: hits, quality };
    };
    for (let y = 0; y <= ny; y++) {
      let n = 0;
      if (y < ny) for (let x = l; x < r; x++) n += mask[bar ? x * w + y : y * w + x];
      // White value text can cover the middle of a filled rectangle.
      // Preserve the true outer edge when both side strips continue.
      const side = Math.max(1, Math.floor((r - l) * 0.075));
      const covered =
        n >= Math.max(5, (r - l) * 0.33) &&
        r - l >= 10 &&
        (mask[bar ? (l + side) * w + y : y * w + l + side] ||
          mask[bar ? (r - 1 - side) * w + y : y * w + r - 1 - side]);
      if (n >= 0.57 * (r - l) || covered) {
        if (end < start) start = y;
        end = y;
        hits += n;
      } else if (
        end >= start &&
        (y - end > Math.max(2, Math.min(18, Math.floor((r - l) * 0.67))) || y === ny)
      ) {
        keep();
        end = -1;
        start = 0;
        hits = 0;
      }
    }
    if (best) groups.push(best);
  }
  return groups;
}
function gridBands(rects, bar, tone, dim) {
  if (rects.length < 3 || rects.length > 180) return null;
  const step = bar ? dim.height : dim.width,
    other = bar ? dim.width : dim.height;
  const tolerance = Math.max(2, Math.min(6, other * 0.004));
  let choice = null;
  const foot = (r) => (bar ? r.lo : r.hi);
  for (const r of rects) {
    const family = rects.filter(
      (q) =>
        Math.abs(q.width - r.width) <= Math.max(2, 0.16 * r.width) &&
        (Math.abs(q.lo - foot(r)) <= tolerance || Math.abs(q.hi - foot(r)) <= tolerance)
    );
    if (family.length < 3) continue;
    const area = family.reduce((a, q) => a + q.area, 0);
    if (area < step * other * 0.004 || (choice && choice.area >= area)) continue;
    choice = { family, area, base: foot(r) };
  }
  if (!choice) return null;
  const { family: f, area, base } = choice;
  const span = f.at(-1).u - f[0].u;
  if (span < step * 0.23 || area / (step * other) < 0.007) return null;
  const d = amedian(f.slice(1).map((p, i) => p.u - f[i].u));
  if (d < 6) return null;
  const count = Math.round(span / d) + 1;
  const dx = span / (count - 1);
  if (
    count > 100 ||
    count - f.length > Math.max(2, Math.floor(count * 0.2)) ||
    count < f.length ||
    f.some(
      (p) => Math.abs(p.u - f[0].u - Math.round((p.u - f[0].u) / dx) * dx) > Math.max(2.5, dx * 0.06)
    )
  )
    return null;
  const width = amedian(f.map((p) => p.width));
  if (width > dx * 0.98 || width < dx * 0.065) return null;
  const slots = Array(count).fill(null);
  for (const p of f) {
    const index = Math.round((p.u - f[0].u) / dx);
    if (slots[index]) return null;
    const end = Math.abs(p.hi - base) > Math.abs(p.lo - base) ? p.hi : p.lo;
    slots[index] = { ...p, end };
  }
  if (Math.max(...f.map((p) => p.hi - p.lo)) < other * 0.08) return null;
  return { bar, color: tone, base, count, start: f[0].u, stop: f.at(-1).u, dx, width, slots, area };
}
// A faint colored mark or a legend elsewhere in the image can join two
// projections. Check the next slot locally, at the established baseline.
function extendGrid(set, mask, w, h) {
  const { dx, base, width, bar } = set,
    uMax = bar ? h : w,
    vMax = bar ? w : h;
  const at = (u, v) =>
    u >= 0 && v >= 0 && u < uMax && v < vMax ? mask[bar ? u * w + v : v * w + u] : 0;
  // A key beneath the plot can overlap a column in the projection.
  // Look from the baseline for a complete, separate rectangle in each
  // empty slot. An absent or clipped mark stays empty.
  if (set.slots.includes(null)) {
    const local = rectBands(mask, w, h, bar, 2, base);
    for (let i = 0; i < set.count; i++) {
      if (set.slots[i]) continue;
      const center = set.start + i * dx;
      const matching = local.filter(
        (q) =>
          Math.abs(q.u - center) <= Math.max(2, dx * 0.035) &&
          Math.abs(q.width - width) <= Math.max(2, 0.1 * width) &&
          q.quality > 0.88 &&
          Math.abs((bar ? q.lo : q.hi) - base) < 2.5 &&
          q.hi - q.lo >= 3
      );
      if (matching.length === 1) {
        const p = matching[0];
        set.slots[i] = { ...p, end: bar ? p.hi : p.lo };
      }
    }
  }
  checkBarEnds(set, at);
  for (const direction of [-1, 1]) {
    for (let i = 0; i < 12 && set.count < 100; i++) {
      const center = (direction < 0 ? set.start : set.stop) + dx * direction;
      const l = Math.round(center - width * 0.5),
        r = Math.round(center + width * 0.5);
      if (l < 0 || r > uMax) break;
      let end = base,
        pixels = 0;
      for (let v = base - (bar ? 0 : 1); v >= 0 && v < vMax; v += bar ? 1 : -1) {
        let hits = 0;
        for (let u = l; u < r; u++) hits += at(u, v);
        if (hits < width * 0.7) break;
        if (at(l - 3, v) && at(r + 2, v)) break;
        end = v + (bar ? 1 : 0);
        pixels += hits;
      }
      if (pixels < width * 0.7) break;
      const q = {
        a: l,
        z: r,
        u: center,
        width,
        end,
        lo: Math.min(base, end),
        hi: Math.max(base, end),
        area: pixels,
      };
      if (direction < 0) {
        set.slots.unshift(q);
        set.start = center;
      } else {
        set.slots.push(q);
        set.stop = center;
      }
      set.count++;
    }
  }
}
function checkBarEnds(set, at) {
  const { base, width } = set;
  // A printed value with a white outline can hide the middle of a
  // narrow bar. Follow the remaining strip only while the original fill
  // continues from the measured end with no break in the colored ink.
  if (width >= 8 && width <= 32)
    for (const q of set.slots) {
      if (!q || Math.abs(q.end - base) < width * 2) continue;
      const side = q.end > base ? 1 : -1;
      let edge = q.end;
      const maxRun = Math.min(24, Math.round(1.65 * width));
      for (let k = 0; k < maxRun; k++) {
        let hits = 0;
        const v = q.end + (side > 0 ? 0 : -1) + side * k;
        for (let u = q.a; u < q.z; u++) hits += at(u, v);
        if (hits < Math.max(2, q.width * 0.15)) break;
        if (hits >= Math.max(3, q.width * 0.3)) edge = v + (side > 0 ? 1 : 0);
      }
      if (edge !== q.end) {
        q.end = edge;
        if (side > 0) q.hi = edge;
        else q.lo = edge;
      }
    }
}
// A single series often uses one accent color, or a different color for
// every category. Require an evenly spaced run of solid rectangles. Do not
// combine stacked segments, or treat alternating grouped bars as categories.
function variedBands(image, bar, mask, existing, neutral) {
  const { width: w, height: h, data } = image;
  const nx = bar ? h : w,
    ny = bar ? w : h;
  // Keep long runs only. This removes colored text, outlines and logo fragments.
  const blended = neutral ? mask.slice() : mask;
  // Include neutral bars. A long, flat run of gray at a possible category
  // width survives. Whole grid lines and isolated thin text strokes do not.
  if (neutral)
    for (let v = 0; v < ny; v++) {
      const at = bar ? v : v * w,
        step = bar ? w : 1;
      for (let j = 0; j < nx; ) {
        const i = at + j * step,
          k = 4 * i,
          r = data[k],
          g = data[k + 1],
          b = data[k + 2];
        if (blended[i] || data[k + 3] < 180 || Math.max(r, g, b) > 210 || Math.min(r, g, b) < 52) {
          j++;
          continue;
        }
        let z = j + 1;
        for (; z < nx; z++) {
          const p = 4 * (at + z * step);
          if (
            data[p + 3] < 180 ||
            Math.abs(data[p] - r) + Math.abs(data[p + 1] - g) + Math.abs(data[p + 2] - b) > 15
          )
            break;
        }
        if (z - j >= 8 && z - j <= nx * 0.38) for (let x = j; x < z; x++) blended[at + x * step] = 1;
        j = z;
      }
    }
  const solid = new Uint8Array(w * h);
  for (let u = 0; u < nx; u++) {
    const base = bar ? u * w : u,
      step = bar ? 1 : w;
    let left = 0;
    for (let v = 0; v <= ny; v++) {
      if (v < ny && blended[base + v * step]) continue;
      if (v - left >= 2) for (let j = left; j < v; j++) solid[base + j * step] = 1;
      left = v + 1;
    }
  }
  const entry = gridBands(rectBands(solid, w, h, bar, 1), bar, '', image);
  if (
    !entry ||
    entry.width < 7 ||
    entry.width < 0.32 * entry.dx ||
    entry.count < 3 ||
    (existing && entry.slots.filter(Boolean).length <= existing.slots.filter(Boolean).length) ||
    entry.slots.filter((x) => !x).length > 1
  )
    return null;
  const at = (u, v) => {
    const p = 4 * (bar ? u * w + v : v * w + u);
    return [data[p], data[p + 1], data[p + 2]];
  };
  const distance = (a, b) => a.reduce((s, n, j) => s + (n - b[j]) ** 2, 0);
  const fills = [];
  for (const slot of entry.slots) {
    if (!slot) continue;
    const c = Math.floor(slot.u),
      span = slot.hi - slot.lo;
    if (span < 2 || slot.quality < 0.82) return null;
    const rgb = at(c, slot.lo + Math.floor(span * 0.5));
    // Two contiguous colored sections with the same width form a stack.
    const pad = span < 8 ? 0 : 1;
    let same = 0,
      total = 0;
    for (let v = slot.lo + pad; v < slot.hi - pad; v++) {
      if (distance(at(c, v), rgb) < 50 ** 2) same++;
      total++;
    }
    if (same < 0.96 * total) return null;
    if (!fills.some((z) => distance(z, rgb) <= 44 ** 2)) fills.push(rgb);
    slot.tone =
      '#' +
      rgb
        .map((z) => z.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
  }
  if (fills.length < 2 && existing) return null;
  const tones = entry.slots.filter(Boolean).map((q) => q.tone);
  if (fills.length === 2 && tones.length >= 4 && tones.every((q, i) => !i || q !== tones[i - 1]))
    return null;
  entry.color = tones[0];
  entry.varied = fills.length > 1;
  return entry;
}
function variedGrid(image, colors, all) {
  const { width: w, height: h, data } = image;
  if (all.length > 1) return;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4,
      r = data[p],
      g = data[p + 1],
      b = data[p + 2];
    if (data[p + 3] > 170 && Math.max(r, g, b) - Math.min(r, g, b) >= 34 && Math.min(r, g, b) < 207)
      mask[i] = 1;
  }
  for (const bar of [false, true]) {
    if (all.length && all[0].bar !== bar) continue;
    const colorful =
      colors.length >= 2 && colors[1].samples >= 55
        ? variedBands(image, bar, mask, all[0], false)
        : null;
    const neutral = variedBands(image, bar, mask, all[0], true);
    const a =
      colorful && neutral
        ? neutral.slots.filter(Boolean).length > colorful.slots.filter(Boolean).length
          ? neutral
          : colorful
        : colorful || neutral;
    if (a && (!all.length || a.area > all[0].area * 0.99)) all.splice(0, all.length, a);
  }
}
export function barGeometry(image) {
  const { width: w, height: h } = image;
  const colors = swatches(image, [0, 0, w, h]);
  const all = [];
  const chosen = colors.slice(0, 8);
  const tones = [...chosen, ...flatTones(image, chosen)];
  for (const { color, samples, pale } of tones) {
    if (samples < 0.003 * Math.min(w * h, 800000)) continue;
    const mask = colorMask(image, color, pale ? 16 : 42);
    for (const bar of [false, true]) {
      const primary = gridBands(rectBands(mask, w, h, bar), bar, color, image);
      const fine = gridBands(rectBands(mask, w, h, bar, 1), bar, color, image);
      const entry =
        primary && fine
          ? fine.count > primary.count && fine.area >= 0.98 * primary.area
            ? fine
            : primary
          : primary || fine;
      if (entry) {
        extendGrid(entry, mask, w, h);
        all.push(entry);
      }
    }
  }
  variedGrid(image, colors, all);
  const main = all.sort((a, b) => b.area - a.area)[0];
  if (!main) return null;
  if (!main.varied && main.width / main.dx < 0.54) {
    // A legend key can overlap a bar in projection. Look again only at
    // the base before accepting a partial group of colors.
    for (const { color, samples, pale } of tones) {
      if (
        samples < 0.0015 * Math.min(w * h, 800000) ||
        all.some((g) => g.bar === main.bar && g.color === color)
      )
        continue;
      const mask = colorMask(image, color, pale ? 16 : 28);
      const rects = rectBands(mask, w, h, main.bar, 2, main.base);
      const similar = rects.filter(
        (r) =>
          Math.abs(r.width - main.width) <= Math.max(2, 0.24 * main.width) &&
          (Math.abs(r.lo - main.base) < 4 || Math.abs(r.hi - main.base) < 4) &&
          r.u > main.start - main.dx &&
          r.u < main.stop + main.dx
      );
      const grid = gridBands(similar, main.bar, color, image);
      if (grid) {
        checkBarEnds(grid, (u, v) => {
          if (u < 0 || v < 0 || u >= (main.bar ? h : w) || v >= (main.bar ? w : h)) return 0;
          return mask[main.bar ? u * w + v : v * w + u];
        });
        all.push(grid);
      } else if (similar.length >= Math.max(2, main.count * 0.35)) return null;
    }
  }
  const secondary = all.slice(1).filter((x) => x.bar === main.bar && x.area > main.area * 0.012);
  if (
    secondary.some(
      (x) =>
        x.count !== main.count ||
        Math.abs(x.base - main.base) > 4 ||
        Math.abs(x.dx - main.dx) > Math.max(2, 0.04 * x.dx) ||
        Math.abs(main.start - x.start) > x.dx * 0.87
    )
  )
    return null;
  const sets = [main, ...secondary].sort((a, b) => a.start - b.start);
  const last = sets.at(-1);
  const dx = amedian(sets.map((a) => a.dx)),
    start = (sets[0].start + last.start) * 0.5;
  if (sets.some((s, i) => i && s.start - sets[i - 1].start < 0.78 * (s.width + sets[i - 1].width) * 0.5))
    return null;
  if (last.start - sets[0].start + 0.5 * (last.width + sets[0].width) > dx * 1.04) return null;
  const { bar, count, base } = main;
  const extent = bar ? h : w;
  const first = Math.max(0, start - dx / 2),
    end = Math.min(extent, start + (count - 0.5) * dx);
  const length = Math.max(
    ...sets.flatMap((s) => s.slots.filter(Boolean).map((q) => Math.abs(q.end - base)))
  );
  return inspectLayers(image, { sets, bar, count, base, first, end, dx, start, length });
}
