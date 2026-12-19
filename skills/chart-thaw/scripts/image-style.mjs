import { amedian } from './auto-geometry.mjs';
import { chartWords, numericWord } from './word-boxes.mjs';
import { joinedTokens } from './auto-scale.mjs';
import { readChart } from './read-chart.mjs';
import { scan } from './scan.mjs';
import { fontVote, fontFraction } from './font-read.mjs';
import { pictureInk, measureMarks, measureGrid, lookRound, findLegend } from './mark-style.mjs';
import { normalizeAppearance } from './appearance.mjs';

const withinStyle = (x, a, b) => Math.max(a, Math.min(b, x));
function inkBox([l, t, r, b]) {
  return { l, t, r, b, x: (l + r) / 2, y: (t + b) / 2, w: r - l, h: b - t };
}
// The reader may skip a low-confidence label in an otherwise regular grid.
// Accept a subdivision only if it occurs between two neighboring anchors
// and every other distance agrees with an integer multiple of that step.
export function tickCount(at, span) {
  if (at.length < 2 || at.length > 100 || !(span > 0)) return 0;
  const gaps = at.slice(1).map((x, j) => Math.abs(x - at[j]));
  const pitch = Math.min(...gaps);
  if (pitch < 4) return 0;
  const mult = gaps.map((x) => Math.round(x / pitch));
  if (Math.max(...mult) > 5) return 0;
  const step = amedian(gaps.map((x, j) => x / mult[j]));
  const count = Math.round(span / step);
  if (count < 1 || count > 100) return 0;
  const exact = span / count;
  if (Math.abs(exact - step) > Math.max(0.125 * step, 0.85)) return 0;
  if (!gaps.every((x, j) => Math.abs(x - exact * mult[j]) <= Math.max(1.55, 0.14 * exact))) return 0;
  return count;
}
function styleTicks(spec, reader) {
  const { words } = reader;
  const { plot, auto, scalePixels, range } = spec.scan;
  const [l, t, r, b] = plot,
    bar = spec.kind === 'bar';
  const start = bar ? l : b,
    stop = bar ? r : t;
  const axis = bar ? 'x' : 'y',
    short = bar ? 'w' : 'h';
  const candidates = words.filter(
    (p) =>
      p.w > 2 &&
      p.h > 4 &&
      p.w / p.h > 0.18 &&
      p[axis] >= Math.min(start, stop) - 8 &&
      p[axis] <= Math.max(start, stop) + 8 &&
      (bar
        ? (p.t >= b - 2 && p.t - b < Math.max(30, p.h * 2.85)) ||
          (p.b <= t + 2 && t - p.b < Math.max(30, p.h * 2.85))
        : (p.r <= l + 2 && l - p.r < Math.max(30, p.h * 2.95)) ||
          (p.l >= r - 2 && p.l - r < Math.max(30, p.h * 2.95))),
  );
  const pts = auto?.basis === 'ticks' ? auto.anchors.map((p) => p.at) : null;
  function pick(high) {
    const onSide = candidates.filter((z) => (bar ? z.y < t : z.x > r) === high);
    if (!pts) return onSide;
    return pts
      .map(
        (a) =>
          onSide
            .map((p) => [p, Math.abs(p[axis] - a)])
            .filter(([p, d]) => d < Math.max(5, p[short] * 0.43))
            .sort((p, q) => p[1] - q[1])[0]?.[0],
      )
      .filter(Boolean);
  }
  const forward = pick(false),
    reverse = pick(true);
  const high = reverse.length > forward.length && reverse.length >= 2;
  const ticks = high ? reverse : forward;
  const at = pts || ticks.map((p) => p[axis]).sort((a, b) => (bar ? a - b : b - a));
  const props = { high };
  if (auto && auto.basis !== 'ticks') return { props, ticks, at: [] };
  if (typeof auto?.unit === 'string') props.unit = auto.unit;
  if (at.length >= 2 && at.length <= 100) {
    const [low, upper] = range;
    const [s, z] = scalePixels || [start, stop];
    const span = Math.abs(z - s),
      n = tickCount(at, span);
    if (n) {
      const step = (upper - low) / n;
      const extraA = Math.round(((s - start) / (z - s)) * n);
      const extraB = Math.round(((stop - z) / (z - s)) * n);
      const min = Number((low - Math.max(0, extraA) * step).toPrecision(12));
      const max = Number((upper + Math.max(0, extraB) * step).toPrecision(12));
      if (
        step > 0 &&
        step <= 1e14 &&
        Math.max(Math.abs(min), Math.abs(max)) <= 1e14 &&
        (max - min) / step <= 99.999 &&
        Math.min(extraA, extraB) >= 0 &&
        Math.max(extraA, extraB) < 5
      ) {
        props.scale = [min, max, Number(step.toPrecision(12))];
        // Only use characters that independently agree with an anchor.
        // Keep the number and its formatting evidence separate.
        if (pts && ticks.length) {
          const chosen = candidates.filter((p) => (bar ? p.y < t === high : p.x > r === high));
          const printed = joinedTokens(chosen)
            .filter((p) => pts.some((a) => Math.abs(p[axis] - a) <= Math.max(5, p[short] * 0.4)))
            .slice(0, 8)
            .map((p) => numericWord(p, reader.read))
            .filter(
              (o) =>
                o &&
                o.score >= 0.65 &&
                o.unit === auto.unit &&
                auto.anchors.some(
                  (a) =>
                    a.value === o.v && Math.abs(o.box[axis] - a.at) < Math.max(5, o.box[short] * 0.4),
                ),
            );
          if (printed.length >= 2) {
            const pad = printed[0].places;
            if (pad > 0 && pad <= 8 && printed.every((q) => q.places === pad)) props.digits = pad;
            const large = printed.filter((q) => Math.abs(q.v) >= 1000);
            if (
              large.length >= 2 &&
              large.every(
                (q) =>
                  q.text.includes(',') ||
                  q.box.fragments?.some(
                    (p, i) => i && p.l - q.box.fragments[i - 1].r >= Math.max(3, q.box.h * 0.33),
                  ),
              )
            )
              props.comma = true;
          }
        }
      }
    }
  }
  return { props, ticks, at };
}

