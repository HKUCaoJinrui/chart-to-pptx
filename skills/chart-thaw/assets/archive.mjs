// Small PowerPoint packages only. Bounded, memory-only ZIP reading. Nothing
// is extracted to disk and no file named by a relationship is ever fetched.
const deckMiB = 1024 * 1024;
const deckInputLimit = 64 * deckMiB;
const deckText = new TextDecoder('utf-8', { fatal: true });

async function inflatePart(bytes, count) {
  let stream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch {
    throw new Error(
      t(
        'Use an up-to-date browser to open compressed decks, or run deck.py.',
        '请使用新版浏览器打开压缩的演示文稿，或运行 deck.py。'
      )
    );
  }
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const result = new Uint8Array(count);
  let pos = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      insist(pos + value.length <= count, 'Unpacked part exceeds its declared size.');
      result.set(value, pos);
      pos += value.length;
    }
    insist(pos === count, 'Incomplete compressed part.');
    return result;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function partName(name) {
  insist(
    name.length > 0 &&
      name.length <= 1024 &&
      !/[\\:\u0000-\u001f?#\ufffd]/.test(name) &&
      name.split('/').every((p) => p && p !== '.' && p !== '..'),
    'Invalid or unsupported Office part name.'
  );
  return name;
}

async function unpackDeck(bytes, workbookOnly = false) {
  const fail = t('Choose an ordinary, unencrypted .pptx file.', '请选择普通、未加密的 .pptx 文件。');
  insist(bytes.length >= 22 && bytes.length <= deckInputLimit, fail);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const half = (i) => view.getUint16(i, true),
    word = (i) => view.getUint32(i, true);
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    (word(end) !== 0x06054b50 || end + 22 + half(end + 20) !== bytes.length)
  )
    end--;
  insist(end >= Math.max(0, bytes.length - 65557) && word(end + 4) === 0, fail);
  const count = half(end + 10),
    dir = word(end + 16);
  insist(count > 0 && count <= 4000 && count === half(end + 8) && dir + word(end + 12) === end, fail);
  let cursor = dir,
    total = 0;
  const seen = new Set(),
    entries = [];
  for (let k = 0; k < count; k++) {
    const i = cursor;
    insist(i + 46 <= end && word(i) === 0x02014b50 && half(i + 34) === 0, fail);
    const flags = half(i + 8),
      method = half(i + 10),
      checksum = word(i + 16);
    const len = word(i + 20),
      size = word(i + 24),
      n = half(i + 28),
      off = word(i + 42);
    cursor += 46 + n + half(i + 30) + half(i + 32);
    insist(
      cursor <= end && !(flags & ~0x080e) && (method === 0 || method === 8) && off + 30 <= dir,
      fail
    );
    total += size;
    if (workbookOnly)
      insist(
        total <= 24 * deckMiB && size <= 16 * deckMiB,
        'Embedded workbook too large to cross-check.'
      );
    else
      insist(
        total <= 128 * deckMiB && size <= 48 * deckMiB,
        'This deck expands beyond 128 MiB or has a part over 48 MiB. Try deck.py.'
      );
    const name = deckText.decode(bytes.subarray(i + 46, i + 46 + n));
    const folder = name.endsWith('/');
    const key = partName(folder ? name.slice(0, -1) : name).toLowerCase();
    insist(!seen.has(key) && (!folder || size === 0), 'Duplicate or invalid Office part.');
    seen.add(key);
    insist(
      word(off) === 0x04034b50 &&
        half(off + 6) === flags &&
        half(off + 8) === method &&
        half(off + 26) === n,
      fail
    );
    const from = off + 30 + n + half(off + 28);
    insist(from + len <= dir && deckText.decode(bytes.subarray(off + 30, off + 30 + n)) === name, fail);
    if (!(flags & 8))
      insist(word(off + 14) === checksum && word(off + 18) === len && word(off + 22) === size, fail);
    entries.push({ name, folder, method, checksum, off, size, from, end: from + len });
  }
  insist(
    cursor === end &&
      seen.has('[content_types].xml') &&
      seen.has(workbookOnly ? 'xl/workbook.xml' : 'ppt/presentation.xml'),
    fail
  );
  const sorted = [...entries].sort((l, r) => l.off - r.off);
  for (let i = 1; i < sorted.length; i++) insist(sorted[i - 1].end <= sorted[i].off, fail);
  const parts = new Map(),
    preserved = new WeakMap();
  for (const entry of entries) {
    const chunk = bytes.subarray(entry.from, entry.end);
    const data = entry.method === 0 ? chunk : await inflatePart(chunk, entry.size);
    insist(
      data.length === entry.size && crc32(data) === entry.checksum,
      'PowerPoint part did not pass its integrity check.'
    );
    if (entry.folder) continue;
    if (entry.method === 8) preserved.set(data, { compressed: chunk, checksum: entry.checksum });
    parts.set(entry.name, data);
  }
  return { parts, preserved };
}

