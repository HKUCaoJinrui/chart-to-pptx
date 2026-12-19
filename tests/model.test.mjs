import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalize,
  fromTable,
  tableCSV,
  counts,
  parseTable,
  caveat,
  isoToSerial,
  serialToISO,
  dateStyle,
} from '../skills/chart-thaw/scripts/model.mjs';
import { presentation } from '../skills/chart-thaw/scripts/office.mjs';
import { scan, suggest, initialColors } from '../skills/chart-thaw/scripts/scan.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { editor } from '../skills/chart-thaw/scripts/editor.mjs';

const sample = (name) => readFileSync(new URL('../examples/' + name, import.meta.url));
const opts = { title: 'Bikes', source: 'Test data' };
test('both Excel calendar systems, boundaries and leap days', () => {
  for (const [day, system, value] of [
    ['1900-01-01', 1900, 1],
    ['1900-02-28', 1900, 59],
    ['1900-03-01', 1900, 61],
    ['1904-01-01', 1904, 0],
    ['2011-07-05', 1900, 40729],
    ['2011-07-05', 1904, 39267],
    ['2024-02-29', 1900, 45351],
    ['9999-12-31', 1900, 2958465],
  ]) {
    assert.equal(isoToSerial(day, system), value);
    assert.equal(serialToISO(value, system), day);
  }
  for (const v of [0, 60, 2.5, 2958466]) assert.throws(() => serialToISO(v, 1900));
  for (const v of ['1900-02-29', '2024-02-31', '2024-2-29', '12/01/24'])
    assert.throws(() => isoToSerial(v, 1900));
  assert(dateStyle('[$-409]mmm-yy'));
  assert(!dateStyle('0.00%'));
  assert(!dateStyle('h:mm'));
  assert(!dateStyle('0"day"'));
});
test('percentage stacks use source amounts and reject incomplete or ambiguous totals', () => {
  const data = fromTable('Time,A,B\n01,0,3\n02,2,1', opts);
  const stack = normalize({ ...data, stacked: 'percent' });
  assert.deepEqual(stack.series[0].values, [0, 2]);
  assert.throws(() => normalize({ ...data, stacked: 'percent', kind: 'line' }));
  for (const row of ['0,0', '0,', '2,-1']) {
    const bad = fromTable('Time,A,B\n01,2,3\n02,' + row, opts);
    assert.throws(() => normalize({ ...bad, stacked: 'percent' }));
  }
});
const spec = fromTable('Route,East,West\nA,12,0\nB,10,\nC,-23,33', opts);
const im = () => decodePNG(sample('rides.png'));
const cfg = () => JSON.parse(sample('ticks.json'));
const flat = () => ({ width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4).fill(255) });
function paint(a, l, t, r, b) {
  for (let i = l; i < r; i++)
    for (let j = t; j < b; j++) a.data.set([22, 71, 103, 255], (100 * j + i) * 4);
}
const map = {
  ...opts,
  plot: [0, 0, 100, 100],
  range: [-50, 50],
  series: [{ name: 'Data', color: '#164767' }],
  labels: ['A', 'B'],
};

