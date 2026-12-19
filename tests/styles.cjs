// Optional offline interaction tests. Supply Playwright and Chrome or Edge.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const output =
  process.env.CHART_TEST_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(), 'chart-thaw-style-'));
if (!fs.existsSync(output)) fs.mkdirSync(output);
const local = (name) => path.join(output, name);
const resource = (name) => path.join(root, 'examples', name);
const url = pathToFileURL(path.join(root, 'index.html')).href;
const channel = process.env.BROWSER_CHANNEL || 'chrome';
const script = path.join(root, 'skills/chart-thaw/scripts');
const cell = '#v0-2';
const hash = (x) => createHash('sha256').update(x).digest('hex');
async function run() {
  const b = await chromium.launch({ channel, headless: true });
  try {
    const page = await b.newPage({
      acceptDownloads: true,
      offline: true,
      locale: 'en-US',
      viewport: { width: 1366, height: 880 },
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(18000);
    const requests = [],
      errors = [];
    page.on('request', (r) => {
      if (/^https?:/i.test(r.url())) requests.push(r.url());
    });
    page.on('pageerror', (e) => {
      console.log('Page error:', e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const snap = async (name) => {
      if (process.env.CHART_TEST_OUTPUT) await page.screenshot({ path: local(name + '.png') });
    };
    const click = (selector) => page.click(selector);
    const select = (selector, value) => page.selectOption(selector, value);
    const val = (selector) => page.inputValue(selector);
    const open = async (hash = '') => {
      await page.goto('about:blank');
      await page.goto(url + hash);
      await page.waitForSelector(cell, { state: 'attached' });
    };
    const download = async (id, name) => {
      const dest = local(name);
      assert.ok(!fs.existsSync(dest), 'Choose a new test output directory.');
      const [dl] = await Promise.all([page.waitForEvent('download'), click(id)]);
      await dl.saveAs(dest);
      return dest;
    };
    const more = async (id, name) => {
      await click('#also');
      return download(id, name);
    };
    const snapData = async (name) =>
      JSON.parse(fs.readFileSync(await more('[data-format=json]', name + '.json')));
    const check = async (name, mode, only = true) => {
      const spec = await snapData(name);
      assert.equal(spec.style.mode, mode);
      const deck = only
        ? await more('#chartOnly', name + '.pptx')
        : await download('#save', name + '.pptx');
      const xlsx = await more('[data-format=xlsx]', name + '.xlsx');
      const report = JSON.parse(
        execFileSync(
          process.env.PYTHON || 'python',
          [
            '-B',
            '-X',
            'utf8',
            path.join(script, 'deck.py'),
            'check',
            deck,
            '--spec',
            local(name + '.json'),
          ],
          { encoding: 'utf8' },
        ),
      );
      assert.equal(report.workbookSHA256, hash(fs.readFileSync(xlsx)));
      return spec;
    };
    const layout = async (num) => {
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        'body at ' + num,
      );
      for (const key of [
        '.right .head',
        '#appearance[open]',
        '.lookGrid',
        '.lookStage',
        '.paintSettings',
      ]) {
        if (await page.locator(key).isVisible()) {
          const pair = await page.locator(key).evaluate((q) => [q.scrollWidth, q.clientWidth]);
          assert.ok(pair[0] <= pair[1] + 2, key + ' at ' + num + ': ' + pair);
        }
      }
    };
    await open();
    assert.equal(await val('#styleMode'), 'faithful');
    await snap('home');
    await click('#tryEdit');
    assert.equal(await val(cell), '72');
    const faithful = await check('source-match', 'faithful');
    assert.equal(faithful.series[0].values[2], 72);
    assert.deepEqual(faithful.style.image.scale, [0, 100, 20]);
    await click('#styleEdit');
    await snap('appearance');
    await click('#peek');
    assert.ok(await page.locator('#styleOriginal').isVisible());
    assert.ok(!(await page.locator('#stylePreview').isVisible()));
    await click('#peek');
    await select('#axisChoice', 'custom');
    await page.fill('#scaleHi', '50');
    await page.fill('#scaleStep', '0');
    await page.press('#scaleStep', 'Tab');
    assert.ok(await page.locator('#applyAppearance').isDisabled());
    await page.fill('#scaleStep', '10');
    await page.press('#scaleStep', 'Tab');
    assert.match(await page.innerText('#styleStatus'), /expanded/);
    await page.fill('#faceSelect', 'Verdana');
    await page.press('#faceSelect', 'Tab');
    await select('#styleGrid', 'dash');
    await page.fill('#styleTitle', 'March traffic');
    await page.press('#styleTitle', 'Tab');
    assert.ok(await page.isChecked('#styleHeading'));
    await page.uncheck('#styleHeading');
    await click('#applyAppearance');
    const changed = await check('custom-scale', 'faithful');
    assert.deepEqual(changed.style.override.scale, [0, 50, 10]);
    assert.equal(changed.style.override.font, 'Verdana');
    assert.equal(changed.style.override.grid, 'dash');
    assert.equal(changed.title, 'March traffic');
    assert.equal(changed.style.override.hasTitle, false);
    await click('#undo');
    assert.equal(await val(cell), '72');
    await select('#styleMode', 'polished');
    const clean = await check('clean', 'polished', false);
    assert.deepEqual(clean.series, faithful.series);
    assert.deepEqual(clean.scan, faithful.scan);
    assert.equal(clean.title, faithful.title);
    await select('#styleMode', 'template');
    assert.ok(await page.locator('#applyAppearance').isDisabled());
    await click('#demoTemplate');
    await page.waitForSelector('#templateChoice');
    assert.equal(await val('#faceSelect'), 'Georgia');
    await snap('template');
    await click('#applyAppearance');
    const picked = await check('sample-template', 'template');
    assert.equal(picked.style.template.reference, '1:4');
    assert.equal(picked.style.template.colors[0], '#087567');
    assert.deepEqual(picked.series, faithful.series);
    await click('#styleEdit');
    await page.setInputFiles('#templateFile', resource('two-pictures.pptx'));
    await page.waitForSelector('#templateChoice');
    await select('#templateChoice', '3:4');
    await click('#applyAppearance');
    const imported = await check('uploaded', 'template');
    assert.equal(imported.style.template.reference, '3:4');
    await click('#styleEdit');
    await click('#demoTemplate');
    await page.setInputFiles('#templateFile', {
      name: 'bad.pptx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('invalid'),
    });
    await page.waitForFunction(() =>
      document.getElementById('templateNote').textContent.includes('another'),
    );
    assert.ok(await page.locator('#applyAppearance').isDisabled());
    assert.ok(await page.locator('#templateChoice').isHidden());
    await page.keyboard.press('Escape');
    assert.equal(await val('#styleMode'), 'template');
    await click('#lang');
    await click('#styleEdit');
    await click('[data-look=faithful]');
    for (const [w, h] of [
      [1240, 690],
      [925, 650],
      [820, 850],
      [680, 800],
      [390, 840],
      [320, 682],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await layout(w);
      if (w === 390 || w === 320 || w === 925) await snap('narrow-' + w);
    }
    await click('#applyAppearance');
    assert.equal(await val('#styleMode'), 'faithful');
    assert.equal(await val(cell), '72');
    await page.setViewportSize({ width: 1248, height: 900 });
    await click('#lang');
    await page.setInputFiles('#imageFile', resource('office-lines.png'));
    await page.waitForFunction(
      () => document.querySelector('[data-kind=line]').getAttribute('aria-pressed') === 'true',
    );
    await click('#details');
    await page.fill('#title', 'Weekend arrivals');
    await click('#useMeta');
    const line = await check('matched-line', 'faithful');
    assert.equal(line.style.image.marker, 'none');
    assert.equal(line.style.image.centered, true);
    await snap('lines');
    await click('#styleEdit');
    await select('#styleMarker', 'star');
    assert.equal(await page.locator('#stylePreview path.mark').count(), 12);
    await select('#styleMarker', 'diamond');
    await select('#stylePlacement', 'ends');
    await select('#axisChoice', 'auto');
    await click('#applyAppearance');
    const overrides = await check('manual-line', 'faithful');
    assert.equal(overrides.style.override.marker, 'diamond');
    assert.equal(overrides.style.override.scale, 'auto');
    assert.equal(overrides.style.override.centered, false);
    await click('#styleEdit');
    await select('#legendSide', 'none');
    await click('#applyAppearance');
    await click('#details');
    assert.equal(await page.isChecked('#showLegend'), false);
    await page.check('#showLegend');
    await page.check('#showValues');
    await click('#useMeta');
    const marked = await check('labeled-line', 'faithful');
    assert.equal(marked.showValues, true);
    assert.notEqual(marked.style.override.legend, 'none');
    assert.deepEqual(marked.series, overrides.series);
    await click('#undo');
    await click('#undo');
    await click('#also');
    await click('#reviewBtn');
    const review = await download('#saveReview', 'retained.html');
    await page.goto(pathToFileURL(review).href);
    await page.waitForSelector(cell);
    const again = await snapData('review-saved');
    assert.deepEqual(again.style, overrides.style);
    await open('#batch');
    await page.waitForSelector('#pictureList[open] .picJob:nth-of-type(2) .jobStyles select');
    const row = '#pictureList .picJob:first-of-type ';
    await page.check(row + 'input[data-for-slide]');
    await select(row + '.jobStyles select', 'template');
    assert.equal(await page.isChecked(row + 'input[data-for-slide]'), false);
    await click(row + '.adjustJob');
    await click('#linkedTemplate');
    await select('#templateChoice', '3:4');
    await click('#applyAppearance');
    assert.equal(await val(row + '.jobStyles select'), 'template');
    await page.check(row + 'input[data-for-slide]');
    await page.check('#pictureList .picJob:nth-of-type(2) input[data-for-slide]');
    await snap('batch');
    await download('#planExport', 'mixed.pptx');
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log(
      channel,
      '· source match, controls, template import, one-copy conversion, data persistence and local exports. Zero HTTP requests.',
    );
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
