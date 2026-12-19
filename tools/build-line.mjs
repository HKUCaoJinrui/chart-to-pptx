// The PNG is an unedited PowerPoint export of slide 13 from the
// development fixture (office_images.py create --seed 1887 --runs 2).
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { styledRead } from '../skills/chart-thaw/scripts/image-style.mjs';
import { switchStyle } from '../skills/chart-thaw/scripts/appearance.mjs';
import { workbook } from '../skills/chart-thaw/scripts/workbook.mjs';
import { zip } from '../skills/chart-thaw/scripts/zip.mjs';
import { rels } from '../skills/chart-thaw/scripts/ooxml.mjs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { presentation, presentationParts } from '../skills/chart-thaw/scripts/office.mjs';

const bytes = readFileSync(new URL('../examples/office-lines.png', import.meta.url));
const { width, height, data } = decodePNG(bytes);
const spec = styledRead({ width, height, data });
spec.scan.sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(spec.kind, 'line');
assert.deepEqual(spec.labels, ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']);
assert.deepEqual(
  spec.series.map((s) => s.name),
  ['Market', 'Harbor'],
);
assert.ok(spec.series.every((s) => s.origins.every((x) => x === 'estimate')));
const ref = [
  [16, 47, 62, 49, 34, 43],
  [22, 48, 35, 29, 19, 88],
];
for (const [j, s] of spec.series.entries())
  assert.ok(s.values.every((v, i) => v !== null && Math.abs(v - ref[j][i]) <= 1));
assert.equal(spec.series[0].values[2], 61.8);
// Confirm just one point from the source table. Leave all other estimates
// as they are so the reader can inspect the difference in the workbook.
spec.series[0].values[2] = ref[0][2];
spec.series[0].origins[2] = 'source';
spec.title = 'Weekend arrivals';
spec.axis = 'Month';
spec.unit = 'Trips';
spec.source = 'Fictional example. The blue line reads 61.8 for March. The source table confirms 62.';
const dest = process.argv.indexOf('--out');
function save(name, raw) {
  const target =
    dest < 0 ? new URL('../examples/' + name, import.meta.url) : resolve(process.argv[dest + 1], name);
  const data = Buffer.from(raw);
  if (process.argv.includes('--check')) assert.ok(data.equals(readFileSync(target)), name + ' changed.');
  else writeFileSync(target, data, { flag: 'wx' });
}
const canvas = { canvas: 'image' };
save('line-check.pptx', presentation(spec, { width, height, bytes }));
save('match.pptx', presentation(spec, null, canvas));
save('match.xlsx', workbook(spec));
// Three slides in one file let readers try a real design reference on slide 3.
// Every slide owns a separate workbook, so changing one never edits the others.
const design = {
  kind: 'line',
  reference: '3:4',
  colors: ['#007162', '#B44726'],
  font: 'Georgia',
  titleFont: 'Georgia',
  size: 18,
  valueSize: 17,
  legendSize: 18,
  titleSize: 26,
  titleText: '#173A32',
  text: '#29423C',
  gridColor: '#BFCBC6',
  rule: 0.75,
  stroke: 3,
  marker: 'diamond',
  markerSize: 9,
  grid: 'dash',
  centered: true,
  legend: 't',
  categoryColor: '#BFCBC6',
  categoryLine: true,
  background: '#FCFCF8',
  plotColor: '#FCFCF8',
};
const series = [spec, switchStyle(spec, 'polished'), switchStyle(spec, 'template', design)];
const first = presentationParts(series[0], null, canvas);
const pres = 'ppt/presentation.xml',
  ct = '[Content_Types].xml';
for (const [index, q] of series.entries()) {
  assert.deepEqual(q.series, spec.series);
  if (!index) continue;
  const n = index + 1;
  const p = presentationParts(q, null, canvas);
  first[`ppt/slides/slide${n}.xml`] = p['ppt/slides/slide1.xml'];
  first[`ppt/slides/_rels/slide${n}.xml.rels`] = rels(
    ['slideLayout', '../slideLayouts/slideLayout1.xml'],
    ['chart', `../charts/chart${n}.xml`],
  );
  first[`ppt/charts/chart${n}.xml`] = p['ppt/charts/chart1.xml'];
  first[`ppt/charts/_rels/chart${n}.xml.rels`] = rels(['package', `../embeddings/Data${n}.xlsx`]);
  first[`ppt/embeddings/Data${n}.xlsx`] = p['ppt/embeddings/Data.xlsx'];
  first[pres] = first[pres].replace(
    '</p:sldIdLst>',
    `<p:sldId id="${n + 255}" r:id="rId${n + 1}"/></p:sldIdLst>`,
  );
  const override = p[ct].match(
    /<Override PartName="\/ppt\/(?:charts\/chart|slides\/slide)1\.xml"[^>]*\/>/g,
  );
  assert.equal(override.length, 2);
  first[ct] = first[ct].replace(
    '</Types>',
    override.join('').replaceAll('1.xml', n + '.xml') + '</Types>',
  );
}
first['ppt/_rels/presentation.xml.rels'] = rels(
  ['slideMaster', 'slideMasters/slideMaster1.xml'],
  ...[1, 2, 3].map((i) => ['slide', 'slides/slide' + i + '.xml']),
);
save('three-looks.pptx', zip(first));
console.log('Line comparison and all three native designs match · one source value, eleven estimates.');