function styleType(image, spec, reader, ink, measured, legend) {
  const { height: h, width: w } = image;
  const { plot, auto } = spec.scan;
  const [l, t, r, b] = plot;
  const bar = spec.kind === 'bar';
  const { ticks } = measured;
  const pool = reader.words.filter(
    (p) => p.h >= 6 && p.w >= 4 && p.w > p.h * 0.26 && p.h < Math.min(100, h * 0.16),
  );
  const cat =
    (auto?.angle
      ? []
      : auto?.labelBoxes
          ?.map((q) => (Array.isArray(q) && q.length === 4 ? inkBox(q) : null))
          .filter((p) => p && p.h >= 6 && p.w >= 4)) ||
    pool.filter((p) =>
      bar
        ? p.r <= l && p.y >= t && p.y <= b
        : p.t >= b && p.x >= l && p.x <= r && p.t - b < Math.max(28, p.h * 2.2),
    );
  const candidates = [...ticks.slice(0, 6), ...cat.slice(0, 7)];
  const vote = fontVote(reader, candidates);
  const family = vote?.font || 'Calibri';
  const props = { font: family, fontConfidence: vote?.confidence || 'weak', bold: vote?.bold || false };
  const size = (rows, name = family) => {
    const heights = rows
      .map((q) => q.h)
      .filter((v) => v >= 6)
      .sort((a, b) => a - b);
    if (!heights.length) return null;
    return lookRound(
      withinStyle(heights[Math.floor((heights.length - 1) * 0.37)] / fontFraction(name), 5, 145),
    );
  };
  const catSize = size(cat),
    valueSize = size(ticks);
  const base = valueSize || catSize || withinStyle(Math.min(h / 22, w / 40), 7, 48);
  const text = ink.text(cat) || ink.text(ticks) || '#364456';
  props.text = text;
  props.valueText = ink.text(ticks) || text;
  // A short tick can be grouped with the first glyph of a label. This makes
  // a row look taller than its text. Prefer the number axis in that case.
  const touching = cat.filter((q) => (bar ? q.r >= l - 2 : q.t <= b + 2)).length > cat.length / 2;
  props.size =
    catSize && catSize > base * 0.52 && catSize < base * (touching ? 1.21 : 1.55) ? catSize : base;
  props.valueSize = base;
  if (auto?.angle) props.angle = withinStyle(auto.angle, -90, 90);
  const keys = legend
    ? pool.filter((q) =>
        legend.keys.some((p) => q.l >= p.x && q.l - p.x < base * 6 && Math.abs(q.y - p.y) < base * 0.56),
      )
    : [];
  if (keys.length) {
    props.legendSize = size(keys) || base;
    props.legendText = ink.text(keys) || text;
  }
  if (spec.showValues) {
    const ends = spec.scan.traces
      .flat()
      .filter((q) => q.xy && q.printed)
      .slice(0, 40);
    const numbers = pool.filter((p) =>
      ends.some(({ xy: [x, y] }) =>
        bar
          ? Math.abs(y - p.y) < base * 0.49 && p.l >= x - 2 && p.l - x < base * 1.55
          : Math.abs(x - p.x) < base * 0.8 && p.b <= y + 2 && y - p.b < base * 1.55,
      ),
    );
    props.labelSize = size(numbers) || props.size;
    props.labelText = ink.text(numbers) || text;
  }
  // Only measure heading geometry. Title words are provided by the user.
  const topCut = bar && measured.props.high && ticks.length ? Math.min(...ticks.map((p) => p.t)) : t;
  const headings = pool.filter(
    (p) =>
      p.b <= topCut - 2 &&
      p.b < h * 0.34 &&
      p.w > p.h * 0.65 &&
      p.h > base * 0.46 &&
      p.h >= 6 &&
      p.x >= w * 0.028 &&
      p.x <= w * 0.965 &&
      !keys.includes(p) &&
      !ticks.includes(p) &&
      !legend?.keys.some((k) => Math.abs(k.y - p.y) <= base * 0.48),
  );
  const tallest = headings.sort((a, b) => b.h - a.h)[0];
  if (tallest) {
    const row = headings.filter((p) => Math.abs(p.y - tallest.y) < tallest.h * 0.43);
    const start = Math.min(...row.map((p) => p.l)),
      end = Math.max(...row.map((p) => p.r));
    const middle = (start + end) / 2;
    if (end - start > w * 0.07 && end - start > base * 2 && tallest.y < 0.45 * h) {
      const titleVote = fontVote(reader, row);
      const font = titleVote && titleVote.confidence !== 'weak' ? titleVote.font : family;
      // A descender in every word would otherwise inflate the point size.
      // Measure the vertical extent of the main line of ink.
      const tops = [],
        bottoms = [];
      for (const p of row)
        for (let x = p.l; x < p.r; x++) {
          let a = p.t,
            z = p.b - 1;
          while (a <= z && reader.ink[a * w + x] < 80) a++;
          while (z >= a && reader.ink[z * w + x] < 80) z--;
          if (z >= a) {
            tops.push(a);
            bottoms.push(z + 1);
          }
        }
      const med = amedian(row.map((p) => p.h));
      const top = tops.sort((a, b) => a - b)[Math.floor(tops.length * 0.07)];
      const bottom = bottoms.sort((a, b) => a - b)[Math.floor(bottoms.length * 0.85)];
      const height = tops.length ? withinStyle(bottom - top, med * 0.7, med) : med;
      props.hasTitle = true;
      props.titleSize = lookRound(withinStyle((height - 0.45) / fontFraction(font), 6, 144));
      const center = tops.length ? (top + bottom) / 2 : amedian(row.map((p) => p.y));
      props.titleCenter = Number((center / h).toFixed(5));
      props.titleFont = font;
      props.titleText = ink.text(row) || text;
      props.titleBold = titleVote?.bold ?? true;
      props.titleAlign = middle < w * 0.405 ? 'left' : middle > w * 0.595 ? 'right' : 'center';
      props.inset = [Math.min(0.12, start / w), Math.min(0.12, 1 - end / w)].map(lookRound);
    }
  }
  return props;
}

