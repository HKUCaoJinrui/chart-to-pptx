// Capture the actual local editor. The only added element is a pointer for the recording.
// Optional development dependencies: Playwright, Chrome, sharp >= 0.34.
const { chromium } = require('playwright');
const sharp = require('sharp');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { statSync, readFileSync } = require('node:fs');
const root = path.resolve(__dirname, '..');
async function record() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  const frames = [],
    delays = [];
  const out = path.join(process.env.CHART_MEDIA_OUT || path.join(root, 'media'), 'edit.gif');
  try {
    const page = await browser.newPage({
      viewport: { width: 1180, height: 1300 },
      offline: true,
      reducedMotion: 'reduce',
      deviceScaleFactor: 1,
    });
    page.on('pageerror', (e) => {
      throw e;
    });
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.setInputFiles('#imageFile', {
      name: 'Weekend trips by route.png',
      mimeType: 'image/png',
      buffer: readFileSync(path.join(root, 'examples/rides.png')),
    });
    await page.waitForSelector('#readReceipt .checkNames');
    if ((await page.inputValue('#v0-2')) !== '38') throw Error('Expected a 38 in March.');
    await page.waitForFunction(() => document.getElementById('toast').hidden);
    const rect = await page.locator('#bench').boundingBox();
    const clip = {
      x: Math.floor(rect.x) - 12,
      y: Math.floor(rect.y) - 12,
      width: Math.ceil(rect.width) + 24,
      height: Math.ceil(rect.height) + 24,
    };
    const pos = async (selector) => {
      const box = await page.locator(selector).boundingBox();
      return { x: Math.round(box.x + box.width * 0.54), y: Math.round(box.y + box.height * 0.5) };
    };
    await page.evaluate(() => {
      const cursor = document.createElement('div');
      cursor.id = 'record-pointer';
      cursor.style.cssText =
        'position:absolute;top:0;left:0;z-index:40;pointer-events:none;filter:drop-shadow(0 2px 2px #10213f60)';
      cursor.innerHTML =
        '<svg width="28" height="31" viewBox="0 0 28 31"><path d="M2 2 24 16 15 18 21 27 16 30 10 20 4 27Z" fill="#182c47" stroke="white" stroke-width="2.2" stroke-linejoin="round"/></svg>';
      document.body.append(cursor);
    });
    let x = clip.x + clip.width * 0.475,
      y = clip.y + clip.height * 0.55;
    async function capture(ms) {
      await page.evaluate(
        ({ x, y }) => {
          document.getElementById('record-pointer').style.transform = `translate(${x}px,${y}px)`;
        },
        { x, y },
      );
      frames.push(await page.screenshot({ clip, caret: 'hide' }));
      delays.push(ms);
    }
    async function glide(selector, n = 9) {
      const a = x,
        c = y,
        b = await pos(selector);
      for (let i = 1; i <= n; i++) {
        const u = (1 - Math.cos((Math.PI * i) / n)) / 2;
        x = Math.round(a + (b.x - a) * u);
        y = Math.round(c + (b.y - c) * u);
        await page.mouse.move(x, y);
        await capture(50);
      }
      delays[delays.length - 1] = 250;
    }
    await capture(1150);
    await glide('#v0-2');
    await page.mouse.click(x, y);
    await page.keyboard.press('ControlOrMeta+a');
    await capture(340);
    await page.keyboard.type('72');
    await page.keyboard.press('Enter');
    if ((await page.inputValue('#v0-2')) !== '72') throw Error('March did not change.');
    await capture(1600);
    await glide('#save', 10);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.mouse.click(x, y)]);
    if (!dl.suggestedFilename().endsWith('.pptx')) throw new Error('Missing PowerPoint export.');
    await page.waitForTimeout(220);
    await capture(1750);
    if ((await dl.failure()) !== null) throw Error('Download did not complete.');
    await sharp(frames, { join: { animated: true } })
      .gif({ delay: delays, loop: 0, colours: 192, dither: 0, effort: 7, interFrameMaxError: 4 })
      .toFile(out);
    const meta = await sharp(out, { animated: true }).metadata();
    console.log({
      bytes: statSync(out).size,
      width: meta.width,
      height: meta.pageHeight,
      frames: meta.pages,
    });
  } finally {
    await browser.close();
  }
}
record().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
