// A small local classifier votes on the typeface of repeated tick and category
// labels. It has no access to installed fonts and never changes a label or value.
import { faceNames, faceWeights } from './font-data.mjs';
import { typeBlock } from './lettering.mjs';
let fontEngine;
function openFontEngine() {
  const buffer = Uint8Array.from(atob(faceWeights), (v) => v.charCodeAt(0));
  const view = new DataView(buffer.buffer);
  let i = 0;
  const take = (n) =>
    Float32Array.from({ length: n }, () => {
      const x = view.getFloat32(i, true);
      i += 4;
      return x;
    });
  function unpack(ni, no, width) {
    const scales = take(no),
      W = new Float32Array(ni * width * no);
    for (let k = 0; k < W.length; k++) W[k] = view.getInt8(i++) * scales[Math.floor(k / (ni * width))];
    return { ni, no, W, b: take(no) };
  }
  const stages = [
    [1, 12],
    [12, 20],
    [20, 32],
    [32, 48],
  ].map(([a, b]) => unpack(a, b, 9));
  const a = unpack(144, 80, 1),
    b = unpack(80, faceNames.length * 2, 1);
  if (i !== buffer.length) throw Error('Incomplete text style weights.');
  const run = (v, stage, rectify) => {
    const { ni, no, W, b } = stage;
    const out = new Float32Array(no);
    for (let j = 0, k = 0; j < no; j++) {
      let value = b[j];
      for (let n = 0; n < ni; n++) value += v[n] * W[k++];
      out[j] = rectify ? Math.max(0, value) : value;
    }
    return out;
  };
  return (patch) => {
    for (const [j, stage] of stages.entries()) patch = typeBlock(patch, 16 >> j, 48 >> j, stage, true);
    const score = run(run(patch, a, true), b, false);
    const max = Math.max(...score);
    const weights = Array.from(score, (q) => Math.exp(q - max));
    const total = weights.reduce((x, y) => x + y, 0);
    return weights.map((x) => x / total);
  };
}

function fontPatch(reader, box) {
  const { ink, w: stride, h } = reader;
  const l = Math.max(0, Math.floor(box.l)),
    t = Math.max(0, Math.floor(box.t));
  const w = Math.min(stride, Math.ceil(box.r)) - l;
  const height = Math.min(h, Math.ceil(box.b)) - t;
  if (height < 7 || height > 120 || w < 4 || w > height * 15) return;
  const width = Math.max(2, Math.round((14 * w) / height));
  const result = new Float32Array(16 * 48);
  function weights(n, m, j) {
    const aim = ((j + 0.5) * n) / m - 0.5;
    const radius = Math.max(1, n / m);
    const list = [];
    let sum = 0;
    for (let k = Math.max(0, Math.ceil(aim - radius)); k < Math.min(n, aim + radius); k++) {
      const q = 1 - Math.abs(k - aim) / radius;
      list.push([k, q]);
      sum += q;
    }
    return list.map(([k, q]) => [k, q / sum]);
  }
  const columns = Array.from({ length: Math.min(width, 46) }, (_, j) => weights(w, width, j));
  let peak = 0;
  for (let row = 0; row < 14; row++) {
    const line = weights(height, 14, row);
    for (const [col, xs] of columns.entries()) {
      let x = 0;
      for (const [a, dy] of line) for (const [b, dx] of xs) x += ink[(t + a) * stride + l + b] * dy * dx;
      result[(row + 1) * 48 + col + 1] = x;
      peak = Math.max(peak, x);
    }
  }
  if (peak < 48) return;
  for (let i = 0; i < result.length; i++) result[i] /= peak;
  return result;
}
export function fontVote(reader, boxes) {
  if (!boxes.length) return null;
  fontEngine ??= openFontEngine();
  const scores = faceNames.map(() => 0);
  let total = 0,
    heavy = 0;
  for (const p of boxes.slice(0, 14)) {
    const patch = fontPatch(reader, p);
    if (!patch) continue;
    const pred = fontEngine(patch),
      power = Math.min(1, (p.r - p.l) / (p.b - p.t) / 1.8);
    total += power;
    for (let j = 0; j < scores.length; j++) {
      scores[j] += power * (pred[2 * j] + pred[2 * j + 1]);
      heavy += power * pred[2 * j + 1];
    }
  }
  if (total < 0.2) return null;
  const value = Math.max(...scores);
  const winner = scores.indexOf(value);
  const lead = (value - Math.max(...scores.filter((_, j) => j !== winner))) / total;
  return {
    font: faceNames[winner],
    bold: heavy > total * 0.55,
    confidence: total > 3 && lead > 0.42 ? 'strong' : total >= 1.2 && lead > 0.14 ? 'fair' : 'weak',
  };
}
// Cap-height fractions approximate the relation between ink and em size.
// Font substitution and hinting vary with the host application.
export function fontFraction(face) {
  return (
    {
      Calibri: 0.64,
      Arial: 0.71,
      Cambria: 0.67,
      'Times New Roman': 0.66,
      'Segoe UI': 0.7,
      Verdana: 0.73,
      Georgia: 0.7,
      Tahoma: 0.73,
      'Trebuchet MS': 0.72,
      Consolas: 0.65,
      'DejaVu Sans': 0.73,
    }[face] || 0.69
  );
}
