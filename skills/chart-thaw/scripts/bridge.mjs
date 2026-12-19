// Local stdin/stdout only. Use the same reader and writer as the web app.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { styledRead } from './image-style.mjs';
import { templateStyle } from './template-style.mjs';
import { decodePNG } from './png.mjs';
import { presentation } from './office.mjs';
import { normalize } from './model.mjs';
import { editor } from './editor.mjs';
import { deckWorkbook } from './report.mjs';

try {
  const op = process.argv[2],
    input = readFileSync(0);
  if (op === 'picture') {
    const spec = styledRead(decodePNG(input));
    spec.scan.sha256 = createHash('sha256').update(input).digest('hex');
    process.stdout.write(JSON.stringify(spec));
  } else if (op === 'reference') {
    process.stdout.write(JSON.stringify(templateStyle(JSON.parse(input.toString('utf8')))));
  } else if (op === 'fitted') {
    const { spec, width, height, caption } = JSON.parse(input.toString('utf8'));
    if (
      ![width, height].every((v) => Number.isFinite(v) && v > 0 && v < 10000) ||
      ![0, 18, 36].includes(caption)
    )
      throw Error('Invalid picture frame.');
    process.stdout.write(presentation(normalize(spec), null, { target: { width, height, caption } }));
  } else if (op === 'chart') {
    process.stdout.write(presentation(normalize(JSON.parse(input.toString('utf8')))));
  } else if (op === 'paper') {
    const payload = JSON.parse(input.toString('utf8'));
    process.stdout.write(editor(payload));
  } else if (op === 'report') {
    const { rows, chinese } = JSON.parse(input.toString('utf8'));
    process.stdout.write(deckWorkbook(rows, chinese));
  } else throw Error('Choose picture, chart, report or paper.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
