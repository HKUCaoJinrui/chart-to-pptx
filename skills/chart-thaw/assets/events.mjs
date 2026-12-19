function explain(mode) {
  const d = $('information');
  d.querySelector('h2').textContent =
    mode === 'agent'
      ? t('Install ChartThaw', '安装 ChartThaw')
      : t('Which file do you have?', '你手头有什么文件？');
  const intro = t(
    'Use Node.js 20 or later. For existing slides, add Python 3.10 or later. For PDFs, install pypdfium2 and Pillow as well.',
    '技能在本机运行，需要 Node.js 20 或更高版本。处理演示文稿还需要 Python 3.10 或更高版本，PDF 读取需要 pypdfium2 和 Pillow。',
  );
  const steps = zh
    ? [
        '打开 PPTX。如果原工作簿丢失，可以用图表保存的数值恢复「编辑数据」。链接到外部文件的图表可在副本中改为内嵌。请先确认数值是否过时，原有公式无法恢复。',
        '图表和工作簿数值不一致时，先核对类别、单元格地址和来源，再选择导出的数据。两种预览会使用相同的数值刻度。',
        '打开图片后会尝试自动读取。点击「核对标签」逐项更正。若有多幅图，请选择「裁取图表」并保留刻度与标签。PDF 页面可用技能中的 paper.py 提取。',
        '「还原原图」尽量保留排版和刻度。「美化」会调整间距。「套用模板」可以借用另一个 PPTX 的图表样式。点样式旁的按钮检查字体、标题和数值轴。若后续改动较大，请选择自动刻度。',
        '只想把图表粘到别的幻灯片中？在「Excel 等格式」里下载「原图比例单页」。请核对标题文字。估读说明保存在图表的替代文字和工作簿中。',
        '打开 PPTX 并点击「批量识别」，核对类别和读数，勾选要替换的图片，一次导出整份副本。',
        '蓝框对齐整个绘图区。若刻度位于框内，用橙色虚线对准两个刻度，再填入相应数值、类别和系列名称。请选择单一线性坐标轴，避免堆叠、双轴或三维图表。',
        '点击测量点核对数值。如果图中有清晰的数字，输入该数值并把来源改为「图中标注」。不清晰的值请保留为空缺。',
        '「Excel 等格式」里可以复制表格。改好后点击「粘贴更正值」，核对所有改动再应用。小范围改动可以先选中第一个数值，再粘贴。空白单元格会清除原值。',
        '下载 PowerPoint 文件。右击图表，选择「编辑数据」。在 Data 工作表里修改数值，Chart 显示 Excel 图表，Evidence 记录导出时的数值来源。',
      ]
    : [
        'Open a PPTX. If the workbook is missing, restore Edit Data from the last saved chart values. A linked chart can be detached in a copy. Check the values for updates. This cannot recover workbook formulas.',
        'Look for differences between the chart and embedded cells. Check the category, address and both values, then choose a source. The two previews share a value scale.',
        'Drop in a screenshot to read it. Use Check labels to compare each name. For several plots, choose Crop figure and keep the ticks. The skill’s paper.py can open a PDF page.',
        'For a close match to the original picture, choose Faithful. Polished lets Office set the spacing. Template copies the style of another chart in a PPTX. Open the controls beside the style name to check the font, heading and scale. Choose Automatic before large edits in Office.',
        'For a chart you can paste into another slide, choose Excel & more → Chart only. Check the title text. You can check which values are estimates in the workbook and the chart’s alt text.',
        'For several chart pictures, open a PPTX and choose Read pictures. Check the categories, edit any values, and select the pictures to replace in one copy.',
        'Align the blue box with the full plot. If labels sit inside the plot, drag the amber lines onto two ticks. Enter their values, add category labels and pick one color per series. Use evenly spaced categories and one linear scale.',
        'Click a marker or a cell to check it. If a number is printed on the chart, type it and choose Printed label. Leave uncertain values blank. For stacked, logarithmic or dual-axis plots, use the source table.',
        'Use Excel & more to copy the table. Use Paste corrections to preview your edits. For a smaller range, select its first number before pasting. Blanks clear old values.',
        'Download the slide. Right-click the chart in PowerPoint and choose Edit Data. Change values on Data. Chart is editable in Excel. Evidence records the origin of each value at export.',
      ];
  const prompts = zh
    ? [
        '在项目根目录安装',
        '用 $chart-thaw 把 PPT 里的图表图片转成可编辑图表，保留原来的版式与备注。另存为一个副本，标出需要我核对的地方。',
        '已下载的仓库也可以直接使用。将 skills/chart-thaw 文件夹复制到项目下的 .agents/skills/ 或 .claude/skills/。',
      ]
    : [
        'Run this in your project folder',
        'Use $chart-thaw to turn the chart pictures in my deck into native PowerPoint charts. Keep the layout and notes. Save one copy and list anything I should check.',
        'You can also copy skills/chart-thaw from the downloaded repository to .agents/skills/ or .claude/skills/ in your project.',
      ];
  d.querySelector('.content').innerHTML =
    mode === 'agent'
      ? `<section><h3>${prompts[0]}</h3><pre>npx skills add HKUCaoJinrui/chart-to-pptx --skill chart-thaw</pre><p>${intro}</p></section>
    <section><h3>${t('Try this prompt', '试试这句话')}</h3><pre>${prompts[1]}</pre><p>${prompts[2]}</p><p><a href="https://github.com/HKUCaoJinrui/chart-to-pptx" target="_blank" rel="noopener noreferrer">${t("Examples and instructions on GitHub", "到 GitHub 查看示例和使用说明")}</a></p></section>`
      : `<ol>${steps.map((s) => '<li>' + s + '</li>').join('')}</ol>`;
  openDialog('information');
}
async function initialData() {
  const node = $('initial');
  if (!node.dataset.chart) {
    sample();
    const demo = location.hash.slice(1);
    if (['screen', 'batch', 'paper', 'check'].includes(demo))
      $({ screen: 'tryRead', batch: 'tryBatch', paper: 'tryPaper', check: 'tryDeck' }[demo]).click();
    return;
  }
  const decoded = new TextDecoder().decode(
    Uint8Array.from(atob(node.dataset.chart), (c) => c.charCodeAt(0)),
  );
  const payload = JSON.parse(decoded);
  if (payload.zh === true) {
    zh = true;
    labelsUI();
  }
  if (payload.paper) {
    const page = new Image();
    page.src = 'data:image/png;base64,' + node.dataset.image;
    await page.decode();
    const ctx = whiteSheet(page.naturalWidth, page.naturalHeight);
    ctx.drawImage(page, 0, 0);
    node.remove();
    sample();
    showPanel({ ...payload.paper, canvas: ctx.canvas });
    return;
  }
  const spec = normalize(payload.spec);
  const data = node.dataset.image;
  node.remove();
  if (!data) {
    tableAdopt(spec, t('Review snapshot', '复核快照'));
    return;
  }
  const im = new Image();
  im.src = 'data:image/png;base64,' + data;
  await im.decode();
  const canvas = document.createElement('canvas');
  canvas.width = im.naturalWidth;
  canvas.height = im.naturalHeight;
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0);
  const rec = spec.scan;
  const config = {
    ...spec,
    plot: rec.plot,
    range: rec.range,
    scalePixels: rec.scalePixels,
    kind: rec.method,
    decimals: rec.decimals,
    tolerance: rec.tolerance,
    series: spec.series.map((s, i) => ({ name: s.name, color: rec.colors[i] })),
    xPixels: rec.xPixels,
  };
  adopt(spec, { canvas, config, name: 'source.png' }, true);
}
function startApp() {
  all('[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)));
  labelsUI();
  $('lang').onclick = () => {
    zh = !zh;
    labelsUI();
    renderAll();
  };
  $('guideBtn').onclick = () => explain('guide');
  $('skillBtn').onclick = () => explain('agent');
  all('dialog').forEach((d) => {
    d.querySelector('.close').onclick = () => d.close();
    d.addEventListener('click', (e) => {
      const b = d.getBoundingClientRect();
      if (
        e.target === d &&
        (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      )
        d.close();
    });
  });
  $('showDots').onchange = showSource;
  $('kinds').onclick = (e) => {
    const k = e.target.closest('[data-kind]')?.dataset.kind;
    if (k) changeType(k);
  };
  $('source').onclick = (e) => {
    if (!current.scan || !$('showDots').checked) return;
    const [x, y] = canvasLocation(e, $('source'));
    let best = null,
      distance = Infinity;
    current.scan.traces.forEach((s, j) =>
      s.forEach(({ xy }, i) => {
        if (!xy) return;
        const dist = Math.hypot(x - xy[0], y - xy[1]);
        if (dist < distance) {
          distance = dist;
          best = { i, j };
        }
      }),
    );
    if (best && distance < sourceData.canvas.width * 0.058) focusCell(best.i, best.j);
  };
  $('preview').onclick = (e) => {
    const p = e.target.closest('.mark');
    if (p) focusCell(Number(p.dataset.idx), Number(p.dataset.series));
  };
  $('cellOrigin').onchange = () => {
    if (!selected) return;
    const next = structuredClone(current);
    next.series[selected.j].origins[selected.i] = $('cellOrigin').value;
    adopt(next);
  };
  $('restore').onclick = () => {
    if (!selected || !sourceData.canvas) return;
    const { i, j } = selected;
    const next = structuredClone(current);
    const measured = next.scan?.traces?.[j]?.[i]?.measured;
    if (!Number.isFinite(measured)) return;
    next.series[j].values[i] = measured;
    next.series[j].origins[i] = 'estimate';
    adopt(next);
  };
  $('clearCell').onclick = () => {
    if (!selected) return;
    const { i, j } = selected;
    const next = structuredClone(current);
    next.series[j].values[i] = null;
    next.series[j].origins[i] = 'missing';
    try {
      adopt(next);
    } catch (err) {
      warn(err.message);
    }
  };
  $('details').onclick = () => {
    for (const k of ['title', 'axis', 'unit']) $(k).value = current[k];
    $('credit').value = current.source;
    $('showLegend').checked = chartAppearance(current).legend !== 'none';
    $('valueOption').hidden = !!current.stacked;
    $('showValues').checked = !!current.showValues;
    openDialog('meta');
    $('title').focus();
  };
  $('useMeta').onclick = () => {
    try {
      const next = {
        ...current,
        title: $('title').value,
        axis: $('axis').value,
        unit: $('unit').value,
        source: $('credit').value,
        showLegend: $('showLegend').checked,
        showValues: !$('valueOption').hidden && $('showValues').checked,
      };
      if (current.style) {
        const wasVisible = chartAppearance(current).legend !== 'none';
        if (wasVisible === next.showLegend) next.showLegend = current.showLegend;
        else {
          next.style = structuredClone(current.style);
          if (next.style.override) delete next.style.override.legend;
          if (next.showLegend && chartAppearance(next).legend === 'none')
            next.style.override = { ...next.style.override, legend: 'b' };
        }
      } else if (next.showValues && ['line', 'scatter'].includes(next.kind))
        next.style = { mode: 'polished' };
      adopt(next);
      $('meta').close();
    } catch (e) {
      issue('meta', e.message);
    }
  };
  $('undo').onclick = undoLast;
  $('nextGap').onclick = () => {
    const columns = current.labels.length;
    const size = columns * current.series.length;
    const start = selected ? selected.j * columns + selected.i : -1;
    // Follow the table's reading order. Missing values stay blank until the user edits them.
    for (let step = 1; step <= size; step++) {
      const slot = (start + step) % size;
      const i = slot % columns;
      const j = Math.floor(slot / columns);
      if (current.series[j].values[i] !== null) continue;
      focusCell(i, j);
      // The series name stays pinned on the left when the table scrolls.
      $('v' + j + '-' + i)?.scrollIntoView({ block: 'nearest', inline: 'end' });
      return;
    }
  };
  const narrow = matchMedia('(max-width: 810px)');
  const positionTrial = () => {
    const target = narrow.matches ? $('resolution') : $('tip');
    target.after($('tryEdit'));
  };
  narrow.addEventListener('change', positionTrial);
  positionTrial();
  $('tryEdit').onclick = () => {
    if (!sourceData.sample || $('tryEdit').hidden) return;
    const next = structuredClone(current);
    const pct = next.series[0].values[2] === 0.56;
    next.series[0].values[2] = pct ? 0.92 : 72;
    next.series[0].origins[2] = 'manual';
    adopt(next);
    if (narrow.matches) {
      selected = { i: 2, j: 0 };
      activeUI();
      $('preview').scrollIntoView({ block: 'center' });
    } else focusCell(2, 0);
    if (pct) {
      message(
        t('Changed to 92%. Choose Undo to restore 56%.', '已改为 92%。点击「撤销」可恢复为 56%。'),
      );
      return;
    }
    message(
      t(
        'March changed to 72. Choose Undo to return to the estimate.',
        '三月已改为 72。点击「撤销」可返回估算值。',
      ),
    );
  };
  $('reset').onclick = sample;
  $('also').onclick = () => toggleMenu($('menu').hidden);
  $('reviewBtn').onclick = prepareReview;
  $('saveReview').onclick = saveReview;
  $('compareBtn').onclick = () => {
    toggleMenu(false);
    openDialog('comparison');
  };
  $('saveComparison').onclick = saveComparison;
  all('[data-format]').forEach((el) => (el.onclick = () => download(el.dataset.format)));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.more')) toggleMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('menu').hidden) {
      toggleMenu(false);
      $('also').focus();
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z' &&
      !e.target.matches('input,textarea') &&
      !document.querySelector('dialog[open]')
    ) {
      e.preventDefault();
      undoLast();
    }
  });
  $('load').onclick = () => $('imageFile').click();
  $('openTable').onclick = () => $('tableFile').click();
  for (const id of ['imageFile', 'tableFile', 'deckFile'])
    $(id).onchange = (e) => {
      readFile(e.target.files[0]);
      e.target.value = '';
    };
  $('paste').onclick = () => tableDialog();
  $('useTable').onclick = useTable;
  $('adjust').onclick = () => beginTrace(sourceData, true);
  document.addEventListener('paste', (event) => {
    if (document.querySelector('dialog[open]') || event.target.matches('input,textarea')) return;
    const file = event.clipboardData.files[0],
      text = event.clipboardData.getData('text/plain');
    if (file) {
      event.preventDefault();
      readFile(file);
    } else if (text.includes('\n') || text.includes('\t')) {
      event.preventDefault();
      tableDialog(text);
    }
  });
  let dragDepth = 0;
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('dragenter', (e) => {
    if (document.querySelector('dialog[open]') || !e.dataTransfer.types.includes('Files')) return;
    dragDepth++;
    $('drop').hidden = false;
  });
  document.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('drop').hidden = true;
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('drop').hidden = true;
    if (!document.querySelector('dialog[open]')) readFile(e.dataTransfer.files[0]);
  });
  setupDeck();
  setupLook();
  setupTransfer();
  setupPanels();
  setupTrace();
  initialData().catch((e) => {
    warn(e.message);
    $('save').disabled = true;
  });
}
