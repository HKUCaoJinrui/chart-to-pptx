// Recount retained paired scores offline. Rendering and scoring original
// pixels needs the optional programs listed in APPEARANCE.md.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = (name) =>
  JSON.parse(readFileSync(new URL('../tests/' + name + '-results.json', import.meta.url)));
const hash = /^[0-9a-f]{64}$/;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (arr) => {
  const a = arr.slice().sort((a, b) => a - b);
  return (a[Math.ceil(a.length / 2) - 1] + a[Math.floor(a.length / 2)]) / 2;
};
function equal(measured, expected) {
  assert(
    Number.isFinite(measured) && Math.abs(measured - expected) <= 0.000000501,
    measured + ' disagrees with ' + expected,
  );
}
function recount(pairs, total) {
  assert.equal(pairs.length, total.returned);
  assert(pairs.length > 0);
  for (const p of pairs)
    assert(p.length === 4 && p.every((x) => Number.isFinite(x) && x >= 0 && x <= 1));
  for (const [j, k] of ['edge', 'color'].entries()) {
    const f = pairs.map((p) => p[j]),
      b = pairs.map((p) => p[j + 2]);
    const gains = f.map((v, i) => v - b[i]);
    const m = total[k];
    equal(mean(f), m.faithful);
    equal(mean(b), m.polished);
    equal(median(gains), m.medianGain);
    assert.equal(m.wins, gains.filter((g) => g > 0).length);
    assert.equal(m.losses, gains.filter((g) => g < 0).length);
    assert.equal(m.ties, gains.filter((g) => g === 0).length);
  }
}
const synthetic = read('appearance');
const { rows, counts } = synthetic;
assert.equal(rows.length, 120);
assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
assert.equal(new Set(rows.map((r) => r.png)).size, rows.length);
for (const q of rows) {
  assert.match(q.id, /^(office|plot)-[1-9]\d*$/);
  assert.match(q.png, hash);
  assert(['manual', 'draft'].includes(q.status));
  if (q.status === 'draft') {
    for (const key of ['numbers', 'named', 'scale', 'font', 'title'])
      assert.equal(typeof q[key], 'boolean');
    assert.equal(q.font, q.family === q.fontVote);
    if (q.named) assert(q.numbers);
  } else assert(!q.faithful && !q.polished);
}
for (const [key, n] of Object.entries({
  all: 120,
  office: 72,
  plot: 48,
  column: 40,
  bar: 40,
  line: 40,
})) {
  const a = rows.filter((r) => key === 'all' || r.kind === key || r.id.startsWith(key + '-'));
  assert.equal(a.length, n);
  assert.equal(n, counts[key].total);
  const ok = a.filter((r) => r.status === 'draft');
  assert.equal(counts[key].manual, n - ok.length);
  for (const label of ['numbers', 'named', 'scale', 'font', 'title'])
    assert.equal(ok.filter((q) => q[label]).length, counts[key][label]);
  recount(
    ok.map((r) => [...r.faithful, ...r.polished]),
    counts[key],
  );
}
assert.deepEqual(
  ['returned', 'numbers', 'named', 'scale', 'font'].map((k) => counts.all[k]),
  [100, 99, 83, 99, 73],
);
assert.equal(
  rows.filter((r) => r.status === 'draft' && !['Courier New', 'Palatino Linotype'].includes(r.family))
    .length,
  82,
);
console.log('Verified 120 generated inputs and both measures on all 100 returned pairs.');
if (!process.argv.includes('--fixtures-only')) {
  const pub = read('public-appearance'),
    previous = read('roundtrip');
  assert.equal(pub.split, 'test');
  assert.equal(pub.limit, null);
  assert.equal(pub.roundtrip, previous.sha256);
  assert.match(pub.pngChain, hash);
  assert.equal(pub.rows.length, 901);
  const seen = new Set(pub.rows.map((r) => r[0]));
  assert.equal(seen.size, 901);
  const results = new Map(pub.rows.map(([id, ...scores]) => [id, scores]));
  let used = 0;
  const failed = [];
  const byId = new Map();
  for (const key of ['single', 'accent', 'group', 'line']) {
    const source = read(key);
    const expected = (source.result || source.rows).filter(
      (r) => (key !== 'line' || r.expected) && r.status !== 'manual',
    );
    const group = expected.map((r) => {
      assert(seen.delete(r.id));
      const scores = results.get(r.id);
      byId.set(r.id, r);
      const count = key === 'line' ? r.expected : key === 'group' ? r.n * r.series : r.n;
      const within = key === 'single' || key === 'accent' ? r.values?.within : r.within;
      if (r.status !== 'aligned' || within !== count) failed.push(scores);
      return scores;
    });
    if (key === 'group') {
      for (const [stacked, n, rounded] of [
        [false, 95, ['0.715', '0.960', '0.121', '0.220']],
        [true, 31, ['0.577', '0.910', '0.110', '0.319']],
      ]) {
        const subset = group.filter((_, i) => expected[i].stacked === stacked);
        assert.equal(subset.length, n);
        assert.deepEqual(
          rounded.map((_, j) => mean(subset.map((s) => s[j])).toFixed(3)),
          rounded,
        );
      }
    }
    assert.equal(group.length, previous.groups[key].checked);
    used += group.length;
    recount(group, pub.counts[key]);
  }
  assert.equal(seen.size, 0);
  assert.equal(used, 901);
  // Inspect the counterexamples, too. Good visual overlap need not imply good data.
  assert.equal(failed.length, 28);
  assert.equal(failed.filter((s) => s[1] >= 0.9).length, 21);
  const gap = byId.get('two_col_41019');
  assert.deepEqual([gap.n, gap.values.present, gap.values.sum], [10, 9, 0]);
  assert.equal(results.get(gap.id)[1].toFixed(3), '0.995');
  const name = byId.get('two_col_103324');
  assert.deepEqual(
    [name.n, name.values.present, name.values.sum, name.labelMatches, name.flagged],
    [11, 11, 0, 10, 0],
  );
  recount([...results.values()], pub.counts.all);
  console.log('Verified both visual scores for every returned public chart, including reading errors.');
}

