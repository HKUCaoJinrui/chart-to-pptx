// Recount the public benchmark locally. No images, network or dependencies.
// This verifies result files and their denominators. To actually rerun the
// reader and comparator on the original pictures, see BENCHMARK.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { repeated } from '../tests/corpus.mjs';

const read = (name) =>
  JSON.parse(readFileSync(new URL('../tests/' + name + '-results.json', import.meta.url)));
const add = (rows, fn) => rows.reduce((n, r) => n + fn(r), 0);
const count = (a, filter) => a.filter(filter).length;
const by = (a, key) => count(a, (r) => r.status === key);
const ids = new Set(),
  digests = new Set();
function verifyRows(output) {
  const rows = output.rows || output.result;
  assert.equal(output.split, 'test');
  const source = rows.map((x) => x.id + ' ' + x.digest).join('\n');
  assert.equal(output.manifest, createHash('sha256').update(source).digest('hex'));
  for (const { id, digest } of rows) {
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.notEqual(digest, repeated);
    assert.ok(!ids.has(id) && !digests.has(digest), 'Repeated test image ' + id);
    ids.add(id);
    digests.add(digest);
  }
  return rows;
}
function numbers(rows, key, expected) {
  const ok = rows.filter((r) => r[key]);
  for (const r of ok) {
    const q = r[key];
    assert.ok(
      q.exact >= 0 &&
        q.exact <= q.within &&
        q.within <= q.near &&
        q.near <= q.present &&
        q.present <= r.n,
    );
  }
  const sum = (prop) => add(ok, (r) => r[key][prop]);
  const present = sum('present');
  assert.deepEqual(expected, {
    aligned: ok.length,
    present,
    exact: sum('exact'),
    within: sum('within'),
    near: sum('near'),
    full: count(ok, (r) => r[key].within === r.n),
    allExact: count(ok, (r) => r[key].exact === r.n),
    mean: present ? sum('sum') / present : null,
    worst: ok.length ? Math.max(...ok.map((r) => r[key].worst)) : null,
  });
}
function bar(set, alt) {
  const rows = verifyRows(set);
  const s = set.summary;
  assert.equal(set.variant, alt ? 'varied' : 'single');
  assert.equal(s.images, rows.length);
  assert.equal(
    s.marks,
    add(rows, (r) => r.n),
  );
  for (const status of ['aligned', 'manual', 'structure', 'count'])
    assert.equal(s.counts[status], by(rows, status));
  assert.equal(
    add(Object.values(s.counts), (n) => n),
    rows.length,
  );
  for (const kind of ['column', 'bar'])
    assert.equal(
      s.byType[kind],
      count(rows, (r) => r.kind === kind),
    );
  const ok = rows.filter((r) => r.status === 'aligned');
  assert.equal(
    s.labels,
    add(ok, (r) => r.labelMatches),
  );
  assert.equal(
    s.labelsExpected,
    add(ok, (r) => r.n),
  );
  assert.equal(
    s.verbatim,
    add(ok, (r) => r.caseSensitive),
  );
  assert.equal(
    s.flagged,
    add(ok, (r) => r.flagged),
  );
  assert.equal(
    s.flaggedMisses,
    add(ok, (r) => r.flaggedMisses),
  );
  assert.equal(
    s.oneOrNoCorrections,
    count(ok, (r) => r.values.within === r.n && r.labelMatches >= r.n - 1),
  );
  assert.equal(
    s.exactWordsAndNumbers,
    count(ok, (r) => r.values.exact === r.n && r.caseSensitive === r.n),
  );
  assert.equal(
    s.complete,
    count(ok, (r) => r.values.within === r.n && r.labelMatches === r.n),
  );
  assert.ok(ok.every((r) => r.complete === (r.values.within === r.n && r.labelMatches === r.n)));
  const keys = { values: 'reading', pixels: 'geometry' };
  if (!alt) Object.assign(keys, { wpd: 'wpd', adjusted: 'wpdAdjusted' });
  const matched = rows.filter((r) => r.values && r.wpd && r.adjusted);
  for (const [k, target] of Object.entries(keys)) {
    numbers(rows, k, s[target]);
    if (!alt) numbers(matched, k, s.matched[target]);
  }
  return [s.images, s.reading.full, s.complete];
}
function multiple(rows, s) {
  const ok = rows.filter((r) => r.status === 'aligned');
  const full = ok.filter((r) => r.within === r.n * r.series);
  assert.equal(rows.length, by(rows, 'manual') + by(rows, 'structure') + by(rows, 'color') + ok.length);
  assert.ok(ok.every((r) => r.within + r.missing <= r.n * r.series && r.categories <= r.n));
  assert.deepEqual(s, {
    images: rows.length,
    manual: by(rows, 'manual'),
    structure: by(rows, 'structure'),
    color: by(rows, 'color'),
    aligned: ok.length,
    marks: add(rows, (r) => r.n * r.series),
    within: add(ok, (r) => r.within),
    missing: add(ok, (r) => r.missing),
    allNumbers: full.length,
    withCategories: count(full, (r) => r.categories === r.n),
    worst: ok.length ? Math.max(...ok.map((r) => r.worst)) : null,
  });
  return [s.images, s.allNumbers, s.withCategories];
}
function lines(set) {
  const rows = verifyRows(set),
    s = set.totals;
  const line = rows.filter((r) => r.kind === 'line'),
    pie = rows.filter((r) => r.kind === 'pie');
  assert.equal(rows.length, line.length + pie.length);
  const ref = line.filter((r) => r.expected),
    ok = ref.filter((r) => r.status === 'aligned');
  const full = ok.filter((r) => r.within === r.expected);
  assert.ok(
    ok.every(
      (r) =>
        r.within <= r.withinFive && r.withinFive + r.missing <= r.expected && r.categories <= r.expected,
    ),
  );
  assert.deepEqual(s, {
    lines: line.length,
    manual: by(line, 'manual'),
    otherKind: count(line, (r) => r.output && r.output !== 'line'),
    submittedOutsideScore: by(line, 'unscored'),
    pies: pie.length,
    pieAccepted: by(pie, 'unexpected'),
    eligible: ref.length,
    eligibleManual: by(ref, 'manual'),
    aligned: ok.length,
    points: add(ref, (r) => r.expected),
    within: add(ok, (r) => r.within),
    missing: add(ok, (r) => r.missing),
    allNumbers: full.length,
    withinFive: count(ok, (r) => r.withinFive === r.expected),
    allNumbersAndNames: count(full, (r) => r.categories === r.expected),
    worst: ok.length ? Math.max(...ok.map((r) => r.worst)) : null,
  });
  return [s.eligible, s.allNumbers, s.allNumbersAndNames];
}
const simple = bar(read('single'), false),
  varied = bar(read('accent'), true);
