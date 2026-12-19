import { readType } from './lettering.mjs';

// Keep small, dark, almost neutral strokes. Drop long axes rather than
// splitting the page at every horizontal rule.
function typeInk(image) {
  const { width: w, height: h, data } = image;
  const ink = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < ink.length; i++, k += 4) {
    const r = data[k],
      g = data[k + 1],
      b = data[k + 2];
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b);
    if (hi - lo <= 65 && hi <= 228)
      ink[i] = Math.round(((255 - (r + 2 * g + b) / 4) * data[k + 3]) / 255);
  }
  for (const side of [false, true]) {
    const u = side ? h : w,
      v = side ? w : h,
      step = side ? w : 1;
    const limit = Math.max(28, Math.round(u * 0.08));
    for (let y = 0; y < v; y++) {
      const at = side ? y : y * w;
      let count = 0;
      for (let x = 0; x <= u; x++) {
        if (x < u && ink[at + x * step] > 58) count++;
        else {
          if (count >= limit) for (let k = x - count; k < x; k++) ink[at + k * step] = 0;
          count = 0;
        }
      }
    }
  }
  return ink;
}

function typePieces(ink, w, h) {
  const pieces = [];
  const seen = new Uint8Array(w * h);
  const todo = new Int32Array(w * h);
  for (let a = 0; a < ink.length; a++) {
    if (seen[a] || ink[a] < 62) continue;
    const x0 = a % w,
      y0 = (a - x0) / w;
    let l = x0,
      t = y0,
      r = x0,
      b = y0,
      n = 1;
    todo[0] = a;
    seen[a] = 1;
    for (let j = 0; j < n; j++) {
      const i = todo[j],
        x = i % w,
        y = (i - x) / w;
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
      for (let iy = Math.max(0, y - 1); iy <= Math.min(y + 1, h - 1); iy++)
        for (let ix = Math.max(0, x - 1); ix <= Math.min(x + 1, w - 1); ix++) {
          const c = iy * w + ix;
          if (!seen[c] && ink[c] >= 62) {
            seen[c] = 1;
            todo[n++] = c;
          }
        }
    }
    const width = r + 1 - l,
      height = b + 1 - t;
    if (
      (n >= 2 || ink[a] > 104) &&
      height <= Math.max(50, h * 0.12) &&
      width <= Math.max(95, w * 0.18) &&
      width <= height * 6
    ) {
      pieces.push({
        l,
        t,
        r: r + 1,
        b: b + 1,
        h: height,
        w: width,
        y: (t + b + 1) / 2,
        x: (l + r + 1) / 2,
      });
      if (pieces.length > 4800) return [];
    }
  }
  return pieces;
}
const typeJoin = (a, b) => {
  a.l = Math.min(a.l, b.l);
  a.r = Math.max(a.r, b.r);
  a.t = Math.min(a.t, b.t);
  a.b = Math.max(a.b, b.b);
  a.x = (a.l + a.r) * 0.5;
  a.y = (a.t + a.b) * 0.5;
  a.w = a.r - a.l;
  a.h = a.b - a.t;
};
function typeGroup(pieces) {
  const words = [];
  const marks = [];
  for (const p of pieces.sort((a, b) => a.l - b.l || a.t - b.t)) {
    if (p.h < 4) {
      marks.push(p);
      continue;
    }
    let target,
      nearest = Infinity;
    for (let j = words.length - 1; j >= 0; j--) {
      const a = words[j],
        size = Math.max(a.h, p.h);
      const gap = p.l - a.r;
      if (gap > Math.max(2, 0.39 * size) || gap < -size * 0.5 || a.h > p.h * 2.6 || p.h > a.h * 2.6)
        continue;
      const dy = Math.abs(p.y - a.y);
      if (dy > size * 0.42 || a.w > size * 25) continue;
      if (gap + dy < nearest) {
        nearest = gap + dy;
        target = a;
      }
    }
    if (target) typeJoin(target, p);
    else words.push({ ...p });
  }
  // Decimal points, commas, minus signs and the dot on a lowercase i.
  for (const p of marks) {
    let best,
      dist = Infinity;
    for (const a of words) {
      const dx = Math.max(p.l - a.r, a.l - p.r, 0),
        dy = Math.max(p.t - a.b, a.t - p.b, 0);
      if (
        dx > Math.max(2, a.h * 0.29) ||
        dy > (dx ? 0 : a.h * 0.35) ||
        p.w > a.h * 1.25 ||
        Math.abs(p.y - a.y) > a.h * 0.93
      )
        continue;
      const d = dx + dy;
      if (d < dist) {
        dist = d;
        best = a;
      }
    }
    if (best) typeJoin(best, p);
  }
  return words
    .filter((p) => p.h >= 5 && p.w >= 1 && p.w / p.h < 20)
    .sort((a, b) => a.y - b.y || a.l - b.l);
}

