// Line stress test and out-of-scope pie charts. Score single-series panels
// only where each visible category has a matching row in the source table.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { parseTable } from '../skills/chart-thaw/scripts/model.mjs';
import { number, agreement, keepImage, matchText, knownRejection } from './corpus.mjs';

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
function reference(id, ann) {
  if (!Array.isArray(ann.models) || ann.models.length !== 1) return null;
  const m = ann.models[0],
    marks = ann.general_figure_info?.x_axis?.major_labels?.bboxes;
  if (
    !Array.isArray(m?.x) ||
    !Array.isArray(m.y) ||
    m.x.length !== m.y.length ||
    m.x.length < 3 ||
    m.x.length > 50
  )
    return null;
  const n = m.x.length;
  if (
    !Array.isArray(marks) ||
    marks.length !== n ||
    !marks.every((p, i) => Number.isFinite(p?.x) && (!i || p.x > marks[i - 1].x))
  )
    return null;
  const targets = m.y.map(number);
  const max = Math.max(...targets.map(Math.abs));
  const cats = m.x.map(matchText);
  if (!Number.isFinite(max) || max <= 0 || new Set(cats).size !== n) return null;
  let table;
  try {
    table = parseTable(readFileSync(join(dir, 'tables', id + '.csv'), 'utf8')).slice(1);
  } catch {
    return null;
  }
  if (table.length !== n || !table.every((row) => row.length === 2)) return null;
  const map = new Map(table.map((row) => [matchText(row[0]), row[1]]));
  if (map.size !== n || !cats.every((c, i) => map.has(c) && agreement([m.y[i]], [map.get(c)])))
    return null;
  return { targets, max, cats, n };
}
const unique = new Set(),
  rows = [],
  details = [];
for (const file of readdirSync(join(dir, 'annotations')).sort()) {
  if (!file.endsWith('.json')) continue;
  const id = basename(file, '.json');
  const ann = JSON.parse(readFileSync(join(dir, 'annotations', file), 'utf8'));
  if (!['line', 'pie'].includes(ann.type)) continue;
  const ref = ann.type === 'pie' ? null : reference(id, ann);
  const bytes = readFileSync(join(dir, 'png', id + '.png'));
  const digest = hash(bytes);
  if (!keepImage(args.split, digest, unique)) continue;
  const row = { id, digest, kind: ann.type, expected: ref?.n || null, status: 'manual' };
  rows.push(row);
  const image = decodePNG(bytes);
  let spec;
  try {
    spec = readChart(image);
  } catch (err) {
    if (!knownRejection(err)) throw err;
    continue;
  }
  row.output = spec.kind;
  row.found = spec.labels.length;
  row.series = spec.series.length;
  row.status =
    ann.type === 'pie'
      ? 'unexpected'
      : spec.kind !== 'line'
        ? 'structure'
        : ref
          ? 'structure'
          : 'unscored';
  if (args.details)
    details.push({
      id,
      ref,
      labels: spec.labels,
      values: spec.series.map((s) => s.values),
      scan: spec.scan,
    });
  if (!ref || spec.kind !== 'line' || row.found !== ref.n || row.series !== 1) continue;
  const ys = spec.series[0].values;
  const errors = ys.map((v, i) => (v === null ? null : Math.abs(v - ref.targets[i]) / ref.max));
  row.status = 'aligned';
  row.within = errors.filter((x) => x !== null && x <= 0.01).length;
  row.withinFive = errors.filter((x) => x !== null && x <= 0.05).length;
  row.missing = errors.filter((x) => x === null).length;
  row.categories = spec.labels.filter((v, i) => matchText(v) === ref.cats[i]).length;
  row.worst = Math.max(...errors.filter((x) => x !== null));
}
const expected = rows.filter((r) => r.expected);
const aligned = expected.filter((r) => r.status === 'aligned');
const allNumbers = aligned.filter((r) => r.within === r.expected);
const count = (kind, status) =>
  rows.filter((r) => r.kind === kind && (!status || r.status === status)).length;
const totals = {
  lines: count('line'),
  manual: count('line', 'manual'),
  otherKind: rows.filter((r) => r.kind === 'line' && r.output && r.output !== 'line').length,
  submittedOutsideScore: count('line', 'unscored'),
  pies: count('pie'),
  pieAccepted: count('pie', 'unexpected'),
  eligible: expected.length,
  eligibleManual: expected.filter((r) => r.status === 'manual').length,
  aligned: aligned.length,
  points: expected.reduce((n, r) => n + r.expected, 0),
  within: aligned.reduce((n, r) => n + r.within, 0),
  missing: aligned.reduce((n, r) => n + r.missing, 0),
  allNumbers: allNumbers.length,
  withinFive: aligned.filter((r) => r.withinFive === r.expected).length,
  allNumbersAndNames: allNumbers.filter((r) => r.categories === r.expected).length,
  worst: aligned.length ? Math.max(...aligned.map((r) => r.worst)) : null,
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
