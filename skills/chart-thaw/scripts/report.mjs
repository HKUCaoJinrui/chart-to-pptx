// Static, filterable report for the original deck. No formulas, address
// hyperlinks, hidden sheets, copied images or workbook relationships.
import { escapeXML, insist, percentFormats } from './model.mjs';
import { differences } from './cells.mjs';
import { zip } from './zip.mjs';
import { XML, R, S, letter, rels, types } from './ooxml.mjs';

function reportStyles() {
  const font = (color, bold = false, size = 11) =>
    `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
  const fill = (hex) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf = (font, fill, format = 0, wrap = false, right = false) =>
    `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyBorder="1" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" wrapText="${wrap ? 1 : 0}"${right || format ? ' horizontal="right" indent="1"' : ''}/></xf>`;
  const formats = percentFormats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${f}"/>`);
  const cells = [
    xf(0, 0),
    xf(1, 2),
    xf(2, 3),
    xf(3, 4),
    xf(4, 5),
    xf(5, 6),
    xf(0, 7),
    xf(0, 0, 0, true),
    ...percentFormats.map((_, i) => xf(0, 0, 164 + i)),
    xf(0, 0, 0, false, true),
  ];
  return (
    XML +
    `<styleSheet xmlns="${S}"><numFmts count="${formats.length}">${formats.join('')}</numFmts>
 <fonts count="6">${font('18324E')}${font('FFFFFF', true, 14)}${font('31577C')}${font('FFFFFF', true)}${font('944100', true)}${font('08614E', true)}</fonts>
 <fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
 ${['132D4B', 'EAF0FF', '2154BC', 'FFE7C2', 'DBF4E6', 'EDF1F5'].map(fill).join('')}</fills>
 <borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE7EBF3"/></bottom><diagonal/></border></borders>
 <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
 <cellXfs count="${cells.length}">${cells.join('')}</cellXfs>
 <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  );
}
function reportCell(v, col, row, style = 0) {
  const ref = letter(col) + row;
  if (v == null) return `<c r="${ref}" s="6"/>`;
  if (typeof v === 'number' && Number.isFinite(v))
    return `<c r="${ref}" s="${style || 13}"><v>${v}</v></c>`;
  const value = String(v)
    .replace(/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/gu, ' ')
    .replace(/_x[0-9a-f]{4}_/gi, (m) => '_x005F_' + m.slice(1));
  insist(value.length <= 30000, 'Report label too long.');
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXML(value)}</t></is></c>`;
}
function reportSheet(caption, description, headers, widths, lines) {
  const end = letter(headers.length - 1);
  const maxRow = 3 + lines.length;
  function row(values, n, styles, height) {
    return `<row r="${n}" ht="${height}" customHeight="1">${values.map((value, i) => reportCell(value, i, n, styles[i])).join('')}</row>`;
  }
  const filter = lines.length ? `<autoFilter ref="A3:${end}${maxRow}"/>` : '';
  const columns = widths.map(
    (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
  );
  const data = [
    row([caption], 1, [1], 31),
    row([description], 2, [2], 24),
    row(
      headers,
      3,
      headers.map(() => 3),
      24
    ),
  ];
  for (const [i, { values, styles, height }] of lines.entries())
    data.push(row(values, i + 4, styles || [], height || 20));
  return (
    XML +
    `<worksheet xmlns="${S}"><dimension ref="A1:${end}${maxRow}"/>
 <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A4" sqref="A4"/></sheetView></sheetViews>
 <cols>${columns.join('')}</cols><sheetData>${data.join('')}</sheetData>${filter}
 <mergeCells count="2"><mergeCell ref="A1:${end}1"/><mergeCell ref="A2:${end}2"/></mergeCells>
 <pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
 <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`
  );
}

export function deckWorkbook(rows, chinese = false) {
  const tr = (en, cn) => (chinese ? cn : en);
  insist(
    rows.length <= 500,
    tr('Report limit is 500 top-level objects.', '核对表最多支持 500 个顶层对象。')
  );
  const names = chinese ? ['概况', '差异', '数据'] : ['Overview', 'Differences', 'Values'];
  const columns = chinese ? ['页码', '对象'] : ['Slide', 'Object'];
  const text = {
    missing: tr('No workbook', '缺工作簿'),
    linked: tr('External link', '外部链接'),
    unchecked: tr('Chart only', '仅图表'),
    cells: tr('Excel only', '仅工作表'),
    match: tr('Match', '一致'),
    different: tr('Review', '待核对'),
    skipped: tr('Skipped', '已跳过'),
    picture: tr('Picture', '图片'),
  };
  const actions = {
    missing: tr('Check the saved values before restoring Edit Data.', '恢复编辑前核对保存值。'),
    linked: tr('External file unopened. Check with the owner.', '未打开外部文件，请核实来源。'),
    unchecked: tr('No independent cell check. Inspect the source.', '未能核对工作表，请检查来源。'),
    cells: tr(
      'No usable chart snapshot. Check the referenced cells.',
      '缺少图表缓存，请检查引用的单元格。'
    ),
    match: tr(
      'Saved labels and values agree. Check the reporting date.',
      '标签和数值一致，请核对报告日期。'
    ),
    different: tr('Compare both readings on the Differences tab.', '编辑前请先在“差异”页对比两组数据。'),
    skipped: tr('Inspect the original object.', '请查看原对象。'),
    picture: tr(
      'Picture excluded from data. Use Read pictures separately.',
      '未提取图片数值，可以另行批量识别。'
    ),
  };
  const format = (s) => {
    const k = percentFormats.indexOf(s?.format);
    return k < 0 ? 0 : 8 + k;
  };
  const fieldName = chinese
    ? { category: '类别', series: '系列', value: '数值' }
    : { category: 'Category', series: 'Series', value: 'Value' };
  const summary = [],
    mismatches = [],
    values = [];
  let charts = 0,
    checked = 0,
    conflicts = 0;
  for (const row of rows) {
    const key = [row.slide, Number.isSafeInteger(+row.id) ? +row.id : '?'];
    if (!row.picture) charts++;
    const src = row.reason || row.picture ? null : row.spec;
    const plot = src && row.basis !== 'embedded workbook cells' ? src : null;
    const book = src ? row.comparison?.cells : null;
    const loc = row.comparison?.locations;
    const paired = plot && book;
    const changes = paired ? differences(plot, book, loc, Infinity) : null;
    const count = changes?.count;
    if (paired) {
      checked++;
      insist(count === (row.changes?.count || 0), 'Inconsistent chart comparison.');
      if (count) conflicts++;
    }
    const status = row.reason
      ? 'skipped'
      : row.picture
        ? 'picture'
        : !src
          ? 'skipped'
          : paired
            ? count
              ? 'different'
              : 'match'
            : book
              ? 'cells'
              : ['linked', 'missing'].includes(row.state)
                ? row.state
                : 'unchecked';
    const style = status === 'match' ? 5 : status === 'picture' ? 6 : 4;
    const size = src ? src.series.length * src.labels.length : null;
    const title = row.objectName || src?.title;
    const note = src && src.title !== title ? src.title : null;
    summary.push({
      values: [...key, text[status], title, count, size, actions[status], note],
      styles: [0, 0, style, 7, count ? 4 : 0, 0, 7, 7],
      height: note ? 54 : 42,
    });
    if (!src) continue;
    for (const d of changes?.examples || []) {
      const s = d.series - 1;
      mismatches.push({
        values: [
          ...key,
          d.address ?? null,
          fieldName[d.field],
          d.chart,
          d.cell,
          d.seriesName,
          d.category,
          d.row || null,
          title,
        ],
        styles: [
          0,
          0,
          0,
          4,
          d.field === 'value' ? format(plot.series[s]) : 0,
          d.field === 'value' ? format(book.series[s]) : 0,
          0,
          0,
          0,
          0,
        ],
      });
    }
    const n = Math.max(plot?.labels.length || 0, book?.labels.length || 0);
    insist(
      values.length + n * src.series.length <= 25000,
      tr(
        'Report limit is 25,000 chart points. Download individual charts.',
        '核对表最多支持 25,000 个数据点。请分别导出图表。'
      )
    );
    const edits = new Set((changes?.examples || []).map((d) => d.series + '/' + d.row));
    for (let j = 0; j < src.series.length; j++) {
      const p = plot?.series[j],
        q = book?.series[j];
      for (let i = 0; i < n; i++) {
        const flag =
          edits.has(j + 1 + '/' + (i + 1)) || edits.has('0/' + (i + 1)) || edits.has(j + 1 + '/0');
        const state = flag ? 'different' : paired ? 'match' : status;
        values.push({
          values: [
            ...key,
            p?.name ?? q?.name,
            plot?.labels[i] ?? book?.labels[i],
            p?.values[i],
            q?.values[i],
            loc?.[j]?.value?.[i],
            text[state],
            j + 1,
            i + 1,
            q?.name,
            book?.labels[i],
            title,
          ],
          styles: [0, 0, 0, 0, format(p), format(q), 0, flag ? 4 : paired ? 5 : 6],
        });
      }
    }
  }
  const sheets = [
    reportSheet(
      tr(
        `ChartThaw    /    ${charts} native chart${charts === 1 ? '' : 's'}    ·    ${checked} compared    ·    ${conflicts} with differences`,
        `ChartThaw    /    ${charts} 张原生图表    ·    ${checked} 张完成对照    ·    ${conflicts} 张有差异`
      ),
      tr(
        'Top-level objects in the saved deck. No external files opened. A match cannot establish freshness.',
        '仅检查原文件的顶层对象。未打开外部链接。两组数值一致也无法证明数据已更新。'
      ),
      [
        ...columns,
        ...(chinese
          ? ['结果', '图表名称', '差异数', '数据点', '检查建议', '另附图内标题或提示']
          : ['Result', 'Chart', 'Differences', 'Points', 'Next check', 'Additional plot title or note']),
      ],
      [11, 12, 20, 38, 17, 13, 53, 39],
      summary
    ),
    reportSheet(
      tr(
        `Differences    /    ${mismatches.length} field${mismatches.length === 1 ? '' : 's'} to review`,
        `差异    /    ${mismatches.length} 处待核对`
      ),
      tr(
        'Static cells only. A gray blank means no value on that side. Check source dates before choosing.',
        '只对比静态单元格。灰色空格表示该侧无值。选择前请核对日期和来源。'
      ),
      [
        ...columns,
        ...(chinese
          ? ['来源单元格', '字段', '图表保存值', '工作表值', '系列', '类别', '序号', '图表名称']
          : ['Source cell', 'Field', 'PowerPoint', 'Excel', 'Series', 'Category', 'Point', 'Chart']),
      ],
      [11, 12, 25, 17, 21, 21, 26, 27, 12, 40],
      mismatches
    ),
    reportSheet(
      tr(
        `Values    /    ${values.length} chart point${values.length === 1 ? '' : 's'}`,
        `数据    /    ${values.length} 个数据点`
      ),
      tr(
        'Filter by slide and object. A changed category or series flags each affected point. Missing sources and gaps stay blank.',
        '可按页码和对象筛选。类别或系列变化时会标记相关数据点。缺失的来源或数据保留为空。'
      ),
      [
        ...columns,
        ...(chinese
          ? [
              '系列',
              '类别',
              '图表保存值',
              '工作表值',
              '来源单元格',
              '结果',
              '系列编号',
              '数据序号',
              '工作表系列',
              '工作表类别',
              '图表名称',
            ]
          : [
              'Series',
              'Category',
              'PowerPoint',
              'Excel',
              'Source cell',
              'Result',
              'Series ID',
              'Point',
              'Excel series',
              'Excel category',
              'Chart',
            ]),
      ],
      [11, 12, 24, 24, 21, 21, 25, 20, 14, 12, 24, 24, 40],
      values
    ),
  ];
  const entries = {
    'xl/workbook.xml': 'spreadsheetml.sheet.main',
    'xl/styles.xml': 'spreadsheetml.styles',
  };
  const files = {};
  const links = [];
  for (const [i, sheet] of sheets.entries()) {
    const path = 'worksheets/sheet' + (i + 1) + '.xml';
    links.push(['worksheet', path]);
    entries['xl/' + path] = 'spreadsheetml.worksheet';
    files['xl/' + path] = sheet;
  }
  const tabs = names
    .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');
  return zip({
    '[Content_Types].xml': types(entries),
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml':
      XML +
      `<workbook xmlns="${S}" xmlns:r="${R}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${tabs}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(...links, ['styles', 'styles.xml']),
    'xl/styles.xml': reportStyles(),
    ...files,
  });
}
