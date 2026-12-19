// Non-interlaced, 8-bit PNG screenshots. The browser additionally decodes JPEG and WebP.
import { inflateSync } from 'node:zlib';
import { crc32 } from './zip.mjs';
import { insist } from './model.mjs';

function paeth(a, b, c) {
  const p = a + b - c,
    da = Math.abs(p - a),
    db = Math.abs(p - b),
    dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

export function decodePNG(bytes) {
  insist(bytes.length >= 33 && bytes.length <= 32 * 1024 * 1024, 'Expected a PNG of at most 32 MiB.');
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  insist(
    buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'Use a PNG screenshot. Re-save JPEG or WebP as PNG, or open the browser editor.'
  );
  let i = 8,
    w,
    h,
    mode,
    channels,
    palette,
    trans,
    complete = false;
  const chunks = [];
  while (i + 12 <= buf.length) {
    const n = buf.readUInt32BE(i);
    const key = buf.toString('ascii', i + 4, i + 8);
    insist(n <= buf.length - i - 12 && chunks.length <= 16384, 'Invalid PNG chunk length or count.');
    insist(
      crc32(buf.subarray(i + 4, i + 8 + n)) === buf.readUInt32BE(i + 8 + n),
      'PNG checksum mismatch.'
    );
    const b = buf.subarray(i + 8, i + 8 + n);
    insist(i !== 8 || key === 'IHDR', 'Missing PNG header.');
    if (key === 'IHDR') {
      insist(i === 8 && n === 13, 'Invalid PNG header.');
      w = b.readUInt32BE(0);
      h = b.readUInt32BE(4);
      mode = b[9];
      channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[mode];
      insist(
        w > 0 && h > 0 && w <= 12000 && h <= 12000 && w * h <= 16000000,
        'Use an image up to 16 megapixels, at most 12000 px per side.'
      );
      insist(
        b[8] === 8 && channels && b[10] === 0 && b[11] === 0 && b[12] === 0,
        'Re-save as a non-interlaced 8-bit PNG or use the browser editor.'
      );
    } else if (key === 'IDAT') chunks.push(b);
    else if (key === 'PLTE') palette = b;
    else if (key === 'tRNS') trans = b;
    else if (key === 'IEND') {
      complete = n === 0;
      break;
    } else if (key === 'acTL') throw new Error('Export a single frame of this animation as a PNG.');
    else insist(key[0] === key[0].toLowerCase(), 'Unsupported critical PNG chunk.');
    i += n + 12;
  }
  insist(chunks.length && complete, 'Incomplete PNG.');
  const rowSize = w * channels;
  const expected = h * (rowSize + 1);
  const raw = inflateSync(Buffer.concat(chunks), { maxOutputLength: expected });
  insist(raw.length === expected, 'Truncated pixel data.');
  const out = new Uint8ClampedArray(w * h * 4);
  const prev = new Uint8Array(rowSize);
  let k = 0,
    o = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[k++];
    insist(filter <= 4, 'Invalid PNG row filter.');
    const row = raw.subarray(k, k + rowSize);
    k += rowSize;
    for (let j = 0; j < rowSize; j++) {
      const a = j >= channels ? row[j - channels] : 0,
        b = prev[j],
        c = j >= channels ? prev[j - channels] : 0;
      if (filter === 1) row[j] += a;
      if (filter === 2) row[j] += b;
      if (filter === 3) row[j] += (a + b) >> 1;
      if (filter === 4) row[j] += paeth(a, b, c);
    }
    prev.set(row);
    for (let j = 0; j < rowSize; j += channels) {
      let r = row[j],
        g = r,
        b = r,
        a = 255;
      if (mode === 3) {
        insist(palette && r * 3 + 2 < palette.length, 'Missing PNG palette entry.');
        a = trans?.[r] ?? 255;
        [r, g, b] = [palette[3 * r], palette[3 * r + 1], palette[3 * r + 2]];
      } else if (mode === 2 || mode === 6) {
        g = row[j + 1];
        b = row[j + 2];
        if (mode === 6) a = row[j + 3];
        else if (
          trans?.length === 6 &&
          r === trans.readUInt16BE(0) &&
          g === trans.readUInt16BE(2) &&
          b === trans.readUInt16BE(4)
        )
          a = 0;
      } else if (mode === 4) a = row[j + 1];
      else if (trans?.length === 2 && r === trans.readUInt16BE(0)) a = 0;
      out[o++] = r;
      out[o++] = g;
      out[o++] = b;
      out[o++] = a;
    }
  }
  return { width: w, height: h, data: out };
}
