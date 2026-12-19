// Post-hoc reference check. This never runs the reader or changes its score.
// Match the name in the annotation's legend box to a unique named series.
// Compare the pixels at the legend swatch against that series' annotation color.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { strict as assert } from 'node:assert';
import { matchText } from '../tests/corpus.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';

const { values: args } = parseArgs({ options: { root: { type: 'string' }, out: { type: 'string' } } });
if (!args.root || !args.out) throw Error('Use --root chartqa-directory --out reference.json');
const results = JSON.parse(
  readFileSync(new URL('../tests/group-results.json', import.meta.url), 'utf8')
);
const base = join(args.root, 'test');
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
function colorIndex(image, rect, colors) {
  if (!rect) return -1;
  const { x, y, w, h } = rect;
  if (
    ![x, y, w, h].every(Number.isFinite) ||
    w < 5 ||
    h < 5 ||
    x < 0 ||
    y < 0 ||
    x + w > image.width ||
    y + h > image.height
  )
    return -1;
  const votes = colors.map(() => 0);
  let n = 0;
  for (let j = Math.ceil(y + h * 0.15); j < Math.floor(y + h * 0.85); j++) {
    for (let i = Math.ceil(x + w * 0.15); i < Math.floor(x + w * 0.85); i++) {
      const k = (j * image.width + i) * 4;
      n++;
      const matches = colors.map((c) => Math.hypot(...c.map((b, l) => image.data[k + l] - b)) <= 20);
      if (matches.filter(Boolean).length === 1) votes[matches.indexOf(true)]++;
    }
  }
  return n >= 9 ? votes.findIndex((q) => q > n * 0.6) : -1;
}

function check(row) {
  assert.match(row.id, /^[A-Za-z0-9_() '\-]+$/);
  const annotation = JSON.parse(readFileSync(join(base, 'annotations', row.id + '.json'), 'utf8'));
  const items = annotation.general_figure_info?.legend?.items,
    series = annotation.models;
  if (!Array.isArray(items) || items.length !== series.length) return null;
  const bytes = readFileSync(join(base, 'png', row.id + '.png'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.digest);
  const image = decodePNG(bytes);
  const names = series.map((s) => matchText(s.name));
  if (
    new Set(names).size !== series.length ||
    names.some((v) => !v || v === 'undefined' || v === 'null')
  )
    return null;
  const colors = series.map((s) => rgb(s.colors[0]));
  const order = items.map((t) => names.indexOf(matchText(t.label?.text)));
  if (order.includes(-1) || new Set(order).size !== series.length) return null;
  const inferred = items.map((t) => colorIndex(image, t.preview?.bbox, colors));
  if (inferred.includes(-1) || new Set(inferred).size !== series.length) return null;
  return order.filter((index, i) => index !== inferred[i]).length;
}
const result = {
  input: results.manifest,
  eligible: results.rows.length,
  checked: 0,
  conflicts: [],
  failedDespiteDraft: 0,
  overlap: 0,
};
for (const row of results.rows) {
  const missed = row.status !== 'manual' && row.within !== row.n * row.series;
  if (missed) result.failedDespiteDraft++;
  const count = check(row);
  if (count === null) continue;
  result.checked++;
  if (count) {
    result.conflicts.push({ id: row.id, series: row.series, conflicting: count });
    if (missed) result.overlap++;
  }
}
writeFileSync(args.out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));
