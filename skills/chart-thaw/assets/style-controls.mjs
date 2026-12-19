const styleNames = () => ({
  faithful: t('Faithful', '还原原图'),
  polished: t('Polished', '美化'),
  template: t('Template', '套用模板'),
});
function assignModes(select, spec) {
  const active = spec.style?.mode || 'polished',
    names = styleNames();
  const items = appearanceModes.map((name) => {
    const option = new Option(names[name], name, false, active === name);
    if (name === 'faithful' && !spec.style?.image) option.disabled = true;
    return option;
  });
  select.replaceChildren(...items);
  select.value = active;
  select.setAttribute('aria-label', t('Chart style', '图表样式'));
}
function applyInk(spec, index, ink) {
  if (spec.style?.mode === 'template' || spec.style?.override?.colors) {
    const colors = chartAppearance(spec).series.map((s) => s.color);
    colors[index] = ink;
    spec.style.override = { ...spec.style.override, colors };
  } else {
    spec.series[index].color = ink;
    delete spec.series[index].pointColors;
  }
}
function styleSummary() {
  const status = $('lookGuide');
  const locked = Boolean(sourceData?.deck && !sourceData.row?.picture);
  $('styleQuick').hidden = locked;
  assignModes($('styleMode'), current);
  const look = chartAppearance(current);
  const img = current.style?.image;
  $('styleEdit').title = t('Adjust formatting', '调整样式') + ' · ' + look.font;
  $('styleEdit').setAttribute('aria-label', $('styleEdit').title);
  $('chartOnly').hidden = !(img && img.width / img.height >= 0.1 && img.width / img.height <= 10);
  status.hidden = true;
  if (look.expanded) {
    status.hidden = false;
    status.textContent = t(
      'The edit passed a tick limit. The export will expand the scale.',
      '新值超出原图刻度，导出时将扩展数值轴。',
    );
  } else if (img && look.mode === 'faithful' && img.kind !== current.kind) {
    status.hidden = false;
    status.textContent = t(
      'The chart type changed. Only compatible settings can carry over.',
      '图表类型已更改，仅保留兼容的样式。',
    );
  }
}
function styleChoices(select, pairs, active) {
  select.replaceChildren(...pairs.map(([key, label]) => new Option(label, key, false, key === active)));
  select.value = active;
}
function sampleReference() {
  // A small, real PowerPoint theme and native chart, built in memory.
  const chart = normalize({
    kind: 'column',
    axis: 'Month',
    unit: 'Trips',
    labels: ['Jan', 'Feb', 'Mar'],
    title: 'Library visits',
    source: 'Practice design',
    origin: 'source',
    series: [
      { name: 'East', color: '#087567', values: [12, 8, 13] },
      { name: 'West', color: '#BB5426', values: [11, 15, 9] },
    ],
    style: {
      mode: 'polished',
      override: {
        font: 'Georgia',
        size: 14,
        legend: 't',
        grid: 'dash',
        gridColor: '#BECABC',
        text: '#263D34',
        gap: 95,
        overlap: 0,
      },
    },
  });
  const parts = new Map(
    Object.entries(presentationParts(chart)).map(([key, value]) => [
      key,
      typeof value === 'string' ? asBytes(value) : value,
    ]),
  );
  return presentationStyles(parts);
}
function chooseMode(spec, mode, source, callback) {
  try {
    let style;
    if (mode === 'template') {
      if (spec.style?.template) style = spec.style.template;
      else if (source.deck) style = designsIn(source.deck).choose(spec.kind, 'auto', source.row.slide);
      else return editStyle(spec, source, callback, mode);
    }
    callback(normalize(switchStyle(spec, mode, style)));
  } catch (err) {
    message(err.message);
  }
}
let designSession = 0;
function editStyle(original, source, callback, initial) {
  const serial = ++designSession;
  const modal = $('appearance'),
    sheet = $('stylePreview');
  const accept = $('applyAppearance'),
    peek = $('peek'),
    attached = $('styleOriginal');
  let draft = structuredClone(original);
  const hasImage = !!draft.style?.image;
  const adjustHeading = hasImage && !source.deck;
  $('styleTitleRow').hidden = !adjustHeading;
  let mode = initial || draft.style?.mode || 'polished';
  let bank,
    bankPage = 1,
    bankName = '',
    selectedTemplate = 'auto',
    subtask = 0,
    busy = false;
  const valid = () => serial === designSession && modal.open;
  const axis = $('axisChoice'),
    ref = $('templateChoice');
  const scaleInputs = ['scaleLo', 'scaleHi', 'scaleStep'].map($);
  const isPercent = draft.stacked === 'percent' || draft.series.every((s) => s.format);
  const factor = isPercent ? 100 : 1;
  const showOriginal = (on) => {
    attached.hidden = !on;
    sheet.toggleAttribute('hidden', on);
    peek.textContent = on ? t('Show preview', '查看预览') : t('Show original', '查看原图');
    peek.setAttribute('aria-pressed', String(on));
  };
  showOriginal(false);
  peek.hidden = !source.canvas;
  if (source.canvas) {
    const ratio = Math.min(1, 1100 / source.canvas.width, 650 / source.canvas.height);
    attached.width = Math.max(1, Math.round(source.canvas.width * ratio));
    attached.height = Math.max(1, Math.round(source.canvas.height * ratio));
    attached.getContext('2d').drawImage(source.canvas, 0, 0, attached.width, attached.height);
  }
  peek.onclick = () => showOriginal(attached.hidden);
  const value = (id, x) => ($(id).value = String(x));
  const group = (el, items, chosen) => styleChoices($(el), items, chosen);
  function selectReference() {
    if (!bank) return;
    const choice = bank.choose(draft.kind, selectedTemplate, bankPage);
    draft = switchStyle(draft, 'template', choice);
  }
  function useBank(kit, label, page = 1) {
    const prefer = kit.charts.some((c) => c.kind === draft.kind) ? 'auto' : 'theme';
    const style = kit.choose(draft.kind, prefer, page);
    subtask++;
    busy = false;
    bank = kit;
    bankName = label;
    bankPage = page;
    selectedTemplate = prefer;
    draft = switchStyle(draft, 'template', style);
    resetFields();
  }
  const fail = (e) => {
    accept.disabled = true;
    issue('appearance', e.message);
  };
  function update() {
    showOriginal(false);
    const waiting = mode === 'template' && (!draft.style?.template || busy);
    $('templateOptions').hidden = mode !== 'template';
    $('referenceBlurb').textContent = t(
      'Only theme and chart settings are used. Values and labels stay yours.',
      '仅读取主题和样式，不会替换当前数据和标签。',
    );
    $('linkedTemplate').hidden = !source.deck;
    $('templateNote').textContent = busy
      ? t('Reading theme…', '正在读取主题…')
      : bankName || t('Choose a reference or try the sample.', '请选择参考文件，或试用示例。');
    if (mode === 'template' && !waiting && draft.style?.template && !bank)
      $('templateNote').textContent = t('Using the saved reference style.', '已应用已保存的样式。');
    ref.hidden = !bank;
    $('styleStatus').textContent = '';
    const help =
      mode === 'faithful'
        ? t(
            'Match the picture’s layout, colors and ticks. Check the font estimate and labels.',
            '尽量还原原图布局、颜色和刻度。请核对字体和标签。',
          )
        : mode === 'polished'
          ? t(
              'Give the chart clean spacing and an automatic scale for new data.',
              '统一间距和字体，坐标轴随数据自动调整。',
            )
          : t(
              'Borrow a chart’s styling or use the presentation’s theme.',
              '沿用某张图表的样式，或套用演示文稿的主题。',
            );
    $('designHelp').textContent = help;
    for (const tab of all('[data-look]', modal)) {
      tab.setAttribute('aria-pressed', String(tab.dataset.look === mode));
      tab.disabled = tab.dataset.look === 'faithful' && !hasImage;
    }
    const look = chartAppearance(draft, exportBox(draft, null, {}));
    const choice = draft.style?.template?.reference;
    const suffix =
      mode === 'template' && !waiting
        ? choice === 'theme'
          ? t(' · Theme', ' · 主题')
          : t(' · Chart ', ' · 图表 ') + choice
        : '';
    $('styleInfo').textContent = waiting ? t('Current chart', '当前图表') : look.font + suffix;
    if (mode === 'faithful' && draft.style?.image?.fontConfidence === 'weak')
      $('styleInfo').textContent += t(' · Check font', ' · 请核对字体');
    const lock = look.scale;
    function showRange(q) {
      return q.map((n) => Number((n * factor).toPrecision(8)) + (isPercent ? '%' : ''));
    }
    const text = lock ? showRange(lock) : null;
    $('axisNote').textContent = lock
      ? t(
          'Fixed in Office. For later edits outside this range choose Automatic.',
          'Office 中刻度固定。后续若有大幅调整，请改用自动刻度。',
        )
      : t('PowerPoint and Excel choose the tick spacing.', 'PowerPoint 和 Excel 将自动设置刻度。');
    $('axisNote').classList.toggle('danger', !!lock);
    $('tickInputs').hidden = axis.value !== 'custom';
    $('styleStatus').textContent = waiting
      ? ''
      : look.expanded
        ? t('The bounds have expanded to fit your data.', '为显示全部数值，已扩大刻度范围。')
        : text
          ? t('Displayed scale ', '预览刻度 ') +
            text[0] +
            ' – ' +
            text[1] +
            t(' · Step ', ' · 步长 ') +
            text[2]
          : t('Preview only. Spacing may vary in Office.', '预览仅供参考，Office 中间距可能略有不同。');
    $('styleStatus').classList.toggle('danger', look.expanded);
    issue('appearance');
    modal.querySelector('.paintSettings').inert = waiting;
    modal.querySelector('.paintSettings').classList.toggle('pending', waiting);
    accept.disabled = waiting;
    previewChart(draft, sheet);
  }
  const fields = {
    faceSelect: ['font', (s) => s.trim()],
    facePoints: ['size', Number],
    legendSide: ['legend', String],
    styleGrid: ['grid', String],
    styleMarker: ['marker', String],
    stylePlacement: ['centered', (s) => s === 'center'],
    styleGap: ['gap', Number],
    styleOverlap: ['overlap', Number],
    styleStroke: ['stroke', Number],
  };
  function resetFields() {
    clearFields();
    const look = chartAppearance(draft, exportBox(draft, null, {}));
    value('faceSelect', look.font);
    value('styleTitle', draft.title);
    $('styleHeading').checked = look.hasTitle;
    value('facePoints', Math.round(look.size * 2) / 2);
    group(
      'legendSide',
      [
        ['b', t('Bottom', '下方')],
        ['t', t('Top', '上方')],
        ['l', t('Left', '左侧')],
        ['r', t('Right', '右侧')],
        ['none', t('Hidden', '隐藏')],
      ],
      look.legend,
    );
    group(
      'styleGrid',
      [
        ['solid', t('Solid', '实线')],
        ['dash', t('Dashed', '虚线')],
        ['dot', t('Dotted', '点线')],
        ['none', t('Hidden', '隐藏')],
      ],
      look.grid,
    );
    const symbols = [
      ['circle', t('Circle', '圆点')],
      ['square', t('Square', '方形')],
      ['diamond', t('Diamond', '菱形')],
      ['triangle', t('Triangle', '三角')],
      ['plus', '+'],
      ['x', '×'],
      ['star', '✳'],
      ['dash', '–'],
    ];
    if (draft.kind !== 'scatter') symbols.unshift(['none', t('None', '无')]);
    group('styleMarker', symbols, look.marker);
    group(
      'stylePlacement',
      [
        ['center', t('Category centers', '各组中间')],
        ['ends', t('From edge to edge', '与两端对齐')],
      ],
      look.centered ? 'center' : 'ends',
    );
    const line = draft.kind === 'line',
      scatter = draft.kind === 'scatter';
    $('markerField').hidden = !(line || scatter);
    $('strokeField').hidden = !line;
    $('gapField').hidden = line || scatter;
    $('overlapField').hidden = line || scatter || !!draft.stacked || draft.series.length < 2;
    $('placementField').hidden = !line;
    value('styleGap', look.gap);
    value('styleOverlap', look.overlap);
    value('styleStroke', Math.round(look.stroke * 20) / 20);
    const sourceScale =
      mode === 'faithful' && draft.style?.image?.kind === draft.kind && draft.style.image.scale;
    const options = [
      ['auto', t('Automatic', '自动调整')],
      ['custom', isPercent ? t('Custom · in %', '自定刻度（%）') : t('Custom limits', '自定刻度')],
    ];
    if (sourceScale) options.unshift(['source', t('Match picture ticks', '与原图刻度一致')]);
    const manual = draft.style?.override?.scale;
    styleChoices(
      axis,
      options,
      Array.isArray(manual) ? 'custom' : manual === 'auto' || !sourceScale ? 'auto' : 'source',
    );
    const [a, b] = styleBounds(draft);
    const lo = Math.min(0, a),
      hi = Math.max(b, 0) || (!lo ? 1 : 0);
    const scale = look.request || sourceScale || [lo, hi, (hi - lo) / 5];
    scaleInputs.forEach((input, j) => (input.value = Number((scale[j] * factor).toPrecision(10))));
    if (bank) {
      const pairs = [
        ['auto', t('Nearest chart of this type', '匹配同类型图表')],
        ['theme', t('Theme colors and fonts', '仅使用主题色和字体')],
        ...bank.charts.map((r) => [
          r.reference,
          t('Chart ', '图表 ') + r.reference + ' · ' + descriptions()[r.kind],
        ]),
      ];
      styleChoices(ref, pairs, selectedTemplate);
    }
    $('styleSeries').replaceChildren();
    for (const [i, s] of look.series.entries()) {
      const label = deckEl('label'),
        input = deckEl('input');
      input.type = 'color';
      input.value = s.color;
      input.oninput = () => {
        const colors = chartAppearance(draft).series.map((row) => row.color);
        colors[i] = input.value;
        draft = switchStyle(draft, mode, null, { ...draft.style?.override, colors });
        update();
      };
      label.append(input, deckEl('span', '', s.name));
      $('styleSeries').append(label);
    }
    update();
  }
  function setChoice(next) {
    busy = false;
    subtask++;
    mode = next;
    if (mode === 'template') {
      if (bank) selectReference();
      else if (draft.style?.template) draft = switchStyle(draft, mode);
      else if (source.deck) return useBank(designsIn(source.deck), source.deck.name, source.row.slide);
    } else draft = switchStyle(draft, mode);
    resetFields();
  }
  for (const tab of all('[data-look]', modal))
    tab.onclick = () => {
      try {
        setChoice(tab.dataset.look);
      } catch (e) {
        fail(e);
      }
    };
  function readFields() {
    if (mode === 'template' && (!draft.style?.template || busy)) return false;
    try {
      const settings = { ...draft.style?.override };
      if (adjustHeading) {
        const title = $('styleTitle').value.trim();
        insist(title && title.length <= 96, t('Enter a title for the chart.', '请填写图表标题。'));
        draft.title = title;
        if ($('styleHeading').checked === !!draft.style.image.hasTitle) delete settings.hasTitle;
        else settings.hasTitle = $('styleHeading').checked;
      }
      for (const [id, [key, convert]] of Object.entries(fields)) {
        const field = $(id);
        if (field.closest('[hidden]')) continue;
        if (field.dataset.changed !== 'yes') continue;
        insist(
          field.value.trim() && field.checkValidity(),
          t('Check the style settings.', '请检查样式参数。'),
        );
        settings[key] = convert(field.value);
      }
      if (axis.value === 'custom') {
        settings.scale = scaleInputs.map((input) =>
          input.value.trim() !== '' ? Number(input.value) / factor : NaN,
        );
      } else if (axis.value === 'source') delete settings.scale;
      else if (axis.value === 'auto' && mode === 'faithful') settings.scale = 'auto';
      else delete settings.scale;
      draft = switchStyle(draft, mode, null, settings);
      update();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }
  function clearFields() {
    for (const id of Object.keys(fields)) delete $(id).dataset.changed;
  }
  for (const id of Object.keys(fields)) {
    const field = $(id);
    field.onchange = () => {
      field.dataset.changed = 'yes';
      readFields();
    };
  }
  for (const field of [axis, ...scaleInputs]) field.onchange = () => readFields();
  $('styleTitle').onchange = $('styleHeading').onchange = () => readFields();
  $('browseTemplate').onclick = () => $('templateFile').click();
  $('templateFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const ticket = ++subtask;
    // Immediately retire the old reference if a new pick fails to load.
    busy = true;
    bank = null;
    bankName = '';
    ref.replaceChildren();
    if (draft.style?.template) {
      const previous = draft.style;
      draft = switchStyle(draft, previous.image ? 'faithful' : 'polished');
      delete draft.style.template;
    }
    update();
    try {
      const loaded = await loadStyleFile(file);
      if (valid() && ticket === subtask) useBank(loaded, file.name);
    } catch (err) {
      if (valid() && ticket === subtask) {
        busy = false;
        update();
        fail(err);
        $('templateNote').textContent = t('Choose another template.', '请另选模板。');
      }
    }
  };
  $('demoTemplate').onclick = () => {
    try {
      useBank(sampleReference(), t('Example · library.pptx', '示例 · 图书馆.pptx'));
    } catch (e) {
      fail(e);
    }
  };
  $('linkedTemplate').onclick = () => {
    try {
      useBank(designsIn(source.deck), source.deck.name, source.row.slide);
    } catch (e) {
      fail(e);
    }
  };
  ref.onchange = () => {
    try {
      selectedTemplate = ref.value;
      selectReference();
      resetFields();
    } catch (e) {
      fail(e);
    }
  };
  $('resetAppearance').onclick = () => {
    if (draft.style) delete draft.style.override;
    try {
      setChoice(mode);
    } catch (e) {
      fail(e);
    }
  };
  accept.onclick = () => {
    if (busy || !readFields()) return;
    try {
      callback(normalize(draft));
      modal.close();
    } catch (e) {
      fail(e);
    }
  };
  modal.onclose = () => {
    if (serial !== designSession) return;
    designSession++;
    subtask++;
    sheet.replaceChildren();
    attached.width = attached.height = 1;
    bank = null;
    ref.replaceChildren();
    $('templateNote').textContent = '';
    $('styleSeries').replaceChildren();
    modal.querySelector('.paintSettings').inert = false;
    for (const x of all('button,input,select', modal)) {
      if (!x.classList.contains('close')) x.onclick = null;
      x.onchange = null;
    }
  };
  openDialog('appearance');
  clearFields();
  try {
    setChoice(mode);
  } catch (e) {
    fail(e);
  }
}
function setupLook() {
  $('faceList').replaceChildren(
    ...[...new Set([...faceNames, 'Aptos', 'Aptos Display', 'Microsoft YaHei', 'SimSun'])].map(
      (f) => new Option(f, f),
    ),
  );
  const choose = (updated) => adopt(updated);
  $('styleEdit').onclick = () => editStyle(current, sourceData, choose);
  $('styleMode').onchange = (e) => {
    const mode = e.target.value;
    e.target.value = current.style?.mode || 'polished';
    chooseMode(current, mode, sourceData, choose);
  };
}
