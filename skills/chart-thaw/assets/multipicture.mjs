// Work on a deck in memory. Keep all edits local until the user selects
// which pictures to replace. Never convert the same source through a network.
let pictureSession = 0;
function automaticNote(spec) {
  const rec = spec.scan?.auto;
  if (!rec || !Array.isArray(rec.anchors) || !Array.isArray(rec.weakLabels)) return '';
  const n = spec.labels.length;
  const limits = rec.anchors.filter((q) => Number.isFinite(q?.value)).map((q) => q.value);
  const unit = typeof rec.unit === 'string' ? rec.unit : '';
  const formatted = (v) => (unit.startsWith('$') ? '$' : '') + v + unit.replace('$', '');
  const span = limits.length ? ' (' + formatted(limits[0]) + ' – ' + formatted(limits.at(-1)) + ')' : '';
  const axis =
    rec.basis === 'labels'
      ? t('scale from printed values', '由图中读数推算比例')
      : t(`${rec.anchors.length} ticks`, `${rec.anchors.length} 个刻度`);
  const low = rec.weakLabels.length
    ? t(` · ${rec.weakLabels.length} labels flagged`, ` · ${rec.weakLabels.length} 个标签待检查`)
    : '';
  const kind =
    spec.scan.method === 'line'
      ? t('x samples', '横轴采样点')
      : spec.stacked
        ? t('stacks · check totals', '组堆叠 · 核对总量')
        : t('categories', '个类别');
  const warning = rec.noisy
    ? t(' Check for faint or overlapping lines.', ' 请核对浅色或重叠的线条。')
    : '';
  const small =
    spec.scan.width <= 640
      ? t(
          ' If text is hard to read, try a fresh PNG about 1,280 pixels wide.',
          ' 如文字模糊，可从源文件重新导出宽约 1,280 像素的 PNG。',
        )
      : '';
  return (
    t(
      `${n} ${kind} · ${axis}${span}${low}. Check every label and series name.`,
      `${n} ${kind} · ${axis}${span}${low}。请逐一核对类别和系列名称。`,
    ) +
    warning +
    small
  );
}
function showAutoNote() {
  const note = $('readReceipt'),
    text = automaticNote(current);
  note.hidden = !text;
  note.replaceChildren();
  if (!text) return;
  const label = deckEl('strong', '', t('Check the reading', '请核对读数'));
  note.append(label, deckEl('span', '', text));
  if (sourceData.canvas && current.kind !== 'scatter' && !current.dates) {
    const check = deckEl('button', 'light checkNames', t('Check labels', '核对标签'));
    check.onclick = () =>
      checkNames(current, sourceData.canvas, (labels) => {
        if (labels.some((v, i) => v !== current.labels[i])) adopt({ ...current, labels });
      });
    note.append(check);
  }
  if (!sourceData.panel && sourceData.canvas && !sourceData.deck) {
    const crop = deckEl('button', 'light recrop', t('Crop figure', '裁取图表'));
    crop.onclick = () =>
      showPanel({ canvas: sourceData.canvas, name: current.title, citation: current.source });
    note.append(crop);
  }
  if (sourceData.panel) {
    const back = deckEl('button', 'light recrop', t('Change crop', '重新裁取'));
    back.onclick = () => showPanel(sourceData.panel);
    note.append(back);
  }
}
function planTable(entry, unselect) {
  const edit = entry.edited;
  const table = deckEl('table', 'readingTable');
  table.style.minWidth = Math.max(276, 138 + edit.series.length * 124) + 'px';
  const head = table.createTHead().insertRow();
  const body = table.createTBody();
  function field(v, label, set) {
    const el = deckEl('input');
    el.value = v;
    el.size = 1;
    el.title = String(v);
    el.setAttribute('aria-label', label);
    el.autocomplete = 'off';
    el.oninput = () => {
      unselect();
      el.title = el.value;
      try {
        set(el.value);
        el.setCustomValidity('');
        el.removeAttribute('aria-invalid');
      } catch (err) {
        el.setCustomValidity(err.message);
        el.setAttribute('aria-invalid', 'true');
      }
    };
    return el;
  }
  head.append(deckEl('th', '', t('Category', '类别')));
  for (const [i, s] of edit.series.entries()) {
    const th = deckEl('th');
    const sw = deckEl('i', 'inkSwatch');
    sw.style.background = chartAppearance(edit).series[i].color;
    const input = field(s.name, t('Series name ', '系列名称 ') + (i + 1), (v) => {
      s.name = plain(v, 'Series name', 80);
    });
    th.append(sw, input);
    head.append(th);
  }
  edit.labels.forEach((value, i) => {
    const tr = body.insertRow();
    const first = tr.insertCell();
    const input = field(value, t('Label ', '标签 ') + (i + 1), (v) => {
      edit.labels[i] = plain(v, 'Label', 80);
    });
    if (edit.scan.auto.weakLabels.includes(i)) input.className = 'unsure';
    first.append(input);
    edit.series.forEach((s, j) => {
      const el = field(
        displayValue(s.values[i], s) ?? '',
        t('Value', '数值') + ' ' + (i + 1) + ' / ' + (j + 1),
        (v) => {
          const next = v.trim() === '' ? null : (s.format ? parsePercent : parseNumber)(v, s.name);
          s.origins[i] =
            next === null ? 'missing' : next === edit.scan.traces[j][i].measured ? 'estimate' : 'manual';
          s.values[i] = next;
          el.classList.toggle('manual', s.origins[i] === 'manual');
        },
      );
      if (s.origins[i] === 'manual') el.classList.add('manual');
      tr.insertCell().append(el);
    });
  });
  return table;
}

