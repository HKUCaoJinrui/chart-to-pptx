// Dataset checks for the pinned public ChartQA archive. Do not import this
// file into the reader. It is used only to establish evaluation references.
export const repeated = 'b2ba2e5aaa09239502e78abb4603e6ae69eee1f956c84b3444598e2f03f7bbba';

export function keepImage(split, digest, seen) {
  // IDs 3861 in val and 3854 in test contain exactly the same PNG bytes.
  if ((split === 'test' && digest === repeated) || seen.has(digest)) return false;
  seen.add(digest);
  return true;
}

export function matchText(value) {
  return String(value).normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function number(raw) {
  const v = String(raw).trim().replace(/^−/, '-');
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[, ]\d{3})+)(?:\.\d+)?%?$/.test(v)) return NaN;
  return parseFloat(v.replace(/[, ]/g, '')) / (v.endsWith('%') ? 100 : 1);
}

// Some tables express 20% as 20 while all observations in the annotation
// have explicit percent signs. Do not rescale unless the full vectors agree.
export function agreement(annotations, table) {
  if (!annotations.length || table.length !== annotations.length) return false;
  const sorted = (rows) => rows.map(number).sort((a, b) => a - b);
  const truth = sorted(annotations),
    data = sorted(table);
  if (!truth.every(Number.isFinite) || !data.every(Number.isFinite)) return false;
  if (truth.every((v, i) => v === data[i])) return true;
  const pct = (x) => String(x).trim().endsWith('%');
  return (
    annotations.every(pct) && table.every((s) => !pct(s)) && truth.every((v, i) => v === data[i] / 100)
  );
}

export function knownRejection(error) {
  return /Could not verify|has no observations|larger image|6 megapixels/.test(error.message);
}
