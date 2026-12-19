// Deterministic ZIP writer. The browser can reuse validated deflate streams
// for untouched parts instead of expanding every image in the output file.
const utf8 = new TextEncoder();
const lookup = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let n = i;
  for (let b = 0; b < 8; b++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  lookup[i] = n;
}
export function crc32(data) {
  let v = 0xffffffff;
  for (const b of data) v = lookup[(v ^ b) & 255] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const part of parts) {
    out.set(part, i);
    i += part.length;
  }
  return out;
}
function u16(v) {
  return Uint8Array.of(v, v >>> 8);
}
function u32(v) {
  return Uint8Array.of(v, v >>> 8, v >>> 16, v >>> 24);
}

export function zip(files, preserved = null) {
  const local = [],
    central = [];
  let start = 0;
  for (const [path, raw] of Object.entries(files)) {
    const name = utf8.encode(path);
    const plainBytes = typeof raw === 'string' ? utf8.encode(raw) : raw;
    const prior = preserved?.get(plainBytes);
    const data = prior?.compressed ?? plainBytes;
    const attributes = join([
      u16(20),
      u16(2048),
      u16(prior ? 8 : 0),
      u16(0),
      u16(33),
      u32(prior?.checksum ?? crc32(plainBytes)),
      u32(data.length),
      u32(plainBytes.length),
      u16(name.length),
      u16(0),
    ]);
    const header = join([u32(0x04034b50), attributes, name]);
    local.push(header, data);
    central.push(
      join([u32(0x02014b50), u16(20), attributes, u16(0), u16(0), u16(0), u32(0), u32(start), name])
    );
    start += header.length + data.length;
  }
  const dir = join(central);
  const end = join([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(central.length),
    u16(central.length),
    u32(dir.length),
    u32(start),
    u16(0),
  ]);
  return join([...local, dir, end]);
}
