// Use the editor's actual PNG input and SVG preview for the repository card.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const root = resolve(__dirname, '..');
async function draw() {
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || 'chrome',
  });
  try {
    const p = await browser.newPage({
      offline: true,
      viewport: { width: 1360, height: 1140 },
      reducedMotion: 'reduce',
    });
    await p.goto(pathToFileURL(join(root, 'index.html')).href);
    const buffer = readFileSync(join(root, 'examples/rides.png'));
    await p.setInputFiles('#imageFile', {
      name: 'Weekend trips by route.png',
      mimeType: 'image/png',
      buffer,
    });
    await p.waitForSelector('#readReceipt .checkNames');
    const before = await p.inputValue('#v0-2');
    await p.fill('#v0-2', '72');
    await p.press('#v0-2', 'Enter');
    const after = await p.inputValue('#v0-2');
    if (before !== '38' || after !== '72') throw Error('Recheck picture recognition.');
    const brand = await p.locator('.brand').innerHTML();
    const preview = await p.locator('#preview').evaluate((el) => el.outerHTML);
    const photo = 'data:image/png;base64,' + buffer.toString('base64');
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 640 } });
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8">
   <style>
   *{box-sizing:border-box}body{margin:0;color:#14233d;background:#f2f6fe;font-family:"Segoe UI",Arial,sans-serif}
   main{width:1280px;height:640px;padding:42px 61px 0;background:radial-gradient(ellipse at 87% 84%,#e3efff 8%,transparent 58%)}
   header,.brand,article section,footer{display:flex;align-items:center;justify-content:space-between}
   .brand{gap:12px;font-size:32px;letter-spacing:-1.5px;font-weight:700}
   .brand svg{width:38px;height:38px}
   .right{font-size:20px;letter-spacing:-.45px;color:#456286;font-weight:500}
   h1{font-weight:650;font-size:58px;letter-spacing:-3.1px;line-height:1.15;margin:16px 0 31px}
   em{font:italic 1.2em/1 Georgia,serif;color:#184edc}
   .pair{display:grid;grid-template-columns:1fr 1fr;gap:34px;position:relative}
   article{border:1px solid #cad8ee;border-radius:19px;background:white;overflow:hidden;box-shadow:0 15px 35px #1439850b}
   section{margin:0 23px 4px;height:65px;font-weight:630;font-size:22px;border-bottom:1px solid #e0e6f1;letter-spacing:-.5px}
   .number{font:600 18px "Segoe UI";letter-spacing:-.35px;padding:5px 12px;border-radius:6px;color:#4b607d;background:#f1f4fa}
   article+article .number{color:#144abd;background:#eaf1ff}
   #preview,img{width:calc(100% - 32px);margin:4px 16px 16px;display:block}
   #preview text{font-size:13px;fill:#475876}
   #preview .chartHeading{font-weight:650;font-size:16px;fill:#19263e}
   .arrow{position:absolute;left:calc(50% - 27px);top:43%;display:grid;place-items:center;color:white;font:35px/1 Arial;border-radius:50%;height:55px;width:55px;background:#184edc;box-shadow:0 4px 18px #133f9a30}
   footer{margin-top:20px;font-size:19px;color:#425c81;letter-spacing:-.25px}
   footer b{font-weight:600;color:#19305c}
   </style><main><header><div class="brand">${brand}</div><span class="right">Offline editor &nbsp;·&nbsp; Agent skill</span></header>
   <h1>From screenshot to <em>editable</em> PowerPoint</h1>
   <div class="pair">
   <article><section>Chart picture<span class="number">March &nbsp; ${before}</span></section><img alt="Original chart" src="${photo}"></article>
   <article><section>PowerPoint chart<span class="number">March &nbsp; ${after}</span></section>${preview}</article>
   <div class="arrow"><svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5"><path d="M4 15h21M16 6l9 9-9 9"/></svg></div>
   </div><footer><span>Keep the look. Check the numbers. Edit the data.</span><b>PPTX &nbsp;+&nbsp; Excel workbook</b></footer></main></html>`);
    await page.evaluate(() => document.fonts.ready);
    if (
      await page.evaluate(
        () =>
          document.body.scrollWidth > 1280 ||
          document.querySelector('footer').getBoundingClientRect().bottom > 627,
      )
    )
      throw Error('Preview overflow.');
    await page.screenshot({
      path: join(process.env.CHART_MEDIA_OUT || join(root, 'media'), 'preview.png'),
    });
  } finally {
    await browser.close();
  }
}
draw().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
