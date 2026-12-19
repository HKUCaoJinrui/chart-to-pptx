// Optional point labels sit on the native data. Keep a close pair apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartXML, pointLabelPlan, pointLabelSize } from '../skills/chart-thaw/scripts/chart.mjs';
import { chartAppearance } from '../skills/chart-thaw/scripts/appearance.mjs';
import { normalize } from '../skills/chart-thaw/scripts/model.mjs';

const demo = normalize({
  kind: 'line',
  title: 'Readings',
  source: 'Fictional sample',
  showValues: true,
  origin: 'source',
  labels: ['Sun', 'Mon', 'Tue', 'Wed'],
  series: [
    { name: 'North', values: [15.8, 46.7, 61.8, null] },
    { name: 'South', values: [22, 47.6, 34.9, 41] },
  ],
  style: {
    mode: 'faithful',
    image: { width: 1000, height: 600, kind: 'line', scale: [0, 100, 20], size: 28, valueSize: 25 },
  },
});
test('close line labels split above and below, with no position for a gap', () => {
  const look = chartAppearance(demo);
  const places = pointLabelPlan(demo, look);
  assert.equal(places[0][1], 'b');
  assert.equal(places[1][1], 't');
  assert.equal(places[0][3], null);
  assert(pointLabelSize(demo, look) < look.valueSize);
  for (const excel of [false, true]) {
    const xml = chartXML(demo, excel);
    assert.equal((xml.match(/<c:dLbls>/g) || []).length, 2);
    assert.match(xml, /<c:dLbl><c:idx val="1"\/><c:dLblPos val="b"/);
    assert.doesNotMatch(xml, /<c:dLbl><c:idx val="3"/);
    assert.match(xml, /<c:v>46\.7<\/c:v>/);
    assert.match(xml, /<c:v>47\.6<\/c:v>/);
  }
});
test('coincident X readings in a scatter plot stay independent', () => {
  const q = structuredClone({
    ...demo,
    kind: 'scatter',
    labels: [1, 2, 2, 4],
    style: { mode: 'polished' },
  });
  q.series[1].values[2] = 45.5;
  const places = pointLabelPlan(q, chartAppearance(q));
  assert.equal(places[0][2], 't');
  assert.ok(places.flat().some((p) => p === 'l' || p === 'r'));
  assert.equal(q.series[0].values[1], 46.7);
  assert.match(chartXML(q), /<c:scatterChart>/);
});
test('the point label option leaves unlabeled and bar charts untouched', () => {
  const other = { ...demo, showValues: false };
  assert.equal(pointLabelPlan(other, chartAppearance(other)), null);
  assert.doesNotMatch(chartXML(other), /<c:dLbls>/);
  const column = { ...demo, kind: 'column' };
  assert.equal(pointLabelPlan(column, chartAppearance(column)), null);
  assert.match(chartXML(column), /<c:dLblPos val="outEnd"/);
});