// Same 72 charts at each output setting. Keep refusals in the denominator.
function checkQuality() {
  const q = read('quality');
  const refs = new Map(rows.filter((r) => r.id.startsWith('office-')).map((r) => [r.id, r]));
  assert.equal(refs.size, 72);
  assert.equal(q.rows.length, 432);
  assert.match(q.source, hash);
  const columns = ['numbers', 'named', 'scale', 'font'];
  assert.deepEqual(q.columns, ['id', 'width', 'format', 'sha256', 'status', ...columns]);
  const combinations = new Map();
  for (const w of [640, 1280, 1920])
    for (const fmt of ['PNG', 'JPG']) combinations.set(w + '-' + fmt, new Set());
  assert.deepEqual(Object.keys(q.counts), [...combinations.keys()]);
  for (const [id, width, fmt, digest, status, ...flags] of q.rows) {
    const ids = combinations.get(width + '-' + fmt);
    assert(ids && refs.has(id) && !ids.has(id));
    ids.add(id);
    assert.match(digest, hash);
    assert(['draft', 'manual'].includes(status));
    assert.equal(flags.length, status === 'draft' ? columns.length : 0);
    assert(flags.every((v) => typeof v === 'boolean'));
    if (flags[1]) assert(flags[0]);
    if (width === 1280 && fmt === 'PNG') {
      const r = refs.get(id);
      assert.equal(digest, r.png);
      assert.equal(status, r.status);
      if (status === 'draft')
        assert.deepEqual(
          flags,
          columns.map((k) => r[k]),
        );
    }
  }
  const guide = readFileSync(new URL('../APPEARANCE.md', import.meta.url), 'utf8');
  for (const [key, ids] of combinations) {
    assert.equal(ids.size, 72);
    const group = q.rows.filter((r) => r[1] + '-' + r[2] === key);
    const drafts = group.filter((r) => r[4] === 'draft');
    const result = { inputs: ids.size, returned: drafts.length, manual: ids.size - drafts.length };
    columns.forEach((c, i) => (result[c] = drafts.filter((r) => r[5 + i]).length));
    assert.deepEqual(q.counts[key], result);
    const row = [
      key.replace('-', ' px · ').replace('JPG', 'JPEG'),
      result.returned,
      ...columns.map((c) => result[c]),
    ];
    assert(guide.includes('| ' + row.join(' | ') + ' |'), 'Check table row ' + key);
  }
  console.log('Matched 432 direct exports to six settings, 72 original inputs and the published table.');
}
if (!process.argv.includes('--fixtures-only')) checkQuality();
