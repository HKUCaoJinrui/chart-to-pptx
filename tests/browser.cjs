// Optional UI test. Supply Playwright and Chrome, or set BROWSER_CHANNEL=chromium.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const script = path.join(root, 'skills/chart-thaw/scripts');
const example = (file) => path.join(root, 'examples', file);
const run = (bin, args) =>
  execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'chart-thaw-'));
function review(name, values, image) {
  const p = path.join(tmp, name + '.html');
  run(process.execPath, [
    path.join(script, 'thaw.mjs'),
    'review',
    values,
    ...(image ? ['--image', image] : []),
    '--out',
    p,
  ]);
  return pathToFileURL(p).href;
}
async function main() {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    const page = await b.newPage({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    page.setDefaultTimeout(30000);
    const errors = [],
      network = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) network.push(req.url());
    });
    const exportFile = async (ext, base) => {
      if (ext !== 'pptx') await page.click('#also');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click(`[data-format="${ext}"]`),
      ]);
      const p = path.join(tmp, base + '.' + ext);
      await download.saveAs(p);
      return p;
    };
    const verify = async (base) => {
      const pptx = await exportFile('pptx', base),
        json = await exportFile('json', base);
      run(process.env.PYTHON || 'python', [
        '-B',
        path.join(script, 'deck.py'),
        'check',
        pptx,
        '--spec',
        json,
      ]);
      return JSON.parse(readFileSync(json, 'utf8'));
    };
    const portable = async (name, include = false) => {
      await page.click('#also');
      await page.click('#reviewBtn');
      assert.equal(await page.isChecked('#includeImage'), false);
      if (include) await page.check('#includeImage');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveReview')]);
      const file = path.join(tmp, name + '.html');
      await download.saveAs(file);
      const html = readFileSync(file, 'utf8');
      const [, data, bitmap] = html.match(/id="initial" data-chart="([^"]+)" data-image="([^"]*)"/);
      assert.equal(Boolean(bitmap), include);
      assert.equal(html.split('<script>').length, 2);
      await page.goto(pathToFileURL(file).href);
      await page.waitForSelector('#v0-0');
      assert.equal(await page.isDisabled('#undo'), true);
      return { html, data, bitmap, spec: JSON.parse(Buffer.from(data, 'base64')).spec };
    };
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.waitForSelector('#v0-2');
    for (const width of [1440, 1280, 980, 820, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 930 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok(await page.locator('#save').isVisible());
      await page.click('#lang');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.click('#lang');
    }
    for (const [width, height] of [
      [1366, 768],
      [1280, 720],
      [1280, 600],
      [1024, 720],
      [390, 844],
      [320, 676],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForSelector(width <= 810 ? '.left #tryEdit' : '.hintline #tryEdit');
      for (let lang = 0; lang < 2; lang++) {
        for (const selector of width <= 810 ? ['#tryEdit'] : ['#tryEdit', '#save']) {
          const r = await page.locator(selector).boundingBox();
          assert.ok(
            r.y >= 0 && r.y + r.height <= height + 1,
            selector + ' below screen on ' + width + ' × ' + height + ' bottom ' + (r.y + r.height),
          );
        }
        await page.click('#lang');
      }
    }
    await page.click('#tryEdit');
    assert.equal(await page.inputValue('#v0-2'), '72');
    assert.equal(await page.locator('#preview .mark.hot').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement.tagName === 'INPUT'), false);
    await page.click('#undo');
    await page.setViewportSize({ width: 1280, height: 920 });
    await page.waitForSelector('.hintline #tryEdit');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#tryEdit');
    assert.equal(await page.inputValue('#v0-2'), '72');
    assert.equal(await page.inputValue('#cellOrigin'), 'manual');
    await page.click('#restore');
    assert.equal(await page.inputValue('#v0-2'), '38');
    await page.click('#undo');
    assert.equal(await page.inputValue('#v0-2'), '72');
    await page.click('#v0-2');
    await page.selectOption('#cellOrigin', 'label');
    await page.click('#clearCell');
    assert.equal(await page.inputValue('#v0-2'), '');
    await page.click('#undo');
    const sample = await verify('corrected');
    assert.equal(sample.series[0].origins[2], 'label');
    assert.equal(sample.series[0].values[2], 72);
    assert.equal(sample.scan.traces[0][2].measured, 38);
    await page.click('#paste');
    await page.fill('#textTable', 'Month\tA\tB\n01\t0\t-3\n02\t25\t\n03\t10\t3');
    await page.selectOption('#importKind', 'scatter');
    await page.fill('#importTitle', 'Monthly counts');
    await page.click('#useTable');
    const scatter = await verify('scatter');
    assert.deepEqual(scatter.labels, [1, 2, 3]);
    assert.deepEqual(scatter.series[1].values, [-3, null, 3]);
    await page.click('#details');
    await page.fill('#title', 'A < B & C');
    await page.fill('#credit', 'Local data');
    await page.click('#useMeta');
    assert.equal((await verify('details')).title, 'A < B & C');
    await page.click('#paste');
    await page.fill('#textTable', 'Year,Sales\n1,1,2');
    await page.click('#useTable');
    assert.ok((await page.innerText('#importer .issue')).length > 0);
    await page.click('#importer .close');
    await page.setInputFiles('#imageFile', example('rides.png'));
    await page.waitForSelector('#readReceipt .checkNames');
    assert.equal(await page.inputValue('#v0-2'), '38');
    await page.click('#adjust');
    await page.waitForSelector('#trace[open]');
    await page.uncheck('#internal');
    await page.fill('#low', '');
    await page.click('#trace details summary');
    await page.fill('#edge1', '106');
    await page.fill('#edge3', '506');
    await page.fill('#digits', '0');
    await page.fill('#categories', 'Jan,Feb,Mar,Apr,May,Jun');
    await page.click('#doScan');
    assert.ok((await page.innerText('#trace .issue')).length > 0);
    await page.fill('#low', '0');
    await page.fill('#high', '100');
    await page.click('#doScan');
    await page.waitForSelector('#trace', { state: 'hidden' });
    const scan = await verify('measured');
    assert.deepEqual(scan.series[0].values, [29, 45, 38, 65, 59, 89]);
    await page.click('#adjust');
    await page.check('#internal');
    assert.equal(await page.inputValue('#low'), '');
    await page.fill('#low', '20');
    await page.fill('#high', '80');
    await page.fill('#tickLow', '426');
    await page.fill('#tickHigh', '186');
    await page.click('#doScan');
    await page.waitForSelector('#trace', { state: 'hidden' });
    const inside = await verify('interior');
    assert.deepEqual(inside.series[0].values, scan.series[0].values);
    assert.deepEqual(inside.scan.scalePixels, [426, 186]);
    await page.click('#adjust');
    assert.equal(await page.isChecked('#internal'), true);
    assert.equal(await page.inputValue('#tickLow'), '426');
    await page.click('#trace .close');
    await page.goto(review('prefilled', example('rides.json'), example('rides.png')));
    await page.waitForSelector('#v1-5');
    const checked = await verify('reviewed');
    assert.equal(checked.series[1].values[5], 58);
    assert.equal(checked.scan.sha256, JSON.parse(readFileSync(example('rides.json'))).scan.sha256);
    // A legacy review with the matching picture can recover its formatting.
    const { style: readLook, ...withoutLook } = checked;
    assert.equal(readLook.mode, 'faithful');
    assert.deepEqual(withoutLook, JSON.parse(readFileSync(example('rides.json'))));
    await page.click('#adjust');
    await page.click('#doScan');
    await page.waitForSelector('#trace', { state: 'hidden' });
    // A fresh scan should be byte-for-byte identical in both clients,
    // including all new image measurements.
    const raw = path.join(tmp, 'cli.json'),
      expected = path.join(tmp, 'cli.pptx');
    run(process.execPath, [
      path.join(script, 'thaw.mjs'),
      'scan',
      example('rides.png'),
      '--map',
      example('ticks.json'),
      '--out',
      raw,
    ]);
    run(process.execPath, [path.join(script, 'thaw.mjs'), 'build', raw, '--out', expected]);
    const fresh = await verify('fresh');
    assert.deepEqual(readFileSync(path.join(tmp, 'reviewed.pptx')), readFileSync(expected));
    assert.equal(fresh.style.mode, 'faithful');
    assert.deepEqual(fresh, JSON.parse(readFileSync(raw, 'utf8')));
    assert.deepEqual(readFileSync(path.join(tmp, 'fresh.pptx')), readFileSync(expected));
    await page.click('#lang');
    await page.click('#guideBtn');
    await page.click('#information .close');
    await page.fill('#v0-2', '71');
    await page.press('#v0-2', 'Enter');
    const picture = await portable('review-picture', true);
    assert.equal(await page.getAttribute('html', 'lang'), 'zh-Hans');
    assert.equal(picture.spec.series[0].values[2], 71);
    assert.equal(picture.spec.series[0].origins[2], 'manual');
    assert.equal(picture.spec.scan.traces[0][2].measured, 38);
    assert.equal(await page.isVisible('#adjust'), true);
    await page.click('#also');
    await page.click('#compareBtn');
    const [comparison] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#saveComparison'),
    ]);
    const pair = path.join(tmp, 'side-by-side.pptx');
    await comparison.saveAs(pair);
    const spec = path.join(tmp, 'side-by-side.json');
    writeFileSync(spec, JSON.stringify(picture.spec));
    const deck = ['-B', path.join(script, 'deck.py')];
    const py = process.env.PYTHON || 'python';
    run(py, [...deck, 'check', pair, '--spec', spec]);
    assert.deepEqual(
      JSON.parse(run(py, [...deck, 'list', pair])).map((r) => r.kind),
      ['picture', 'native chart'],
    );
    await page.click('#v0-2');
    await page.click('#restore');
    assert.equal(await page.inputValue('#v0-2'), '38');
    const plain = await portable('review-table');
    assert.ok(!plain.html.includes(picture.bitmap) && !plain.html.includes(picture.data));
    assert.equal(plain.spec.scan, undefined);
    assert.equal(await page.isVisible('#adjust'), false);
    assert.equal(await page.isVisible('#compareBtn'), false);
    assert.equal((await verify('portable-review')).series[0].values[2], 38);
    const again = await portable('review-again');
    assert.equal(plain.html, again.html);
    const title = '</script><img src=x onerror=alert(1)>';
    const input = path.join(tmp, 'title.json');
    writeFileSync(input, JSON.stringify({ ...checked, title }));
    await page.goto(review('safe-text', input));
    await page.waitForSelector('#v0-0');
    assert.equal((await verify('special')).title, title);
    assert.equal((await portable('review-special')).spec.title, title);
    assert.equal(await page.locator('img').count(), 0);
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
    console.log(
      'OK · 7 widths, both languages, chart edits, undo, table import, image tracing, offline review and native exports. No HTTP requests.',
    );
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
