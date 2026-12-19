// Stream one export at a time to the independent Python workbook check.
// Each input is a previously scored PNG. No category or value targets enter this process.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
import { readChart } from '../skills/chart-thaw/scripts/read-chart.mjs';
import { styleFromPixels } from '../skills/chart-thaw/scripts/image-style.mjs';
import { presentation } from '../skills/chart-thaw/scripts/office.mjs';
import { workbook } from '../skills/chart-thaw/scripts/workbook.mjs';
import { pairedOutput } from './paired.mjs';

const parent = process.argv[2];
const inputs = JSON.parse(readFileSync(0, 'utf8'));
const pairs = process.argv[3] ? pairedOutput(process.argv[3]) : null;
for (const { id, digest, group } of inputs) {
  assert.match(id, /^[A-Za-z0-9_() '\-]+$/);
  const bytes = readFileSync(join(parent, id + '.png'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest);
  const image = decodePNG(bytes);
  const input = readChart(image);
  const before = JSON.stringify(input);
  const baseline = createHash('sha256').update(presentation(input)).digest('hex');
  const baselineBook = createHash('sha256').update(workbook(input)).digest('hex');
  const spec = styleFromPixels(image, input);
  const { style, ...data } = spec;
  assert.equal(style.mode, 'faithful');
  assert.equal(JSON.stringify(data), before);
  pairs?.push(spec, id, digest, group);
  const pptx = Buffer.from(presentation(spec)).toString('base64');
  const xlsx = createHash('sha256').update(workbook(spec)).digest('hex');
  const message = JSON.stringify({ id, spec, pptx, xlsx, baseline, baselineBook }) + '\n';
  if (!process.stdout.write(message)) await once(process.stdout, 'drain');
}
pairs?.finish();
