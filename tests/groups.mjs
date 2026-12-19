// Secondary stress test on grouped and stacked bars. Include only panels
// whose underlying observations can be aligned with the visible bar order.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { parseTable } from '../skills/chart-thaw/scripts/model.mjs';
import { number, agreement, keepImage, matchText as text, knownRejection } from './corpus.mjs';

const { values: args } = parseArgs({
  options: {
    root: { type: 'string' },
    split: { type: 'string', default: 'val' },
    out: { type: 'string' },
    details: { type: 'string' },
  },
});
if (!args.root || !args.out || !['val', 'test'].includes(args.split))
  throw Error('Use --root folder --split val|test --out results.json');
const hash = (data) => createHash('sha256').update(data).digest('hex');
const dir = join(args.root, args.split);
function loadReference(id) {
  const ann = JSON.parse(readFileSync(join(dir, 'annotations', id + '.json'), 'utf8'));
  const models = ann.models,
    bar = ann.type === 'h_bar';
  if (
    !['h_bar', 'v_bar'].includes(ann.type) ||
    !Array.isArray(models) ||
    models.length < 2 ||
    models.length > 8
  )
    return null;
  const n = models[0]?.y?.length;
  if (!n || n < 3 || n > 24) return null;
  const reference = [];
  for (const series of models) {
    if (!series) return null;
    const { x, y, bboxes, colors } = series;
    if (
      [x, y, bboxes, colors].some((a) => !Array.isArray(a) || a.length !== n) ||
      new Set(colors).size !== 1 ||
      bboxes.some((b) => !b)
    )
      return null;
    const marks = bboxes
      .map((b, i) => ({ u: bar ? b.y : b.x, d: bar ? b.x : -b.y - b.h, cat: x[i], v: number(y[i]) }))
      .sort((a, b) => a.u - b.u);
    if (
      marks.some((p) => ![p.u, p.d, p.v].every(Number.isFinite) || p.v < 0) ||
      new Set(marks.map((p) => p.u)).size !== n
    )
      return null;
    if (!/^#[\da-f]{6}$/i.test(colors[0])) return null;
    reference.push({ marks, color: colors[0] });
  }
  if (new Set(reference.map((s) => s.color)).size !== reference.length) return null;
  if (reference.some((s) => s.marks.some((q, i) => q.cat !== reference[0].marks[i].cat))) return null;
  const stacked = reference.every((s) =>
    s.marks.every((q, i) => Math.abs(q.u - reference[0].marks[i].u) < 2)
  );
  const by = stacked ? 'd' : 'u';
  reference.sort((a, b) => a.marks[0][by] - b.marks[0][by]);
  if (reference.some((s, j) => j && s.marks.some((q, i) => q[by] <= reference[j - 1].marks[i][by])))
    return null;
  let data;
  try {
    data = parseTable(readFileSync(join(dir, 'tables', id + '.csv'), 'utf8')).slice(1);
  } catch {
    return null;
  }
  if (data.length !== n || data.some((row) => row.length !== reference.length + 1)) return null;
  const truth = reference.flatMap((s) => s.marks.map((p) => p.v));
  if (
    Math.max(...truth) <= 0 ||
    !agreement(
      models.flatMap((m) => m.y),
      data.flatMap((row) => row.slice(1))
    )
  )
    return null;
  return { id, n, truth, reference, kind: bar ? 'bar' : 'column', stacked };
}
const unique = new Set(),
  rows = [],
  details = [];
const colorMatches = (a, b) =>
  Math.hypot(
    ...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))
  ) <= 52;
for (const file of readdirSync(join(dir, 'annotations')).sort()) {
  if (!file.endsWith('.json')) continue;
  const ref = loadReference(basename(file, '.json'));
  if (!ref) continue;
  const { id, n, truth, reference, kind, stacked } = ref;
  const bytes = readFileSync(join(dir, 'png', id + '.png'));
  const digest = hash(bytes);
  if (!keepImage(args.split, digest, unique)) continue;
  const row = { id, digest, kind, stacked, n, series: reference.length, status: 'manual' };
  rows.push(row);
  const image = decodePNG(bytes);
  let e;
  try {
    e = readChart(image);
  } catch (err) {
    if (!knownRejection(err)) throw err;
    continue;
  }
  if (args.details)
    details.push({
      id,
      truth,
      colors: reference.map((g) => g.color),
      pred: { kind: e.kind, stacked: !!e.stacked, series: e.series.map((s) => [s.color, s.values]) },
    });
  if (
    e.kind !== kind ||
    !!e.stacked !== stacked ||
    e.labels.length !== n ||
    e.series.length !== reference.length
  ) {
    row.status = 'structure';
    continue;
  }
  if (e.series.some((s, i) => !colorMatches(s.color, reference[i].color))) {
    row.status = 'color';
    continue;
  }
  const values = e.series.flatMap((s) => s.values);
  const scale = Math.max(...truth);
  const errors = values.map((v, i) => (v === null ? null : Math.abs(v - truth[i]) / scale));
  row.status = 'aligned';
  row.missing = errors.filter((v) => v === null).length;
  row.within = errors.filter((v) => v !== null && v <= 0.01).length;
  row.worst = Math.max(...errors.filter((v) => v !== null));
  row.categories = e.labels.filter((v, i) => text(v) === text(reference[0].marks[i].cat)).length;
}
function summary(records) {
  const count = (status) => records.filter((x) => x.status === status).length;
  const aligned = records.filter((x) => x.status === 'aligned');
  const full = aligned.filter((x) => x.within === x.n * x.series);
  return {
    images: records.length,
    manual: count('manual'),
    structure: count('structure'),
    color: count('color'),
    aligned: aligned.length,
    marks: records.reduce((s, r) => s + r.n * r.series, 0),
    within: aligned.reduce((s, r) => s + r.within, 0),
    missing: aligned.reduce((s, r) => s + r.missing, 0),
    allNumbers: full.length,
    withCategories: full.filter((r) => r.categories === r.n).length,
    worst: aligned.length ? Math.max(...aligned.map((r) => r.worst)) : null,
  };
}
const totals = {
  grouped: summary(rows.filter((r) => !r.stacked)),
  stacked: summary(rows.filter((r) => r.stacked)),
  all: summary(rows),
};
console.log(totals);
const out = {
  split: args.split,
  manifest: hash(rows.map((r) => r.id + ' ' + r.digest).join('\n')),
  totals,
  rows,
};
writeFileSync(args.out, JSON.stringify(out) + '\n', { flag: 'wx' });
if (args.details) writeFileSync(args.details, JSON.stringify(details), { flag: 'wx' });
