import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromTable, normalize } from '../skills/chart-thaw/scripts/model.mjs';
import { excelText, changeNumber, previewEdits } from '../skills/chart-thaw/scripts/table-transfer.mjs';

const sheet = (text = 'Route\tNorth\tSouth\nJan\t12\t8\nFeb\t0\t9\nMar\t23\t') =>
  fromTable(text, { title: 'Travel', source: 'Demo' });
const origin = { i: 0, j: 0 };

test('copy the Data layout, keep zeros and gaps distinct, omit origins and protect text', () => {
  const spec = sheet();
  assert.equal(excelText(spec), 'Route\tNorth\tSouth\r\nJan\t12\t8\r\nFeb\t0\t9\r\nMar\t23\t\r\n');
  assert.deepEqual(previewEdits(spec, excelText(spec), origin).edits, []);
  const labels = ['=SUM(A1:A9)', '-bill', '\u200b@total'];
  const changed = normalize({ ...spec, labels, axis: '+A1' });
  changed.series[0].name = '＠name';
  changed.series[0].values[0] = -9;
  const text = excelText(changed);
  assert.equal(
    text,
    "'+A1\t'＠name\tSouth\r\n'=SUM(A1:A9)\t-9\t8\r\n'-bill\t0\t9\r\n'\u200b@total\t23\t\r\n"
  );
  assert.deepEqual(previewEdits(changed, text, origin).edits, []);
  assert.throws(() => excelText({ ...spec, labels: ['One\u2028Two'] }), /line breaks/);
});

test('correct the full table at the original addresses even with a different selection', () => {
  const original = sheet();
  const before = structuredClone(original);
  const data = excelText(original)
    .replace('Jan\t12\t8', 'Jan\t12\t90')
    .replace('Mar\t23\t', 'Mar\t\t-2');
  const plan = previewEdits(original, data, { i: 1, j: 1 });
  assert.ok(plan.table);
  assert.deepEqual(plan.edits, [
    { i: 0, j: 1 },
    { i: 2, j: 0 },
    { i: 2, j: 1 },
  ]);
  assert.equal(plan.gaps, 1);
  assert.deepEqual(plan.next.series[1].values, [90, 9, -2]);
  assert.deepEqual(plan.next.series[0].origins, ['source', 'source', 'missing']);
  assert.deepEqual(plan.next.series[1].origins, ['manual', 'source', 'manual']);
  assert.deepEqual(before, original);
  assert.throws(() => previewEdits(original, data.replace('Jan', 'May'), origin), /name/);
  assert.throws(() => previewEdits(original, data.replace('North', 'West'), origin), /name/);
});

test('a rectangular edit can start partway down a series or cross into another', () => {
  const spec = sheet();
  const a = previewEdits(spec, '22\t3\n\t6\n', { i: 1, j: 0 });
  const b = previewEdits(spec, '22\t\n3\t6\n', { i: 1, j: 0 }, true);
  assert.deepEqual(a.next, b.next);
  assert.deepEqual(a.next.series[0].values, [12, 22, null]);
  assert.deepEqual(a.next.series[1].values, [8, 3, 6]);
  const z = previewEdits(spec, '0\n\n9\n', origin);
  assert.deepEqual(z.next.series[0].values, [0, null, 9]);
  assert.equal(z.gaps, 1);
  const ratios = sheet('Names\tRate\nOne\t0%\nTwo\t23%');
  const p = previewEdits(ratios, '4.25%\r\n0%\r\n', origin);
  assert.deepEqual(p.next.series[0].values, [0.0425, 0]);
  assert.equal(p.next.series[0].format, '0.00%');
  assert.equal(excelText(p.next), 'Names\tRate\r\nOne\t4.25%\r\nTwo\t0%\r\n');
  assert.throws(() => previewEdits(ratios, '4%\n0', origin), /every/);
  assert.throws(() => previewEdits(ratios, '4.12345%\n1%', origin), /four/);
  assert.equal(changeNumber(ratios, 0, 0, '12.5'), true);
  assert.equal(ratios.series[0].values[0], 0.125);
});

test('failed edits leave the current data intact', () => {
  const original = sheet();
  for (const bad of [
    '60\t25\n5\t=SUM(1)',
    '6\t2\n8',
    '1\n2\n3\n4',
    '9\t4\t8',
    '2.5%\n4%',
    '\n\n\n',
    '1\n15,000',
    '',
    '1'.repeat(512001),
  ]) {
    assert.throws(() => previewEdits(original, bad, origin));
    assert.deepEqual(original, sheet());
  }
});
