// Look across a rectangle at several positions along the value axis. A
// second fill beyond the first mark is evidence that more values may exist.
const alikeFill = (a, b, t = 36) =>
  a && b && (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 <= t * t;
const fillCode = (c) =>
  '#' +
  c
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const fromCode = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
function fillStrip(image, bar, q, v) {
  const { width: w, height: h, data } = image;
  const first = Math.ceil(q.a + q.width * 0.045),
    last = Math.floor(q.z - q.width * 0.045);
  if (v < 0 || v >= (bar ? w : h) || last <= first) return null;
  const colors = [];
  for (let i = first; i < last; i += Math.max(1, Math.floor((last - first) / 23))) {
    const k = (bar ? i * w + v : v * w + i) * 4;
    const r = data[k],
      g = data[k + 1],
      b = data[k + 2];
    if (data[k + 3] < 150 || Math.min(r, g, b) > 210 || Math.max(r, g, b) < 9) continue;
    const col = [r, g, b];
    const cluster = colors.find((c) => alikeFill(c.col, col, 23));
    if (cluster) cluster.n++;
    else colors.push({ col, n: 1 });
  }
  const lead = colors.sort((a, b) => b.n - a.n)[0];
  const count = Math.ceil((last - first) / Math.max(1, Math.floor((last - first) / 23)));
  return lead && lead.n >= Math.max(2, 0.45 * count) ? lead.col : null;
}

function continues(image, bar, q, base) {
  const step = q.end > base ? 1 : -1,
    edge = q.end + (step > 0 ? 0 : -1);
  let prev = null;
  for (let t = 1; t <= 6; t++) {
    const col = fillStrip(image, bar, q, edge + t * step);
    if (alikeFill(col, prev)) return true;
    prev = col;
  }
  return false;
}

function segmentStrip(image, q, bar, base, color) {
  const sign = bar ? 1 : -1;
  if (sign * (q.end - base) < 3) return null;
  const start = base + (bar ? 0 : -1);
  const maxi = bar ? image.width - base : base;
  const sections = [];
  for (let offset = 0; offset <= maxi; offset++) {
    const tone = offset < maxi ? fillStrip(image, bar, q, start + sign * offset) : null;
    const prev = sections.at(-1);
    if (offset - (prev?.stop ?? 0) > 4) break;
    if (!tone) continue;
    if (prev && alikeFill(tone, prev.color)) prev.stop = offset + 1;
    else sections.push({ start: offset, stop: offset + 1, color: tone });
  }
  const clean = [];
  for (const segment of sections) {
    const prev = clean.at(-1);
    if (prev && alikeFill(prev.color, segment.color) && segment.start - prev.stop <= 4)
      prev.stop = segment.stop;
    else if (segment.stop - segment.start >= 2) clean.push(segment);
  }
  if (
    clean.length < 2 ||
    clean.length > 8 ||
    clean[0].start > 2 ||
    !alikeFill(clean[0].color, fromCode(color)) ||
    Math.abs(clean[0].stop - Math.abs(q.end - base)) > 3 ||
    clean.some((v, i) => v.stop - v.start < 3 || (i && v.start - clean[i - 1].stop > 3))
  )
    return null;
  return clean.map((layer, i) => {
    const a = i ? (clean[i - 1].stop + layer.start) / 2 : 0;
    const z = i + 1 < clean.length ? (layer.stop + clean[i + 1].start) / 2 : layer.stop;
    return { ...q, color: fillCode(layer.color), from: base + sign * a, end: base + sign * z };
  });
}

// Return null on ambiguous seams. A single unsupported picture must not turn
// into an editable chart that looks complete but has lost a series.
export function inspectLayers(image, geo) {
  if (!geo) return null;
  const { bar, base, sets } = geo;
  const hits = sets.flatMap((g) =>
    g.slots.filter((q) => q && q.width >= 6 && continues(image, bar, q, base))
  );
  if (!hits.length) return geo;
  if (sets.length !== 1 || sets[0].varied || sets[0].slots.some((q) => !q)) return null;
  const main = sets[0],
    sections = main.slots.map((q) => segmentStrip(image, q, bar, base, main.color));
  if (sections.some((s) => !s || s.length !== sections[0].length)) return null;
  const layers = [];
  for (let j = 0; j < sections[0].length; j++) {
    const slots = sections.map((s) => s[j]),
      color = slots[0].color;
    if (
      layers.some((s) => alikeFill(fromCode(s.color), fromCode(color), 56)) ||
      slots.some((q) => !alikeFill(fromCode(q.color), fromCode(color)))
    )
      return null;
    layers.push({ ...main, color, slots });
  }
  return {
    ...geo,
    sets: layers,
    stacked: true,
    length: Math.max(...layers.at(-1).slots.map((q) => Math.abs(q.end - base))),
  };
}

// Gray and navy legend keys can be less colorful than surrounding text.
// Pick large solid areas including neutral ink for additional candidates.
export function flatTones(image, colors) {
  const { width: w, height: h, data } = image;
  const totals = new Map(),
    known = colors.map((z) => fromCode(z.color));
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 360000)));
  for (let y = 1; y < h - 1; y += step)
    for (let x = 1; x < w - 1; x += step) {
      const i = 4 * (y * w + x),
        r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      if (data[i + 3] < 170 || Math.min(r, g, b) > 207 || Math.max(r, g, b) < 22) continue;
      if (Math.abs(r - data[i + 4]) + Math.abs(g - data[i + 5]) + Math.abs(b - data[i + 6]) > 15)
        continue;
      const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
      let row = totals.get(key);
      if (!row) totals.set(key, (row = { count: 0, r: 0, g: 0, b: 0 }));
      row.count++;
      row.r += r;
      row.g += g;
      row.b += b;
    }
  const groups = [];
  for (const v of [...totals.values()].sort((a, b) => b.count - a.count)) {
    if (v.count * step * step < w * h * 0.003 || groups.length >= 5) break;
    const rgb = [v.r, v.g, v.b].map((n) => Math.round(n / v.count));
    if (known.some((p) => alikeFill(rgb, p, 48))) continue;
    known.push(rgb);
    groups.push({ color: fillCode(rgb), samples: v.count * step * step, pale: true });
  }
  return groups;
}
