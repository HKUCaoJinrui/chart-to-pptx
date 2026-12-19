import { slantedAxis, sideScale } from './line-labels.mjs';
import { locateMarkers } from './line-marks.mjs';
import { recurringColors } from './stroke-colors.mjs';
import { normalize, percentFormats, insist } from './model.mjs';
import { scan, suggest } from './scan.mjs';
import { chartWords, numericWord } from './word-boxes.mjs';
import { readLegend, missingKey } from './legend.mjs';
import { barGeometry, amedian } from './auto-geometry.mjs';
import { axisScale, barNumbers, readCategories, fitGraduations, joinedTokens } from './auto-scale.mjs';

function readerUnit(u) {
  return u === '%' ? 'Percent' : u;
}
function readerRound(x, d) {
  return Number(x.toFixed(Math.min(10, d)));
}
function scaleReceipt(a) {
  return a.anchors.map((t) => ({ value: t.v, at: t.p }));
}
function evidenceSummary(kind, n) {
  return kind === 'line'
    ? 'Sampled at visible x ticks. Check both scales and each line.'
    : n > 1
      ? 'Check the scale, legend order, category names and all estimates.'
      : 'Check the scale, category names and all estimates.';
}

// Look past the shortest visible bar. Very small values and genuine
// zeroes may leave no colored pixels. Require BOTH a category and a
// printed number near zero. Never infer a zero from an empty space.
function edgeLabels(image, reader, geo) {
  if (geo.sets.length !== 1) return;
  const { base, bar, dx, sets } = geo,
    set = sets[0],
    extent = bar ? image.height : image.width;
  for (const side of [-1, 1]) {
    for (let k = 0; k < 10 && geo.count < 100; k++) {
      const u = (side < 0 ? set.start : set.stop) + dx * side;
      if (u < dx * 0.34 || u > extent - dx * 0.34) break;
      const label = reader.words.some((p) =>
        bar
          ? p.r < base - 2 && base - p.r <= Math.max(25, dx) && Math.abs(p.y - u) < dx * 0.31
          : p.t > base + 2 && p.t - base < Math.max(25, p.h * 2.6) && Math.abs(p.x - u) < dx * 0.38
      );
      if (!label) break;
      const q = { u, end: base, byText: true };
      const z = barNumbers(reader, geo, { ...set, slots: [q] })[0];
      if (!z || z.score < 0.6 || z.v < 0) break;
      if (side < 0) {
        set.start = geo.start = u;
        set.slots.unshift(q);
        geo.first = Math.max(0, u - dx * 0.5);
      } else {
        set.stop = u;
        set.slots.push(q);
        geo.end = Math.min(extent, u + dx * 0.5);
      }
      set.count++;
      geo.count++;
    }
  }
}
function readBarChart(image, reader, geo, opts) {
  edgeLabels(image, reader, geo);
  const { width: w, height: h } = image;
  const { bar, base, count, sets, first, end, length } = geo;
  const data = sets.map((group) =>
    geo.stacked ? group.slots.map(() => null) : barNumbers(reader, geo, group)
  );
  const printed = data.flat().filter((x) => x && x.score > 0.46);
  let axis = axisScale(image, reader, geo),
    basis = 'ticks';
  if (axis?.conflict) return null;
  if (!axis && printed.length >= 3 && printed.length >= count * sets.length * 0.75) {
    // Allow label-only plots only with consistent units, a zero intercept
    // and a separate proportionality check on every nonempty position.
    const fit = fitGraduations(printed, bar, length, Math.max(2.6, length * 0.008), 0.8);
    if (fit && Math.abs(fit.offset - base) < Math.max(4, length * 0.012) && fit.anchors.length >= 3) {
      axis = fit;
      basis = 'labels';
    }
  }
  if (!axis || (geo.stacked && (Math.abs(axis.offset - base) > 2 || axis.anchors.some((q) => q.v < 0))))
    return null;
  const unitConflict = printed.filter((x) => x.unit && x.unit !== axis.unit);
  if (unitConflict.length >= Math.max(2, printed.length * 0.4)) return null;
  const { slope, offset, anchors } = axis;
  const low = anchors[0],
    high = anchors.at(-1);
  const units = axis.unit;
  if (!['', '%', '$', 'k', 'K', 'M', 'B', '$k', '$K', '$M', '$B'].includes(units)) return null;
  const fraction = units === '%' ? 0.01 : 1;
  const unitsPerPixel = Math.abs(1 / slope);
  const maxSpan = Math.max(6, Math.abs(high.p - low.p) * 0.48);
  const allEnds = sets.flatMap((set) => set.slots.filter(Boolean).map((q) => q.end));
  const scalePixels = [low.v * slope + offset, high.v * slope + offset];
  const points = [...allEnds, base, ...anchors.map((t) => t.p), ...scalePixels];
  const a = Math.min(...points),
    z = Math.max(...points);
  if (a < Math.min(low.p, high.p) - maxSpan || z > Math.max(low.p, high.p) + maxSpan) return null;
  const plot = (bar ? [a, first, z, end] : [first, a, end, z]).map((v, j) =>
    Math.max(0, Math.min(j % 2 ? h : w, j < 2 ? Math.floor(v) : Math.ceil(v)))
  );
  const digits = Math.max(0, Math.min(7, Math.ceil(-Math.log10(unitsPerPixel))));
  const signed = anchors.some((t) => t.v < 0);
  const boundary = signed ? suggest(image, bar).plot : null;
  const labelEdge = signed ? (bar ? Math.min(a, boundary[0]) : Math.max(z, boundary[3])) : base;
  const { labels, weak, labelBoxes, angle, strips } = readCategories(reader, { ...geo, labelEdge });
  let supported = 0,
    inconsistent = 0;
  const traces = [];
  const palette = sets[0].varied
    ? sets[0].slots.map((q) => q?.tone || sets[0].color)
    : sets.map((g) => g.color);
  if (missingKey(image, plot, palette)) return null;
  const legend = readLegend(
    image,
    reader,
    plot,
    sets.map((g) => g.color)
  );
  const series = sets.map((group, j) => {
    const trace = [];
    const values = group.slots.map((q, i) => {
      if (!q) {
        trace.push({ gap: 'No separate bar' });
        return null;
      }
      const label = data[j][i],
        geometry = (q.end - (geo.stacked ? q.from : offset)) / slope;
      const close =
        label &&
        label.score >= 0.42 &&
        label.unit === units &&
        Math.abs(label.p - (label.v * slope + offset)) <=
          Math.max(
            3.1,
            Math.min(7, length * 0.01 + 0.8, 1.9 + Math.abs(slope) * 0.5 * 10 ** -label.places)
          ) &&
        (label.v === 0
          ? Math.abs(q.end - base) < 1
          : q.byText || Math.sign(geometry) === Math.sign(label.v));
      if (q.byText && !close) {
        trace.push({ gap: 'No separate bar or reliable label' });
        return null;
      }
      if (close) supported++;
      else if (label && label.score > 0.82 && label.unit === units) inconsistent++;
      const reading = close ? label.v : readerRound(geometry, digits);
      const measured = readerRound(
        reading * fraction,
        close ? label.places + (fraction === 1 ? 0 : 2) : digits + (fraction === 1 ? 0 : 2)
      );
      const xy = bar ? [q.end, q.u] : [q.u, q.end];
      trace.push({
        xy,
        measured,
        ...(geo.stacked ? { from: q.from } : {}),
        pixels: q.byText ? null : readerRound(geometry * fraction, Math.min(9, digits + 4)),
        ...(close ? { printed: label.text } : {}),
      });
      return measured;
    });
    traces.push(trace);
    const precision = Math.min(
      4,
      Math.max(
        trace.every((q) => q.printed) ? 0 : digits,
        ...data[j].filter(Boolean).map((z) => z.places)
      )
    );
    return {
      name: opts.series?.[j] || legend?.[j] || (sets.length === 1 ? 'Value' : 'Series ' + (j + 1)),
      color: group.color,
      origin: 'estimate',
      values,
      ...(group.varied ? { pointColors: group.slots.map((q) => q?.tone || group.color) } : {}),
      ...(fraction === 1 ? {} : { format: percentFormats[precision] }),
    };
  });
  if (
    (basis === 'labels' && supported < allEnds.length) ||
    inconsistent > Math.max(1, count * sets.length * 0.22)
  )
    return null;
  const kind = bar ? 'bar' : 'column';
  const range = [low.v * fraction, high.v * fraction];
  const auto = {
    basis,
    anchors: scaleReceipt(axis),
    unit: units,
    weakLabels: weak,
    labelBoxes,
    ...(angle ? { angle, strips } : {}),
    ...(sets[0].varied ? { varied: true } : {}),
    printed: supported,
    review: geo.stacked
      ? 'Stacked estimates. Check every segment, boundary and total.'
      : evidenceSummary(kind, series.length),
  };
  const rec = {
    method: kind,
    width: w,
    height: h,
    plot,
    range,
    scalePixels,
    unitsPerPixel: unitsPerPixel * fraction,
    decimals: Math.min(8, digits + (fraction === 1 ? 0 : 2)),
    colors: sets.map((s) => s.color),
    tolerance: 42,
    traces,
    auto,
  };
  return normalize({
    title: opts.title || 'Chart from image',
    source: opts.source || 'Image estimates · check scale, labels and values',
    kind,
    ...(geo.stacked ? { stacked: true } : {}),
    unit: readerUnit(units),
    labels,
    series,
    scan: rec,
    showValues:
      !geo.stacked &&
      supported === count * sets.length &&
      supported <= 18 &&
      series.every((s) => s.values.every((v) => v !== null && v >= 0)),
    showLegend: sets.length > 1,
  });
}