export function chartWords(image) {
  const { width: w, height: h } = image,
    ink = typeInk(image);
  const words = typeGroup(typePieces(ink, w, h));
  const memo = new Map();
  let reads = 0;
  const read = (p, stretch = 1, digits = false) => {
    const k = [p.l, p.t, p.r, p.b, stretch, digits].join();
    if (!memo.has(k)) {
      if (++reads > 360) return { text: '', score: 0 };
      memo.set(k, readType(ink, w, [p.l, p.t, p.r, p.b], stretch, digits));
    }
    return memo.get(k);
  };
  return { words, read, ink, w, h };
}

export function numericWord(box, read) {
  const token = read(box, 1, true);
  let score = token.score;
  let s = token.text.trim();
  // Spaces used as thousands separators can look like another digit at
  // low resolution. Verify each group independently, including decimals
  // that were split off as a separate component.
  if (box.fragments?.length >= 2 && box.fragments.length <= 6) {
    const groups = [];
    for (const p of box.fragments) {
      const item = read(p, 1, true);
      const last = groups.at(-1);
      if (last && (/^[.%]/.test(item.text) || last.text.endsWith('.'))) {
        last.text += item.text;
        last.score = Math.min(last.score, item.score);
      } else groups.push({ ...item });
    }
    const joined = groups.map((z) => z.text.trim()).join(' ');
    if (
      groups.every((z) => z.score >= 0.55) &&
      /^[-+]?\$?\d{1,3}( \d{3})+(?:\.\d+)?[%kKMB]?$/.test(joined) &&
      box.fragments[1].l - box.fragments[0].r >= Math.max(3, 0.35 * box.h)
    ) {
      s = joined.replaceAll(' ', '');
      score = Math.min(...groups.map((z) => z.score));
    }
  }
  if (/^\d{1,3}( \d{3})+(?:\.\d+)?%?$/.test(s)) s = s.replaceAll(' ', '');
  // A gap between "7" and "000" can resemble punctuation to a
  // sequence model. Require pixels for a decimal in a group of digits.
  if (box.fragments && /^[0-9]+[.,]\d{3}(?:[.,]\d{3})*%?$/.test(s)) {
    const chunks = box.fragments.map((p) => read(p, 1, true).text);
    const glued = chunks.join('');
    const td = chunks.at(-1).replace(/%$/, '');
    if (/^\d{3}$/.test(td) && /^\d+%?$/.test(glued) && s.replace(/[.,]/g, '') === glued) s = glued;
  }
  const m = /^([-+]?)(\$?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)([%kKMB]?)$/.exec(s);
  if (!m) return null;
  const v = Number(m[1] + m[3].replaceAll(',', ''));
  const unit = m[2] + m[4];
  if (!Number.isFinite(v) || Math.abs(v) > 1e12 || unit === '$%') return null;
  const places = (m[3].split('.')[1] || '').length;
  return { v, unit, places, score, text: s, box };
}
