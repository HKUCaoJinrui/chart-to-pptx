import { readFileSync, writeFileSync } from 'node:fs';
import { editor } from '../skills/chart-thaw/scripts/editor.mjs';

const target = new URL('../index.html', import.meta.url);
const built = editor();
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== built)
    throw new Error('Run node tools/build-site.mjs to refresh index.html.');
} else writeFileSync(target, built);
console.log(`index.html · ${Buffer.byteLength(built)} bytes`);