// A native line chart can put points at both edges, or halfway into the
// outer categories. A third-party renderer may use a different x margin.
// Fit the observed centers without inventing hidden rows in the workbook.
export function fitLineFrame(plot, xs, width, centered) {
  const n = xs?.length;
  if (!plot || !n || n < 3 || !xs.every(Number.isFinite)) return null;
  const left = width * plot[0],
    right = width * plot[2],
    w = right - left;
  const pitch = (xs[n - 1] - xs[0]) / (n - 1);
  if (
    pitch < 5 ||
    xs[0] < left - 3 ||
    xs[n - 1] > right + 3 ||
    xs.some((x, i) => Math.abs(x - xs[0] - i * pitch) > Math.max(4, Math.min(10, pitch * 0.045)))
  )
    return null;
  const move = (a, b) => Math.max(Math.abs(a - left), Math.abs(b - right));
  const edge = move(xs[0], xs[n - 1]);
  const l = xs[0] - pitch / 2,
    r = xs[n - 1] + pitch / 2;
  const middle = move(l, r);
  const tolerance = Math.max(2.75, 0.002 * w);
  if ((centered ? middle : edge) <= tolerance) return null;
  // Preserve room for numbers on both sides. If centering would eat the
  // margins, align the endpoints and let only the plot width contract.
  const useCenter =
    middle <= edge &&
    l >= Math.min(left * 0.65, width * 0.055) &&
    r <= width - Math.min((width - right) * 0.65, width * 0.025);
  const a = useCenter ? l : xs[0],
    b = useCenter ? r : xs[n - 1];
  if (move(a, b) > w * 0.135 || a < 0 || b > width || b - a < width * 0.15) return null;
  return {
    centered: useCenter,
    plot: [Number((a / width).toFixed(6)), plot[1], Number((b / width).toFixed(6)), plot[3]],
  };
}