const group = read('group'),
  rows = verifyRows(group);
const grouped = multiple(
  rows.filter((r) => !r.stacked),
  group.totals.grouped,
);
const stacked = multiple(
  rows.filter((r) => r.stacked),
  group.totals.stacked,
);
multiple(rows, group.totals.all);
const inspection = read('reference');
assert.equal(inspection.input, group.manifest);
assert.equal(inspection.eligible, rows.length);
assert.ok(inspection.checked <= rows.length && inspection.checked >= inspection.conflicts.length);
const byId = new Map(rows.map((r) => [r.id, r]));
const disputed = new Set();
for (const item of inspection.conflicts) {
  assert.ok(!disputed.has(item.id));
  disputed.add(item.id);
  assert.equal(byId.get(item.id).series, item.series);
  assert.ok(item.conflicting >= 2 && item.conflicting <= item.series);
}
const misses = rows.filter((r) => r.status !== 'manual' && r.within !== r.n * r.series);
assert.equal(inspection.failedDespiteDraft, misses.length);
assert.equal(
  inspection.overlap,
  count(misses, (r) => disputed.has(r.id)),
);
const curves = lines(read('line'));
const generated = read('automatic'),
  byType = generated.byType;
assert.equal(generated.seed, 5721);
assert.equal(generated.runs, 4);
for (const [key, prefixes] of [
  ['charts', ['column', 'bar', 'line']],
  ['control', ['dots']],
]) {
  const total = {};
  for (const kind of prefixes)
    for (const ext of ['png', 'rgba']) {
      const row = byType[kind + '-' + ext];
      assert.equal(row.images, generated.runs * 12);
      for (const [name, n] of Object.entries(row)) total[name] = (total[name] || 0) + n;
    }
  assert.deepEqual(total, byType[key]);
}
console.log('Verified', ids.size, 'distinct ChartQA image IDs and digests in the result files.');
console.log('Eligible, every value within tolerance, and also every category name');
console.log({ simple, varied, grouped, stacked, lines: curves });

