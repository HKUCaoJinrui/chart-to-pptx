import { numericWord } from './word-boxes.mjs';
import { slashName } from './lettering.mjs';
import { amedian } from './auto-geometry.mjs';
import { diagonalLabels } from './angled.mjs';

export function joinedTokens(parts, gap = 0.64) {
  const items = [];
  for (const p of [...parts].sort((a, b) => a.l - b.l || a.t - b.t)) {
    const row = items.findLast(
      (s) =>
        Math.abs(p.y - s.y) <= 0.36 * Math.max(s.h, p.h) &&
        p.l - s.r <= Math.max(3, gap * Math.max(p.h, s.h)) &&
        p.l >= s.r - 1
    );
    if (!row) {
      items.push({ ...p });
      continue;
    }
    row.fragments = [...(row.fragments || [{ ...row }]), p];
    row.r = p.r;
    row.t = Math.min(row.t, p.t);
    row.b = Math.max(row.b, p.b);
    row.w = row.r - row.l;
    row.h = row.b - row.t;
    row.y = (row.t + row.b) / 2;
    row.x = (row.l + row.r) / 2;
  }
  return items;
}
// Estimate pixel = offset + slope * number. Demand independent, aligned
// graduations. Never infer that a plot starts at zero from the image alone.
export function fitGraduations(ticks, bar, domain, threshold, limit = 0.67) {
  if (ticks.length < 3 || ticks.length > 100) return null;
  let best = null;
  const sign = bar ? 1 : -1;
  for (let i = 0; i < ticks.length - 1; i++)
    for (let j = i + 1; j < ticks.length; j++) {
      const a = ticks[i],
        b = ticks[j];
      if (a.unit !== b.unit || a.v === b.v || Math.abs(a.p - b.p) < domain * 0.32) continue;
      const slope = (b.p - a.p) / (b.v - a.v),
        offset = a.p - slope * a.v;
      if (!Number.isFinite(slope) || slope * sign <= 0) continue;
      const set = ticks.filter(
        (z) => z.unit === a.unit && Math.abs(z.p - z.v * slope - offset) <= threshold
      );
      if (
        set.length < 3 ||
        set.length < ticks.length * limit ||
        new Set(set.map((z) => z.v)).size !== set.length
      )
        continue;
      const mv = set.reduce((n, z) => n + z.v, 0) / set.length,
        mp = set.reduce((n, z) => n + z.p, 0) / set.length;
      const k =
          set.reduce((n, z) => n + (z.p - mp) * (z.v - mv), 0) /
          set.reduce((n, z) => n + (z.v - mv) ** 2, 0),
        origin = mp - k * mv;
      const worst = Math.max(...set.map((z) => Math.abs(z.p - z.v * k - origin)));
      if (worst > threshold * 1.3 || !(k * sign > 0) || !Number.isFinite(origin)) continue;
      const span = Math.max(...set.map((z) => z.p)) - Math.min(...set.map((z) => z.p));
      if (span < domain * 0.42) continue;
      const score = set.length - worst / (2 * threshold);
      if (!best || score > best.score)
        best = { slope: k, offset: origin, anchors: set.sort((a, b) => a.v - b.v), unit: a.unit, score };
    }
  return best;
}
export function axisScale(image, reader, geo) {
  const { bar, first, end, base, length } = geo;
  const { width: w, height: h } = image;
  const maxDistance = bar ? h * 0.17 : w * 0.2;
  const far = geo.sets.flatMap((g) => g.slots.filter((q) => q && !q.byText).map((q) => q.end));
  const extreme = bar ? Math.min(base, ...far) : Math.max(base, ...far);
  const otherSide = Math.abs(base - extreme) > 3;
  const candidates = reader.words.filter((p) =>
    bar
      ? ((p.y > end - geo.dx * 0.13 && p.y < end + maxDistance) ||
          (p.y < first + geo.dx * 0.13 && p.y > first - maxDistance)) &&
        p.x >= (otherSide ? 0 : base - w * 0.065) &&
        p.x < w
      : p.x < first + geo.dx * 0.13 &&
        p.x > first - maxDistance &&
        p.y >= 0 &&
        p.y < (otherSide ? h : base + h * 0.07)
  );
  const numbers = joinedTokens(candidates, 0.98)
    .slice(0, 100)
    .map((p) => numericWord(p, reader.read))
    .filter((t) => t && t.score > 0.45);
  const coordinate = (p) => (bar ? p.y : p.r);
  let winner = null;
  let topScale, bottomScale;
  for (const num of numbers) {
    const group = numbers.filter(
      (q) =>
        Math.abs(coordinate(q.box) - coordinate(num.box)) < Math.max(4, num.box.h * 0.74) &&
        q.box.h <= num.box.h * 1.75 &&
        num.box.h <= q.box.h * 1.75
    );
    if (group.length < 3) continue;
    const ticks = group.map((t) => ({ ...t, p: bar ? t.box.x : t.box.y }));
    const tolerance = Math.min(6, Math.max(1.9, num.box.h * (bar ? 0.34 : 0.24)));
    const fit = fitGraduations(ticks, bar, length, tolerance, 0.64);
    if (!fit) continue;
    const near = fit.anchors.reduce((d, t) => Math.min(d, Math.abs(t.p - base)), Infinity);
    const gap = Math.abs(first - coordinate(num.box));
    if (near > Math.max(10, length * 0.22)) continue;
    const sideGap = bar ? Math.min(gap, Math.abs(end - coordinate(num.box))) : gap;
    const rank = fit.score - sideGap / maxDistance;
    if (bar) {
      if (gap < Math.abs(end - coordinate(num.box))) {
        if (!topScale || rank > topScale.rank) topScale = { ...fit, rank };
      } else if (!bottomScale || rank > bottomScale.rank) bottomScale = { ...fit, rank };
    }
    if (!winner || rank > winner.rank) winner = { ...fit, rank };
  }
  // A bar chart can put its scale above the bars, especially with the
  // first category at the top. Never choose between two different axes.
  if (
    topScale &&
    bottomScale &&
    (topScale.unit !== bottomScale.unit ||
      Math.abs(topScale.slope / bottomScale.slope - 1) > 0.02 ||
      Math.abs(topScale.offset - bottomScale.offset) > Math.max(4, length * 0.01))
  )
    return { conflict: true };
  if (!winner || (otherSide && !winner.anchors.some((a) => a.v < 0))) return null;
  const { slope, offset, anchors } = winner;
  if (Math.abs(offset - base) <= Math.max(4.8, length * 0.008)) {
    winner.slope = slope;
    winner.offset = base;
  } else if (Math.abs(anchors[0].p - base) < Math.max(4, length * 0.01)) {
    winner.offset = base - anchors[0].v * slope;
  } else return null;
  return winner;
}