// A prominent line can hide thinner neighbors in a list ranked by ink
// area. Compare their horizontal coverage and discard near-coincident JPEG
// edges. Never silently take the first two series in a multicolor panel.
function lineColors(image, guide) {
  const [l, t, r, b] = guide.plot;
  const { data: d, width: w } = image;
  const found = [];
  for (const swatch of guide.colors) {
    if (swatch.samples < (r - l) * 0.15) continue;
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(swatch.color.slice(i, i + 2), 16));
    const mid = new Float32Array(r - l).fill(-1);
    let cols = 0,
      area = 0;
    for (let x = l; x < r; x++) {
      let sum = 0,
        n = 0;
      for (let y = t; y < b; y++) {
        const i = (y * w + x) * 4;
        if (
          d[i + 3] < 124 ||
          (d[i] - red) ** 2 + (d[i + 1] - green) ** 2 + (d[i + 2] - blue) ** 2 > 38 ** 2
        )
          continue;
        // Neutral gray grid dots can fall within RGB distance of a
        // pale antialiasing edge. Do not turn them into a new curve.
        if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 22) continue;
        sum += y;
        n++;
      }
      if (n) {
        mid[x - l] = sum / n;
        cols++;
        area += n;
      }
    }
    if (area > (r - l) * (b - t) * 0.067) return [];
    if (cols < (r - l) * 0.23) continue;
    const boundary = found.some((trace) => {
      let same = 0;
      for (let j = 0; j < mid.length; j++) {
        if (mid[j] < 0) continue;
        for (let k = Math.max(0, j - 1); k <= Math.min(mid.length - 1, j + 1); k++) {
          if (trace.mid[k] >= 0 && Math.abs(trace.mid[k] - mid[j]) <= 5) {
            same++;
            break;
          }
        }
      }
      if (same <= cols * 0.7 || swatch.samples > trace.swatch.samples * 0.34) return false;
      // Collapse only a pale tint of this same stroke. A differently
      // colored trace can pass right beside it and still be another series.
      const base = [1, 3, 5].map((i) => parseInt(trace.swatch.color.slice(i, i + 2), 16));
      const color = [red, green, blue];
      const k =
        base.reduce((z, c, i) => z + (255 - c) * (255 - color[i]), 0) /
        base.reduce((z, c) => z + (255 - c) ** 2, 0);
      return (
        k > 0.03 && k < 0.92 && base.every((c, i) => Math.abs(255 - k * (255 - c) - color[i]) <= 19)
      );
    });
    if (!boundary) found.push({ mid, swatch });
  }
  return found.map((x) => x.swatch);
}
function horizontalAxis(reader, plot) {
  const [l, , r, b] = plot;
  // PowerPoint draws short vertical dividers at the boundaries between
  // category names. A divider can look like a capital I at low resolution.
  const bottom = joinedTokens(
    reader.words.filter(
      (p) =>
        p.t > b &&
        p.t - b < Math.max(22, p.h * 2.5) &&
        p.x >= l - 15 &&
        p.x <= r + 15 &&
        !(p.w <= 2 && p.t - b <= 4 && p.h >= p.w * 3)
    )
  ).sort((x, y) => x.x - y.x);
  if (bottom.length < 3 || bottom.length > 50) return null;
  const first = bottom[0];
  const boxes = bottom.filter((p) => Math.abs(p.y - first.y) < first.h * 0.38);
  if (boxes.length < 3 || boxes.at(-1).x - boxes[0].x < (r - l) * 0.55) return null;
  const distances = boxes.slice(1).map((p, j) => p.x - boxes[j].x),
    dx = amedian(distances);
  if (dx < 9 || distances.some((d) => Math.abs(d - dx) > Math.max(3, dx * 0.15))) return null;
  const cats = boxes.map((p) => reader.read(p));
  if (cats.some((x) => !x.text || x.score < 0.55) || new Set(cats.map((c) => c.text)).size === 1)
    return null;
  const numbers = cats.map((x) => Number(x.text));
  if (numbers.every(Number.isFinite)) {
    const step = (numbers.at(-1) - numbers[0]) / (numbers.length - 1);
    if (step <= 0 || numbers.some((v, i) => Math.abs(v - numbers[0] - step * i) > Math.abs(step) * 0.01))
      return null;
  }
  return {
    xs: boxes.map((p) => Math.min(r, Math.max(l, p.x))),
    labels: cats.map((c) => c.text),
    labelBoxes: boxes.map(({ l, t, r, b }) => [l, t, r, b]),
    weak: cats.flatMap((q, i) => (q.score < 0.86 ? [i] : [])),
  };
}
function readLineChart(image, reader, opts) {
  const g = suggest(image, false);
  const [l, t, r, b] = g.plot;
  if (g.grid.length < 3 || r - l < 80 || b - t < 50) return null;
  const ticks = joinedTokens(
    reader.words.filter(
      (p) => p.r < l + 2 && p.r > l - image.width * 0.16 && p.y >= t - 8 && p.y <= b + 8
    )
  )
    .map((p) => numericWord(p, reader.read))
    .filter((x) => x && x.score > 0.55)
    .map((x) => ({
      ...x,
      p: g.grid.reduce((q, p) => (Math.abs(p - x.box.y) < Math.abs(q - x.box.y) ? p : q), g.grid[0]),
    }))
    .filter((x) => Math.abs(x.p - x.box.y) < Math.max(4, x.box.h * 0.46));
  const axis = slantedAxis(reader, g.plot) || horizontalAxis(reader, g.plot);
  if (!axis) return null;
  const { xs, labels, labelBoxes, weak } = axis;
  let fit = fitGraduations(ticks, false, b - t, 2);
  if (!fit || fit.anchors.length < Math.max(3, g.grid.length * 0.6))
    fit = sideScale(reader, g, axis.left ?? l);
  if (!fit) return null;
  if (axis.left != null && axis.left < l) g.plot[0] = axis.left;
  const factor = fit.unit === '%' ? 0.01 : 1;
  const dense = recurringColors(image, g, xs);
  let sw = dense || lineColors(image, g);
  if (!sw.length || sw.some((c) => c.samples > (r - l) * (b - t) * 0.067)) return null;
  const a = fit.anchors[0],
    z = fit.anchors.at(-1);
  if (
    missingKey(
      image,
      g.plot,
      sw.map((s) => s.color)
    )
  )
    return null;
  const key = readLegend(
    image,
    reader,
    g.plot,
    sw.map((s) => s.color),
    true
  );
  const legend = key?.order.map((i) => key.names[i]);
  if (key) sw = key.order.map((i) => sw[i]);
  const result = scan(image, {
    kind: 'line',
    title: opts.title || 'Line samples',
    unit: readerUnit(fit.unit),
    source: opts.source || 'Sampled at labeled x positions · estimates only',
    labels,
    ...(dense ? { tolerance: 52 } : {}),
    plot: g.plot,
    scalePixels: [a.p, z.p],
    range: [a.v * factor, z.v * factor],
    xPixels: xs,
    series: sw.map((c, i) => ({
      name: opts.series?.[i] || legend?.[i] || (sw.length === 1 ? 'Value' : 'Series ' + (i + 1)),
      color: c.color,
    })),
  });
  if (
    result.series.some(
      (s) => s.values.filter((v) => v !== null).length < Math.max(3, labels.length * 0.7)
    )
  )
    return null;
  if (fit.unit === '%') for (const s of result.series) s.format = '0.00%';
  if (result.series.length === 1) result.showLegend = false;
  const markers = locateMarkers(image, result);
  result.scan.auto = {
    ...(dense ? { noisy: true } : {}),
    basis: 'ticks',
    unit: fit.unit,
    anchors: scaleReceipt(fit),
    labelBoxes,
    weakLabels: weak,
    ...(axis.angle ? { angle: axis.angle, strips: axis.strips } : {}),
    markers,
    printed: 0,
    review: evidenceSummary('line', result.series.length),
  };
  return result;
}

export function readChart(image, opts = {}) {
  const { width: w, height: h } = image;
  insist(
    w >= 90 && h >= 70 && w * h <= 6000000,
    'Use a single chart crop between 90 × 70 pixels and 6 megapixels, or set the scale manually.'
  );
  const geo = barGeometry(image);
  const reader = chartWords(image);
  const spec = geo ? readBarChart(image, reader, geo, opts) : readLineChart(image, reader, opts);
  insist(
    spec,
    'Could not verify a linear scale and separate marks. Crop one chart closely or set the scale and labels manually.'
  );
  return spec;
}
