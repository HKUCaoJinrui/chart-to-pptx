// Standalone evaluation on the public ChartQA archive. No chart annotations
// reach the reader. An optional, separate run can use WebPlotDigitizer's pinned
// bar extraction module on inferred colors, plot bounds and a linear scale.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseArgs } from 'node:util';
import vm from 'node:vm';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { parseTable } from '../skills/chart-thaw/scripts/model.mjs';
import { number, agreement, keepImage, matchText, knownRejection } from './corpus.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const { values: args } = parseArgs({
  options: {
    accent: { type: 'boolean' },
    root: { type: 'string' },
    split: { type: 'string', default: 'val' },
    out: { type: 'string' },
    wpd: { type: 'string' },
    start: { type: 'string' },
    end: { type: 'string' },
    details: { type: 'string' },
  },
});
if (!args.root || !args.out || !['val', 'test'].includes(args.split))
  throw Error('Use --root folder --split val|test --out results.json [--wpd barExtraction.js]');
const dir = join(args.root, args.split);
const WPD_SHA = 'af975c3ffb9eb4d8c16e70d51a99379887a2c4ba650a1424f8c84196417a6eae';
let Bar;
if (args.wpd) {
  const source = readFileSync(args.wpd, 'utf8').replaceAll('\r\n', '\n').trim();
  if (hash(source) !== WPD_SHA)
    throw Error('Use the unmodified pinned barExtraction.js listed in BENCHMARK.md.');
  const scope = {};
  vm.runInNewContext(source, scope, { timeout: 2000 });
  Bar = scope.wpd.BarExtractionAlgo;
}

function reference(id) {
  const annotation = JSON.parse(readFileSync(join(dir, 'annotations', id + '.json'), 'utf8'));
  if (
    !['h_bar', 'v_bar'].includes(annotation.type) ||
    !Array.isArray(annotation.models) ||
    annotation.models.length !== 1
  )
    return null;
  const a = annotation.models[0],
    bar = annotation.type === 'h_bar';
  const n = a?.y?.length;
  if (
    !n ||
    n < 3 ||
    n > 24 ||
    [a.x, a.y, a.colors, a.bboxes].some((z) => !Array.isArray(z) || z.length !== n) ||
    a.bboxes.some((b) => !b)
  )
    return null;
  if ((new Set(a.colors.map(String)).size !== 1) !== !!args.accent) return null;
  const obs = a.y.map((v, i) => ({ y: number(v), x: String(a.x[i]), p: a.bboxes[i][bar ? 'y' : 'x'] }));
  if (
    obs.some((t) => !Number.isFinite(t.p) || !Number.isFinite(t.y) || t.y < 0) ||
    new Set(obs.map((t) => t.p)).size !== n ||
    !obs.some((t) => t.y > 0)
  )
    return null;
  let csv;
  try {
    csv = parseTable(readFileSync(join(dir, 'tables', id + '.csv'), 'utf8')).slice(1);
  } catch {
    return null;
  }
  if (csv.length !== n || csv.some((r) => r.length !== 2)) return null;
  if (
    !agreement(
      a.y,
      csv.map((row) => row[1])
    )
  )
    return null;
  return { id, obs: obs.sort((a, b) => a.p - b.p), kind: bar ? 'bar' : 'column' };
}

function external(image, spec, custom) {
  const { width: w, height: h, data } = image;
  const { range, scalePixels, plot, colors, tolerance } = spec.scan;
  const rgbs = [...new Set(spec.series[0].pointColors || colors)].map((color) =>
    [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16))
  );
  const dataPoints = [],
    bits = new Set();
  const [l, t, r, b] = plot;
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      const pos = y * w + x,
        k = 4 * pos;
      if (
        data[k + 3] > 125 &&
        rgbs.some(
          (rgb) =>
            (data[k] - rgb[0]) ** 2 + (data[k + 1] - rgb[1]) ** 2 + (data[k + 2] - rgb[2]) ** 2 <=
            tolerance ** 2
        )
      )
        bits.add(pos);
    }
  const bar = spec.kind === 'bar';
  const value = (x, y) =>
    range[0] +
    (((bar ? x : y) - scalePixels[0]) * (range[1] - range[0])) / (scalePixels[1] - scalePixels[0]);
  const algo = new Bar();
  if (custom) algo.setParams({ delX: ((bar ? b - t : r - l) / spec.labels.length) * 0.55, delVal: 10 });
  algo.run(
    { binaryData: bits, imageWidth: w, imageHeight: h },
    { clearAll: () => {}, addPixel: (x, y) => dataPoints.push(value(x, y)) },
    {
      getOrientation: () => ({ axes: bar ? 'X' : 'Y', direction: 'increasing' }),
      pixelToData: (x, y) => [value(x, y)],
      dataPointsHaveLabels: false,
    }
  );
  return dataPoints;
}