export function barNumbers(reader, geo, group) {
  return group.slots.map((q) => {
    if (!q) return null;
    const sign = Math.sign(q.end - geo.base) || (geo.bar ? 1 : -1);
    const nearby = reader.words.filter((b) => {
      const dist = geo.bar
        ? sign > 0
          ? b.l - q.end
          : q.end - b.r
        : sign < 0
          ? q.end - b.b
          : b.t - q.end;
      const off = Math.abs((geo.bar ? b.y : b.x) - q.u);
      return (
        dist >= -1 &&
        dist <= Math.max(10, b.h * (geo.bar ? 10 : 1.65)) &&
        off < Math.max(geo.dx * 0.48, b.h * 1.4)
      );
    });
    const options = joinedTokens(nearby, geo.sets.length === 1 ? 1.05 : 0.78).filter(
      (p) => Math.abs((geo.bar ? p.y : p.x) - q.u) < Math.max(3, p.h * 0.6, group.width * 0.19)
    );
    const chosen = options.sort(
      (a, b) => Math.abs((geo.bar ? a.x : a.y) - q.end) - Math.abs((geo.bar ? b.x : b.y) - q.end)
    )[0];
    if (
      !chosen ||
      (geo.bar &&
        Math.min(Math.abs(chosen.l - q.end), Math.abs(chosen.r - q.end)) > Math.max(11, chosen.h * 1.7))
    )
      return null;
    const token = numericWord(chosen, reader.read);
    if (!token || token.score < 0.32) return null;
    return { ...token, p: q.end };
  });
}
export function readCategories(reader, geo) {
  const { bar, count, dx, start } = geo;
  const base = geo.labelEdge ?? geo.base;
  const rotated = diagonalLabels(reader, geo);
  if (rotated) return rotated;
  const out = [],
    weak = [],
    labelBoxes = [];
  for (let i = 0; i < count; i++) {
    const center = start + i * dx;
    let choices = reader.words.filter((b) => {
      if (bar) return b.r < base - 1 && Math.abs(b.y - center) < dx * 0.46;
      return (
        b.t > base + 1 &&
        b.t - base < Math.max(48, b.h * 5.1) &&
        Math.abs(b.x - center) < dx * 0.46 &&
        !(b.w < 2 && b.h < 7)
      );
    });
    if (!bar && choices.length) {
      const ty = Math.min(...choices.map((b) => b.y));
      choices = choices.filter((b) => {
        if (Math.abs(b.y - ty) < b.h * 0.58) return true;
        if (b.y - ty > b.h * 3.5) return false;
        const other = new Set(
          reader.words
            .filter((z) => Math.abs(z.y - b.y) < 0.43 * b.h && z.x >= geo.first && z.x < geo.end)
            .map((z) => Math.round((z.x - start) / dx))
        );
        return other.size >= Math.max(3, count * 0.67);
      });
    }
    const t = choices.length ? amedian(choices.map((b) => b.h)) : 0;
    if (choices.length > 14 || !t) choices = [];
    const lines = [];
    for (const b of choices.sort((a, b) => a.y - b.y)) {
      const row = lines.findLast((row) => Math.abs(row[0].y - b.y) < 0.48 * t);
      if (row) row.push(b);
      else lines.push([b]);
    }
    labelBoxes.push(
      choices.length
        ? [
            Math.min(...choices.map((p) => p.l)),
            Math.min(...choices.map((p) => p.t)),
            Math.max(...choices.map((p) => p.r)),
            Math.max(...choices.map((p) => p.b)),
          ]
        : null
    );
    const tokens = [];
    for (const row of lines) {
      let parts = row.sort((a, b) => a.l - b.l).map((p) => reader.read(p));
      const glue = parts.map((p) => p.text).join('');
      if (parts.length > 1 && glue.length <= 16) {
        const combined = joinedTokens(row, 0.83);
        if (combined.length === 1) {
          const z = reader.read(combined[0]);
          // A year, a quarter and its date or a single hyphenated name
          // can break into several components. Verify them in context.
          const number = /^[+\-0-9.,%ZI*'Ql/]+$/.test(glue) && /^[Q\d]/.test(z.text);
          const phrase =
            /^[a-zA-Z]{1,9}\d? '?\d{2,4}\*?$/.test(z.text) ||
            /^[\dA-Za-z]+[-/'.][\dA-Za-z]+\*?$/.test(z.text);
          const spacing = /\d/.test(glue) && z.text.replaceAll(' ', '') === glue.replaceAll(' ', '');
          if (z.score > 0.6 && (number || phrase || spacing)) parts = [z];
        }
      }
      tokens.push(...parts);
    }
    let label = tokens
      .map((t) => t.text)
      .filter(Boolean)
      .join(' ')
      .trim()
      .replace(/(\d{1,3}) (\d)(?=\d{0,2}(?:$|[*/]))/g, '$1$2')
      .replace(/(\w) ?([-/]) ?(?=\w)/g, '$1$2')
      .replace(/(\w) ?' ?(?=[a-zA-Z])/g, "$1'")
      .replace(/' (?=\d)/g, "'")
      .replace(/([A-Za-z])\. (?=[A-Za-z]\.)/g, '$1.');
    const box = labelBoxes.at(-1);
    let extra = false;
    if (box && lines.length === 1) {
      const pair = slashName(reader.ink, reader.w, box, label);
      if (pair) {
        label = pair;
        extra = true;
      }
      // A superscript symbol can be detached from the final character.
      // Keep it only when a second reading retains the rest of the name.
      const [l, t, r, b] = box;
      const end = Math.min(
        reader.w,
        Math.floor(r + (b - t) * 1.3),
        bar ? Math.floor(base - 2) : Math.floor(center + dx * 0.49)
      );
      let right = r;
      for (let x = r; x < end; x++) {
        let found = false;
        for (let y = t; y < b; y++)
          if (reader.ink[y * reader.w + x] > 50) {
            found = true;
            break;
          }
        if (found) right = x + 1;
        else if (x + 1 - right > (b - t) * 0.4) break;
      }
      if (right >= r + 2) {
        const z = reader.read({ l, t, r: right, b });
        if (
          z.score > 0.65 &&
          label &&
          z.text.startsWith(label) &&
          /^ ?[+*#]{1,3}$/.test(z.text.slice(label.length))
        ) {
          label = z.text;
          box[2] = right;
          extra = true;
        }
      }
    }
    const ok = label.length > 0 && label.length <= 70 && tokens.every((t) => t.score > 0.33);
    if (!ok || extra || tokens.some((t) => t.score < 0.86)) weak.push(i);
    out.push(ok ? label : '#' + (i + 1));
  }
  return { labels: out, weak, labelBoxes };
}