export function measureAppearance(image, spec) {
  const { width, height } = image;
  const source = { width, height, kind: spec.kind };
  const [l, t, r, b] = spec.scan.plot;
  if ((r - l) / width >= 0.06 && (b - t) / height >= 0.06)
    source.plot = [l / width, t / height, r / width, b / height].map((v) => Number(v.toFixed(6)));
  if (width * height > 6000000 || spec.scan.method === 'dots') return source;
  const reader = chartWords(image);
  const ink = pictureInk(image);
  const measured = styleTicks(spec, reader);
  const marks = measureMarks(ink, spec);
  const grid = measureGrid(image, spec, ink, measured.at, measured.props.high, marks.centered);
  const legend = findLegend(image, spec, ink);
  const type = styleType(image, spec, reader, ink, measured, legend);
  const props = { ...source, ...measured.props, ...marks, ...grid, ...type };
  if (spec.kind === 'line' && !spec.dates)
    Object.assign(props, fitLineFrame(source.plot, spec.scan.xPixels, width, marks.centered));
  if (legend) {
    props.legend = legend.side;
    if (legend.side === 'b' || legend.side === 't')
      props.legendAt = Number((amedian(legend.keys.map((p) => p.y)) / height).toFixed(6));
  }
  return props;
}
export function styleFromPixels(image, spec) {
  const imageStyle = measureAppearance(image, spec);
  const style = normalizeAppearance({
    mode: spec.scan.method === 'dots' ? 'polished' : 'faithful',
    image: imageStyle,
  });
  return { ...spec, style };
}
export function styledRead(image, opts = {}) {
  return styleFromPixels(image, readChart(image, opts));
}
export function styledScan(image, map) {
  return styleFromPixels(image, scan(image, map));
}
