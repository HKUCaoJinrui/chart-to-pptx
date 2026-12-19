// Batch unmodified chart-only slides of matching dimensions into short files.
// Each input occupies adjacent slides (Faithful, then Polished). No screenshots,
// reference tables or supplied title strings are inserted in the deck.
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { presentationParts } from '../skills/chart-thaw/scripts/office.mjs';
import { switchStyle } from '../skills/chart-thaw/scripts/appearance.mjs';
import { zip } from '../skills/chart-thaw/scripts/zip.mjs';

function append(deck, single, n) {
  const ct = '[Content_Types].xml';
  const pres = 'ppt/presentation.xml',
    rels = 'ppt/_rels/presentation.xml.rels';
  assert.equal(deck[pres].match(/<p:sldSz [^>]+/)[0], single[pres].match(/<p:sldSz [^>]+/)[0]);
  const add = (s, tag, fragment) => s.replace('</' + tag + '>', fragment + '</' + tag + '>');
  const types = single[ct].match(
    /<Override PartName="\/ppt\/(?:charts\/chart|slides\/slide)1\.xml"[^>]*\/>/g,
  );
  assert.equal(types.length, 2);
  deck[ct] = add(deck[ct], 'Types', types.join('').replaceAll('1.xml', n + '.xml'));
  deck[pres] = add(deck[pres], 'p:sldIdLst', `<p:sldId id="${255 + n}" r:id="rId${n + 1}"/>`);
  const row = single[rels].match(/<Relationship Id="rId2" [^>]+\/>/)[0];
  deck[rels] = add(
    deck[rels],
    'Relationships',
    row.replace('rId2', 'rId' + (n + 1)).replace('slide1.xml', 'slide' + n + '.xml'),
  );
  deck[`ppt/slides/slide${n}.xml`] = single['ppt/slides/slide1.xml'];
  deck[`ppt/slides/_rels/slide${n}.xml.rels`] = single['ppt/slides/_rels/slide1.xml.rels'].replace(
    'chart1.xml',
    'chart' + n + '.xml',
  );
  deck[`ppt/charts/chart${n}.xml`] = single['ppt/charts/chart1.xml'];
  deck[`ppt/charts/_rels/chart${n}.xml.rels`] = single['ppt/charts/_rels/chart1.xml.rels'].replace(
    'Data.xlsx',
    'Data' + n + '.xlsx',
  );
  deck[`ppt/embeddings/Data${n}.xlsx`] = single['ppt/embeddings/Data.xlsx'];
}
export function pairedOutput(out) {
  mkdirSync(out);
  const open = new Map(),
    frames = {},
    rows = [],
    hashes = {};
  let k = 0;
  const write = (file, data) => writeFileSync(join(out, file), data, { flag: 'wx' });
  function flush(size) {
    const { name, parts } = open.get(size);
    const data = zip(parts);
    hashes[name] = createHash('sha256').update(data).digest('hex');
    write(name + '.pptx', data);
    open.delete(size);
  }
  return {
    push(spec, id, digest, group) {
      const { width, height } = spec.style.image;
      const size = width + 'x' + height;
      if (!open.has(size)) {
        const name = 'set' + String(++k).padStart(3, '0');
        open.set(size, { name, count: 0 });
        frames[name] = [width, height];
      }
      const run = open.get(size);
      const { style, ...original } = spec;
      assert.equal(style.mode, 'faithful');
      rows.push({ id, digest, group, file: run.name, slide: run.count + 1 });
      for (const x of [spec, switchStyle(spec, 'polished')]) {
        const { style: _, ...content } = x;
        assert.deepEqual(original, content);
        const single = presentationParts(x, null, { canvas: 'image' });
        assert(!Object.keys(single).some((q) => q.startsWith('ppt/media/')));
        if (++run.count === 1) run.parts = single;
        else append(run.parts, single, run.count);
      }
      if (run.count === 40) flush(size);
    },
    finish() {
      for (const size of [...open.keys()]) flush(size);
      write('frames.json', JSON.stringify(frames));
      write('pairs.json', JSON.stringify({ hashes, rows }, null, 1));
    },
  };
}
