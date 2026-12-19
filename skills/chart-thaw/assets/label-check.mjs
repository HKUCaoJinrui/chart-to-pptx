// Local magnified label crops. Keep edits in the dialog until they are applied.
function checkNames(spec, source, apply) {
  const node = $('labelCheck'),
    list = $('labelRows'),
    save = $('applyLabels');
  const auto = spec.scan.auto,
    boxes = auto.labelBoxes;
  const inputs = [];
  list.replaceChildren();
  function showRow(label, index) {
    const cell = deckEl('div', 'labelConfirmation'),
      n = deckEl('span', '', String(index + 1));
    const image = deckEl('div', 'nameCrop');
    const box = boxes?.[index];
    const strip = auto.angle === -45 ? auto.strips?.[index] : null;
    if (
      Array.isArray(strip) &&
      strip.length === 4 &&
      strip.every(Number.isFinite) &&
      strip[2] >= 1 &&
      strip[2] <= 320 &&
      strip[3] >= 1 &&
      strip[3] <= 128 &&
      Math.abs(strip[0]) <= source.width + 320 &&
      Math.abs(strip[1]) <= source.height + 320
    ) {
      const [x, y, w, h] = strip;
      const canvas = deckEl('canvas');
      const k = Math.min(3, 580 / w, 85 / h),
        m = Math.SQRT1_2 * k;
      canvas.width = Math.ceil(w * k);
      canvas.height = Math.ceil(h * k);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(m, m, -m, m, (y - x) * m, -(x + y) * m);
      // The rectangular strip can cross the baseline at the top right.
      // Keep the tick and its label, not the bottom corner of a column.
      if (Array.isArray(box) && Number.isFinite(box[1]) && box[1] > 0 && box[1] < source.height) {
        ctx.beginPath();
        ctx.rect(0, box[1], source.width, source.height - box[1]);
        ctx.clip();
      }
      ctx.drawImage(source, 0, 0);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', t('Straightened label ', '旋正后的标签 ') + (index + 1));
      image.append(canvas);
    } else if (Array.isArray(box) && box.length === 4 && box.every(Number.isFinite)) {
      const [left, top, right, bottom] = box.map(Math.round);
      const x = Math.max(0, left - 3),
        y = Math.max(0, top - 3);
      const w = Math.min(source.width, right + 3) - x,
        h = Math.min(source.height, bottom + 3) - y;
      if (w > 0 && h > 0) {
        const canvas = deckEl('canvas');
        const k = Math.min(2, 580 / w, h < 32 ? 32 / h : 92 / h);
        canvas.width = Math.max(1, Math.round(w * k));
        canvas.height = Math.max(1, Math.round(h * k));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', t('Source for label ', '标签原图 ') + (index + 1));
        image.append(canvas);
      }
    }
    if (!image.firstChild) image.textContent = t('Check original', '请看原图');
    const field = deckEl('input');
    field.value = label;
    field.setAttribute('aria-label', t('Category ', '类别 ') + (index + 1));
    field.autocomplete = 'off';
    field.oninput = () => {
      field.classList.toggle('corrected', field.value.trim() !== spec.labels[index]);
      field.removeAttribute('aria-invalid');
      issue('labelCheck');
    };
    field.onkeydown = (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const next = inputs[index + 1];
        if (next) {
          next.focus();
          next.select();
        } else save.focus();
      }
    };
    field.onpaste = (ev) => {
      const text = ev.clipboardData?.getData('text/plain')?.replace(/\r\n?/g, '\n').replace(/\n$/, '');
      if (!text || !/[\t\n]/.test(text)) return;
      ev.preventDefault();
      const data = text.split(/[\n\t]/);
      if (
        (text.includes('\t') && text.includes('\n')) ||
        data.length + index > inputs.length ||
        data.some((x) => !x.trim() || [...x].length > 80)
      ) {
        issue(
          'labelCheck',
          t(
            'Paste one row or column with a name for each cell. Check the number of labels.',
            '请粘贴一行或一列名称，不可有空单元格，并核对数量。'
          )
        );
        return;
      }
      for (let i = 0; i < data.length; i++) {
        inputs[index + i].value = data[i].trim();
        inputs[index + i].oninput();
      }
    };
    if (auto.weakLabels?.includes(index)) {
      n.title = t('Uncertain reading', '需确认');
      cell.classList.add('weak');
    }
    inputs.push(field);
    cell.append(n, image, field);
    list.append(cell);
  }
  spec.labels.forEach(showRow);
  save.onclick = () => {
    try {
      const names = inputs.map((field, index) => {
        try {
          return plain(field.value, t('Category ', '类别 ') + (index + 1), 80);
        } catch (err) {
          field.setAttribute('aria-invalid', 'true');
          field.focus();
          throw err;
        }
      });
      apply(names);
      node.close();
    } catch (err) {
      issue('labelCheck', err.message);
    }
  };
  node.onclose = () => {
    list.replaceChildren();
    save.onclick = null;
  };
  openDialog('labelCheck');
}
