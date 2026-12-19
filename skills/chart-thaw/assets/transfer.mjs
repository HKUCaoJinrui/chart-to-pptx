async function copyForExcel() {
  toggleMenu(false);
  let text;
  try {
    text = excelText(current);
  } catch (e) {
    warn(e.message);
    return;
  }
  // Only the button initiates a write. Never read from the system clipboard.
  try {
    await navigator.clipboard.writeText(text);
    message(
      t(
        'Table copied. Paste into Excel. Use the workbook to keep exact labels and origins.',
        '已复制表格，可粘贴到 Excel。若需保留原始标签和来源，请下载工作簿。'
      )
    );
  } catch {
    $('copyText').value = text;
    openDialog('copyFallback');
    $('copyText').focus();
    $('copyText').select();
  }
}

function setupTransfer() {
  const box = $('bulk'),
    input = $('bulkText'),
    switchRows = $('transpose'),
    apply = $('applyRange');
  let base, anchor, draft;
  function renderEdits() {
    issue('bulk');
    draft = null;
    apply.disabled = true;
    $('differences').hidden = true;
    const body = $('bulkRows'),
      summary = $('bulkCount');
    body.replaceChildren();
    summary.textContent = '';
    const first = base.series[anchor.j].name + ' · ' + base.labels[anchor.i];
    $('bulkStart').textContent = t('Starting at ', '起始位置为 ') + first;
    if (!input.value) return;
    try {
      const plan = previewEdits(base, input.value, anchor, switchRows.checked, zh);
      if (plan.table)
        $('bulkStart').textContent = t(
          'All headings and category names match.',
          '全部表头和类别名称均一致。'
        );
      const n = plan.edits.length;
      if (!n) {
        summary.textContent = t('No values changed.', '没有数值发生变化。');
        return;
      }
      const content = document.createDocumentFragment();
      const show = (spec, i, j) => displayValue(spec.series[j].values[i], spec.series[j]) ?? '—';
      for (const { i, j } of plan.edits) {
        const row = document.createElement('tr');
        for (const value of [
          base.labels[i],
          base.series[j].name,
          show(base, i, j),
          show(plan.next, i, j),
        ])
          row.insertCell().textContent = value;
        if (plan.next.series[j].values[i] === null) row.lastElementChild.className = 'cleared';
        content.append(row);
      }
      body.append(content);
      $('differences').hidden = false;
      $('differences').scrollTop = 0;
      summary.textContent = t(
        `${n} ${n === 1 ? 'change' : 'changes'}${plan.gaps ? ', including ' + plan.gaps + ' cleared' : ''}`,
        `更改 ${n} 个${plan.gaps ? '，含清空 ' + plan.gaps + ' 个' : ''}`
      );
      draft = plan;
      apply.disabled = false;
    } catch (e) {
      issue('bulk', e.message);
    }
  }
  function prepare(text = '') {
    toggleMenu(false);
    base = current;
    anchor = selected || { i: 0, j: 0 };
    input.value = text;
    switchRows.checked = false;
    openDialog('bulk');
    renderEdits();
    input.focus();
  }
  $('copyExcel').onclick = copyForExcel;
  $('copyFallback').onclose = () => {
    $('copyText').value = '';
  };
  $('pasteRange').onclick = () => prepare();
  input.oninput = renderEdits;
  switchRows.onchange = renderEdits;
  box.onclose = () => {
    input.value = '';
    $('bulkRows').replaceChildren();
    $('bulkStart').textContent = '';
    $('bulkCount').textContent = '';
    issue('bulk');
    draft = base = anchor = null;
  };
  apply.onclick = () => {
    if (!draft || current !== base) return;
    const { edits, next } = draft;
    const { i, j } = edits[0];
    adopt(next);
    box.close();
    focusCell(i, j);
    message(
      t('Changes applied. Undo restores the entire range.', '已应用更改。点击「撤销」即可还原整块数据。')
    );
  };
  $('grid').addEventListener('paste', (event) => {
    const field = event.target.closest('input');
    if (!field) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text || !/[\t\r\n]/.test(text)) return;
    // A single copied label often ends with a newline.
    if (!/[\t\r\n]/.test(text.replace(/\r?\n$/, '')) && field.dataset.i === undefined) return;
    event.preventDefault();
    if (field.dataset.i === undefined) {
      warn(
        t(
          'Paste into a numeric cell to change a range. For new headers use Paste table.',
          '请在数值单元格中粘贴更正值。如需导入新表头，请使用「粘贴表格」。'
        )
      );
      return;
    }
    // Blur can commit an individual edit. Finish it before taking the snapshot.
    field.blur();
    selected = { i: Number(field.dataset.i), j: Number(field.dataset.j) };
    prepare(text);
  });
}
