const $ = (id) => document.getElementById(id);
const all = (s, el = document) => [...el.querySelectorAll(s)];
let zh = false;
const t = (en, cn) => (zh ? cn : en);
const descriptions = () => ({
  source: t('Source data', '原始数据'),
  label: t('Printed label', '图中标注'),
  estimate: t('Pixel estimate', '像素估算'),
  manual: t('Manual edit', '手动修改'),
  missing: t('Missing', '空缺'),
  cache: t('Saved chart value', '图表保存值'),
  cell: t('Embedded workbook cell', '内嵌工作簿单元格'),
  column: t('Columns', '柱形图'),
  bar: t('Bars', '条形图'),
  line: t('Lines', '折线图'),
  scatter: t('Scatter', '散点图'),
  dots: t('Dot rows → bars', '横向点图 → 条形图'),
});
let current,
  sourceData,
  selected,
  historyStack = [],
  toastTimeout;
function message(s) {
  clearTimeout(toastTimeout);
  $('toast').textContent = s;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => ($('toast').hidden = true), 4400);
}
function warn(s = '') {
  $('note').textContent = s;
  $('note').hidden = !s;
}
function issue(id, msg = '') {
  $(id).querySelector('.issue').textContent = msg;
}
function openDialog(id) {
  if ($(id).querySelector('.issue')) issue(id);
  $(id).showModal();
}
function options(el, keys, selectedKey = el.value) {
  const names = descriptions();
  el.replaceChildren(...keys.map((k) => new Option(names[k], k, k === selectedKey, k === selectedKey)));
}
function labelsUI() {
  document.documentElement.lang = zh ? 'zh-Hans' : 'en';
  all('[data-zh]').forEach((el) => {
    if (!el.dataset.en) el.dataset.en = el.innerHTML;
    if (zh) el.textContent = el.dataset.zh;
    else el.innerHTML = el.dataset.en;
  });
  $('lang').textContent = t('中文', 'EN');
  $('lang').lang = t('zh-Hans', 'en');
  $('headline').innerHTML = t('Make that chart <em>editable.</em>', '把截图变成<em>可编辑图表</em>');
  $('guideBtn').ariaLabel = t('Quick guide', '使用指南');
  $('skillBtn').ariaLabel = t('Install skill', '安装技能');
  options($('importKind'), kinds);
  options($('importOrigin'), origins.slice(0, 3));
  options($('scanKind'), [...kinds.slice(0, 3), 'dots']);
  const names = descriptions();
  $('kinds').innerHTML = kinds
    .map(
      (k) => `<button data-kind="${k}" title="${names[k]}" aria-label="${names[k]}">${icon(k)}</button>`,
    )
    .join('');
}
function remember() {
  if (!current) return;
  historyStack.push({ spec: current, source: sourceData, selected });
  while (historyStack.length > 24 || new Set(historyStack.map((e) => e.source)).size > 2)
    historyStack.shift();
}
function adopt(raw, source = sourceData, reset = false) {
  const spec = normalize(raw);
  remember();
  current = spec;
  sourceData = source;
  if (reset) selected = null;
  warn();
  renderAll();
}
function sample() {
  const asset = sampleImage();
  // This is a measured example, using exactly the same scanner as a user image.
  const spec = styledScan(imagePixels(asset.canvas), asset.config);
  spec.kind = 'column';
  adopt(spec, asset, true);
}
function undoLast() {
  const last = historyStack.pop();
  if (last) {
    current = last.spec;
    sourceData = last.source;
    selected = last.selected;
    warn();
    renderAll();
  }
}
function summaryUI() {
  const n = counts(current);
  const list = [];
  if (n.cache) list.push(t(`${n.cache} saved`, `${n.cache} 个图表保存值`));
  if (n.cell) list.push(t(`${n.cell} from Excel`, `${n.cell} 个工作簿值`));
  $('tip').textContent = n.cell
    ? t(
        'Read from the embedded workbook. Click any value to edit.',
        '这些数值来自内嵌工作簿，点击即可修改。',
      )
    : n.cache
      ? t(
          'Saved when the chart was last updated. Check against the source if available.',
          '这些数值来自上次更新的图表，如有源文件请核对。',
        )
      : n.estimate
        ? t(
            'Amber cells are estimates. Click any value to edit.',
            '琥珀色为估算值。点击单元格即可编辑。',
          )
        : t('Click any value to edit or check its origin.', '点击单元格可编辑数值或查看来源。');
  if (current.series.some((s) => s.format))
    $('tip').textContent = t(
      'Edit in percentage points. Type 12.5 for 12.5%. Excel stores 0.125.',
      '按百分数编辑。输入 12.5 表示 12.5%，Excel 中存储的是 0.125。',
    );
  if (current.stacked === 'percent')
    $('tip').textContent = t(
      'The chart shows percentage shares. Edit the underlying values here.',
      '图表显示百分比占比。请在下方修改原始数值。',
    );
  updateDeckActions();
  showAutoNote();
  styleSummary();
  if (n.estimate) list.push(t(`${n.estimate} estimated`, `${n.estimate} 个估算值`));
  if (n.manual) list.push(t(`${n.manual} edited`, `${n.manual} 个手动值`));
  if (n.missing) list.push(t(`${n.missing} missing`, `${n.missing} 个空缺`));
  $('summary').textContent =
    list.join(' · ') ||
    t(
      `${n.label + n.source} values · ${n.label ? 'labels included' : 'source data'}`,
      `${n.label + n.source} 个数值 · ${n.label ? '含标注值' : '来自原始表格'}`,
    );
  $('summary').classList.toggle('warn', Boolean(list.length));
  $('undo').disabled = !historyStack.length;
  const trialPercent =
    sourceData.sample &&
    current.series[0]?.values[2] === 0.56 &&
    current.scan?.traces?.[0]?.[2]?.measured === 0.56 &&
    current.series[0]?.origins[2] === 'estimate';
  const trial =
    sourceData.sample &&
    current.series[0]?.values[2] === 38 &&
    current.scan?.traces?.[0]?.[2]?.measured === 38 &&
    current.series[0]?.origins[2] === 'estimate';
  $('tryEdit').hidden = !trial && !trialPercent;
  $('nextGap').hidden = !n.missing;
  $('nextGap').textContent =
    n.missing === 1
      ? t('Check blank', '查看空缺')
      : t(`Next blank (${n.missing})`, `下一处空缺（${n.missing}）`);
  if (n.missing) $('tip').textContent += t(' A blank is different from zero.', ' 空缺与零的含义不同。');
  $('tryEdit').textContent = trialPercent
    ? t('Try 56% → 92%', '试改 56% → 92%')
    : t('Try 38 → 72', '试改 38 → 72');
  all('button[data-kind]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.kind === current.kind));
    b.disabled = Boolean(
      (current.stacked && !['column', 'bar'].includes(b.dataset.kind)) ||
        (current.dates && b.dataset.kind === 'scatter'),
    );
  });
}
function updatePreview() {
  summaryUI();
  previewChart(current, $('preview'));
  if (selected) highlightPoint(selected.i, selected.j);
}
function showSource() {
  const hasCanvas = Boolean(sourceData.canvas);
  $('sourceName').textContent = sourceData.name;
  $('sample').hidden = !sourceData.sample;
  for (const id of ['source', 'adjust', 'showWrap', 'imageSave', 'compareBtn'])
    $(id).hidden = !hasCanvas;
  $('tableSource').hidden = hasCanvas;
  if (current.stacked || current.scan?.auto?.varied) $('adjust').hidden = true;
  if (hasCanvas) {
    const step = current.scan?.unitsPerPixel;
    $('resolution').textContent = step
      ? t(`≈ ${Number(step.toPrecision(3))} units/px`, `约 ${Number(step.toPrecision(3))} 单位/像素`)
      : '';
    drawSource($('source'), sourceData, current, selected, $('showDots').checked);
  } else {
    const raw = sourceData.original;
    $('resolution').textContent = counts(raw).cache
      ? t('Saved in chart', '图表保存值')
      : counts(raw).cell
        ? t('Embedded cells', '内嵌单元格')
        : t('Original table', '原始表格');
    const row = (cells, tag) =>
      '<tr>' + cells.map((v) => `<${tag}>${escapeXML(v ?? '—')}</${tag}>`).join('') + '</tr>';
    $('tableSource').innerHTML =
      '<table><thead>' +
      row([raw.axis, ...raw.series.map((s) => s.name)], 'th') +
      '</thead><tbody>' +
      raw.labels
        .map((l, i) => row([l, ...raw.series.map((s) => displayValue(s.values[i], s))], 'td'))
        .join('') +
      '</tbody></table>';
  }
}
function highlightPoint(i, j) {
  all('.mark.hot').forEach((m) => m.classList.remove('hot'));
  document.querySelector(`.mark[data-idx="${i}"][data-series="${j}"]`)?.classList.add('hot');
  if (sourceData.canvas) drawSource($('source'), sourceData, current, { i, j }, $('showDots').checked);
}
function activeUI() {
  all('#grid td.selected').forEach((el) => el.classList.remove('selected'));
  $('originBar').style.visibility = selected ? 'visible' : 'hidden';
  if (!selected) {
    $('cellName').textContent = '';
    options($('cellOrigin'), ['estimate']);
    return;
  }
  const { i, j } = selected,
    s = current.series[j],
    tag = s.origins[i];
  const cell = $('v' + j + '-' + i);
  cell?.parentElement.classList.add('selected');
  $('cellName').textContent = `${s.name} · ${current.labels[i]}`;
  options(
    $('cellOrigin'),
    tag === 'missing'
      ? ['missing']
      : ['cache', 'cell'].includes(tag)
        ? [tag, ...origins.slice(0, 4)]
        : origins.slice(0, 4),
    tag,
  );
  $('cellOrigin').disabled = tag === 'missing';
  $('clearCell').disabled = tag === 'missing';
  const mark = current.scan?.traces?.[j]?.[i];
  const hasOriginal = sourceData.canvas && Number.isFinite(mark?.measured);
  $('restore').hidden = !hasOriginal || (mark.measured === s.values[i] && tag === 'estimate');
  $('restore').textContent =
    t('Restore estimate ', '恢复估算值 ') + (hasOriginal ? displayValue(mark.measured, s) : '');
  highlightPoint(i, j);
}
function focusCell(i, j) {
  const input = $('v' + j + '-' + i);
  input?.focus();
  input?.select();
}
function makeInput(value, name, saveValue, type = 'text') {
  const el = document.createElement('input');
  el.type = type;
  el.value = value ?? '';
  el.setAttribute('aria-label', name);
  el.title = name;
  el.autocomplete = 'off';
  el.addEventListener('change', () => {
    try {
      const next = structuredClone(current);
      saveValue(next, el.value);
      const fresh = normalize(next);
      remember();
      current = fresh;
      warn();
      if (el.dataset.i !== undefined) {
        const i = Number(el.dataset.i),
          j = Number(el.dataset.j);
        el.value = displayValue(current.series[j].values[i], current.series[j]) ?? '';
        el.parentElement.dataset.origin = current.series[j].origins[i];
        el.title = descriptions()[current.series[j].origins[i]];
      }
      el.value = el.value.trim();
      el.defaultValue = el.value;
      if (el.dataset.i === undefined && type !== 'color') {
        all('#grid input[data-i]').forEach((field) => {
          const s = current.series[Number(field.dataset.j)];
          const label = current.labels[Number(field.dataset.i)];
          field.setAttribute('aria-label', s.name + ' · ' + label);
        });
      }
      updatePreview();
      activeUI();
    } catch (err) {
      el.value = el.defaultValue;
      warn(err.message);
      el.setAttribute('aria-invalid', 'true');
      setTimeout(() => el.removeAttribute('aria-invalid'), 800);
    }
  });
  el.defaultValue = el.value;
  el.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.blur();
    }
    if (e.key === 'Escape') {
      el.value = el.defaultValue;
      el.blur();
    }
  };
  return el;
}
function gridUI() {
  const grid = $('grid');
  grid.replaceChildren();
  const head = grid.createTHead().insertRow();
  function addHead(input) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.append(input);
    head.append(cell);
  }
  addHead(makeInput(current.axis, t('X header', '横轴标题'), (next, v) => (next.axis = v.trim())));
  current.labels.forEach((x, i) =>
    addHead(
      makeInput(x, t(`Category ${i + 1}`, `第 ${i + 1} 个类别`), (next, v) => {
        next.labels[i] = next.kind === 'scatter' ? parseNumber(v, 'X') : v.trim();
      }),
    ),
  );
  const body = grid.createTBody();
  const painted = chartAppearance(current).series;
  current.series.forEach((s, j) => {
    const row = body.insertRow();
    const group = document.createElement('div');
    group.className = 'seriesName';
    group.append(
      makeInput(
        painted[j].color,
        t(`Series ${j + 1} color`, `系列 ${j + 1} 颜色`),
        (next, v) => {
          applyInk(next, j, v);
        },
        'color',
      ),
    );
    group.append(
      makeInput(
        s.name,
        t(`Series ${j + 1} name`, `系列 ${j + 1} 名称`),
        (next, v) => (next.series[j].name = v.trim()),
      ),
    );
    row.insertCell().append(group);
    s.values.forEach((v, i) => {
      const cell = row.insertCell();
      cell.dataset.origin = s.origins[i];
      const inp = makeInput(displayValue(v, s), `${s.name} · ${current.labels[i]}`, (next, raw) => {
        changeNumber(next, i, j, raw, false, zh);
      });
      inp.id = 'v' + j + '-' + i;
      inp.dataset.i = i;
      inp.dataset.j = j;
      inp.title = descriptions()[s.origins[i]];
      inp.placeholder = '—';
      inp.inputMode = 'decimal';
      inp.addEventListener('focus', () => {
        selected = { i, j };
        activeUI();
        inp.select();
      });
      cell.onmouseenter = () => highlightPoint(i, j);
      cell.onmouseleave = () => highlightPoint(selected?.i, selected?.j);
      cell.append(inp);
    });
  });
  activeUI();
}
function renderAll() {
  showSource();
  updatePreview();
  gridUI();
}

