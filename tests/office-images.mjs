// Evaluate screenshots exported by PowerPoint. Neither the .pptx nor
// the targets are visible to readChart. Inputs are unmodified PNGs.
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { knownRejection, matchText } from './corpus.mjs';

const { values: args } = parseArgs({
  options: { root: { type: 'string' }, out: { type: 'string' }, details: { type: 'string' } },
});
if (!args.root || !args.out) throw Error('Use --root path --out results.json [--details local.json]');
const get = (key) => JSON.parse(readFileSync(join(args.root, key + '.json'), 'utf8'));
const { pptx, cases } = get('targets');
const { powerpoint, build, hashes } = get('render');
assert.equal(hashes.length, cases.length);
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const same = (x, y) => matchText(x) === matchText(y);
const matches = (a, b) => Math.hypot(...rgb(a).map((x, i) => x - rgb(b)[i])) <= 52;
const rows = [],
  details = [];
for (const c of cases) {
  const { slide, seed, variant, kind, width, percent, stacked } = c;
  const bytes = readFileSync(join(args.root, 'pixels', slide + '.png'));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, hashes[slide - 1]);
  const row = {
    slide,
    seed,
    variant,
    kind,
    width,
    percent,
    stacked,
    n: c.labels.length,
    series: c.series.length,
    sha256,
    status: 'manual',
  };
  rows.push(row);
  const image = decodePNG(bytes);
  let a;
  try {
    a = readChart(image);
  } catch (e) {
    if (!knownRejection(e)) throw e;
    continue;
  }
  if (args.details)
    details.push({ slide, kind: a.kind, series: a.series, labels: a.labels, scan: a.scan });
  if (
    a.kind !== kind ||
    a.series.length !== row.series ||
    a.labels.length !== row.n ||
    !!a.stacked !== stacked
  ) {
    row.status = 'structure';
    continue;
  }
  if (a.series.some((s) => !!s.format !== percent)) {
    row.status = 'units';
    continue;
  }
  const readings = [];
  const remaining = [...a.series];
  for (const s of c.series) {
    const idx = remaining.findIndex((item) => s.color === null || matches(s.color, item.color));
    if (idx < 0) break;
    readings.push(...remaining.splice(idx, 1));
  }
  if (remaining.length) {
    row.status = 'color';
    continue;
  }
  row.status = 'aligned';
  row.categories = a.labels.filter((s, i) => same(s, c.labels[i])).length;
  if (row.series > 1) row.legends = readings.filter((s, j) => same(s.name, c.series[j].name)).length;
  const error = readings.flatMap((s, j) =>
    s.values.map((v, i) =>
      v === null ? null : Math.abs(v - c.series[j].values[i]) / (percent ? 1 : 100)
    )
  );
  row.within = error.filter((v) => v !== null && v <= 0.01 + 1e-13).length;
  row.missing = error.filter((v) => v === null).length;
  row.worst = Math.max(...error.filter((v) => v !== null));
}
function score(rows) {
  const aligned = rows.filter((r) => r.status === 'aligned');
  const full = aligned.filter((r) => r.within === r.n * r.series);
  const named = full.filter((r) => r.categories === r.n);
  return {
    images: rows.length,
    manual: rows.filter((r) => r.status === 'manual').length,
    aligned: aligned.length,
    allNumbers: full.length,
    withCategories: named.length,
    alsoLegends: named.filter((r) => r.series === 1 || r.legends === r.series).length,
    worst: aligned.length ? Math.max(...aligned.map((r) => r.worst)) : null,
  };
}
const totals = { all: score(rows) };
for (const kind of ['bar', 'column', 'line', 'stacked'])
  totals[kind] = score(rows.filter((q) => (q.stacked ? 'stacked' : q.kind) === kind));
console.log(totals);
const put = (p, obj) => writeFileSync(p, JSON.stringify(obj, null, 1) + '\n', { flag: 'wx' });
put(args.out, { pptx, powerpoint, build, totals, rows });
if (args.details) put(args.details, details);
