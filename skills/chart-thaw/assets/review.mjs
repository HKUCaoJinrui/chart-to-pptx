// The shipped shell and code do not contain a previous review's data.
const pageCode = document.currentScript.textContent;
const pageDigest = document
  .querySelector('meta[http-equiv="Content-Security-Policy"]')
  ?.content.match(/'sha256-([a-zA-Z0-9+/=]+)'/)?.[1];

async function saveComparison() {
  const button = $('saveComparison');
  button.disabled = true;
  try {
    const { canvas } = sourceData;
    const spec = current;
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    insist(png && png.size <= 32 * 1024 * 1024, t('Use a smaller image.', '请缩小图片。'));
    const bytes = new Uint8Array(await png.arrayBuffer());
    const deck = presentation(spec, { width: canvas.width, height: canvas.height, bytes });
    if (!$('comparison').open || current !== spec) return;
    saveAs(
      deck,
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'Comparison.pptx'
    );
    $('comparison').close();
    message(
      t(
        'Right-click the chart on the right and choose Edit Data.',
        '右键单击右侧图表，选择「编辑数据」。'
      )
    );
  } catch (e) {
    issue('comparison', e.message);
  } finally {
    button.disabled = false;
  }
}

function prepareReview() {
  toggleMenu(false);
  $('includeOption').hidden = !sourceData.canvas;
  $('includeImage').checked = false;
  openDialog('review');
}

function encodeReview(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function saveReview() {
  try {
    const spec = structuredClone(current);
    let image = '';
    if (sourceData.canvas && $('includeImage').checked) {
      // Encode the canvas, omitting original file metadata. Its bytes may differ from a CLI scan.
      const uri = sourceData.canvas.toDataURL('image/png');
      insist(
        uri.startsWith('data:image/png;base64,'),
        t('Could not encode this image.', '无法编码这张图片。')
      );
      image = uri.slice(uri.indexOf(',') + 1);
      insist(
        image.length < 44739244,
        t('Use a smaller image or save without it.', '请缩小图片，或不附图片。')
      );
      delete spec.scan.sha256;
    } else delete spec.scan;
    const page = fillPage(pageTemplate, pageCode, pageDigest, encodeReview({ spec, zh }), image);
    saveAs(page, 'text/html;charset=utf-8', 'ChartThaw-review.html');
    $('review').close();
    message(
      t(
        'Review ready. Open the HTML file to keep editing.',
        '复核页已保存。打开 HTML 文件即可继续编辑。'
      )
    );
  } catch (e) {
    issue('review', e.message);
  }
}
