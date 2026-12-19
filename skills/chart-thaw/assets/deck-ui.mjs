const deckMIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const deckEl = (tag, cls = '', text = '') => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.textContent = text;
  return node;
};
function deckButton(label, action, primary = false) {
  const b = deckEl('button', primary ? 'primary' : '', label);
  b.onclick = async () => {
    if (!b.isConnected || !$('deckPicker').open) return;
    const active = deckSession;
    issue('deckPicker');
    b.disabled = true;
    try {
      await action();
    } catch (e) {
      if (active === deckSession && b.isConnected) deckProblem(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function deckProblem(error) {
  const d = $('deckPicker');
  if (!d.open) {
    message(error.message);
    return;
  }
  issue('deckPicker', error.message);
  d.querySelector('.issue').scrollIntoView({ block: 'nearest' });
}
function slideLabel(row) {
  return t(`Slide ${row.slide} · Object ${row.id}`, `第 ${row.slide} 页 · 对象 ${row.id}`);
}
const deckRowLabel = (row) =>
  row.reason
    ? t('Skipped', '已跳过')
    : row.picture
      ? t('Picture', '图片')
      : {
          missing: t('Workbook missing', '工作簿丢失'),
          embedded: t('Workbook inside', '已有内嵌工作簿'),
          linked: t('External link', '外部链接'),
          ambiguous: t('Check workbook', '需核对工作簿'),
        }[row.state];

function pictureSize(bytes, mime) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'image/png') return [view.getUint32(16), view.getUint32(20)];
  let i = 2;
  while (i + 8 < bytes.length && bytes[i] === 255) {
    while (bytes[i] === 255) i++;
    const tag = bytes[i++];
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(tag)) {
      return [view.getUint16(i + 5), view.getUint16(i + 3)];
    }
    const n = view.getUint16(i);
    if (n < 2 || tag === 0xda || tag === 0xd9) break;
    i += n;
  }
  throw new Error('Unsupported JPEG encoding.');
}
async function deckPicture(deck, row, mini = false) {
  const bytes = deck.parts.get(row.media);
  const [width, height] = pictureSize(bytes, row.mime);
  insist(
    width >= 24 && height >= 24 && width <= 12000 && height <= 12000 && width * height <= 16000000,
    t(
      'Use a picture between 24 and 12,000 pixels per side, up to 16 megapixels.',
      '图片每边须为 24 至 12000 像素，且不超过 1600 万像素。'
    )
  );
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: row.mime }),
    mini ? { resizeWidth: Math.min(420, width) } : {}
  );
  try {
    const canvas = deckEl('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d', { willReadFrequently: !mini }).drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

function saveDeckCopy(deck, jobs) {
  const bytes = makeDeckCopy(deck, jobs);
  const name = deck.name
    .replace(/\.pptx$/i, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .slice(0, 85);
  const suffix =
    jobs.length === 1
      ? '-s' + jobs[0].row.slide + '-' + jobs[0].row.id
      : jobs.some((q) => q.row.picture)
        ? '-pictures'
        : '-all-missing';
  saveAs(bytes, deckMIME, name + suffix + '-editable.pptx');
  const status = t(
    'Copy ready. Open it in PowerPoint and choose Edit Data. To work on another chart in that copy, open the new file.',
    '副本已生成。在 PowerPoint 中选择「编辑数据」即可修改。如需继续处理其他图表，请打开刚保存的副本。'
  );
  if ($('deckPicker').open) {
    const detail = $('deckProgress');
    detail.hidden = false;
    detail.textContent = status;
    detail.scrollIntoView({ block: 'nearest' });
  } else message(status);
}

function compareTable(row) {
  const info = deckEl('details', 'deckMismatch');
  const { count, examples } = row.changes;
  const first = examples[0];
  const firstLabel = row.spec.labels[first.row - 1] ?? first.row;
  const summary =
    first.field === 'value'
      ? t(
          `${firstLabel} · Chart ${first.chart ?? '—'} / Excel ${first.cell ?? '—'}`,
          `${firstLabel} · 图表 ${first.chart ?? '—'} / 工作簿 ${first.cell ?? '—'}`
        ) + (count > 1 ? t(` · +${count - 1} more`, ` · 另有 ${count - 1} 处差异`) : '')
      : t(
          `Chart and Excel differ in ${count} place${count === 1 ? '' : 's'}`,
          `图表与 Excel 有 ${count} 处差异`
        );
  info.append(deckEl('summary', '', summary));
  const table = deckEl('table');
  const head = table.createTHead().insertRow();
  for (const name of [t('Position', '位置'), t('Chart', '图表'), t('Excel', '工作簿')])
    head.append(deckEl('th', '', name));
  const body = table.createTBody();
  for (const change of examples) {
    const { field, series, row: i, chart, cell } = change;
    const tr = body.insertRow();
    tr.insertCell().textContent =
      field === 'series'
        ? t(`Series ${series}`, `系列 ${series}`)
        : field === 'category'
          ? t(`Label ${i}`, `标签 ${i}`)
          : row.spec.series[series - 1].name + ' · ' + (row.spec.labels[i - 1] ?? i);
    if (change.address) tr.cells[0].append(deckEl('small', 'cellReference', change.address));
    tr.insertCell().textContent = chart ?? '—';
    tr.insertCell().textContent = cell ?? '—';
  }
  info.append(table);
  if (count > examples.length)
    info.append(deckEl('p', '', t('First 12 differences shown.', '仅显示前 12 处差异。')));
  return info;
}
function showDeckRow(deck, row) {
  const section = deckEl('section', 'deckRow');
  section.dataset.slide = row.slide;
  section.dataset.id = row.id;
  section.dataset.state = row.reason ? 'skipped' : row.picture ? 'picture' : row.state;
  const badge = deckEl(
    'span',
    'deckBadge',
    row.cellAlternative ? t('Values differ', '数值有差异') : deckRowLabel(row)
  );
  const top = deckEl('div', 'deckTop');
  top.append(deckEl('span', '', slideLabel(row)), badge);
  const info = deckEl('div', 'deckBody');
  const title =
    row.spec?.title ||
    safeFrameName(row.title) ||
    t(row.picture ? 'Picture' : 'Chart', row.picture ? '图片' : '图表');
  info.append(top, deckEl('h3', '', title));
  section.append(info);
  if (row.reason) {
    info.append(deckEl('p', '', row.reason));
    return section;
  }
  const picture = deckEl('div', 'deckThumb');
  picture.setAttribute('aria-hidden', 'true');
  section.prepend(picture);
  const actions = deckEl('div', 'deckButtons');
  if (row.picture) {
    deckPicture(deck, row, true)
      .then((canvas) => picture.append(canvas))
      .catch(() => (picture.textContent = 'PNG / JPG'));
    info.append(
      deckEl(
        'p',
        '',
        t(
          'Chart in a picture? Measure the marks, check the values and replace just this picture.',
          '如果图片里有图表，可测量数据、核对数值，再替换这一张图片。'
        )
      )
    );
    const action = deckButton(
      t('Trace picture', '识别图片'),
      async () => {
        const active = deckSession;
        const canvas = await deckPicture(deck, row);
        if (active !== deckSession || !action.isConnected || !$('deckPicker').open) return;
        $('deckPicker').close();
        beginTrace({ deck, row, canvas, name: title, demoConfig: deck.demoConfig });
      },
      true
    );
    action.dataset.action = 'trace';
    actions.append(action);
  } else {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 570 290');
    previewChart(row.spec, svg, row.cellAlternative);
    picture.append(svg);
    let chosen = row.spec;
    const n = counts(chosen);
    const gap = n.missing
      ? t(` · ${n.missing} blank${n.missing === 1 ? '' : 's'}`, ` · ${n.missing} 个空缺`)
      : '';
    info.append(
      deckEl(
        'p',
        'deckReading',
        n.cell
          ? t(
              `${n.cell} values from the embedded workbook. The chart has no usable snapshot.`,
              `从内嵌工作簿读取 ${n.cell} 个数值。图表无可用保存值。`
            )
          : t(
              `${row.spec.series.length} series · ${n.cache} saved values`,
              `${row.spec.series.length} 个系列 · ${n.cache} 个图表保存值`
            ) + gap
      )
    );
    if (row.state === 'linked')
      info.append(
        deckEl(
          'p',
          'deckCaution',
          t(
            'Link unchecked. Embedding stops updates from the linked file in this copy.',
            '未访问外部链接。内嵌后，副本不再从原文件更新。'
          )
        )
      );
    if (row.cellAlternative) {
      section.classList.add('compareRow');
      const showing = deckEl('div', 'showing');
      picture.append(showing);
      info.append(compareTable(row));
      const choose = deckEl('div', 'dataChoice');
      choose.setAttribute('role', 'group');
      choose.setAttribute('aria-label', t('Choose the numbers to export', '选择导出的数值来源'));
      const show = (from) => {
        const isBook = from === 'cell';
        chosen = isBook ? row.cellAlternative : row.spec;
        showing.textContent = isBook
          ? t('Previewing Excel cells', '预览工作簿单元格')
          : t('Previewing saved chart', '预览图表保存值');
        previewChart(chosen, svg, isBook ? row.spec : row.cellAlternative);
        for (const d of row.changes.examples)
          if (d.field === 'value') {
            const mark = svg.querySelector(
              '[data-series="' + (d.series - 1) + '"][data-idx="' + (d.row - 1) + '"]'
            );
            if (mark) mark.setAttribute('fill', '#d7551a');
          }
        for (const b of choose.children) b.setAttribute('aria-pressed', String(b.dataset.from === from));
        for (const b of actions.children) b.disabled = !from;
      };
      for (const [id, name] of [
        ['cache', t('Use chart values', '使用图表保存值')],
        ['cell', t('Use Excel values', '使用工作簿值')],
      ]) {
        const button = deckEl('button', '', name);
        button.dataset.from = id;
        button.onclick = () => show(id);
        choose.append(button);
      }
      info.append(choose);
      show(null);
    } else if (row.cellsChecked)
      info.append(
        deckEl(
          'p',
          'cellsMatch',
          t('Saved values match the embedded cells.', '图表保存值与内嵌单元格一致。')
        )
      );
    else if (row.state === 'embedded' && !n.cell)
      info.append(
        deckEl(
          'p',
          '',
          t(
            'Workbook present. Its cells could not be checked against the chart.',
            '已有工作簿，无法独立核对图表和单元格。'
          )
        )
      );
    if (row.hints.some((h) => h.includes('25%')))
      info.append(
        deckEl(
          'p',
          'deckCaution',
          t('Stored as fractions. A value of 0.25 represents 25%.', '按小数读取，例如 0.25 表示 25%。')
        )
      );
    if (row.blocks.length) info.append(deckEl('p', 'deckCaution', row.blocks.join(' ')));
    if (row.spec.stacked === 'percent')
      info.append(
        deckEl(
          'p',
          '',
          t(
            'The numbers are the underlying values for a 100% stacked chart.',
            '这是百分比堆积图，表格列出原始数值。'
          )
        )
      );
    if (row.hints.some((h) => h.startsWith('Line breaks')))
      info.append(
        deckEl('p', '', t('Label line breaks become spaces.', '多行标签的换行符将转换为空格。'))
      );
    if (canRestore(row)) {
      const restore = deckButton(
        row.state === 'linked'
          ? t('Embed in copy', '在副本中内嵌')
          : t('Restore Edit Data', '恢复编辑数据'),
        () => saveDeckCopy(deck, [{ row }]),
        true
      );
      restore.dataset.action = 'repair';
      actions.append(restore);
    }
    const read = deckButton(
      t('Review values', '核对数值'),
      () => {
        $('deckPicker').close();
        adopt(chosen, { deck, row, name: chosen.title, original: chosen }, true);
        $('deckActions').scrollIntoView({ block: 'nearest' });
      },
      !canRestore(row)
    );
    read.dataset.action = 'read';
    actions.append(read);
    const xlsx = deckButton(t('Get Excel', '导出 Excel'), () =>
      saveAs(
        workbook(chosen),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        `Slide-${row.slide}-chart-${row.id}.xlsx`
      )
    );
    xlsx.dataset.action = 'xlsx';
    actions.append(xlsx);
    if (row.cellAlternative) {
      read.disabled = true;
      xlsx.disabled = true;
    }
  }
  info.append(actions);
  return section;
}

const deckCommands = ['downloadDemo', 'readPictures', 'batchRepair', 'differencesOnly', 'deckReport'];
function clearDeckPicker() {
  for (const id of deckCommands) {
    const button = $(id);
    button.hidden = true;
    button.disabled = true;
    button.onclick = null;
  }
  $('deckFilter').onchange = null;
  $('deckFilter').replaceChildren();
  $('deckFilterBox').hidden = true;
  $('deckList').replaceChildren();
  $('deckProgress').hidden = true;
  for (const id of ['deckProgress', 'deckTitle', 'deckNotice', 'deckStats']) $(id).textContent = '';
  issue('deckPicker');
}
function displayDeck(deck, active = ++deckSession) {
  clearDeckPicker();
  const dlg = $('deckPicker');
  const total = deck.rows.length;
  const charts = deck.rows.filter((row) => !row.picture).length;
  const pictures = total - charts;
  $('deckTitle').textContent = deck.name;
  $('deckStats').textContent =
    t(
      `${deck.pages} slide${deck.pages === 1 ? '' : 's'} · ${charts} chart${charts === 1 ? '' : 's'} · ${pictures} picture${pictures === 1 ? '' : 's'}`,
      `共 ${deck.pages} 页 · ${charts} 个图表 · ${pictures} 张图片`
    ) +
    (deck.hidden
      ? t(` · ${deck.hidden} nested objects skipped`, ` · 跳过 ${deck.hidden} 个嵌套对象`)
      : '');
  $('deckNotice').textContent = charts
    ? t(
        'Each download starts from this file. Saved values can be out of date. Original formulas and unplotted cells cannot be recovered.',
        '每次下载均以此文件为起点。图表保存值可能已过期，原表中的公式和未绘制单元格无法恢复。'
      )
    : t(
        'Choose a picture that contains a chart. You can adjust the reading before saving a copy.',
        '请选择包含图表的图片。保存副本前可核对并调整测量结果。'
      );
  const tools = $('readPictures');
  tools.hidden = !deck.rows.some((row) => row.picture && !row.reason);
  tools.textContent = t('Read pictures', '批量识别');
  tools.onclick = () => reviewPictures(deck).catch(deckProblem);
  $('deckReport').hidden = !charts;
  $('deckReport').title = t(
    'Save results for all top-level charts, including both sides of every difference.',
    '汇总所有顶层图表，逐项保留图表保存值和 Excel 值。'
  );
  $('deckReport').onclick = () => {
    if (active !== deckSession || !dlg.open || !charts) return;
    try {
      issue('deckPicker');
      const book = deckWorkbook(deck.rows, zh);
      saveAs(
        book,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'ChartThaw-report.xlsx'
      );
      const progress = $('deckProgress');
      progress.hidden = false;
      progress.textContent = t(
        'Exported the original deck’s results. The report includes plotted data and differences. Check before sharing.',
        '已按原文件导出核对表，其中含图表数据和差异。分享前请检查。'
      );
    } catch (e) {
      deckProblem(e);
    }
  };
  $('downloadDemo').hidden = !deck.file;
  $('downloadDemo').onclick = () => saveAs(deck.file, deckMIME, deck.file?.name || 'try-me.pptx');
  const batch = deck.rows.filter((row) => canRestore(row) && row.state === 'missing');
  $('batchRepair').hidden = batch.length < 2;
  $('batchRepair').textContent = t(
    `Restore ${batch.length} missing workbooks`,
    `恢复 ${batch.length} 个丢失的工作簿`
  );
  $('batchRepair').onclick = () => {
    try {
      saveDeckCopy(
        deck,
        batch.map((row) => ({ row }))
      );
    } catch (e) {
      deckProblem(e);
    }
  };
  $('deckProgress').hidden = true;
  const picker = $('deckFilter');
  const diffs = deck.rows.filter((row) => row.differs).length;
  const jump = $('differencesOnly');
  jump.hidden = diffs === 0;
  jump.onclick = () => {
    picker.value = picker.value === '5' ? '0' : '5';
    refresh();
    dlg.scrollTop = 0;
  };
  picker.replaceChildren(
    ...[
      t('All objects', '全部对象'),
      t('Charts', '图表'),
      t('Pictures', '图片'),
      t('Can restore', '可恢复'),
      t('Skipped', '已跳过'),
    ].map((text, i) => new Option(text, String(i)))
  );
  picker.append(new Option(t('Chart / Excel differences', '图表数据差异'), '5'));
  $('deckFilterBox').hidden = total < 5;
  function refresh() {
    const only = picker.value === '5';
    jump.setAttribute('aria-pressed', String(only));
    jump.textContent = only
      ? t('Show all objects', '显示全部对象')
      : t(
          `Review ${diffs} chart${diffs === 1 ? '' : 's'} with differences`,
          `核对 ${diffs} 个有差异的图表`
        );
    const rows = deck.rows.filter(
      (row) =>
        [true, !row.picture, row.picture, canRestore(row), Boolean(row.reason), Boolean(row.differs)][
          picker.selectedIndex
        ]
    );
    const area = $('deckList');
    area.replaceChildren();
    if (!rows.length)
      area.append(
        deckEl(
          'p',
          '',
          !total
            ? t(
                'No top-level charts or pictures found. Try opening a screenshot instead.',
                '没有找到独立图表或图片，请尝试直接打开截图。'
              )
            : t('No matching objects.', '没有匹配的对象。')
        )
      );
    let shown = 0;
    const more = deckButton(t('Show more', '加载更多'), expand);
    function expand() {
      more.remove();
      for (const row of rows.slice(shown, shown + 8)) {
        const item = showDeckRow(deck, row);
        if (only && item.querySelector('details')) item.querySelector('details').open = true;
        area.append(item);
      }
      shown += 8;
      if (shown < rows.length) area.append(more);
    }
    expand();
  }
  picker.onchange = refresh;
  refresh();
  for (const id of deckCommands) $(id).disabled = $(id).hidden;
  if (!dlg.open) openDialog('deckPicker');
  dlg.scrollTop = 0;
}
let deckSession = 0;
async function openDeckFile(file, demoConfig = null) {
  const active = ++deckSession;
  const dialog = $('deckPicker');
  // A new selection must not expose any command from the previous deck
  // while the new archive is pending, cancelled or unreadable.
  clearDeckPicker();
  $('deckTitle').textContent = t('Reading presentation…', '正在读取演示文稿…');
  $('deckStats').textContent = file.name;
  $('deckNotice').textContent = t('Reading only the file you selected.', '仅读取所选文件。');
  openDialog('deckPicker');
  try {
    const deck = await inspectDeck(file);
    if (active !== deckSession || !dialog.open) return;
    if (demoConfig) Object.assign(deck, { demoConfig, file });
    displayDeck(deck, active);
  } catch (e) {
    if (active !== deckSession || !dialog.open) return;
    clearDeckPicker();
    $('deckTitle').textContent = t('Could not open this deck', '无法打开演示文稿');
    $('deckNotice').textContent = t(
      'Try a standard .pptx or open an image of the chart.',
      '请使用标准 .pptx 或单独打开图表图片。'
    );
    deckProblem(e);
  }
}
function updateDeckActions() {
  const { deck, row } = sourceData;
  $('deckActions').hidden = !deck;
  $('save').querySelector('span').textContent = deck
    ? t('Single slide', '单页幻灯片')
    : t('Download PowerPoint', '下载 PowerPoint');
  if (!deck) return;
  $('showPictureHeadingWrap').hidden = !row.picture;
  $('showPictureHeading').checked = row.titleOnSlide === true;
  $('deckContext').textContent = deck.name + '  /  ' + slideLabel(row);
  const changedKind = !row.picture && current.kind !== row.spec.kind;
  const canSave = row.picture || canRestore(row);
  $('saveDeck').hidden = !canSave;
  $('saveDeck').disabled = changedKind;
  $('saveDeck').querySelector('span').textContent =
    row.state === 'linked' ? t('Embed in copy', '在副本中内嵌') : t('Save deck copy', '保存整份副本');
  $('copyNote').textContent = row.picture
    ? t(
        'Replaces this picture only. The full deck, including the original image and notes, stays in the copy.',
        '仅替换这一张图片。整份演示文稿、原图和备注仍保留在副本中。'
      )
    : !canSave
      ? t(
          'Export the plotted values separately. The existing presentation stays unchanged.',
          '可单独导出绘图数值，原演示文稿保持不变。'
        )
      : changedKind
        ? t(
            'Switch back to the original chart type to save in the deck.',
            '切换回原始图表类型后可保存整份副本。'
          )
        : t(
            'The copy uses the table below and keeps the original slide titles and styling.',
            '副本使用下方数据，保留原幻灯片标题及样式。'
          ) +
          (row.state === 'linked'
            ? t(' It stops updating from the linked file.', '副本将不再从原文件更新。')
            : '');
}
function setupDeck() {
  $('showPictureHeading').onchange = (e) => {
    if (sourceData.row?.picture) sourceData.row.titleOnSlide = e.target.checked;
  };
  $('openDeck').onclick = () => $('deckFile').click();
  $('tryDeck').onclick = () => {
    const active = ++deckSession;
    const demo = sampleImage();
    demo.canvas.toBlob(async (blob) => {
      if (!blob || active !== deckSession || document.querySelector('dialog[open]')) return;
      const bytes = rescueDeck(new Uint8Array(await blob.arrayBuffer()));
      if (active !== deckSession || document.querySelector('dialog[open]')) return;
      await openDeckFile(new File([bytes], 'try-me.pptx', { type: deckMIME }), demo.config);
    }, 'image/png');
  };
  $('deckPicker').addEventListener('close', () => {
    // A delayed close event can arrive after the picker has reopened.
    if ($('deckPicker').open) return;
    deckSession++;
    clearDeckPicker();
  });
  $('backDeck').onclick = () => displayDeck(sourceData.deck);
  $('saveDeck').onclick = () => {
    try {
      saveDeckCopy(sourceData.deck, [{ row: sourceData.row, edited: current }]);
    } catch (e) {
      warn(e.message);
      message(e.message);
    }
  };
}
