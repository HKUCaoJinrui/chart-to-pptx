// Portable text reader for small, horizontal chart labels. The weights come
// from the typography-only recipe in tools/. There is no external runtime.
import { typeAlphabet, typeWeights } from './reader-data.mjs';
import { digitAlphabet, digitWeights } from './number-data.mjs';
import { wideAlphabet, wideWeights } from './wide-data.mjs';
let letteringNet, digitNet, wideNet;
function readTypeNet(typeAlphabet, typeWeights) {
  const bytes = Uint8Array.from(atob(typeWeights), (v) => v.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  let cursor = 0;
  const floats = (n) =>
    Float32Array.from({ length: n }, () => {
      const f = view.getFloat32(cursor, true);
      cursor += 4;
      return f;
    });
  function matrix(rows, cols) {
    const scale = floats(rows),
      values = new Float32Array(rows * cols);
    for (let r = 0; r < rows; r++)
      for (let j = 0; j < cols; j++) values[r * cols + j] = scale[r] * view.getInt8(cursor++);
    return values;
  }
  const conv = [
    [1, 8],
    [8, 16],
    [16, 24],
    [24, 32],
  ].map(([ni, no]) => ({ ni, no, W: matrix(no, ni * 9), b: floats(no) }));
  const rnn = [0, 1].map(() => ({
    wx: matrix(120, 32),
    wh: matrix(120, 40),
    bx: floats(120),
    bh: floats(120),
  }));
  const W = matrix(typeAlphabet.length, 80),
    b = floats(typeAlphabet.length);
  if (cursor !== bytes.length) throw Error('Incomplete local reader.');
  return { conv, rnn, W, b, alphabet: typeAlphabet };
}
export function typeBlock(input, h, w, stage, across) {
  const { ni, no, W, b } = stage;
  const stride = across ? 2 : 1,
    ow = w / stride;
  const out = new Float32Array(ow * (h >> 1) * no);
  // Keep zero padding in an explicit rim. Pool after each rectified convolution.
  const line = (w + 2) * ni,
    plane = new Float32Array((h + 2) * line);
  for (let y = 0; y < h; y++)
    plane.set(input.subarray(y * w * ni, (y + 1) * w * ni), line * (y + 1) + ni);
  const span = 3 * ni;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dest = ((y >> 1) * ow + Math.floor(x / stride)) * no;
      const start = y * line + x * ni;
      let j = 0;
      for (let k = 0; k < no; k++) {
        let a = b[k];
        for (let pos = start; pos < start + 3 * line; pos += line) {
          for (let i = 0; i < span; i++) a += plane[pos + i] * W[j++];
        }
        if (a > out[dest + k]) out[dest + k] = a;
      }
    }
  return out;
}
function typeSeq(features, steps, rnn) {
  const states = new Float32Array(steps * 80);
  const sig = (t) => 1 / (1 + Math.exp(-t));
  for (let side = 0; side < 2; side++) {
    const { wx, wh, bx, bh } = rnn[side];
    const prev = new Float32Array(40),
      rx = new Float32Array(120),
      rh = new Float32Array(120);
    for (let k = 0; k < steps; k++) {
      const t = side ? steps - 1 - k : k;
      for (let j = 0; j < 120; j++) {
        let f = bx[j],
          g = bh[j];
        for (let i = 0; i < 32; i++) f += features[t * 32 + i] * wx[j * 32 + i];
        for (let i = 0; i < 40; i++) g += prev[i] * wh[j * 40 + i];
        rx[j] = f;
        rh[j] = g;
      }
      for (let i = 0; i < 40; i++) {
        const r = sig(rx[i] + rh[i]),
          z = sig(rx[40 + i] + rh[40 + i]);
        const next = Math.tanh(rx[80 + i] + r * rh[80 + i]);
        states[t * 80 + 40 * side + i] = prev[i] = z * prev[i] + (1 - z) * next;
      }
    }
  }
  return states;
}
function typeToken(input, width, numeric, wide = false) {
  const { conv, rnn, W, b, alphabet } = numeric
    ? (digitNet ??= readTypeNet(digitAlphabet, digitWeights))
    : wide
      ? (wideNet ??= readTypeNet(wideAlphabet, wideWeights))
      : (letteringNet ??= readTypeNet(typeAlphabet, typeWeights));
  let h = 16,
    w = width,
    f = input;
  for (let i = 0; i < 4; i++) {
    f = typeBlock(f, h, w, conv[i], i === 0);
    h >>= 1;
    if (!i) w >>= 1;
  }
  const states = typeSeq(f, w, rnn),
    logits = new Float32Array(b.length);
  let last = -1,
    str = '',
    scores = [];
  for (let t = 0; t < w; t++) {
    let best = -Infinity,
      choice = 0;
    for (let k = 0; k < b.length; k++) {
      let z = b[k];
      for (let j = 0; j < 80; j++) z += states[t * 80 + j] * W[k * 80 + j];
      logits[k] = z;
      if (z > best) {
        best = z;
        choice = k;
      }
    }
    if (choice !== 0) {
      let sum = 0;
      for (const z of logits) sum += Math.exp(z - best);
      if (last !== choice) {
        str += alphabet[choice];
        scores.push(1 / sum);
      } else scores[scores.length - 1] = Math.max(1 / sum, scores.at(-1));
    }
    last = choice;
  }
  const score = scores.length ? Math.min(...scores) : 0;
  return { text: str, score };
}
// A C and a G can look very similar at slide resolution. Look for a
// separate leading glyph with a lower-right stroke reaching inward past
// the tip of the upper arc. It is a visual check, independent of the word.
export function lowerSpur(ink, w, [l, t, r, b], peak) {
  const h = b - t;
  if (h < 7 || h > 72 || r - l < 5) return false;
  let left = -1,
    right = -1,
    top = b,
    bot = t;
  for (let x = l; x < r; x++) {
    let any = false;
    for (let y = t; y < b; y++) {
      if (ink[y * w + x] < peak * 0.42) continue;
      any = true;
      top = Math.min(top, y);
      bot = Math.max(bot, y + 1);
    }
    if (any) {
      if (left < 0) left = x;
      right = x + 1;
    } else if (left >= 0) break;
    if (x - l > h * 1.2) return false;
  }
  const width = right - left,
    height = bot - top;
  if (
    left < 0 ||
    left > l + 1 ||
    width < height * 0.57 ||
    width > height * 1.09 ||
    height < Math.max(7, h * 0.6)
  )
    return false;
  let lower = 0,
    upper = 0,
    plus = 0,
    minus = 0,
    stem = 0;
  for (let k = 0; k < height * 0.5; k++) {
    const level = (k + 0.5) / height;
    if (level < 0.13) continue;
    for (let x = left + Math.floor(width * 0.62); x < right; x++) {
      if (ink[(top + k) * w + x] >= peak * 0.42) upper++;
      if (level > 0.28) stem = Math.max(stem, ink[(bot - k - 1) * w + x] - ink[(top + k) * w + x]);
      plus += ink[(bot - k - 1) * w + x];
      minus += ink[(top + k) * w + x];
      if (ink[(bot - k - 1) * w + x] >= peak * 0.42) lower++;
    }
  }
  return (
    stem > peak * 0.5 &&
    plus >= minus * 2.1 + peak * 1.3 &&
    lower >= 2 &&
    lower >= upper * 2.2 + 1.5 &&
    lower >= 0.027 * width * height
  );
}