test('zero, negative values and absent observations are distinct', () => {
  assert.equal(spec.series[1].values[0], 0);
  assert.equal(spec.series[0].values[2], -23);
  assert.equal(spec.series[1].values[1], null);
  assert.deepEqual(counts(spec), { source: 5, estimate: 0, label: 0, missing: 1, manual: 0 });
});
test('a quoted comma, quotes, a BOM, Unicode and CRLF survive input', () => {
  const data = fromTable('\uFEFF"月份","A ""plan"", revised"\r\n"七月",−12.5\r\n', opts);
  assert.equal(data.series[0].name, 'A "plan", revised');
  assert.deepEqual(data.labels, ['七月']);
  assert.equal(data.series[0].values[0], -12.5);
});
test('pasted TSV and scatter X coordinates', () => {
  assert.deepEqual(
    fromTable('Dose\tY\n1.0\t3e2\n2.5\t4', { ...opts, kind: 'scatter' }).labels,
    [1, 2.5]
  );
  assert.throws(() => fromTable('t\tY\nMon\t4', { ...opts, kind: 'scatter' }), /number/);
});
test('rejections cover malformed and ambiguous pasted data', () => {
  for (const src of [
    'A,B\nX',
    'A,B\nX,"4',
    'A,B\nX,5,000',
    'A,B\nX,=2*3',
    'A,B\nX,5%\nY,0.3',
    'A,B\nX,2.12345%',
    'A,B\nX,2x',
    'A,B\nX,NaN',
    'A,B\nX,1e-600',
    'A,B\nX,Infinity',
  ]) {
    assert.throws(() => fromTable(src, opts));
  }
});
test('explicit percentages become numeric fractions and keep a display format', () => {
  assert.throws(() => fromTable('A,B\nX,8', { ...opts, origin: 'cache' }));
  const data = fromTable('Period,Conversion,Change\nA,12.5%,−2.75％\nB,0%,\nC,100%,1%', opts);
  assert.deepEqual(data.series[0].values, [0.125, 0, 1]);
  assert.deepEqual(data.series[1].values, [-0.0275, null, 0.01]);
  assert.deepEqual(
    data.series.map((s) => s.format),
    ['0.0%', '0.00%']
  );
  assert.throws(() => normalize({ ...data, series: [{ ...data.series[0], format: 'untrusted' }] }));
});
test('a blank gets no fake origin, a real value cannot be missing', () => {
  for (const invalid of [
    { ...spec.series[0], origins: ['source', 'missing', 'label'] },
    { ...spec.series[1], origins: ['source', 'label', 'source'] },
  ])
    assert.throws(() => normalize({ ...spec, series: [invalid] }));
});
test('accidental unlabeled JSON cannot claim original data', () => {
  assert.throws(() => normalize({ ...spec, series: [{ name: 'Y', values: [1, 2, 3] }] }), /origin|Mark/);
  assert.throws(() => normalize({ ...spec, series: [spec.series[0], spec.series[0]] }), /distinct/);
});
test('manual correction stays visible in the exported caveat', () => {
  const v = structuredClone(spec);
  v.series[0].origins[1] = 'manual';
  assert.match(caveat(v), /1 manual edit/);
  assert.match(tableCSV(v), /manual/);
});
test('CSV review protects text formula prefixes but preserves negative numbers', () => {
  const v = fromTable('Axis,=test\n@place,-30', opts);
  const t = parseTable(tableCSV(v));
  assert.equal(t[0][1], "'=test");
  assert.equal(t[1][0], "'@place");
  assert.equal(t[1][1], '-30');
});
test('validate names, color syntax, row counts and XML controls', () => {
  for (const bad of [
    { title: 'a\x00b' },
    { source: ' ' },
    { kind: 'pie' },
    { labels: ['Z'] },
    { series: [{ ...spec.series[0], color: 'red" />' }] },
    { labels: new Array(501).fill('A') },
  ]) {
    assert.throws(() => normalize({ ...spec, ...bad }));
  }
});
test('deterministic binary output', () => {
  const bytes = presentation(spec);
  assert.deepEqual([...bytes.slice(0, 4)], [80, 75, 3, 4]);
  assert.deepEqual(bytes, presentation(structuredClone(spec)));
});
test('sample PNG guide and calibrated results agree with the demonstration', () => {
  const image = im(),
    guide = suggest(image);
  assert.deepEqual(guide.plot, cfg().plot);
  const result = scan(image, cfg());
  assert.deepEqual(
    result.series.map((s) => s.values),
    [
      [29, 45, 38, 65, 59, 89],
      [17, 26, 52, 41, 37, 58],
    ]
  );
  assert.equal(counts(result).estimate, 12);
  assert.equal(result.scan.unitsPerPixel, 0.25);
  assert.equal(result.scan.traces[0][0].measured, 29);
});
test('two labeled ticks retain marks past the last printed gridline', () => {
  const a = flat();
  paint(a, 10, 50, 40, 95);
  paint(a, 65, 3, 85, 50);
  const measured = scan(a, { ...map, kind: 'column', range: [-40, 40], scalePixels: [90, 10] });
  assert.deepEqual(measured.series[0].values, [-45, 47]);
  assert.deepEqual(measured.scan.scalePixels, [90, 10]);
  assert.equal(measured.scan.unitsPerPixel, 1);
  assert.throws(() => scan(a, { ...map, kind: 'column', scalePixels: [10, 90] }), /inside/);
  assert.throws(() => scan(a, { ...map, kind: 'column', scalePixels: [101, 10] }), /inside/);
  const b = flat();
  paint(b, 2, 10, 50, 40);
  paint(b, 50, 60, 92, 85);
  assert.deepEqual(
    scan(b, { ...map, kind: 'bar', range: [-30, 30], scalePixels: [20, 80] }).series[0].values,
    [-48, 42]
  );
});
test('short tick at the baseline extends a regular grid even when its line is missing', () => {
  const img = flat();
  for (const y of [10, 30, 50, 70, 90]) {
    for (let x = 9; x <= 14; x++) img.data.set([0, 0, 0, 255], 4 * (y * 100 + x));
    if (y !== 90) for (let x = 15; x < 95; x++) img.data.set([210, 215, 222, 255], 4 * (y * 100 + x));
  }
  const guides = suggest(img);
  assert.equal(guides.plot[3], 90);
  assert.deepEqual(guides.grid, [10, 30, 50, 70, 90]);
});
test('JPEG tints do not introduce another series by default', () => {
  const blue = { color: '#1361DA', samples: 55 };
  const tint = { color: '#84B3FC', samples: 50 };
  const orange = { color: '#E36030', samples: 45 };
  assert.deepEqual(initialColors([blue, tint]), [blue]);
  assert.deepEqual(initialColors([blue, orange]), [blue, orange]);
  assert.deepEqual(initialColors([]), []);
});
test('a tick that touches its label still votes for the whole grid', () => {
  const img = flat();
  const pixel = (x, y, v) => img.data.set([v, v, v, 255], 4 * (y * 100 + x));
  for (const x of [10, 30, 50, 70, 90]) {
    for (let y = 8; y < 75; y++) pixel(x, y, 219);
    for (let y = 75; y < 81; y++) pixel(x, y, 0);
    if (x === 10 || x === 30) for (let y = 81; y < 96; y++) pixel(x, y, 229);
  }
  const result = suggest(img, true);
  assert.deepEqual(result.grid, [10, 30, 50, 70, 90]);
  assert.deepEqual(result.plot, [10, 8, 90, 75]);
});
test('a long line without a matching tick cannot extend the grid', () => {
  const img = flat();
  const pixel = (x, y, v) => img.data.set([v, v, v, 255], 4 * (y * 100 + x));
  for (const x of [10, 30, 50, 70, 90]) {
    for (let y = 8; y < (x === 10 ? 94 : 75); y++) pixel(x, y, 219);
    if (x !== 10) for (let y = 75; y < 81; y++) pixel(x, y, 0);
  }
  const result = suggest(img, true);
  assert.deepEqual(result.grid, [30, 50, 70, 90]);
});
test('a bar that continues past the window is not assigned the last tick', () => {
  const a = flat();
  paint(a, 10, 6, 40, 50);
  paint(a, 65, 25, 85, 50);
  const result = scan(a, { ...map, kind: 'column', range: [-40, 40], plot: [0, 10, 100, 90] });
  assert.deepEqual(result.series[0].values, [null, 25]);
  assert.equal(result.scan.traces[0][0].gap, 'Bar beyond plot edge');
  const b = flat();
  paint(b, 50, 5, 96, 40);
  paint(b, 50, 65, 72, 85);
  assert.deepEqual(
    scan(b, { ...map, kind: 'bar', range: [-40, 40], plot: [10, 0, 90, 100] }).series[0].values,
    [null, 22]
  );
});
test('a changed PNG checksum is rejected', () => {
  const corrupt = sample('rides.png');
  corrupt[corrupt.length - 5] ^= 2;
  assert.throws(() => decodePNG(corrupt), /checksum/);
});
test('negative columns and positive columns share a baseline', () => {
  const a = flat();
  paint(a, 10, 50, 40, 73);
  paint(a, 65, 18, 85, 50);
  assert.deepEqual(scan(a, { ...map, kind: 'column' }).series[0].values, [-23, 32]);
});
test('a flat absent bar is a gap even if a colored speck is present', () => {
  const a = flat();
  paint(a, 5, 20, 40, 50);
  paint(a, 68, 3, 73, 12);
  assert.deepEqual(scan(a, { ...map, kind: 'column' }).series[0].values, [30, null]);
});
test('ambiguous horizontal dot rows are not averaged', () => {
  const a = flat();
  paint(a, 67, 22, 73, 28);
  paint(a, 17, 72, 23, 78);
  paint(a, 37, 72, 43, 78);
  const s = scan(a, { ...map, kind: 'dots' });
  assert.deepEqual(s.series[0].values, [20, null]);
  assert.equal(s.scan.traces[0][1].gap, 'Multiple dots in row');
});
test('explicit line samples preserve a missing or occluded point', () => {
  const a = flat();
  paint(a, 9, 49, 12, 52);
  paint(a, 39, 4, 41, 7);
  paint(a, 39, 47, 41, 51);
  const s = scan(a, { ...map, kind: 'line', xPixels: [10, 40], decimals: 1 });
  assert.deepEqual(s.series[0].values, [-0.5, null]);
});
test('calibration refuses inverted scales, out-of-image picks and indistinguishable colors', () => {
  const image = im(),
    config = cfg();
  for (const bad of [
    { plot: [1, 4, 5000, 800] },
    { range: [100, 0] },
    { series: [{ name: 'X', pick: [-1, 4] }] },
    {
      series: [
        { name: 'X', color: '#2459DD' },
        { name: 'Y', color: '#2459DE' },
      ],
    },
    { decimals: -1 },
  ]) {
    assert.throws(() => scan(image, { ...config, ...bad }));
  }
});
test('offline review treats source titles as data, even if they resemble tags', () => {
  const title = '</script><img src=x onerror=alert(1)>';
  const page = editor({ spec: { ...spec, title } });
  assert.ok(!page.includes(title));
  assert.equal(page.split('<script>').length, 2);
  assert.ok(page.includes("connect-src 'none'"));
});