function changeType(kind) {
  if (kind === current.kind) return;
  const next = structuredClone(current);
  try {
    next.labels = next.labels.map((x, i) =>
      kind === 'scatter' ? parseNumber(x, `X ${i + 1}`) : String(x),
    );
    next.kind = kind;
    adopt(next);
  } catch {
    warn(
      t(
        'Scatter plots need numeric X values. Change the column labels to numbers or paste an XY table.',
        '散点图需要数值型横坐标。请修改列标题或粘贴 XY 表格。',
      ),
    );
    message(t('Scatter needs numeric X values.', '散点图需要数值型横坐标。'));
  }
}
function saveAs(bytes, type, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function download(format) {
  toggleMenu(false);
  const stem =
    current.title
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 65) || 'Chart';
  const mime = 'application/vnd.openxmlformats-officedocument.';
  if (format === 'image-slide')
    saveAs(
      presentation(current, null, { canvas: 'image' }),
      mime + 'presentationml.presentation',
      stem + '-chart.pptx',
    );
  if (format === 'pptx')
    saveAs(presentation(current), mime + 'presentationml.presentation', stem + '.pptx');
  if (format === 'xlsx') saveAs(workbook(current), mime + 'spreadsheetml.sheet', stem + '.xlsx');
  if (format === 'json')
    saveAs(JSON.stringify(current, null, 2) + '\n', 'application/json', stem + '.json');
  if (format === 'csv') saveAs(tableCSV(current), 'text/csv;charset=utf-8', stem + '.csv');
  if (format === 'png')
    sourceData.canvas.toBlob((b) => saveAs(b, 'image/png', 'source.png'), 'image/png');
  message(
    format === 'pptx' || format === 'image-slide'
      ? t(
          'Open in PowerPoint and choose Chart Design → Edit Data.',
          '在 PowerPoint 打开后选择「图表设计 → 编辑数据」。',
        )
      : t('File prepared.', '文件已准备好。'),
  );
}
function toggleMenu(open) {
  $('menu').hidden = !open;
  $('also').setAttribute('aria-expanded', String(open));
}
function tableDialog(text = '', name = '') {
  $('textTable').value = text;
  $('importTitle').value = name.replace(/\.\w+$/, '') || t('My chart', '我的图表');
  $('importSource').value = name || t('Pasted table', '粘贴的表格');
  $('importUnit').value = '';
  $('importOrigin').value = 'source';
  $('importKind').value = 'column';
  issue('importer');
  if (!$('importer').open) openDialog('importer');
  $('textTable').focus();
}
function tableAdopt(spec, name) {
  const ready = normalize(spec);
  adopt(ready, { name, original: ready }, true);
  $('importer').close();
}
function useTable() {
  try {
    const text = $('textTable').value;
    const spec = fromTable(text, {
      title: $('importTitle').value,
      kind: $('importKind').value,
      source: $('importSource').value,
      unit: $('importUnit').value,
      origin: $('importOrigin').value,
    });
    tableAdopt(spec, t('Source table', '原始表格'));
  } catch (e) {
    issue('importer', e.message);
  }
}
async function readFile(file) {
  if (!file) return;
  try {
    if (/\.pptx$/i.test(file.name)) return await openDeckFile(file);
    if (/\.(csv|tsv|json)$/i.test(file.name)) {
      insist(
        file.size <= 4 * 1024 * 1024,
        t('Choose a table under 4 MiB.', '请选择小于 4 MiB 的表格。'),
      );
      const text = await file.text();
      if (/\.json$/i.test(file.name)) tableAdopt(JSON.parse(text), file.name);
      else tableDialog(text, file.name);
      return;
    }
    insist(
      !/\.pdf$/i.test(file.name),
      t(
        'For a PDF, paste a screenshot or make a local page with paper.py in the agent skill.',
        'PDF 请先截图粘贴，或使用技能中的 paper.py 在本机生成页面。',
      ),
    );
    insist(
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type),
      t(
        'Choose PPTX, PNG, JPG, WebP, CSV, TSV or chart JSON.',
        '支持 PPTX、PNG、JPG、WebP、CSV、TSV 或图表 JSON。',
      ),
    );
    insist(
      file.size <= 32 * 1024 * 1024,
      t('Choose an image under 32 MiB.', '请选择小于 32 MiB 的图片。'),
    );
    const bitmap = await createImageBitmap(file);
    try {
      const { width, height } = bitmap;
      insist(
        width * height <= 16000000 && width >= 24 && height >= 24 && width <= 12000 && height <= 12000,
        t(
          'Use an image up to 16 megapixels with sides between 24 and 12,000 px.',
          '图片不超过 1600 万像素，每边 24 到 12000 像素。',
        ),
      );
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0);
      const asset = { name: file.name, canvas };
      // For one chart the drop itself should be enough. Leave the original
      // untouched and fall back to the crop / calibration tools if uncertain.
      try {
        const spec = styledRead(imagePixels(canvas), {
          title:
            file.name
              .replace(/\.\w+$/, '')
              .slice(0, 90)
              .trim() || t('Chart', '图表'),
          source: t(
            'Image estimates · check scale, labels and values',
            '图片估算值 · 请核对刻度、标签和数值',
          ),
        });
        applyReading(spec, asset);
      } catch (err) {
        beginTrace(asset);
        issue(
          'trace',
          t(
            'Check this image manually. ' + err.message,
            '请裁取单幅图表，保留刻度与标签，或在下方手动设置刻度。',
          ),
        );
      }
    } finally {
      bitmap.close();
    }
  } catch (e) {
    if ($('importer').open) issue('importer', e.message);
    else message(e.message);
  }
}
