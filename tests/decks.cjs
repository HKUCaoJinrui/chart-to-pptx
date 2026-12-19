// Optional end-to-end checks. Supply Playwright and Chrome or set BROWSER_CHANNEL=chromium.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { deflateRawSync } = require('node:zlib');
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'chart-thaw-decks-'));
const root = path.resolve(__dirname, '..');
const scripts = path.join(root, 'skills/chart-thaw/scripts');
const example = (file) => path.join(root, 'examples', file);
const sample = example('try-me.pptx');
const python = process.env.PYTHON || 'python';
const deck = (...args) =>
  JSON.parse(
    execFileSync(python, ['-B', path.join(scripts, 'deck.py'), ...args.map(String)], {
      encoding: 'utf8',
    })
  );
const bytes = (file) => fs.readFileSync(file);
const moduleAt = (file) => import(pathToFileURL(path.join(scripts, file)).href);
async function inputs() {
  const { presentationParts } = await moduleAt('office.mjs');
  const { zip, crc32 } = await moduleAt('zip.mjs');
  const { R } = await moduleAt('ooxml.mjs');
  const spec = JSON.parse(fs.readFileSync(example('rides.json'), 'utf8'));
  spec.labels[0] = '<img src="https://example.invalid/image">';
  spec.title = 'A & B < C';
  const files = presentationParts(spec);
  const chart = 'ppt/charts/chart1.xml',
    book = 'ppt/embeddings/Data.xlsx',
    rel = 'ppt/charts/_rels/chart1.xml.rels';
  const results = {};
  function fixture(label, parts, corrupt = false) {
    const buffers = {},
      marked = new WeakMap();
    for (const [name, raw] of Object.entries(parts)) {
      const data = Buffer.from(raw);
      buffers[name] = data;
      marked.set(data, { compressed: deflateRawSync(data), checksum: crc32(data) });
    }
    const bytes = zip(buffers, marked);
    if (corrupt) bytes[58] ^= 24;
    fs.writeFileSync((results[label] = path.join(tmp, label + '.pptx')), bytes);
  }
  fixture('cacheless', {
    ...files,
    [chart]: files[chart].replace(/<c:(?:str|num)Cache>[\s\S]*?<\/c:(?:str|num)Cache>/g, ''),
  });
  fixture('corrupt', files, true);
  fixture('active', { ...files, 'ppt/vbaProject.bin': 'No code' });
  fixture('unsupported', {
    ...files,
    [chart]: files[chart].replace('val="clustered"', 'val="unsupported"'),
  });
  const missing = { ...files };
  delete missing[book];
  const linked = {
    ...missing,
    [rel]: files[rel]
      .replace('/package"', '/oleObject"')
      .replace(
        'Target="../embeddings/Data.xlsx"',
        'TargetMode="External" Target="https://workbook.invalid/never-download.xlsx"'
      ),
  };
  fixture('linked', linked);
  for (const [name, system, stacked, kind] of [
    ['oldCalendar', 1904, false, 'line'],
    ['shares', 1900, 'percent', 'column'],
  ]) {
    const data = presentationParts({
      title: 'Test dates',
      axis: 'Day',
      kind,
      stacked,
      source: 'Fictional numbers',
      labels: ['2024-02-28', '2024-02-29', '2024-03-10'],
      dates: { system, scale: stacked ? 'category' : 'calendar' },
      series: [
        { name: 'A', values: [12, 0, 9], origin: 'source' },
        { name: 'B', values: [3, 5, 12], origin: 'source' },
      ],
    });
    delete data[book];
    fixture(name, data);
  }
  const batch = { ...missing };
  const slide = 'ppt/slides/slide1.xml',
    rels = 'ppt/slides/_rels/slide1.xml.rels';
  const frame = files[slide].match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/)[0];
  function add(id, num) {
    batch[slide] = batch[slide].replace(
      '</p:spTree>',
      frame.replace('id="4"', 'id="' + id + '"').replace('rId2', 'rId' + id) + '</p:spTree>'
    );
    batch[rels] = batch[rels].replace(
      '</Relationships>',
      `<Relationship Id="rId${id}" Type="${R}/chart" Target="../charts/chart${num}.xml"/></Relationships>`
    );
    if (num === 1) return;
    batch[chart.replace('chart1', 'chart' + num)] = files[chart];
    batch[rel.replace('chart1', 'chart' + num)] = num === 3 ? linked[rel] : missing[rel];
    batch['[Content_Types].xml'] = batch['[Content_Types].xml'].replace(
      '</Types>',
      `<Override PartName="/ppt/charts/chart${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`
    );
  }
  add(7, 2);
  add(8, 3);
  fixture('batch', batch);
  add(9, 1);
  fixture('shared', batch);
  return results;
}
async function main() {
  const cases = await inputs();
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await b.newPage({ viewport: { width: 1240, height: 936 }, acceptDownloads: true });
  page.setDefaultTimeout(14000);
  const errors = [],
    network = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) network.push(r.url());
  });
  const button = (slide, action) => `#deckList [data-slide="${slide}"] [data-action="${action}"]`;
  const save = async (sel, file) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
    const dest = path.join(tmp, file);
    await download.saveAs(dest);
    return dest;
  };
  const open = async (file) => {
    await page.setInputFiles('#deckFile', file);
    await page.waitForSelector('#deckList section, #deckPicker .issue:not(:empty)');
    assert.equal(await page.textContent('#deckPicker .issue'), '');
  };
  const close = async () => {
    await page.click('#deckPicker .close');
    await page.waitForFunction(() => document.getElementById('deckList').childElementCount === 0);
  };
  try {
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.click('#tryDeck');
    await page.waitForSelector(button(3, 'read'));
    const demo = await save('#downloadDemo', 'demo.pptx');
    assert.deepEqual(deck('diagnose', demo).counts, { missing: 1, picture: 1, disagreement: 1 });
    for (const width of [320, 390, 768, 820, 990, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.locator('#deckPicker').evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
        'dialog width ' + width
      );
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.click('#differencesOnly');
    assert.equal(await page.locator('#deckList .deckRow').count(), 1);
    assert.match(await page.innerText('.deckMismatch table'), /Data!B4/);
    assert.match(await page.innerText('.deckMismatch table'), /84\s+48/);
    assert(await page.isDisabled(button(3, 'read')));
    assert(await page.isDisabled(button(3, 'xlsx')));
    await page.click('.dataChoice [data-from=cell]');
    await page.click(button(3, 'read'));
    assert.equal(await page.inputValue('#v0-2'), '48');
    assert(!(await page.isVisible('#saveDeck')));
    await page.click('#backDeck');
    await page.click('.dataChoice [data-from=cache]');
    await page.click(button(3, 'read'));
    assert.equal(await page.inputValue('#v0-2'), '84');
    await page.click('#backDeck');
    const fresh = await save(button(1, 'repair'), 'restored.pptx');
    const xlsx = await save(button(1, 'xlsx'), 'copy.xlsx');
    const expected = path.join(tmp, 'expected.xlsx');
    deck('recover', demo, '--slide', 1, '--id', 4, '--xlsx', expected);
    assert(bytes(xlsx).equals(bytes(expected)), 'CLI and browser XLSX should agree byte for byte');
    assert.deepEqual(deck('check', fresh, '--slide', 1, '--id', 4).counts, { cache: 11, missing: 1 });
    await page.click(button(1, 'read'));
    assert.equal(await page.inputValue('#v0-1'), '0');
    assert.equal(await page.inputValue('#v0-3'), '');
    await page.click('#v0-0');
    assert.equal(await page.inputValue('#cellOrigin'), 'cache');
    await page.fill('#v0-0', '35.5');
    await page.press('#v0-0', 'Enter');
    assert.equal(await page.inputValue('#cellOrigin'), 'manual');
    await page.click('[data-kind=bar]');
    assert(await page.isDisabled('#saveDeck'));
    assert(!(await page.isVisible('#showPictureHeading')));
    await page.click('#undo');
    const edited = await save('#saveDeck', 'edited.pptx');
    assert.deepEqual(deck('check', edited, '--slide', 1, '--id', 4).counts, {
      cache: 10,
      missing: 1,
      manual: 1,
    });
    await page.click('#also');
    await page.click('#reviewBtn');
    const review = await save('#saveReview', 'review.html');
    const embedded = fs.readFileSync(review, 'utf8').match(/data-chart="([^"]+)"/)[1];
    const reviewData = JSON.parse(Buffer.from(embedded, 'base64').toString());
    assert.equal(reviewData.spec.series[0].values[0], 35.5);
    assert.deepEqual(Object.keys(reviewData).sort(), ['spec', 'zh']);
    assert(!JSON.stringify(reviewData).includes('Dock inspections'));
    await page.click('#backDeck');
    await page.click(button(2, 'trace'));
    await page.click('#trace .close');
    await page.waitForSelector(button(2, 'trace'));
    await page.click(button(2, 'trace'));
    await page.click('#doScan');
    await page.waitForSelector('#saveDeck');
    assert(await page.isVisible('#showPictureHeading'));
    assert(!(await page.isChecked('#showPictureHeading')));
    await page.check('#showPictureHeading');
    const replaced = await save('#saveDeck', 'replaced.pptx');
    assert.deepEqual(deck('check', replaced, '--slide', 2, '--id', 4).counts, { estimate: 12 });
    await open(replaced);
    const both = await save(button(1, 'repair'), 'both.pptx');
    assert.deepEqual(deck('diagnose', both).counts, { match: 2, disagreement: 1 });
    await close();
    await open(sample);
    await page.click(button(2, 'trace'));
    await page.fill('#categories', 'Jan,Feb,Mar,Apr,May,Jun');
    await page.fill('#low', '0');
    await page.fill('#high', '100');
    await page.click('#doScan');
    await page.waitForSelector('#saveDeck');
    assert.equal(await page.inputValue('#v0-2'), '38');
    assert(!(await page.isChecked('#showPictureHeading')));
    const own = await save('#saveDeck', 'own.pptx');
    assert.deepEqual(deck('check', own, '--slide', 2, '--id', 4).counts, { estimate: 12 });
    await open(cases.cacheless);
    assert.match(await page.innerText('#deckList'), /12 values from the embedded workbook/);
    await page.click(button(1, 'read'));
    assert.equal(await page.locator('#tableSource img').count(), 0);
    await page.click('#v0-0');
    assert.equal(await page.inputValue('#cellOrigin'), 'cell');
    await open(cases.linked);
    const detached = await save(button(1, 'repair'), 'detached.pptx');
    assert.equal(deck('diagnose', detached).counts.match, 1);
    await close();
    await open(cases.batch);
    const batch = await save('#batchRepair', 'batch-fixed.pptx');
    assert.deepEqual(deck('diagnose', batch).counts, { match: 2, linked: 1 });
    await close();
    await open(cases.shared);
    assert.equal(await page.locator('[data-id="4"] [data-action=repair]').count(), 0);
    await close();
    await open(cases.unsupported);
    assert.equal(await page.locator('[data-state=skipped]').count(), 1);
    await close();
    for (const name of ['oldCalendar', 'shares']) {
      await open(cases[name]);
      const data = await save(button(1, 'repair'), name + '-fixed.pptx');
      await close();
      const result = deck('diagnose', data);
      assert.deepEqual(result.counts, { match: 1 });
      assert.equal(result.objects[0].dates.system, name === 'oldCalendar' ? 1904 : 1900);
      await open(data);
      assert.equal(await page.locator('.cellsMatch').count(), 1);
      await page.click(button(1, 'read'));
      assert.match(await page.innerText('#tableSource'), /2024-02-29/);
      if (name === 'shares') assert.match(await page.innerText('#tip'), /percentage shares/);
    }
    for (const file of [cases.active, cases.corrupt]) {
      await page.setInputFiles('#deckFile', file);
      await page.waitForSelector('#deckPicker .issue:not(:empty)');
      assert.equal(await page.locator('#deckList button').count(), 0);
      await close();
    }
    await page.click('#paste');
    await page.fill('#textTable', 'Period,Rate\nMar,12.5%\nApr,20.0%');
    await page.click('#useTable');
    assert.equal(await page.inputValue('#v0-0'), '12.5%');
    await page.fill('#v0-0', '16.75');
    await page.press('#v0-0', 'Enter');
    assert.equal(await page.inputValue('#v0-0'), '16.75%');
    const pct = await save('#save', 'percentage.pptx');
    assert.equal(deck('diagnose', pct).counts.match, 1);
    const pctJSON = path.join(tmp, 'percent.json');
    deck('recover', pct, '--slide', 1, '--id', 4, '--json', pctJSON);
    assert.equal(JSON.parse(fs.readFileSync(pctJSON, 'utf8')).series[0].values[0], 0.1675);
    await page.click('#lang');
    await page.setViewportSize({ width: 320, height: 750 });
    await page.click('#tryDeck');
    await page.waitForSelector(button(3, 'read'));
    assert.match(await page.innerText('#deckList'), /恢复编辑数据/);
    assert(await page.locator('#deckPicker').evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
    await page.click(button(1, 'read'));
    await page.waitForSelector('#saveDeck');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
    console.log(
      'OK · Deck repair, batch, chart / cell differences, linked and embedded sources, pictures, review privacy, percentages, both languages, 7 widths, zero HTTP requests.'
    );
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