const office = read('office');
for (const [id, path] of [
  [46, 'crossing'],
  [59, 'thin'],
]) {
  const data = readFileSync(new URL('../examples/' + path + '.png', import.meta.url));
  assert.equal(createHash('sha256').update(data).digest('hex'), office.rows[id - 1].sha256);
}
assert.equal(office.rows.length, 64);
assert.equal(new Set(office.rows.map((r) => r.sha256)).size, 64);
for (const [i, row] of office.rows.entries()) {
  assert.equal(row.slide, i + 1);
  assert.equal(row.seed, 16855 + Math.floor(i / 16));
  assert.match(row.sha256, /^[a-f0-9]{64}$/);
}
for (const [name, t] of Object.entries(office.totals)) {
  const items = office.rows.filter((r) => name === 'all' || name === (r.stacked ? 'stacked' : r.kind));
  const checked = items.filter((r) => r.status === 'aligned');
  const complete = checked.filter((r) => r.within === r.series * r.n);
  const categories = complete.filter((r) => r.categories === r.n);
  assert.equal(t.images, items.length);
  assert.equal(t.manual, by(items, 'manual'));
  assert.equal(t.aligned, checked.length);
  assert.equal(t.allNumbers, complete.length);
  assert.equal(t.withCategories, categories.length);
  assert.equal(
    t.alsoLegends,
    count(categories, (r) => r.series === 1 || r.legends === r.series),
  );
  assert.equal(t.worst, checked.length ? Math.max(...checked.map((r) => r.worst)) : null);
}
const demos = read('name');
for (const key of ['original', 'extra']) {
  const { language, cases, totals } = demos[key];
  assert.equal(language, 'zh-Hans-CN');
  assert.equal(cases.length, 8);
  for (const k of ['expected', 'baseline', 'windows', 'imported', 'pdf', 'allNumbers'])
    assert.equal(
      totals[k],
      add(cases, (r) => Number(r[k] ?? 0)),
    );
}
console.log('Verified the PowerPoint, Windows and PDF example totals.');
const roundtrip = read('roundtrip');
assert.equal(roundtrip.split, 'test');
assert.equal(roundtrip.limit, null);
assert.match(roundtrip.sha256, /^[0-9a-f]{64}$/);
assert.equal(
  roundtrip.unstyledSHA256,
  'edfafc171a0fe8458b8034ea8baca84929c7eba36d0e130028c9f00de4bacdc1',
);
assert.notEqual(roundtrip.sha256, roundtrip.unstyledSHA256);
assert.equal(
  add(Object.values(roundtrip.groups), (r) => r.slots),
  10337,
);
assert.equal(
  add(Object.values(roundtrip.groups), (r) => r.gaps),
  18,
);
assert.deepEqual(Object.keys(roundtrip.groups), ['single', 'accent', 'group', 'line']);
for (const [key, record] of Object.entries(roundtrip.groups)) {
  const input = read(key);
  const eligible = (input.rows || input.result).filter((r) => key !== 'line' || r.expected);
  assert.equal(eligible.length, record.eligible);
  assert.equal(record.drafts, eligible.length - by(eligible, 'manual'));
  assert.equal(record.checked, record.drafts);
  assert.ok(record.slots >= record.checked && record.gaps >= 0 && record.gaps < record.slots);
}
console.log(
  'Verified export counts for',
  add(Object.values(roundtrip.groups), (r) => r.checked),
  'drafts.',
);
