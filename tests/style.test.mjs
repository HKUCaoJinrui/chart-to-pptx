import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalize } from '../skills/chart-thaw/scripts/model.mjs';
import {
  chartAppearance,
  fitScale,
  normalizeAppearance,
  switchStyle,
  styleBounds,
} from '../skills/chart-thaw/scripts/appearance.mjs';
import { chartXML } from '../skills/chart-thaw/scripts/chart.mjs';
import { presentation, presentationParts } from '../skills/chart-thaw/scripts/office.mjs';
import { workbook } from '../skills/chart-thaw/scripts/workbook.mjs';
import {
  styledRead,
  styledScan,
  fitLineFrame,
  tickCount,
} from '../skills/chart-thaw/scripts/image-style.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { templateStyle } from '../skills/chart-thaw/scripts/template-style.mjs';

const load = (name) => readFileSync(new URL('../examples/' + name, import.meta.url));
const json = (name) => JSON.parse(load(name));
const frame = { canvas: 'image' };
const reference = {
  kind: 'line',
  colors: ['#205379', '#BB3200'],
  reference: '2:6',
  font: 'Georgia',
  size: 14,
  legend: 't',
  grid: 'dash',
  marker: 'diamond',
  centered: true,
  stroke: 3,
};
const old = json('rides.json');
let rides, line, pct;
test('legacy data still produces the original standalone files', () => {
  assert.deepEqual(Buffer.from(presentation(old)), load('rides.pptx'));
  assert.deepEqual(Buffer.from(workbook(old)), load('rides.xlsx'));
  assert.throws(() => presentation(old, null, frame), /image reading/);
  assert.throws(() => switchStyle(old, 'faithful'), /measured image/);
});
test('measuring the appearance of a calibrated chart changes no numbers or evidence', () => {
  rides = styledScan(decodePNG(load('rides.png')), json('ticks.json'));
  rides.scan.sha256 = createHash('sha256').update(load('rides.png')).digest('hex');
  const { style, ...content } = rides;
  assert.deepEqual(content, old);
  assert.equal(style.mode, 'faithful');
  const i = style.image;
  assert.equal(i.font, 'Arial');
  assert.equal(i.titleAlign, 'left');
  assert.equal(i.hasTitle, true);
  assert.ok(i.gap >= 106 && i.gap <= 112);
  assert.deepEqual(i.scale, [0, 100, 20]);
  assert.equal(i.legend, 'b');
  assert.equal(i.grid, 'solid');
});
test('line points match the source convention with a real PowerPoint picture', () => {
  line = styledRead(decodePNG(load('office-lines.png')));
  line.title = 'Weekend arrivals';
  const i = line.style.image;
  assert.equal(i.font, 'Calibri');
  assert.equal(i.marker, 'none');
  assert.equal(i.centered, true);
  const xml = chartXML(line);
  assert.match(xml, /<c:crossBetween val="between"/);
  assert.match(xml, /<c:symbol val="none"/);
  assert.match(xml, /<c:majorUnit val="20"/);
  assert.equal(line.series[0].values[2], 61.8);
});
test('source-aspect slide contains a single chart, zero background images and identical workbook', () => {
  const parts = presentationParts(line, null, frame);
  const page = parts['ppt/slides/slide1.xml'];
  assert.equal(Object.keys(parts).filter((k) => k.startsWith('ppt/media/')).length, 0);
  assert.equal(page.match(/<c:chart /g).length, 1);
  assert.doesNotMatch(page, /<p:sp>|<p:pic>/);
  assert.match(page, /estimate/i);
  const [, w, h] = parts['ppt/presentation.xml'].match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  assert.ok(Math.abs(w / h - line.scan.width / line.scan.height) < 1e-6);
  assert.match(parts['ppt/charts/chart1.xml'], /<a:t>Weekend arrivals<\/a:t>/);
  assert.deepEqual(parts['ppt/embeddings/Data.xlsx'], workbook(line));
  const hidden = switchStyle(line, 'faithful', null, { hasTitle: false });
  assert.doesNotMatch(presentationParts(hidden, null, frame)['ppt/charts/chart1.xml'], /<c:title>/);
  assert.throws(() => presentation(line, { width: 200, height: 100 }, frame), /without a comparison/);
});
test('percent labels retain fraction storage, chart units and horizontal direction', () => {
  pct = styledRead(decodePNG(load('access.png')));
  assert.equal(pct.kind, 'bar');
  assert.deepEqual(pct.style.image.scale, [0, 1, 0.2]);
  assert.equal(pct.series[0].values[2], 0.56);
  const xml = chartXML(pct);
  assert.match(xml, /formatCode="0%"/);
  assert.match(xml, /<c:majorUnit val="0.2"/);
  assert.match(xml, /<c:orientation val="maxMin"/);
  assert.match(xml, /<c:tickLblPos val="high"/);
  assert.doesNotMatch(xml, /<c:legend>/);
});
test('switching modes changes only appearance and works after a JSON round trip', () => {
  const saved = JSON.stringify(rides);
  const styled = switchStyle(rides, 'template', reference);
  const polished = switchStyle(styled, 'polished');
  assert.deepEqual(
    chartAppearance(styled).series.map((s) => s.color),
    reference.colors,
  );
  assert.equal(chartAppearance(polished).scale, null);
  assert.equal(chartAppearance(polished).font, 'Calibri');
  const again = normalize(switchStyle(JSON.parse(JSON.stringify(polished)), 'faithful'));
  assert.deepEqual(again.series, rides.series);
  assert.deepEqual(again.scan, rides.scan);
  assert.deepEqual(again.style.image, rides.style.image);
  assert.deepEqual(chartAppearance(again), chartAppearance(rides));
  assert.equal(saved, JSON.stringify(rides));
});
test('a short run of missing tick labels must not recenter a truncated axis at zero', () => {
  assert.equal(tickCount([420, 367, 313, 207, 46], 374), 7);
  assert.equal(tickCount([55, 135, 215, 295, 375], 320), 4);
  assert.equal(tickCount([130, 130, 260], 130), 0);
  assert.equal(tickCount([0, 17, 44, 120], 120), 0);
  assert.equal(tickCount([0, 2, 4], 4), 0);
  assert.equal(tickCount([3], 300), 0);
});
test('padded lines fit equal observations without padding the table with fake rows', () => {
  const rect = [0.1, 0.15, 0.9, 0.85];
  const fit = fitLineFrame(rect, [145, 381, 616, 853], 1000, false);
  assert.deepEqual(fit, { centered: false, plot: [0.145, 0.15, 0.853, 0.85] });
  assert.equal(fitLineFrame(rect, [200, 400, 600, 800], 1000, true), null);
  assert.equal(fitLineFrame(rect, [145, 298, 482, 850], 1000, false), null);
  assert.equal(fitLineFrame(rect, [135, 710], 1000, false), null);
});
test('out-of-bounds manual changes expand the tick lattice and extreme values return to automatic scaling', () => {
  const copy = structuredClone(rides);
  copy.series[0].values[1] = 127;
  copy.series[1].values[0] = -1;
  const before = normalize(copy);
  const matched = chartAppearance(before);
  assert.deepEqual(matched.scale, [-20, 140, 20]);
  assert.ok(matched.expanded);
  assert.match(chartXML(copy), /<c:max val="140"\/><c:min val="-20"/);
  assert.equal(before.series[0].origins[1], 'manual');
  copy.series[0].values[1] = 9e9;
  assert.equal(chartAppearance(copy).scale, null);
  assert.equal(chartAppearance(copy).expanded, true);
  assert.doesNotMatch(chartXML(copy), /<c:(?:majorUnit|min|max)\b/);
  assert.equal(fitScale('auto', copy), null);
  assert.deepEqual(rides.style.image.scale, [0, 100, 20]);
});
test('the positive and negative stacks determine the visible scale', () => {
  const s = {
    labels: ['X', 'Y'],
    stacked: true,
    series: [{ values: [2, -9] }, { values: [13, -3] }, { values: [-1, 4] }],
  };
  assert.deepEqual(styleBounds(s), [-12, 15]);
  assert.deepEqual(fitScale([0, 10, 2], s), [-12, 16, 2]);
  s.stacked = 'percent';
  assert.deepEqual(styleBounds(s), [0, 1]);
});
test('font, spacing, manual color and marker edits carry into chart XML', () => {
  const spec = switchStyle(line, 'faithful', null, {
    font: 'Verdana',
    size: 21,
    legend: 'r',
    colors: ['#844049', '#819D33'],
    marker: 'square',
    stroke: 3.5,
    grid: 'dash',
    centered: false,
    scale: 'auto',
  });
  const xml = chartXML(spec);
  assert.match(xml, /<a:latin typeface="Verdana"/);
  assert.match(xml, /<c:symbol val="square"/);
  assert.match(xml, /<c:legendPos val="r"/);
  assert.match(xml, /<a:srgbClr val="844049"/);
  assert.match(xml, /<c:crossBetween val="midCat"/);
  assert.doesNotMatch(xml, /<c:layoutTarget|<c:majorUnit/);
  assert.deepEqual(spec.series, line.series);
  assert.deepEqual(spec.scan, line.scan);
});
test('calendar and XY modes respect optional styling without changing x coordinates', () => {
  const x = {
    kind: 'scatter',
    title: 'A',
    source: 'Fixture',
    origin: 'source',
    labels: [3, 5, 12],
    series: [{ name: 'North', values: [4, null, 15] }],
  };
  const xml = chartXML(switchStyle(x, 'template', reference));
  assert.match(xml, /<c:numCache>[^]*?<c:v>12<\/c:v>/);
  assert.match(xml, /<c:symbol val="diamond"/);
  assert.match(xml, /<c:scatterChart>/);
  assert.match(chartXML({ ...x, showValues: true }), /<c:dLblPos val="t".*<c:showVal val="1"/);
  assert.match(chartXML({ ...line, showValues: true }), /<c:dLblPos val="t".*<c:showVal val="1"/);
  assert.doesNotMatch(chartXML(line), /<c:dLbls>/);
  const d = {
    ...x,
    dates: { scale: 'calendar', system: 1904 },
    labels: ['2020-02-11', '2020-02-12', '2020-03-27'],
    kind: 'line',
  };
  const styled = chartXML(switchStyle(d, 'template', reference));
  assert.match(styled, /<c:dateAx>/);
  assert.match(styled, /<c:crossBetween val="between"/);
});
test('styled accent bars preserve individual point colors under a template', () => {
  const raw = {
    kind: 'column',
    title: 'Total',
    source: 'Sample',
    origin: 'source',
    labels: ['A', 'B', 'C'],
    series: [{ name: 'N', values: [3, 6, 1], pointColors: ['#0000DD', '#123456', '#0000DD'] }],
  };
  const t = normalize(switchStyle(raw, 'template', reference));
  assert.deepEqual(chartAppearance(t).series[0].pointColors, [
    reference.colors[0],
    reference.colors[1],
    reference.colors[0],
  ]);
  assert.deepEqual(
    chartAppearance(switchStyle(t, 'polished')).series[0].pointColors,
    raw.series[0].pointColors,
  );
});
test('reference data, heading and scale cannot override the source', () => {
  const node = (t, props = {}, ...c) => ({ t, ...props, c });
  const color = (name, val) => node(name, {}, node('srgbClr', { val }));
  const theme = node(
    'theme',
    {},
    node(
      'themeElements',
      {},
      node('clrScheme', {}, color('accent1', '146D45'), color('accent2', '842138')),
      node('fontScheme', {}, node('minorFont', {}, node('latin', { typeface: 'Arial' }))),
    ),
  );
  const chart = node(
    'chartSpace',
    {},
    node(
      'chart',
      {},
      node('title', { val: 'Private EBITDA' }),
      node(
        'plotArea',
        {},
        node(
          'lineChart',
          {},
          node(
            'ser',
            {},
            node('tx', { val: 'Confidential' }),
            node('val', {}, node('numCache', { val: 78912 })),
          ),
        ),
        node(
          'valAx',
          {},
          node('scaling', {}, node('max', { val: 95834 })),
          node('crossBetween', { val: 'between' }),
        ),
      ),
    ),
  );
  const ref = templateStyle({ theme, chart, reference: '6:88' });
  assert.equal(ref.font, 'Arial');
  assert.equal(ref.centered, true);
  assert.equal(ref.colors[0], '#146D45');
  assert.doesNotMatch(JSON.stringify(ref), /Confidential|Private|78912|95834/);
  assert.equal(chartAppearance(switchStyle(line, 'template', ref)).scale, null);
});
test('unknown style settings, unsafe font names, invalid layouts and tick steps are refused', () => {
  for (const override of [
    { font: 'Arial";fill:red' },
    { font: '<a:blip>' },
    { font: 'script()' },
    { font: "x' onload=" },
    { rawXML: 'abcd' },
    { colors: ['transparent'] },
    { grid: 'track' },
    { scale: [5, 4, 1] },
    { scale: [1, 5, 0] },
    { scale: [0, 200, 1] },
    { gap: 501 },
    { angle: 200 },
    { legend: 'overlay' },
    { width: 800 },
    { values: [2, 4] },
  ])
    assert.throws(() => normalizeAppearance({ mode: 'polished', override }));
  assert.throws(() =>
    normalizeAppearance({ mode: 'template', template: { ...reference, scale: [0, 5, 1] } }),
  );
  assert.throws(() =>
    normalizeAppearance({ mode: 'faithful', image: { ...rides.style.image, plot: [0, 2, 1, 3] } }),
  );
  assert.throws(() => normalizeAppearance(JSON.parse('{"mode":"polished","__proto__":{"text":"red"}}')));
  assert.equal({}.text, undefined);
});
