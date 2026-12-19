// Optional browser checks. Use a clean profile and block all network access.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const root = resolve(__dirname, '..');
const scripts = join(root, 'skills/chart-thaw/scripts');
const sample = (name) => join(root, 'examples', name);
const scratch = process.env.CHART_TEST_OUTPUT || fs.mkdtempSync(join(tmpdir(), 'chart-thaw-reader-'));
if (!fs.existsSync(scratch)) fs.mkdirSync(scratch);
const file = (name) => join(scratch, name);
const local = (name) => pathToFileURL(name).href;
const run = (name, ...args) =>
  JSON.parse(
    execFileSync(
      process.env.PYTHON || 'python',
      ['-X', 'utf8', '-B', join(scripts, name + '.py'), ...args.map(String)],
      { encoding: 'utf8' }
    )
  );
const open = local(join(root, 'index.html'));
const channel = process.env.BROWSER_CHANNEL || 'chrome';
const expected = [0.85, 0.72, 0.56, 0.41, 0.23];
async function test() {
  const browser = await chromium.launch({ channel, headless: true });
  try {
    const p = await browser.newPage({
      offline: true,
      acceptDownloads: true,
      reducedMotion: 'reduce',
      viewport: { width: 1320, height: 930 },
    });
    p.setDefaultTimeout(45000);
    const errors = [],
      requests = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    p.on('request', (r) => {
      if (/^https?:/i.test(r.url())) requests.push(r.url());
    });
    const shot = async (name) => {
      if (process.env.CHART_TEST_OUTPUT) await p.screenshot({ path: file(name + '.png') });
    };
    const start = async (key) => {
      await p.goto('about:blank');
      await p.goto(open + '#' + key);
      await p.waitForSelector('#v0-0', { state: 'attached' });
    };
    const download = async (id, name) => {
      const output = file(name);
      assert.ok(!fs.existsSync(output), 'Choose a fresh output directory.');
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click(id)]);
      await dl.saveAs(output);
      return output;
    };
    const chart = async (name) => {
      await p.click('#also');
      const path = await download('[data-format=json]', name + '.json');
      const deck = await download('#save', name + '.pptx');
      run('deck', 'check', deck, '--spec', path);
      return JSON.parse(fs.readFileSync(path));
    };
    const layout = async (selector) => {
      const dims = await p.locator(selector).evaluate((el) => [el.scrollWidth, el.clientWidth]);
      assert.ok(
        dims[0] <= dims[1] + 1,
        selector + ' scrolls sideways at ' + p.viewportSize().width + 'px ' + dims
      );
    };
    const paste = async (selector, text) =>
      p.locator(selector).evaluate((el, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
        );
      }, text);
    await start('check');
    await p.waitForSelector('#deckPicker[open]');
    await p.click('#differencesOnly');
    const book = await download('#deckReport', 'all-charts.xlsx');
    assert.deepEqual(fs.readFileSync(book), fs.readFileSync(sample('deck-report.xlsx')));
    assert.ok((await p.textContent('#deckProgress')).includes('original'));
    await shot('excel-report');
    await p.click('#deckPicker .close');
    await p.click('#lang');
    // Hold the File read long enough to inspect every old action. A fast
    // local file can otherwise hide stale button handlers between opens.
    const delayNext = async () =>
      p.evaluate(() => {
        const original = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
          File.prototype.arrayBuffer = original;
          return new Promise((resolve, reject) => {
            window.finishTestRead = () => {
              delete window.finishTestRead;
              original.call(this).then(resolve, reject);
            };
          });
        };
      });
    const pending = () => p.waitForFunction(() => typeof window.finishTestRead === 'function');
    const resume = () => p.evaluate(() => window.finishTestRead());
    const cleared = async () => {
      const armed = await p.evaluate(() =>
        ['deckReport', 'readPictures', 'downloadDemo', 'batchRepair', 'differencesOnly'].filter((id) => {
          const b = document.getElementById(id);
          return !b.hidden || !b.disabled || b.onclick !== null;
        })
      );
      assert.deepEqual(armed, [], 'Previous deck commands must be disconnected.');
      assert.equal(await p.locator('#deckList > *').count(), 0);
      assert.equal(await p.textContent('#deckProgress'), '');
    };
    await delayNext();
    await p.setInputFiles('#deckFile', sample('edited.pptx'));
    await p.waitForSelector('#deckPicker[open]');
    await pending();
    await cleared();
    await resume();
    await p.waitForSelector('#deckReport:enabled');
    assert.equal((await p.innerText('#deckReport')).trim(), '导出核对表');
    const zhFile = await download('#deckReport', 'all-charts-zh.xlsx');
    run('deck', 'diagnose', sample('edited.pptx'), '--zh', '--xlsx', file('cli-zh.xlsx'));
    assert.ok(
      fs.readFileSync(zhFile).equals(fs.readFileSync(file('cli-zh.xlsx'))),
      'The report must reflect the newly opened deck.'
    );
    await p.click('#deckPicker .close');
    await p.setInputFiles('#deckFile', {
      name: 'broken.pptx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('unreadable example'),
    });
    await p.waitForSelector('#deckPicker[open] .issue:not(:empty)');
    await cleared();
    await p.click('#deckPicker .close');
    await delayNext();
    await p.setInputFiles('#deckFile', sample('try-me.pptx'));
    await pending();
    await p.click('#deckPicker .close');
    await p.setInputFiles('#deckFile', sample('edited.pptx'));
    await p.waitForSelector('#deckReport:enabled');
    await resume();
    await p.waitForFunction(() => !window.finishTestRead);
    const second = await download('#deckReport', 'reopened-zh.xlsx');
    assert.ok(
      fs.readFileSync(second).equals(fs.readFileSync(zhFile)),
      'A cancelled file must not take over the new report.'
    );
    await p.click('#deckPicker .close');
    await start('screen');
    await p.waitForSelector('#readReceipt .checkNames');
    assert.equal(await p.inputValue('#v0-2'), '56%');
    assert.match(await p.innerText('#readReceipt'), /100%/);
    await p.click('#tryEdit');
    assert.equal(await p.inputValue('#v0-2'), '92%');
    await p.click('#undo');
    assert.equal(await p.inputValue('#v0-2'), '56%');
    await p.click('#readReceipt .checkNames');
    assert.equal(await p.locator('#labelRows canvas').count(), 5);
    await shot('labels');
    const first = '#labelRows > :first-child input';
    await paste(first, 'A\nB\nC\nD\nE\nF');
    assert.ok((await p.innerText('#labelInfo')).length);
    await paste(first, 'A\tB\tC\tD\tE');
    await p.click('#applyLabels');
    assert.equal(await p.inputValue('#grid thead th:nth-child(3) input'), 'B');
    await p.click('#undo');
    assert.equal(await p.inputValue('#grid thead th:nth-child(3) input'), 'Tram');
    await p.setInputFiles('#imageFile', sample('rides.png'));
    await p.waitForSelector('#v1-5');
    await p.click('#readReceipt .checkNames');
    await p.fill(first, 'January');
    await p.click('#labelCheck .close');
    assert.equal(await p.inputValue('#grid thead th:nth-child(2) input'), 'Jan');
    await p.click('#adjust');
    await p.click('#autoTrace');
    await p.waitForSelector('#trace', { state: 'hidden' });
    assert.equal(await p.inputValue('#v0-2'), '38');
    await p.click('#readReceipt .recrop');
    await p.click('#manualPanel');
    await p.waitForSelector('#trace[open]');
    await p.click('#trace .close');
    await start('batch');
    const ready = () =>
      p.waitForFunction(() => document.querySelector('#pictureStats').textContent.includes('ready'));
    await ready();
    assert.equal(await p.locator('.picJob .readingTable').count(), 2);
    assert.equal(await p.isDisabled('#planExport'), true);
    const one = '.picJob:first-child ',
      two = '.picJob:nth-child(2) ',
      include = '.jobHeading input[type=checkbox]';
    assert.equal(await p.inputValue(one + '[aria-label="Series name 1"]'), 'River trail');
    await p.check(one + include);
    await p.fill(one + '[aria-label="Value 3 / 1"]', '72');
    assert.equal(await p.isChecked(one + include), false);
    await p.click(one + '.checkNames');
    await p.fill('#labelRows > :nth-child(3) input', 'March');
    await p.click('#applyLabels');
    assert.equal(await p.inputValue(one + '[aria-label="Label 3"]'), 'March');
    await p.check(one + include);
    const third = two + '[aria-label="Value 3 / 1"]';
    await p.fill(third, '??');
    await p.locator(two + include).click();
    assert.equal(await p.isChecked(two + include), false);
    await p.fill(third, '56%');
    await p.check(two + include);
    await shot('prepare');
    const copy = await download('#planExport', 'web-converted.pptx');
    const report = run('deck', 'check', copy, '--slide', 1, '--id', 4);
    assert.deepEqual(report.counts, { estimate: 11, manual: 1 });
    assert.deepEqual(run('deck', 'check', copy, '--slide', 2, '--id', 4).counts, { estimate: 5 });
    assert.equal(run('deck', 'check', copy, '--slide', 3, '--id', 4).counts.source, 6);
    await p.click('#planBack');
    await p.waitForSelector('#deckPicker[open]');
    await p.click('#readPictures');
    await ready();
    assert.equal(await p.inputValue(one + '[aria-label="Value 3 / 1"]'), '72');
    assert.equal(await p.isDisabled('#planExport'), true);
    await p.click('#planBack');
    await p.click('#deckPicker .close');
    await p.setInputFiles('#deckFile', sample('two-pictures.pptx'));
    await p.click('#readPictures');
    await ready();
    await p.check(two + include);
    await p.check(two + '.showTitleOnSlide');
    assert.equal(await p.isChecked(two + include), false);
    await p.fill(two + '.jobTitle', 'Q2 & Q3 <Trips>');
    await p.check(two + include);
    const subset = await download('#planExport', 'one-picture.pptx');
    const headings = JSON.parse(
      execFileSync(
        process.env.PYTHON || 'python',
        [
          '-X',
          'utf8',
          '-B',
          '-c',
          `import sys,zipfile,json,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
 print(json.dumps([[e.text for e in ET.fromstring(z.read(f)).findall('.//{*}title//{*}t')] for f in z.namelist() if f.startswith("ppt/charts/chart") and f.endswith(".xml")]))`,
          subset,
        ],
        { encoding: 'utf8' }
      )
    );
    const selected = headings.find((lines) => lines[0] === 'Q2 & Q3 <Trips>');
    assert.ok(selected, JSON.stringify(headings));
    assert.match(selected[1], /estimate/i);
    assert.deepEqual(
      run('deck', 'list', subset).map((r) => r.kind),
      ['picture', 'native chart', 'native chart']
    );
    await start('paper');
    await p.waitForSelector('#panel[open]');
    await p.click('#autoPanel');
    await p.waitForSelector('#readReceipt .recrop');
    assert.match(await p.innerText('#readReceipt'), /1,280/);
    const line = await chart('line');
    assert.equal(line.kind, 'line');
    assert.deepEqual(line.labels, ['0', '1', '2', '3', '4', '5']);
    const match = (s, ref) =>
      assert.ok(
        s.series[0].values.length === ref.length &&
          s.series[0].values.every((v, i) => Math.abs(v - ref[i]) <= 1)
      );
    match(line, [16, 28, 42, 66, 72, 88]);
    await p.click('#readReceipt .recrop');
    const box = await p.locator('#panelCanvas').boundingBox();
    const move = (x, y) =>
      p.mouse.move(box.x + (x / 1460) * box.width, box.y + (y / 1050) * box.height, { steps: 5 });
    await move(749, 337);
    await p.mouse.down();
    await move(1391, 788);
    await p.mouse.up();
    assert.ok(Math.abs(Number(await p.inputValue('#box0')) - 749) < 5);
    await p.fill('#citation', 'Field methods · B');
    await p.click('#autoPanel');
    await p.waitForSelector('#panel', { state: 'hidden' });
    const other = await chart('panel-b');
    match(other, [42, 60, 72, 86, 58, 36]);
    assert.equal(other.source, 'Field methods · B');
    if (process.env.CHECK_PDF === '1') {
      const picker = file('picker.html');
      run('paper', sample('figures.pdf'), '--page', 1, '--image', 2, '--out', picker);
      await p.goto(local(picker));
      await p.waitForSelector('#panel[open]');
      await p.click('#autoPanel');
      await p.waitForSelector('#readReceipt .checkNames');
      const panel = await chart('pdf');
      assert.deepEqual(panel.series[0].values, expected);
      assert.equal(panel.scan.paper.page, 1);
      assert.deepEqual(panel.scan.paper.selection, [0, 0, 1200, 610]);
      for (const withImage of [false, true]) {
        await p.click('#also');
        await p.click('#reviewBtn');
        assert.equal(await p.isChecked('#includeImage'), false);
        if (withImage) await p.check('#includeImage');
        const review = fs.readFileSync(
          await download('#saveReview', 'saved-' + withImage + '.html'),
          'utf8'
        );
        const [, data, bitmap] = review.match(/id="initial" data-chart="([^"]+)" data-image="([^"]*)"/);
        const embedded = JSON.parse(Buffer.from(data, 'base64'));
        assert.equal(Boolean(bitmap), withImage);
        assert.ok(!embedded.paper);
        assert.equal(!!embedded.spec.scan, withImage);
        assert.ok(!review.includes(fs.readFileSync(sample('figures.pdf')).toString('base64')));
        if (withImage) assert.equal(embedded.spec.scan.paper.page, 1);
      }
    }
    await start('screen');
    await p.waitForSelector('#readReceipt .checkNames');
    await p.setInputFiles('#imageFile', sample('thin.png'));
    await p.waitForSelector('#trace[open]');
    assert.equal(await p.isVisible('#linePlacement'), false);
    await p.selectOption('#scanKind', 'line');
    await p.selectOption('#linePlacement', 'centers');
    await p.fill('#low', '0');
    await p.fill('#high', '100');
    await p.fill('#categories', 'East, West, North, South, Central');
    if ((await p.locator('#colors .colorrow').count()) === 2)
      await p.locator('#colors .colorrow:last-child button:last-child').click();
    assert.equal(await p.locator('#colors .colorrow').count(), 1);
    await p.fill('#colors input[type=text]', 'Arrivals');
    await p.click('#trace details summary');
    await p.fill('#digits', '1');
    await p.fill('#tol', '44');
    await shot('manual-centers');
    await p.setViewportSize({ width: 320, height: 740 });
    await layout('#trace');
    await p.setViewportSize({ width: 1320, height: 930 });
    await p.click('#doScan');
    await p.waitForSelector('#trace', { state: 'hidden' });
    const thin = await chart('thin');
    assert.deepEqual(thin.scan.xPixels, [180, 372, 565, 757, 949]);
    assert.deepEqual(thin.series[0].values, [56.8, 70.9, 67.7, 30.8, 53.9]);
    assert.ok(thin.series[0].origins.every((k) => k === 'estimate'));
    await p.click('#adjust');
    await p.waitForSelector('#trace[open]');
    assert.equal(await p.inputValue('#linePlacement'), 'centers');
    await p.selectOption('#scanKind', 'bar');
    assert.equal(await p.isVisible('#linePlacement'), false);
    await p.click('#trace .close');
    for (const width of [320, 390, 820, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await start('screen');
      await p.waitForSelector('#readReceipt .checkNames');
      await layout('html');
      await p.click('#lang');
      await layout('html');
      await p.click('#readReceipt .checkNames');
      await layout('#labelCheck');
      await shot('name-' + width);
      await start('paper');
      await p.waitForSelector('#panel[open]');
      await layout('#panel');
      await start('batch');
      await ready();
      await layout('#pictureList');
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(
      'OK',
      channel,
      '· image and label edits, deck selection, two figure crops, PDF=' +
        process.env.CHECK_PDF +
        ', narrow layouts, zero web requests'
    );
  } finally {
    await browser.close();
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