function score(obs, values) {
  if (!values || values.length !== obs.length) return null;
  const size = Math.max(...obs.map((o) => o.y));
  const error = values.map((y, i) => (Number.isFinite(y) ? Math.abs(y - obs[i].y) / size : null));
  const hit = error.filter((v) => v !== null);
  return {
    present: hit.length,
    exact: hit.filter((q) => q < 1e-9).length,
    within: hit.filter((q) => q <= 0.01).length,
    near: hit.filter((q) => q <= 0.05).length,
    sum: hit.reduce((a, b) => a + b, 0),
    worst: hit.length ? Math.max(...hit) : null,
  };
}
function pack(records, k) {
  const subset = records.filter((r) => r[k]);
  const total = (f) => subset.reduce((n, r) => n + r[k][f], 0);
  const present = total('present');
  return {
    aligned: subset.length,
    present,
    exact: total('exact'),
    within: total('within'),
    near: total('near'),
    full: subset.filter((r) => r[k].within === r.n).length,
    allExact: subset.filter((r) => r[k].exact === r.n).length,
    mean: present ? total('sum') / present : null,
    worst: subset.length ? Math.max(...subset.map((r) => r[k].worst)) : null,
  };
}
const sha = new Set();
const rows = readdirSync(join(dir, 'annotations'))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => reference(basename(f, '.json')))
  .filter(Boolean);
const cases = rows.filter((r) => {
  r.path = join(dir, 'png', r.id + '.png');
  r.digest = hash(readFileSync(r.path));
  return keepImage(args.split, r.digest, sha);
});
console.log('Eligible', rows.length, 'unique', cases.length);
const result = [],
  audit = [];
const selected = cases.slice(Number(args.start ?? 0), Number(args.end ?? cases.length));
const same = (a, b) => matchText(a) === matchText(b);
for (const { id, path, digest, kind, obs } of selected) {
  const row = { id, digest, kind, n: obs.length };
  result.push(row);
  const image = decodePNG(readFileSync(path));
  let s;
  try {
    s = readChart(image);
  } catch (e) {
    if (!knownRejection(e)) throw e;
    row.status = 'manual';
    continue;
  }
  if (s.kind !== kind || s.series.length !== 1) {
    row.status = 'structure';
    continue;
  }
  row.status = s.labels.length === obs.length ? 'aligned' : 'count';
  const values = s.series[0].values;
  row.values = score(obs, values);
  if (row.values) {
    row.labelMatches = s.labels.filter((v, i) => same(v, obs[i].x)).length;
    row.caseSensitive = s.labels.filter((v, i) => v === obs[i].x).length;
    row.flagged = s.scan.auto.weakLabels.length;
    row.flaggedMisses = s.scan.auto.weakLabels.filter((i) => !same(s.labels[i], obs[i].x)).length;
    row.printed = s.scan.auto.printed;
    row.complete = row.labelMatches === obs.length && row.values.within === obs.length;
    row.pixels = score(
      obs,
      s.scan.traces[0].map((z) => z.pixels)
    );
  }
  if (Bar) {
    row.wpd = score(obs, external(image, s, false));
    row.adjusted = score(obs, external(image, s, true));
  }
  if (args.details)
    audit.push({ id, obs, labels: s.labels, values, auto: s.scan.auto, trace: s.scan.traces });
  if (result.length % 100 === 0) console.log('Checked', result.length);
}
const matched = result.filter((r) => r.values && r.adjusted && r.wpd);
const summary = {
  images: result.length,
  marks: result.reduce((n, r) => n + r.n, 0),
  counts: Object.fromEntries(
    ['aligned', 'manual', 'structure', 'count'].map((k) => [
      k,
      result.filter((x) => x.status === k).length,
    ])
  ),
  byType: Object.fromEntries(
    ['column', 'bar'].map((k) => [k, result.filter((x) => x.kind === k).length])
  ),
  labels: result.reduce((n, r) => n + (r.labelMatches || 0), 0),
  labelsExpected: result.filter((r) => r.values).reduce((n, r) => n + r.n, 0),
  verbatim: result.reduce((n, r) => n + (r.caseSensitive || 0), 0),
  flagged: result.reduce((n, r) => n + (r.flagged || 0), 0),
  flaggedMisses: result.reduce((n, r) => n + (r.flaggedMisses || 0), 0),
  oneOrNoCorrections: result.filter((r) => r.values?.within === r.n && r.labelMatches >= r.n - 1).length,
  exactWordsAndNumbers: result.filter((r) => r.values?.exact === r.n && r.caseSensitive === r.n).length,
  complete: result.filter((r) => r.complete).length,
  reading: pack(result, 'values'),
  geometry: pack(result, 'pixels'),
  ...(Bar
    ? {
        wpd: pack(result, 'wpd'),
        wpdAdjusted: pack(result, 'adjusted'),
        matched: {
          reading: pack(matched, 'values'),
          geometry: pack(matched, 'pixels'),
          wpd: pack(matched, 'wpd'),
          wpdAdjusted: pack(matched, 'adjusted'),
        },
      }
    : {}),
};
console.log(JSON.stringify(summary, null, 2));
const out = {
  split: args.split,
  variant: args.accent ? 'varied' : 'single',
  manifest: hash(selected.map((r) => r.id + ' ' + r.digest).join('\n')),
  summary,
  result,
};
writeFileSync(args.out, JSON.stringify(out) + '\n', { flag: 'wx' });
if (args.details) writeFileSync(args.details, JSON.stringify(audit), { flag: 'wx' });
