import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
const root = process.argv[2];
// Input contains the file name and pixel dimensions only.
const batches = JSON.parse(readFileSync(0, 'utf8'));
const outputs = [];
for (const { name, width, height } of batches) {
  const raw = readFileSync(join(root, name));
  const image = name.endsWith('.png') ? decodePNG(raw) : { width, height, data: raw };
  try {
    const { kind, series, labels, scan } = readChart(image);
    outputs.push({ kind, series, labels, basis: scan.auto.basis });
  } catch (e) {
    if (!/Could not verify|has no observations|6 megapixels/.test(e.message)) throw e;
    outputs.push(null);
  }
}
console.log(JSON.stringify(outputs));
