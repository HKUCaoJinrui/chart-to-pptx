function whiteSheet(w, h) {
  const el = deckEl('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  return ctx;
}
function accessPicture() {
  const ctx = whiteSheet(1200, 610);
  ctx.fillStyle = '#19253c';
  ctx.font = 'bold 33px Arial';
  ctx.fillText('Step-free access by mode', 60, 62);
  ctx.font = '24px Arial';
  ctx.textAlign = 'center';
  for (let i = 0; i <= 5; i++) {
    const x = 210 + i * 162;
    ctx.fillStyle = '#dae1eb';
    ctx.fillRect(x, 99, 2, 411);
    ctx.fillStyle = '#526175';
    ctx.fillText(20 * i + '%', x, 551);
  }
  ['Train', 'Tram', 'Ferry', 'Bus', 'Metro'].forEach((s, i) => {
    const y = 144 + i * 80,
      value = [85, 72, 56, 41, 23][i],
      width = Math.round(value * 8.1);
    ctx.fillStyle = '#07856e';
    ctx.fillRect(210, y - 24, width, 48);
    ctx.fillStyle = '#3a4861';
    ctx.textAlign = 'right';
    ctx.fillText(s, 185, y + 8);
    ctx.textAlign = 'left';
    ctx.fillText(value + '%', 223 + width, y + 8);
  });
  return ctx.canvas;
}
function paperPractice() {
  const ctx = whiteSheet(1460, 1050);
  ctx.fillStyle = '#4b586f';
  ctx.font = '600 18px Arial';
  ctx.fillText('FIELD METHODS     /     EXAMPLE DATA', 70, 56);
  ctx.textAlign = 'right';
  ctx.fillText('04', 1390, 56);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18263b';
  ctx.fillRect(70, 78, 1320, 2);
  ctx.font = 'bold 43px Georgia';
  ctx.fillText('How wide should the sampling interval be?', 70, 147);
  ctx.font = '25px Georgia';
  ctx.fillStyle = '#415167';
  ctx.fillText(
    'The test uses two synthetic signals. Each point represents one observation at a whole minute.',
    70,
    203,
  );
  ctx.fillText(
    'The first signal rises steadily. The second reaches its highest value after three minutes.',
    70,
    240,
  );
  for (const [j, values] of [
    [16, 28, 42, 66, 72, 88],
    [42, 60, 72, 86, 58, 36],
  ].entries()) {
    const left = 144 + 674 * j,
      top = 372;
    ctx.textAlign = 'left';
    ctx.font = 'bold 25px Arial';
    ctx.fillStyle = '#19253c';
    ctx.fillText(j ? 'B    Pulse' : 'A    Slow rise', left - 58, 319);
    ctx.font = '22px Arial';
    for (let i = 0; i <= 5; i++) {
      const y = top + 64 * (5 - i),
        x = left + i * 102;
      ctx.fillStyle = '#c5ccd8';
      ctx.fillRect(left, y, 511, 2);
      ctx.fillStyle = '#3b485f';
      ctx.textAlign = 'right';
      ctx.fillText((i * 20).toString(), left - 16, y + 8);
      ctx.textAlign = 'center';
      ctx.fillText(i.toString(), x, 730);
    }
    ctx.fillStyle = ctx.strokeStyle = j ? '#cb5214' : '#2459dd';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    values.forEach((v, i) => ctx.lineTo(left + 102 * i, top + 321 - 3.2 * v));
    ctx.stroke();
    values.forEach((v, i) => {
      ctx.beginPath();
      ctx.arc(left + 102 * i, top + 321 - 3.2 * v, 8, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.font = '20px Arial';
    ctx.fillStyle = '#415167';
    ctx.fillText('Minutes', left + 255, 775);
  }
  ctx.textAlign = 'left';
  ctx.font = 'bold 25px Georgia';
  ctx.fillStyle = '#18263b';
  ctx.fillText('Figure 2. Response by sampling time', 70, 854);
  ctx.font = '24px Georgia';
  ctx.fillStyle = '#415167';
  ctx.fillText(
    'Both panels show signal strength in arbitrary units. Values between the markers are interpolated.',
    70,
    897,
  );
  ctx.fillRect(70, 950, 1320, 1);
  ctx.font = '20px Arial';
  ctx.fillText(
    'Fictional example for learning to read figures. No research findings are shown.',
    70,
    998,
  );
  return {
    canvas: ctx.canvas,
    name: 'Figure 2',
    citation: 'Field Methods example, page 4, figure 2 · synthetic',
    crop: [61, 339, 700, 791],
  };
}
const demoBytes = async (canvas) =>
  new Uint8Array(
    await (await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))).arrayBuffer(),
  );
async function sampleBatch() {
  const bytes = twoPictures(
    ...(await Promise.all([sampleImage().canvas, accessPicture()].map(demoBytes))),
  );
  if (document.querySelector('dialog[open]')) return;
  const file = new File([bytes], 'two-pictures.pptx', { type: deckMIME });
  const deck = await inspectDeck(file);
  deck.file = file;
  if (!document.querySelector('dialog[open]')) await reviewPictures(deck);
}
function quickRead() {
  const asset = { canvas: accessPicture(), name: 'access.png', sample: true };
  try {
    // The reader sees only the pixels. The sample supplies the caption.
    const s = styledRead(imagePixels(asset.canvas), {
      title: 'Step-free access by mode',
      source: 'Illustrative data · transport survey',
    });
    applyReading(s, { canvas: asset.canvas, name: asset.name, sample: true });
  } catch (e) {
    beginTrace({ canvas: asset.canvas, name: asset.name });
    issue('trace', e.message);
  }
}
