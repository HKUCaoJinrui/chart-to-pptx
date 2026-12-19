import { readFileSync } from 'node:fs';
import { scan, suggest, initialColors } from '../skills/chart-thaw/scripts/scan.mjs';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';
const file = process.argv[2];
const config = JSON.parse(readFileSync(0, 'utf8'));
const bytes = readFileSync(file);
const image = file.endsWith('.png')
  ? decodePNG(bytes)
  : { data: bytes, width: config.width, height: config.height };
if (config.guidesOnly) {
  const hints = suggest(image, config.horizontal);
  console.log(
    JSON.stringify({
      plot: hints.plot,
      scalePixels: hints.scalePixels,
      picks: initialColors(hints.colors).map((s) => s.color),
    })
  );
} else
  try {
    const spec = scan(image, config);
    console.log(JSON.stringify({ series: spec.series.map((s) => s.values) }));
  } catch (e) {
    if (!e.message.includes('has no observations')) throw e;
    console.log(JSON.stringify({ error: e.message }));
  }
