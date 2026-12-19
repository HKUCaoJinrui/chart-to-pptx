// Blind reconstruction. The reader gets just the pixels, with no deck, font,
// kind, axis range, category names or values. The same typed title is available
// for every image. Neither mode gets a correction after reading the picture.
import { join, basename } from 'node:path';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { styleFromPixels } from '../skills/chart-thaw/scripts/image-style.mjs';
import { switchStyle } from '../skills/chart-thaw/scripts/appearance.mjs';
import { presentation } from '../skills/chart-thaw/scripts/office.mjs';
import { knownRejection } from './corpus.mjs';
const [root, name = 'rebuilt'] = process.argv.slice(2);
if (!root || !/^[a-z][a-z0-9-]*$/i.test(name))
  throw Error('Use node tests/visuals.mjs FOLDER [run-name]');
const inputs = ['office', 'plot'].flatMap((d) =>
  readdirSync(join(root, d))
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((f) => join(root, d, f)),
);
assert(inputs.length);
const out = join(root, name),
  rows = [],
  frames = {};
const hash = (b) => createHash('sha256').update(b).digest('hex');
const save = (k, v) => writeFileSync(join(out, k), v, { flag: 'wx' });
mkdirSync(out);
for (const f of inputs) {
  const bytes = readFileSync(f);
  const image = decodePNG(bytes);
  const id = basename(f, '.png');
  const row = { id, sha256: hash(bytes) };
  rows.push(row);
  let spec;
  try {
    spec = readChart(image);
  } catch (e) {
    if (!knownRejection(e)) throw e;
    row.status = 'manual';
    continue;
  }
  spec.title = 'Daily visits';
  row.status = 'draft';
  const saved = JSON.stringify(spec);
  const first = styleFromPixels(image, spec);
  assert.equal(first.style.mode, 'faithful');
  for (const draft of [first, switchStyle(first, 'polished')]) {
    const { style, ...content } = draft;
    assert.equal(JSON.stringify(content), saved);
    const stem = id + '-' + style.mode;
    const data = presentation(draft, null, { canvas: 'image' });
    frames[stem] = [image.width, image.height];
    row[style.mode] = hash(data);
    save(stem + '.pptx', data);
  }
  row.draft = first;
  if (rows.length % 12 === 0) console.log('Processed', rows.length, 'of', inputs.length);
}
save('frames.json', JSON.stringify(frames));
save('readings.json', JSON.stringify(rows, null, 1));
console.log('Rendered inputs', rows.length, 'pairs', Object.keys(frames).length / 2);