async function reviewPictures(deck) {
  const scope = ++pictureSession;
  const dlg = $('pictureList'),
    picker = $('deckPicker'),
    list = $('pictureJobs'),
    save = $('planExport');
  const pictures = deck.rows.filter((r) => r.picture);
  const choices = [];
  const currentRun = () => scope === pictureSession && dlg.open;
  const drawCount = () => {
    const n = choices.filter((q) => q.selected).length;
    save.disabled = !n;
    save.textContent = n
      ? t(`Save ${n} in one copy`, `将 ${n} 张图表存为副本`)
      : t('Select pictures', '请勾选图片');
  };
  const leave = () => dlg.close();
  $('planBack').onclick = leave;
  dlg.onclose = () => {
    pictureSession++;
    list.replaceChildren();
    save.onclick = null;
    if (!document.querySelector('dialog[open]')) displayDeck(deck);
  };
  list.replaceChildren();
  drawCount();
  if (picker.open) picker.close();
  openDialog('pictureList');
  save.onclick = () => {
    try {
      issue('pictureList');
      const jobs = choices.filter((e) => e.selected);
      nudgeValidation(jobs);
      saveDeckCopy(deck, jobs);
      $('pictureStats').textContent = t(
        `Saved ${jobs.length}. Right-click a chart and choose Edit Data.`,
        `已保存 ${jobs.length} 张图表，右键选择「编辑数据」。`,
      );
    } catch (e) {
      issue('pictureList', e.message);
      dlg.querySelector('.issue').scrollIntoView({ block: 'nearest' });
    }
  };
  function nudgeValidation(items) {
    insist(items.length > 0, t('Select at least one chart.', '请至少选择一个图表。'));
    for (const job of items) {
      const bad = job.element.querySelector('input:invalid');
      if (bad) {
        bad.reportValidity();
        throw Error(slideLabel(job.row) + ' · ' + bad.validationMessage);
      }
      normalize(job.edited);
    }
  }
  for (const [i, row] of pictures.entries()) {
    if (!currentRun()) return;
    $('pictureStats').textContent = t(
      `Reading picture ${i + 1} of ${pictures.length}…`,
      `正在读取第 ${i + 1} / ${pictures.length} 张图片…`,
    );
    await new Promise((res) => setTimeout(res, 8));
    if (!currentRun()) return;
    const item = deckEl('section', 'picJob');
    const top = deckEl('div', 'jobHeading');
    top.append(deckEl('h3', '', slideLabel(row)));
    item.append(top);
    list.append(item);
    try {
      if (row.reason) throw Error(row.reason);
      const canvas = await deckPicture(deck, row);
      if (!currentRun()) return;
      const name = (safeFrameName(row.title) || t('Chart', '图表')).slice(0, 90);
      let edited = row.reviewDraft;
      if (!edited) {
        edited = styledRead(imagePixels(canvas), {
          title: name,
          source: slideLabel(row) + t(' · estimates from picture', ' · 来自图片的估算值'),
        });
        row.reviewDraft = edited;
      }
      const job = { row, edited, selected: false, element: item };
      const label = deckEl('label', 'check');
      const check = deckEl('input');
      check.type = 'checkbox';
      check.dataset.forSlide = row.slide;
      check.dataset.forObject = row.id;
      label.append(check, document.createTextNode(t('Include in copy', '在副本中替换')));
      top.append(label);
      check.onchange = () => {
        if (check.checked)
          try {
            nudgeValidation([job]);
            issue('pictureList');
          } catch (e) {
            check.checked = false;
            issue('pictureList', e.message);
          }
        job.selected = check.checked;
        item.classList.toggle('include', job.selected);
        drawCount();
      };
      const cols = deckEl('div', 'picColumns'),
        photo = deckEl('div', 'picOriginal'),
        data = deckEl('div', 'picTable');
      // Keep a small preview per picture. Read the original only on demand.
      const mini = deckEl('canvas');
      const factor = Math.min(1, 900 / canvas.width, 550 / canvas.height);
      mini.width = Math.round(canvas.width * factor);
      mini.height = Math.round(canvas.height * factor);
      mini.getContext('2d').drawImage(canvas, 0, 0, mini.width, mini.height);
      const zoom = deckEl('button', 'flat', t('Enlarge picture', '放大查看'));
      zoom.onclick = () => {
        const expanded = item.classList.toggle('expanded');
        zoom.textContent = expanded ? t('Side by side', '左右对照') : t('Enlarge picture', '放大查看');
      };
      const labels = deckEl('button', 'flat checkNames', t('Check labels', '核对标签'));
      labels.onclick = async () => {
        try {
          const full = await deckPicture(deck, row);
          if (!currentRun()) return;
          checkNames(edited, full, (names) => {
            const fields = data.querySelectorAll('.readingTable tbody tr td:first-child input');
            for (const [i, field] of fields.entries()) {
              if (names[i] === field.value) continue;
              field.value = names[i];
              field.oninput();
            }
          });
        } catch (err) {
          issue('pictureList', err.message);
        }
      };
      const buttons = deckEl('div', 'picButtons');
      buttons.append(zoom, labels);
      const modes = deckEl('div', 'jobStyles');
      const select = deckEl('select');
      const styleButton = deckEl('button', 'flat adjustJob', t('Adjust style', '调整样式'));
      assignModes(select, edited);
      const repaint = (next) => {
        edited.style = next.style;
        check.checked = false;
        check.onchange();
        assignModes(select, edited);
        const looks = chartAppearance(edited);
        const swatches = all('.inkSwatch', data);
        looks.series.forEach((s, j) => {
          if (swatches[j]) swatches[j].style.background = s.color;
        });
      };
      select.onchange = () => {
        const mode = select.value;
        assignModes(select, edited);
        chooseMode(edited, mode, { deck, row, canvas: mini }, repaint);
      };
      styleButton.onclick = () => editStyle(edited, { deck, row, canvas: mini }, repaint);
      modes.append(select, styleButton);
      buttons.append(modes);
      photo.append(mini, buttons);
      const reading = deckEl('p', 'picHelp', automaticNote(edited));
      const title = deckEl('input', 'jobTitle');
      title.title = t('Name of the chart and its workbook entry', '图表对象和工作簿中的图表名称');
      title.setAttribute('aria-label', t('Chart title', '图表标题'));
      title.value = edited.title;
      title.oninput = () => {
        check.checked = false;
        check.onchange();
        edited.title = title.value;
        title.setCustomValidity(
          title.value.trim() && title.value.length <= 96
            ? ''
            : t('Choose a short title.', '请输入简短标题。'),
        );
      };
      const nameRow = deckEl('div', 'pictureName');
      const option = deckEl('label', 'check');
      const show = deckEl('input', 'showTitleOnSlide');
      show.type = 'checkbox';
      show.checked = row.titleOnSlide === true;
      show.onchange = () => {
        row.titleOnSlide = show.checked;
        check.checked = false;
        check.onchange();
      };
      option.title = t(
        'Use this if the picture contains the only heading.',
        '图片中有标题而幻灯片上没有时，可勾选此项。',
      );
      option.append(show, document.createTextNode(t('Show title on slide', '在幻灯片上显示标题')));
      nameRow.append(title, option);
      data.append(
        nameRow,
        planTable(job, () => {
          check.checked = false;
          check.onchange();
        }),
      );
      cols.append(photo, data);
      item.append(cols, reading);
      choices.push(job);
    } catch (e) {
      top.append(deckEl('span', 'deckBadge', t('Unchanged', '保持原样')));
      item.append(deckEl('p', '', t(e.message, '无法安全读取，已跳过。可返回课件，手动检查此图片。')));
    }
  }
  if (!currentRun()) return;
  const rest = pictures.length - choices.length;
  $('pictureStats').textContent = t(
    `${choices.length} ready for review · ${rest} skipped · original deck unchanged`,
    `${choices.length} 张待核对 · 已跳过 ${rest} 张 · 原件不变`,
  );
  if (!choices.length)
    issue(
      'pictureList',
      t('Return to the deck to trace a picture manually.', '返回课件后可手动识别图片。'),
    );
}