// Convert an ink crop with exclusive upper bounds to the training height.
// The text may be smaller than the anti-aliased crop. Normalize on dark ink.
export function readType(ink, w, [l, t, r, b], stretch = 1, numeric = false) {
  const ow = Math.max(2, Math.round((((r - l) * 16) / (b - t)) * stretch));
  if (b - t < 4 || r <= l || ow > 336 || l < 0 || t < 0 || r > w || b * w > ink.length)
    return { text: '', score: 0 };
  const width = (ow + 18) & ~1;
  const tensor = new Float32Array(16 * width);
  let peak = 0;
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) peak = Math.max(peak, ink[y * w + x]);
  if (peak < 35) return { text: '', score: 0 };
  const sx = (r - l) / ow,
    sy = (b - t) / 16;
  const xs = Math.min(4, Math.ceil(sx)),
    ys = Math.min(4, Math.ceil(sy));
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < ow; i++) {
      let value = 0;
      for (let v = 0; v < ys; v++) {
        const y = Math.max(t, Math.min(b - 1, t + (j + (v + 0.5) / ys) * sy - 0.5));
        const y0 = Math.floor(y),
          y1 = Math.min(b - 1, y0 + 1),
          dy = y - y0;
        for (let u = 0; u < xs; u++) {
          const x = Math.max(l, Math.min(r - 1, l + (i + (u + 0.5) / xs) * sx - 0.5));
          const x0 = Math.floor(x),
            x1 = Math.min(r - 1, x0 + 1),
            dx = x - x0;
          value +=
            (ink[y0 * w + x0] * (1 - dx) + ink[y0 * w + x1] * dx) * (1 - dy) +
            (ink[y1 * w + x0] * (1 - dx) + ink[y1 * w + x1] * dx) * dy;
        }
      }
      tensor[j * width + 4 + i] = value / (peak * xs * ys);
    }
  let token = typeToken(tensor, width, numeric);
  // A second set of fonts helps with small words. Keep the dedicated
  // number path and clear digit-only strings on the fast path.
  if (!numeric && !(token.score > 0.9 && /^[0-9.,%+/-]+$/.test(token.text))) {
    const alt = typeToken(tensor, width, false, true);
    if (token.text === alt.text) token.score = Math.max(token.score, alt.score);
    else if (alt.text) {
      const quality = (t) => t.score - (/[A-Za-z][0-9][a-z]/.test(t.text) ? 0.26 : 0);
      const likely = quality(alt) > quality(token) ? alt : token;
      token = { text: likely.text, score: Math.min(0.81, likely.score) };
    }
  }
  if (!numeric && token.text.startsWith('C') && lowerSpur(ink, w, [l, t, r, b], peak)) {
    return { text: 'G' + token.text.slice(1), score: Math.min(0.8, token.score) };
  }
  return token;
}

