// Put the full, unmodified PowerPoint renders beside their input in the README.
// Generate them with tests/render_office.py and examples/three-looks.pptx first.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync, existsSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { createHash } = require('node:crypto');
const base = resolve(__dirname, '..');
const dir = process.argv[2];
if (!dir) throw Error('Use node tools/lookbook.cjs renders');
const dest = join(process.env.CHART_MEDIA_OUT || join(base, 'media'), 'appearances.png');
const digest = (b) => createHash('sha256').update(b).digest('hex');
const signature = digest(readFileSync(join(base, 'examples/three-looks.pptx')));
const shots = JSON.parse(readFileSync(join(dir, 'renders.json'), 'utf8')).slides.filter(
  (s) => s.file === 'three-looks.pptx',
);
assert.equal(shots.length, 3);
const originals = [readFileSync(join(base, 'examples/office-lines.png'))];
for (let i = 1; i <= 3; i++) {
  const x = shots.find((x) => x.slide === i);
  assert.equal(x.sha256, signature);
  assert.equal(x.png, 'three-looks-' + i + '.png');
  assert.equal(x.charts.length, 1);
  const bytes = readFileSync(join(dir, x.png));
  assert.equal(digest(bytes), x.digest);
  originals.push(bytes);
}
const notes = [
  ['Screenshot', 'PNG', 'The picture we started with'],
  ['Faithful', '01', 'Match the plot, colors and tick spacing'],
  ['Polished', '02', 'Use a clean layout and automatic scale'],
  ['Template', '03', 'Change the font, palette and markers'],
];
async function main() {
  assert(!existsSync(dest), 'Choose a fresh output.');
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const p = await b.newPage({
      offline: true,
      viewport: { width: 1560, height: 1150 },
      deviceScaleFactor: 1,
    });
    const tiles = notes
      .map(
        (
          [title, note, detail],
          i,
        ) => `<article><header><h2>${title}</h2><span>${i ? 'PPTX &nbsp; / &nbsp; ' + note : note}</span></header>
 <p>${detail}</p>
 <img alt="${title}" src="data:image/png;base64,${originals[i].toString('base64')}" /></article>`,
      )
      .join('');
    await p.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><style>
 *{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",Arial,sans-serif;background:#f3f6fc;color:#142342}
 main{display:grid;grid-template-columns:1fr 1fr;gap:19px;padding:24px}
 article{border-radius:19px;border:1px solid #d8e0ee;background:white;overflow:hidden;padding:28px 28px 23px}
 article:nth-child(2){border:2px solid #1b52d9;padding:27px 27px 22px}
 header{display:flex;align-items:center;justify-content:space-between;margin:0 1px 6px}
 h2,p{margin:0}h2{font-size:34px;letter-spacing:-1.15px;line-height:1.22;font-weight:640}
 article:nth-child(2) h2{color:#154bcb}
 header span{font-size:18px;font-weight:600;letter-spacing:1.1px;color:#1b52ce;background:#eef4ff;padding:5px 11px;border-radius:7px}
 article:first-child span{background:#f0f3f8;color:#526079}
 p{color:#4d607b;font-size:22px;line-height:1.26;letter-spacing:-.26px;padding-bottom:19px;border-bottom:1px solid #dbe3f1}
 img{width:100%;display:block;margin-top:20px;aspect-ratio:16/9;object-fit:contain}
 </style><main>${tiles}</main></html>`);
    await p.evaluate(async () => {
      await Promise.all([...document.images].map((i) => i.decode()));
      await document.fonts.ready;
    });
    assert(await p.evaluate(() => document.body.scrollWidth === window.innerWidth));
    const png = await p.locator('main').screenshot();
    writeFileSync(dest, png, { flag: 'wx' });
    console.log('Four real images', png.length, 'bytes', digest(png));
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
