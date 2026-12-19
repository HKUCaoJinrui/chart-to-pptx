import { readFileSync, writeFileSync } from 'node:fs';
import { twoPictures } from '../skills/chart-thaw/scripts/practice.mjs';
import { rescueDeck } from '../skills/chart-thaw/scripts/sample.mjs';

const image = new URL('../examples/rides.png', import.meta.url);
const deck = new URL('../examples/try-me.pptx', import.meta.url);
const data = Buffer.from(rescueDeck(readFileSync(image)));
if (process.argv.includes('--check')) {
  if (!data.equals(readFileSync(deck)))
    throw new Error('Run node tools/build-example.mjs to update the practice deck.');
  console.log('Practice deck matches the generator.');
} else writeFileSync(deck, data);
const pairFile = new URL('../examples/two-pictures.pptx', import.meta.url);
const pair = Buffer.from(
  twoPictures(readFileSync(image), readFileSync(new URL('../examples/access.png', import.meta.url)))
);
if (process.argv.includes('--check')) {
  if (!pair.equals(readFileSync(pairFile))) throw Error('Two-picture example changed.');
  console.log('Two-picture deck matches the generator.');
} else writeFileSync(pairFile, pair);