// An isolated slash can turn into a 7 or disappear when it is lighter
// than the digits. Check for a continuous sloping stroke, then read both
// sides independently. Only use this for names. It is never an axis tick.
export function slashName(ink, w, [l, t, r, b], guess) {
  if (guess.includes('/') || !/^[0-9 IilZOrS]+$/.test(guess) || !/\d/.test(guess)) return null;
  const h = b - t;
  if (h < 7 || h > 48 || r - l < h * 1.75 || r - l > h * 12) return null;
  let peak = 0;
  for (let x = l; x < r; x++) for (let y = t; y < b; y++) peak = Math.max(peak, ink[y * w + x]);
  if (peak < 60) return null;
  const cutoff = Math.max(26, peak * 0.24),
    runs = [];
  for (let x = l; x < r; x++) {
    let found = false;
    for (let y = t; y < b; y++)
      if (ink[y * w + x] >= cutoff) {
        found = true;
        break;
      }
    if (!found) continue;
    if (!runs.length || runs.at(-1).end !== x) runs.push({ start: x, end: x + 1 });
    else runs.at(-1).end++;
  }
  for (let i = 1; i + 1 < runs.length; i++) {
    const { start, end } = runs[i];
    if (end - start < h * 0.18 || end - start > h * 0.68) continue;
    if (start - l < h * 0.42 || r - end < h * 0.42) continue;
    const centers = [];
    let thick = false;
    for (let y = t; y < b; y++) {
      let total = 0,
        sum = 0,
        n = 0;
      for (let x = start; x < end; x++) {
        const v = ink[y * w + x];
        if (v < cutoff) continue;
        sum += v * x;
        total += v;
        n++;
      }
      if (n > Math.max(2, h * 0.29)) thick = true;
      if (total > 0) centers.push({ x: sum / total, y: y - t });
    }
    if (thick || centers.length < h * 0.8) continue;
    const mv = centers.reduce((a, p) => a + p.y, 0) / centers.length;
    const mx = centers.reduce((a, p) => a + p.x, 0) / centers.length;
    const k =
      centers.reduce((u, p) => u + (p.y - mv) * (p.x - mx), 0) /
      centers.reduce((u, p) => u + (p.y - mv) ** 2, 0);
    if (
      k > -0.17 ||
      k < -0.78 ||
      centers.some((p) => Math.abs(p.x - mx - k * (p.y - mv)) > Math.max(0.7, h * 0.062))
    )
      continue;
    const left = readType(ink, w, [l, t, runs[i - 1].end, b], 1, true);
    const right = readType(ink, w, [runs[i + 1].start, t, r, b], 1, true);
    if (
      left.score < 0.71 ||
      right.score < 0.71 ||
      !/^\d{1,6}$/.test(left.text) ||
      !/^\d{1,6}$/.test(right.text)
    )
      continue;
    const digits = guess.replaceAll(' ', '');
    if (
      /^\d+$/.test(digits) &&
      digits !== left.text + right.text &&
      digits !== left.text + '7' + right.text
    )
      continue;
    return left.text + '/' + right.text;
  }
  return null;
}
