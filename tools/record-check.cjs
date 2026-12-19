// Record the real comparison using the same practice deck a visitor opens.
// Playwright captures the browser. A pointer is added for the recording.
const { chromium } = require('playwright');
const sharp = require('sharp');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
async function main() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 1050 },
      reducedMotion: 'reduce',
      deviceScaleFactor: 1.5,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.click('#tryDeck');
    await page.click('#differencesOnly');
    const row = page.locator('.compareRow');
    const bounds = await row.boundingBox();
    const clip = {
      x: Math.floor(bounds.x) - 10,
      y: Math.floor(bounds.y) - 10,
      width: Math.ceil(bounds.width) + 20,
      height: Math.ceil(bounds.height) + 20,
    };
    const cursor = await row.evaluateHandle((el) => {
      const node = document.createElement('div');
      node.style.cssText =
        'position:fixed;top:0;left:0;pointer-events:none;z-index:10;filter:drop-shadow(0 2px 2px #10213f45)';
      node.innerHTML =
        '<svg width="21" height="24" viewBox="0 0 28 31"><path d="M2 2 24 16 15 18 21 27 16 30 10 20 4 27Z" fill="#182c47" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>';
      el.append(node);
      return node;
    });
    const frames = [],
      delays = [];
    let x = clip.x + clip.width * 0.73,
      y = clip.y + clip.height * 0.55;
    const snap = async (ms) => {
      await cursor.evaluate((el, pos) => (el.style.transform = `translate(${pos.x}px,${pos.y}px)`), {
        x,
        y,
      });
      frames.push(await page.screenshot({ clip, caret: 'hide' }));
      delays.push(ms);
    };
    const show = async (from, ms) => {
      const button = row.locator(`[data-from="${from}"]`);
      const pos = await button.boundingBox();
      const a = x,
        b = y;
      for (let n = 1; n <= 7; n++) {
        const f = (1 - Math.cos((n * Math.PI) / 7)) / 2;
        x = Math.round(a + (pos.x + pos.width * 0.73 - a) * f);
        y = Math.round(b + (pos.y + pos.height * 0.64 - b) * f);
        await page.mouse.move(x, y);
        await snap(50);
      }
      await page.mouse.click(x, y);
      if ((await button.getAttribute('aria-pressed')) !== 'true')
        throw Error('Missed source selection.');
      await page.waitForTimeout(175);
      await snap(ms);
    };
    await snap(1050);
    await show('cache', 1550);
    await show('cell', 1950);
    await show('cache', 1050);
    if (errors.length) throw new Error(errors.join(', '));
    const file = path.join(process.env.CHART_MEDIA_OUT || path.join(root, 'media'), 'check.gif');
    const info = await sharp(frames, { join: { animated: true } })
      .gif({ delay: delays, loop: 0, colours: 192, dither: 0, effort: 7, interFrameMaxError: 3 })
      .toFile(file);
    console.log({
      bytes: info.size,
      frames: frames.length,
      duration: delays.reduce((s, x) => s + x, 0),
    });
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
