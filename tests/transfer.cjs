// Exercise both clipboard branches with a stand-in. Do not read or write
// the operator's clipboard and do not ask for browser permissions.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const output = process.env.CHART_TEST_OUTPUT;
const base = join(__dirname, '..');
const channel = process.env.BROWSER_CHANNEL || 'chrome';
async function main() {
  if (output) mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1330, height: 890 } });
    page.setDefaultTimeout(32000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('request', (req) => {
      if (/^https?:/.test(req.url())) errors.push(req.url());
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            if (window.blockWrite) throw Error('Simulate local browser setting');
            window.captured = text;
          },
        },
      });
    });
    const paste = async (id, tsv) => {
      await page.focus(id);
      const accepted = await page.locator(id).evaluate((field, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        return field.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, cancelable: true, bubbles: true })
        );
      }, tsv);
      assert.equal(accepted, false);
    };
    const shot = async (name) => {
      if (output) await page.screenshot({ path: join(output, name + '.png') });
    };
    const choose = async (id) => {
      await page.click('#also');
      await page.click(id);
    };
    const value = async (id) => await page.locator(id).inputValue();
    const mode = async (id) => await page.locator(id).locator('..').getAttribute('data-origin');
    const close = async (id) => {
      await page.click(id + ' .close');
      await page.waitForSelector(id, { state: 'hidden' });
    };
    await page.goto(pathToFileURL(join(base, 'index.html')).href);
    await page.waitForSelector('#v0-2');
    await choose('#copyExcel');
    const text = await page.evaluate(() => window.captured);
    assert.match(text, /\tRiver trail\tCanal path\r\nJan\t29\t17\r\n/);
    assert.match(text, /\r\nMar\t38\t52\r\n/);
    const desc = await mode('#v0-2');
    await paste('#v0-2', '72\t40\n65\t\n');
    assert.equal(await page.locator('#bulkRows tr').count(), 3);
    assert.equal(await page.isEnabled('#applyRange'), true);
    assert.equal(await value('#v0-2'), '38');
    await shot('check-range');
    await page.click('#applyRange');
    assert.equal(await value('#v0-2'), '72');
    assert.equal(await value('#v1-2'), '40');
    assert.equal(await value('#v1-3'), '');
    assert.equal(await mode('#v0-2'), 'manual');
    assert.equal(await mode('#v0-3'), desc);
    assert.equal(await mode('#v1-3'), 'missing');
    assert.equal(await page.textContent('#nextGap'), 'Check blank');
    await page.click('#nextGap');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'v1-3');
    assert.equal(await value('#cellOrigin'), 'missing');
    assert.equal(await value('#v1-3'), '');
    await page.click('#undo');
    assert.equal(await page.isHidden('#nextGap'), true);
    assert.equal(await value('#v0-2'), '38');
    assert.equal(await value('#v1-2'), '52');
    assert.equal(await value('#v1-3'), '41');
    assert.equal(await mode('#v0-2'), desc);
    await page.evaluate(() => {
      window.blockWrite = true;
    });
    await choose('#copyExcel');
    assert.equal(await value('#copyText'), text.replaceAll('\r', ''));
    assert.equal(
      await page
        .locator('#copyText')
        .evaluate((t) => t.selectionEnd - t.selectionStart === t.value.length),
      true
    );
    await close('#copyFallback');
    await page.waitForFunction(() => !document.getElementById('copyText').value);
    await choose('#pasteRange');
    await page.fill('#bulkText', text.replace('Mar', 'May'));
    assert.equal(await page.isDisabled('#applyRange'), true);
    assert.match(await page.textContent('#bulk .issue'), /names/);
    await page.fill('#bulkText', text.replace('\t38\t52', '\t72\t52'));
    assert.equal(await page.locator('#bulkRows tr').count(), 1);
    await page.click('#applyRange');
    assert.equal(await value('#v0-2'), '72');
    await page.click('#undo');
    await paste('#v0-2', '39\t51\t66');
    assert.equal(await page.isDisabled('#applyRange'), true);
    await page.check('#transpose');
    assert.equal(await page.isEnabled('#applyRange'), true);
    await page.fill('#bulkText', '15\t4\t=5+3');
    assert.equal(await page.isDisabled('#applyRange'), true);
    assert.equal(await page.locator('#bulkRows tr').count(), 0);
    await close('#bulk');
    assert.equal(await value('#v0-2'), '38');
    await page.setInputFiles('#imageFile', join(base, 'examples', 'access.png'));
    await page.waitForFunction(() => document.getElementById('v0-2')?.value === '56%');
    await page.click('#lang');
    await page.setViewportSize({ width: 320, height: 720 });
    await paste('#v0-2', '77%\n0');
    assert.equal(await page.isDisabled('#applyRange'), true);
    await page.fill('#bulkText', '77%\n0%\n\n');
    assert.equal(await page.locator('#bulkRows tr').count(), 3);
    assert.ok(await page.locator('#bulk').evaluate((d) => d.scrollWidth <= d.clientWidth));
    assert.equal(await page.locator('#bulkTitle').textContent(), '粘贴更正值');
    await shot('check-range-zh');
    await page.click('#applyRange');
    assert.equal(await value('#v0-2'), '77%');
    assert.equal(await value('#v0-3'), '0%');
    assert.equal(await value('#v0-4'), '');
    assert.equal(await page.textContent('#nextGap'), '查看空缺');
    await page.click('#nextGap');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'v0-4');
    await page.click('#v0-0');
    await page.click('#clearCell');
    assert.equal(await page.textContent('#nextGap'), '下一处空缺（2）');
    for (const id of ['v0-4', 'v0-0', 'v0-4']) {
      await page.click('#nextGap');
      const visibility = await page.evaluate(() => {
        const v = document.activeElement;
        const rect = v.getBoundingClientRect();
        const label = v.closest('tr').cells[0].getBoundingClientRect();
        const box = v.closest('.scroll').getBoundingClientRect();
        return [v.id, rect.left >= label.right - 1 && rect.right <= box.right + 1];
      });
      assert.deepEqual(visibility, [id, true]);
      assert.equal(await value('#' + id), '');
    }
    assert.equal(await value('#v0-3'), '0%');
    assert.notEqual(await mode('#v0-3'), 'missing');
    assert.equal(await page.textContent('#restore'), '恢复估算值 23%');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot('check-blanks-zh');
    await page.click('#restore');
    assert.equal(await value('#v0-4'), '23%');
    assert.equal(await value('#v0-3'), '0%');
    await page.click('#undo');
    assert.equal(await value('#v0-4'), '');
    await page.click('#undo');
    assert.equal(await page.textContent('#nextGap'), '查看空缺');
    await page.click('#undo');
    assert.equal(await page.isHidden('#nextGap'), true);
    assert.equal(await value('#v0-2'), '56%');
    assert.equal(await value('#v0-4'), '23%');
    assert.deepEqual(errors, []);
    console.log(
      channel,
      browser.version(),
      '· copy and fallback, exact headers, changes, transposition, blanks, percent, atomic undo, English + Chinese, zero HTTP requests.'
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
