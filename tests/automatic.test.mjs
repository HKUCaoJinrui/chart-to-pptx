import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { fitGraduations, axisScale } from '../skills/chart-thaw/scripts/auto-scale.mjs';
import { fullStrip } from '../skills/chart-thaw/scripts/angled.mjs';
import { normalize } from '../skills/chart-thaw/scripts/model.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { chartXML } from '../skills/chart-thaw/scripts/chart.mjs';
import { numericWord } from '../skills/chart-thaw/scripts/word-boxes.mjs';
import { locateMarkers } from '../skills/chart-thaw/scripts/line-marks.mjs';
import { lowerSpur } from '../skills/chart-thaw/scripts/lettering.mjs';
import { recurringColors } from '../skills/chart-thaw/scripts/stroke-colors.mjs';
import { agreement, keepImage, matchText, number, repeated } from './corpus.mjs';

const picture = (name) => decodePNG(readFileSync(new URL('../examples/' + name, import.meta.url)));
const reference = () => picture('access.png');
function band(pic, x, y, w, h, col) {
  for (let i = y; i < y + h; i++)
    for (let j = x; j < x + w; j++) {
      const k = (i * pic.width + j) * 4;
      pic.data.set([...col, 255], k);
    }
}
test('a fitted linear scale needs consistent independent printed ticks', () => {
  const fit = (vs) =>
    fitGraduations(
      vs.map((v, i) => ({ unit: '', v, p: i * 66 })),
      true,
      264,
      2
    );
  assert.equal(fit([0, 1]), null);
  assert.equal(fit([1, 10, 100, 1000, 10000]), null);
  assert.equal(fit([1, 2, 3, 4, 5]).slope, 66);
  assert.equal(fit([4, 3, 2, 1, 0]), null);
  assert.equal(fit([0, 0, 0, 0]), null);
  assert.equal(
    fitGraduations(
      [
        { v: 0, p: 0, unit: '' },
        { v: 1, p: 50, unit: '%' },
        { v: 2, p: 100, unit: '' },
      ],
      true,
      100,
      1
    ),
    null
  );
});
test('blank slides, very small crops and isolated rectangles have no automatic values', () => {
  assert.throws(() => readChart({ width: 9000, height: 7000 }), /megapixels/);
  const picture = reference();
  band(picture, 0, 0, 1200, 610, [255, 255, 255]);
  assert.throws(() => readChart(picture), /scale/);
  for (let i = 0; i < 5; i++) band(picture, 210, 120 + i * 80, 600 - 40 * i, 48, [7, 133, 110]);
  assert.throws(() => readChart(picture), /scale/);
});
test('a ratio stays a ratio, labels remain attached and a manual change has a distinct origin', () => {
  const spec = readChart(reference());
  assert.equal(spec.showLegend, false);
  assert.equal(spec.showValues, true);
  assert.equal(spec.series[0].format, '0%');
  assert.equal(spec.scan.auto.labelBoxes.length, 5);
  assert.equal(spec.series[0].values[2], 0.56);
  const raw = structuredClone(spec);
  raw.series[0].values[2] = 0.77;
  const changed = normalize(raw);
  assert.equal(changed.series[0].origins[2], 'manual');
  assert.equal(changed.scan.traces[0][2].measured, 0.56);
  for (const excel of [false, true]) {
    const xml = chartXML(changed, excel);
    assert.match(xml, /<c:dLbls>[\s\S]+<c:showVal val="1"\/>/);
    assert.doesNotMatch(xml, /<c:legend>/);
    assert.match(xml, /<c:pt idx="2"><c:v>0.77<\/c:v>/);
  }
  assert.throws(() => normalize({ ...spec, showValues: 'true' }), /boolean/);
});
test('a neutral middle bar keeps its slot and its own native fill', () => {
  const pic = reference();
  band(pic, 210, 280, 454, 48, [148, 148, 148]);
  const spec = readChart(pic);
  assert.equal(spec.series.length, 1);
  assert.deepEqual(spec.series[0].values, [0.85, 0.72, 0.56, 0.41, 0.23]);
  assert.equal(spec.series[0].pointColors[2], '#949494');
  assert.equal((chartXML(spec).match(/<c:dPt>/g) || []).length, 5);
  const bad = structuredClone(spec);
  bad.series[0].pointColors[2] = 'red';
  assert.throws(() => normalize(bad), /hex/);
});
test('positive stacks are measured by segment, while an inconsistent stack is declined', () => {
  const p = reference();
  band(p, 205, 97, 986, 413, [255, 255, 255]);
  const values = [34, 40, 50, 36, 60];
  for (let i = 0; i < values.length; i++) {
    const n = Math.round(values[i] * 8.1);
    band(p, 210, 120 + 80 * i, n, 48, [7, 133, 110]);
    band(p, 210 + n, 120 + 80 * i, 162, 48, [20, 42, 65]);
  }
  const spec = readChart(p);
  assert.equal(spec.stacked, true);
  assert.equal(spec.series.length, 2);
  spec.series[0].values.forEach((x, i) => assert.ok(Math.abs(x - values[i] / 100) < 0.003));
  spec.series[1].values.forEach((x) => assert.ok(Math.abs(x - 0.2) < 0.003));
  assert.ok(spec.scan.traces[1].every((q) => q.from > 210));
  assert.match(chartXML(spec), /grouping val="stacked"/);
  band(p, 210 + Math.round(values[3] * 8.1), 360, 162, 48, [255, 255, 255]);
  assert.throws(() => readChart(p), /scale/);
});
test('a plot without a numeric scale is never promoted using category names', () => {
  const im = picture('rides.png');
  band(im, 0, 81, 95, 451, [255, 255, 255]);
  assert.throws(() => readChart(im), /scale/);
});