function officeXML(bytes) {
  insist(bytes && bytes.length > 0 && bytes.length <= 16 * deckMiB, 'Missing or oversized Office XML.');
  const text = typeof bytes === 'string' ? bytes : deckText.decode(bytes);
  insist(!/<!DOCTYPE|<!ENTITY|\0/i.test(text), 'Use ordinary UTF-8 Office XML.');
  const root = new DOMParser().parseFromString(text, 'application/xml');
  insist(
    !root.getElementsByTagNameNS('*', 'parsererror').length && root.documentElement,
    'Could not read an Office XML part.'
  );
  return root;
}
const asXML = (doc) => XML + new XMLSerializer().serializeToString(doc.documentElement);
const deckREL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const deckTYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const childParts = (parent, ns, tag) =>
  [...(parent?.children ?? [])].filter((el) => el.namespaceURI === ns && el.localName === tag);
const under = (parent, ns, tag) => [...parent.getElementsByTagNameNS(ns, tag)];
function onePart(parent, ns, tag, optional = false) {
  const matches = childParts(parent, ns, tag);
  insist(matches.length === 1 || (optional && !matches.length), 'Missing or duplicate ' + tag + '.');
  return matches[0];
}
function addOfficeNode(parent, ns, tag, attrs) {
  const e = parent.ownerDocument.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.appendChild(e);
  return e;
}
const relFile = (path) => path.replace(/([^/]+)$/, '_rels/$1.rels');
function relatedName(path, raw) {
  const decoded = decodeURIComponent(raw || '');
  insist(decoded && !/[:\\?#\u0000]/.test(decoded), 'Invalid internal relationship.');
  const bits = decoded.startsWith('/') ? [] : path.split('/').slice(0, -1);
  for (const p of decoded.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') {
      insist(bits.length, 'Invalid relative path.');
      bits.pop();
    } else bits.push(p);
  }
  return partName(bits.join('/'));
}
function relationships(parts, path, optional = false) {
  const raw = parts.get(relFile(path));
  const doc = officeXML(!raw && optional ? `<Relationships xmlns="${deckREL}"/>` : raw);
  const root = doc.documentElement,
    ids = new Map();
  insist(
    root.namespaceURI === deckREL && root.localName === 'Relationships',
    'Invalid relationship list.'
  );
  for (const ref of childParts(root, deckREL, 'Relationship')) {
    const id = ref.getAttribute('Id');
    insist(id && !ids.has(id), 'Missing or duplicate relationship ID.');
    ids.set(id, ref);
  }
  function resolve(id, kind) {
    const ref = ids.get(id);
    insist(
      ref &&
        ref.getAttribute('Type') === R + '/' + kind &&
        (ref.getAttribute('TargetMode') || 'Internal') === 'Internal',
      'Missing, linked or unsupported ' + kind + '.'
    );
    const target = relatedName(path, ref.getAttribute('Target'));
    insist(parts.has(target), 'Missing ' + kind + ' part.');
    return target;
  }
  function attach(kind, target) {
    let i = 1;
    while (ids.has('rId' + i)) i++;
    const Id = 'rId' + i;
    ids.set(
      Id,
      addOfficeNode(root, deckREL, 'Relationship', { Id, Type: R + '/' + kind, Target: target })
    );
    return Id;
  }
  return { doc, ids, resolve, attach };
}
