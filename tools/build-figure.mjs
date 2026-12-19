// Derive the small, reviewed native example from Masry et al. (2022).
// The raw PDF and its images are intentionally external. See BENCHMARK.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { parseArgs } from 'node:util';
import { presentation } from '../skills/chart-thaw/scripts/office.mjs';

const { values: args } = parseArgs({
  options: { check: { type: 'boolean' }, from: { type: 'string' } },
});
const folder = new URL('../examples/', import.meta.url);
const file = new URL('figure4.json', folder);
const slide = new URL('figure4.pptx', folder);
const raw = JSON.parse(readFileSync(args.from || file, 'utf8'));
const paper = raw.scan.paper;
assert.equal(paper.pdfSHA256, 'ce9867a4515564f2a8bed0eb33d1de39e556778efe3ab55a2dafc79b053403bf');
assert.equal(paper.page, 9);
assert.deepEqual(paper.box, [0.33, 0.083, 0.487, 0.167]);
assert.equal(paper.dpi, 450);
assert.equal(raw.kind, 'column');
assert.equal(raw.series.length, 2);
const labels = ['Love it', 'Like it', 'Hate it'];
// Each item below was checked against the printed percentage and the legend.
// A change in the source or a different reading should require a fresh review.
const printed = [
  [63, 26, 1],
  [48, 22, 9],
];
const series = raw.series.map((s, i) => {
  assert.equal(s.name, ['2014', '2010'][i]);
  assert.equal(s.format, '0%');
  assert.deepEqual(
    s.values,
    printed[i].map((n) => n / 100)
  );
  assert.deepEqual(
    raw.scan.traces[i].map((p) => p.printed),
    printed[i].map((n) => n + '%')
  );
  return {
    name: s.name,
    color: s.color,
    format: '0%',
    values: s.values,
    origins: labels.map(() => 'label'),
  };
});
if (args.from) {
  assert.equal(raw.labels.length, 3);
  for (let j = 0; j < 3; j++) {
    assert.equal(raw.labels[j].toLowerCase().split(' ')[0], labels[j].split(' ')[0].toLowerCase());
    assert.ok(raw.series.every((s) => s.origins[j] === 'estimate'));
  }
}
const spec = {
  title: 'Eating at quick-service restaurants',
  kind: 'column',
  axis: 'Response',
  unit: 'Share of respondents',
  source:
    'Masry et al., ChartQA (2022), Fig. 4 right · Selected responses · doi.org/10.18653/v1/2022.findings-acl.177',
  labels,
  series,
  showValues: true,
  scan: raw.scan,
};
const bytes = Buffer.from(presentation(spec));
if (args.check) {
  assert.deepEqual(spec, JSON.parse(readFileSync(file, 'utf8')));
  assert.deepEqual(bytes, readFileSync(slide));
} else {
  assert.ok(
    args.from,
    'Supply the local figure reading with --from, or verify the included example with --check.'
  );
  writeFileSync(file, JSON.stringify(spec, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(slide, bytes, { flag: 'wx' });
}
console.log('Paper figure verified · six printed percentages, two years and three shortened labels.');