test('a top axis is valid and conflicting top and bottom scales are rejected', () => {
  const image = { width: 320, height: 220 };
  const geo = {
    bar: true,
    first: 38,
    end: 182,
    base: 40,
    length: 210,
    dx: 35,
    sets: [{ slots: [{ end: 250 }] }],
  };
  const words = (y, k) =>
    [0, 1, 2, 3].map((i) => ({
      x: 40 + 80 * i,
      y,
      l: 36 + 80 * i,
      r: 44 + 80 * i,
      w: 8,
      h: 10,
      t: y - 5,
      b: y + 5,
      text: String(i * k),
    }));
  const reader = { words: words(21, 10), read: (p) => ({ text: p.text, score: 1 }) };
  assert.equal(axisScale(image, reader, geo).slope, 8);
  reader.words.push(...words(200, 20));
  assert.equal(axisScale(image, reader, geo).conflict, true);
});

test('Office bars keep their top scale, categories and legend order', () => {
  const chart = readChart(picture('office-bars.png'));
  assert.equal(chart.kind, 'bar');
  assert.deepEqual(chart.labels, ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']);
  assert.deepEqual(
    chart.series.map((s) => s.name),
    ['Market', 'Harbor']
  );
  const groups = [
    [83, 59, 53, 90, 57, 14],
    [21, 31, 71, 88, 14, 41],
  ];
  chart.series.forEach((s, j) =>
    s.values.forEach((n, i) => assert.ok(n !== null && Math.abs(n - groups[j][i]) < 0.2))
  );
});

test('an angled label keeps its faint mark without extending to a distant neighbor', () => {
  const w = 56,
    h = 16,
    ink = new Uint8Array(w * h);
  for (let y = 3; y < 13; y++) for (let x = 25; x < 38; x++) ink[y * w + x] = 145;
  for (let y = 3; y < 8; y++) ink[y * w + 42] = 51;
  ink[7 * w + 2] = 170;
  assert.deepEqual(fullStrip(ink, w, h), [25, 3, 43, 13]);
});

test('the glyph check requires a distinct lower-right stroke and a detached first glyph', () => {
  const glyph = [
    '..####..',
    '.#......',
    '#.......',
    '#.......',
    '#.......',
    '#.......',
    '.#......',
    '..####..',
  ];
  function detect() {
    const buffer = Uint8Array.from(glyph.join(''), (p) => (p === '#' ? 150 : 0));
    return lowerSpur(buffer, 8, [0, 0, 8, 8], 150);
  }
  assert.equal(detect(), false);
  glyph[5] = '#....#..';
  glyph[6] = '.#...#..';
  assert.equal(detect(), true);
  glyph[2] = '#....#..';
  glyph[1] = '.#...#..';
  assert.equal(detect(), false);
});

test('a compressed stroke must have repeated color evidence and no separate unaccounted line', () => {
  const image = { width: 200, height: 90, data: new Uint8ClampedArray(200 * 90 * 4) };
  band(image, 0, 0, 200, 90, [255, 255, 255]);
  const xs = [20, 60, 100, 140, 180];
  const guide = { plot: [10, 5, 190, 85], colors: [{ color: '#2B62B3', samples: 80 }] };
  band(image, 11, 55, 178, 3, [39, 105, 194]);
  for (const x of xs) band(image, x - 3, 53, 6, 6, [26, 100, 199]);
  assert.deepEqual(
    recurringColors(image, guide, xs).map((t) => t.color),
    ['#1A64C7']
  );
  band(image, 10, 10, 180, 2, [204, 131, 175]);
  assert.equal(recurringColors(image, guide, xs), null);
  assert.equal(recurringColors(image, guide, xs.slice(0, 3)), null);
});

test('check split thousands and decimals without changing a printed decimal into an integer', () => {
  const read = ({ text, score = 1 }) => ({ text, score });
  function parsed(text, parts) {
    const box = {
      h: 12,
      text,
      fragments: parts.map((text, i) => ({ l: i * 26, r: i * 26 + 18, text })),
    };
    return numericWord(box, read);
  }
  assert.equal(parsed('7.000', ['7', '000']).v, 7000);
  assert.equal(parsed('7.000', ['7.', '000']).v, 7);
  const token = parsed('88123.4', ['8', '123', '.4']);
  assert.equal(token.v, 8123.4);
  assert.equal(token.places, 1);
  assert.equal(parsed('-$132554M', ['-$1', '554M']).v, -1554);
  assert.equal(parsed('5.1%', ['5', '.1', '%']).unit, '%');
  for (const text of ['1,23', '2.5.1', '7e3', '1-20', '$55%', '1000000000001', '']) {
    assert.equal(numericWord({ text }, read), null);
  }
});

test('repeated point markers refine a line without inventing a value in a gap', () => {
  const image = { width: 180, height: 100, data: new Uint8ClampedArray(180 * 100 * 4) };
  const xs = [20, 55, 90, 125, 160],
    ys = [32, 50, 60, 42, 36];
  for (const [i, x] of xs.entries()) {
    for (let u = x - 6; u < x + 6; u++)
      for (let v = ys[i] - 6; v < ys[i] + 6; v++) {
        if (Math.hypot(u + 0.5 - x, v + 0.5 - ys[i]) < 5) band(image, u, v, 1, 1, [24, 124, 194]);
      }
  }
  const traces = xs.map((x, i) =>
    i === 1 ? { gap: 'Overlapping marks' } : { xy: [x, ys[i] + 3], measured: 97 - ys[i] }
  );
  const spec = {
    series: [{ color: '#187cc2', values: traces.map((t) => t.measured ?? null) }],
    scan: {
      xPixels: xs,
      plot: [0, 0, 180, 100],
      scalePixels: [100, 0],
      range: [0, 100],
      decimals: 1,
      traces: [traces],
    },
  };
  assert.equal(locateMarkers(image, spec), 4);
  assert.deepEqual(spec.series[0].values, [68, null, 40, 58, 64]);
  assert.deepEqual(traces[1], { gap: 'Overlapping marks' });
  assert.ok(traces[2].marker);
  // Isolated marks are not evidence of a recurring marker.
  band(image, 30, 0, 150, 100, [255, 255, 255]);
  const before = structuredClone(spec);
  assert.equal(locateMarkers(image, spec), 0);
  assert.deepEqual(spec, before);
});

test('the evaluation keeps duplicate images, blanks and scale mismatches out of the reference', () => {
  const seen = new Set();
  assert.equal(keepImage('test', repeated, seen), false);
  assert.equal(keepImage('val', repeated, seen), true);
  assert.equal(keepImage('val', repeated, seen), false);
  assert.equal(matchText(' São   Paulo '), 'são paulo');
  assert.notEqual(matchText('São Paulo'), matchText('Sao Paulo'));
  assert.ok(Number.isNaN(number('')));
  assert.ok(Number.isNaN(number('6 7')));
  assert.equal(number('−10 001.5'), -10001.5);
  assert.ok(agreement(['75%', '25%'], ['25', '75']));
  assert.ok(agreement(['75%', '25%'], ['0.25', '0.75']));
  assert.ok(agreement(['300', '1,200'], ['1 200', '300']));
  for (const [a, b] of [
    [[], []],
    [['0'], ['']],
    [['1', '2'], ['1']],
    [
      ['1%', '3'],
      ['1', '3'],
    ],
    [
      ['0', '0'],
      ['0', '1'],
    ],
  ]) {
    assert.equal(agreement(a, b), false);
  }
});
