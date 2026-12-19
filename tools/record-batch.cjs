// Capture the local editor with the two-picture practice deck. The pointer
// is drawn in the same browser as the recording. No network requests.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const { statSync } = require('node:fs');
const { resolve, join } = require('node:path');
const sharp = require('sharp');
const root = resolve(__dirname, '..');

async function record() {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  const out = join(process.env.CHART_MEDIA_OUT || join(root, 'media'), 'deck.gif');
  try {
    const p = await b.newPage({
      viewport: { width: 1160, height: 1200 },
      offline: true,
      reducedMotion: 'reduce',
    });
    await p.goto(pathToFileURL(join(root, 'index.html')).href + '#batch');
    await p.waitForFunction(() => document.querySelector('#pictureStats').textContent.includes('ready'));
    const dlg = p.locator('#pictureList');
    const bounds = await dlg.boundingBox();
    const clip = {
      x: Math.floor(bounds.x),
      y: Math.floor(bounds.y),
      width: Math.ceil(bounds.width),
      height: Math.ceil(bounds.height),
    };
    const cursor = await dlg.evaluateHandle((el) => {
      const c = document.createElement('div');
      c.style.cssText =
        'position:fixed;left:0;top:0;pointer-events:none;z-index:10;filter:drop-shadow(0 2px 2px #10213f40)';
      c.innerHTML =
        '<svg width="25" height="29" viewBox="0 0 28 31"><path d="M2 2 24 16 15 18 21 27 16 30 10 20 4 27Z" fill="#182c47" stroke="white" stroke-width="2.2" stroke-linejoin="round"/></svg>';
      el.append(c);
      return c;
    });
    const frames = [],
      delays = [];
    let x = bounds.x + 320,
      y = bounds.y + 277;
    const snap = async (ms) => {
      await cursor.evaluate((c, { x, y }) => (c.style.transform = `translate(${x}px,${y}px)`), { x, y });
      frames.push(await p.screenshot({ clip, caret: 'hide' }));
      delays.push(ms);
    };
    const point = async (selector, n = 7) => {
      const startX = x,
        startY = y,
        box = await p.locator(selector).boundingBox();
      for (let j = 1; j <= n; j++) {
        const t = 0.5 - 0.5 * Math.cos((j / n) * Math.PI);
        x = Math.round(startX + (box.x + box.width * 0.48 - startX) * t);
        y = Math.round(startY + (box.y + box.height * 0.53 - startY) * t);
        await p.mouse.move(x, y);
        await snap(j === n ? 180 : 55);
      }
    };
    const march = '.picJob:first-child [aria-label="Value 3 / 1"]';
    if ((await p.inputValue(march)) !== '38') throw Error('Recheck the practice deck.');
    await snap(1000);
    await point(march);
    await p.mouse.click(x, y);
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type('72');
    await snap(700);
    for (const child of ['first-child', 'nth-child(2)']) {
      await point(`.picJob:${child} .jobHeading input[type=checkbox]`);
      await p.mouse.click(x, y);
      await snap(650);
    }
    if ((await p.innerText('#planExport')) !== 'Save 2 in one copy')
      throw Error('One of the checkboxes was not selected.');
    await point('#planExport');
    const [output] = await Promise.all([p.waitForEvent('download'), p.mouse.click(x, y)]);
    if (await output.failure()) throw Error('Download failed.');
    await snap(1750);
    await sharp(frames, { join: { animated: true } })
      .gif({ delay: delays, loop: 0, colours: 160, dither: 0, effort: 7, interFrameMaxError: 4 })
      .toFile(out);
    console.log(clip, frames.length, 'frames', statSync(out).size, 'bytes');
  } finally {
    await b.close();
  }
}
record().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
