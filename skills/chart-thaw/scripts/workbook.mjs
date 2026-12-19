import { escapeXML, normalize, originText, percentFormats, isoToSerial, validNumber } from './model.mjs';
import { chartAppearance } from './appearance.mjs';
import { zip } from './zip.mjs';

import { XML, R, A, C, S, letter, rels, types } from './ooxml.mjs';
import { chartXML } from './chart.mjs';

function styles(hasPercent, dates) {
  const codes = dates ? [...percentFormats, 'yyyy-mm-dd'] : hasPercent ? percentFormats : [];
  const formats = codes.length
    ? `<numFmts count="${codes.length}">${codes
        .map((format, i) => `<numFmt numFmtId="${164 + i}" formatCode="${format}"/>`)
        .join('')}</numFmts>`
    : '';
  const percentStyles = codes.length
    ? codes
        .map(
          (_, i) =>
            `<xf numFmtId="${164 + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
        )
        .join('')
    : '';
  const font = (bold = false, hex = '172437') =>
    `<font>${bold ? '<b/>' : ''}<sz val="11"/><color rgb="FF${hex}"/><name val="Calibri"/></font>`;
  const fill = (hex) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf = (fontId, fillId) =>
    `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`;
  return (
    XML +
    `<styleSheet xmlns="${S}">${formats}
  <fonts count="3">${font()}${font(true, 'FFFFFF')}${font(false, '844800')}</fonts>
  <fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
  ${fill('183759')}${fill('FFF1CE')}${fill('E7EBF1')}</fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${4 + codes.length}">${xf(0, 0)}${xf(1, 2)}${xf(2, 3)}${xf(0, 4)}${percentStyles}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`
  );
}

// The Chart tab contains a second native chart object, linked to the same Data range.
// Keep Data first so PowerPoint still opens the editable grid.
function excelDrawing() {
  const ns = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  return (
    XML +
    `<xdr:wsDr xmlns:xdr="${ns}" xmlns:a="${A}" xmlns:c="${C}" xmlns:r="${R}">
   <xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>180000</xdr:colOff>
     <xdr:row>0</xdr:row><xdr:rowOff>180000</xdr:rowOff></xdr:from>
     <xdr:ext cx="8316000" cy="4716000"/>
     <xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart"/>
       <xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>
       <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
       <a:graphic><a:graphicData uri="${C}"><c:chart r:id="rId1"/></a:graphicData></a:graphic>
     </xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`
  );
}

// Pass strings through the shared string table. No input, including a label starting
// with an equals sign, can turn into a formula or an external workbook link.
export function workbook(raw) {
  const spec = normalize(raw);
  const ss = new Map();
  let refs = 0;
  function ref(v) {
    if (!ss.has(v)) ss.set(v, ss.size);
    refs++;
    return ss.get(v);
  }
  function cell(v, col, row, style) {
    const a = `r="${letter(col)}${row}" s="${style}"`;
    if (v === null) return `<c ${a}/>`;
    return typeof v === 'number' ? `<c ${a}><v>${v}</v></c>` : `<c ${a} t="s"><v>${ref(v)}</v></c>`;
  }
  function sheet(rows, widths) {
    const cols = widths
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join('');
    const content = rows
      .map(
        ({ values, styles }, i) =>
          `<row r="${i + 1}" ht="${i ? 19 : 25}" customHeight="1">${values
            .map((v, j) => cell(v, j, i + 1, styles?.[j] ?? (i === 0 ? 1 : 0)))
            .join('')}</row>`,
      )
      .join('');
    return (
      XML +
      `<worksheet xmlns="${S}"><dimension ref="A1:${letter(widths.length - 1)}${rows.length}"/>
      <sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="19"/><cols>${cols}</cols><sheetData>${content}</sheetData></worksheet>`
    );
  }
  const header = [spec.axis, ...spec.series.map((s) => s.name)];
  const data = [{ values: header }];
  const evidence = [{ values: header }];
  for (const [i, x] of spec.labels.entries()) {
    const marks = spec.series.map((s) => s.origins[i]);
    const styles = [0, ...marks.map((o) => (o === 'estimate' ? 2 : o === 'missing' ? 3 : 0))];
    const dataStyles = [
      0,
      ...spec.series.map((s, j) =>
        s.format && s.values[i] !== null ? 4 + percentFormats.indexOf(s.format) : styles[j + 1],
      ),
    ];
    const key = spec.dates ? isoToSerial(x, spec.dates.system) : x;
    if (spec.dates) {
      styles[0] = 9;
      dataStyles[0] = 9;
    }
    data.push({ values: [key, ...spec.series.map((s) => s.values[i])], styles: dataStyles });
    evidence.push({ values: [key, ...marks.map((o) => originText[o])], styles });
  }
  evidence.push(
    { values: [] },
    { values: ['Title', spec.title] },
    { values: ['Source', spec.source] },
    { values: ['Unit', spec.unit || 'Unspecified'] },
    {
      values: [
        'Reading this sheet',
        'Origins at export. Amber cells are estimates. Gray cells are gaps.',
      ],
    },
  );
  const width = header.map((v, i) => Math.min(55, Math.max(i ? 19 : 24, v.length + 5)));
  const dataPart = sheet(data, width);
  if (spec.scan?.auto && Array.isArray(spec.scan.traces)) {
    const auto = spec.scan.auto;
    evidence.push(
      { values: [] },
      { values: ['Image review', 'At export · check labels, scale and units'], styles: [1, 1] },
    );
    evidence.push({
      values: [
        'Scale estimate',
        auto.basis === 'labels' ? 'Printed values on the image' : 'Axis tick labels',
      ],
    });
    const anchors = auto.anchors;
    if (
      Array.isArray(anchors) &&
      anchors.length >= 2 &&
      anchors.length <= 100 &&
      anchors.every((q) => Number.isFinite(q?.value) && Number.isFinite(q?.at))
    )
      evidence.push({
        values: [
          'Scale marks',
          anchors.map((q) => String(q.value) + ' at ' + Math.round(q.at) + ' px').join(' · '),
        ],
      });
    const local = spec.scan.windows;
    if (
      Array.isArray(local?.labelIndices) &&
      local.labelIndices.length <= spec.labels.length &&
      typeof local.language === 'string' &&
      /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(local.language)
    )
      evidence.push({
        values: [
          'Windows OCR · ' + local.language,
          local.labelIndices.length + ' names at import · confirm against the image',
        ],
      });
    const paper = spec.scan.paper;
    if (paper && Number.isSafeInteger(paper.page)) {
      evidence.push({ values: ['PDF page', paper.page] });
      if (Array.isArray(paper.box) && paper.box.length === 4 && paper.box.every(Number.isFinite))
        evidence.push({ values: ['Page crop · L T R B', paper.box.join('  ')] });
      if (Array.isArray(paper.textLabelIndices) && paper.textLabelIndices.length <= spec.labels.length)
        evidence.push({
          values: [
            'PDF text labels',
            paper.textLabelIndices.length + ' at import · confirm against the rendered figure',
          ],
        });
      if (
        Array.isArray(paper.selection) &&
        paper.selection.length === 4 &&
        paper.selection.every(Number.isFinite)
      )
        evidence.push({ values: ['Panel · pixels', paper.selection.join('  ')] });
      if (typeof paper.pdfSHA256 === 'string' && /^[a-f0-9]{64}$/.test(paper.pdfSHA256))
        evidence.push({ values: ['PDF SHA-256', paper.pdfSHA256] });
    }
    if (spec.stacked)
      evidence.push({
        values: ['Stacked chart', 'Check each segment length and the total. No forced normalization.'],
      });
    evidence.push({
      values: [
        'How to check',
        'Compare estimates with the original image. Pixel positions use the top left as origin.',
      ],
    });
    evidence.push({ values: header, styles: header.map(() => 1) });
    for (const [i, x] of spec.labels.entries()) {
      const entries = spec.series.map((s, j) => {
        if (s.origins[i] !== 'estimate') return originText[s.origins[i]];
        const mark = spec.scan.traces?.[j]?.[i];
        const how = mark?.printed
          ? 'Text + bar'
          : Number.isFinite(mark?.from)
            ? 'Segment from ' + mark.from
            : 'Mark';
        const pos = mark?.xy;
        return Array.isArray(pos) && pos.length === 2 && pos.every(Number.isFinite)
          ? how + ' · ' + pos.map((v) => Math.round(v)).join(', ') + ' px'
          : 'Image estimate';
      });
      evidence.push({ values: [x, ...entries] });
    }
  }
  if (spec.style) {
    const view = chartAppearance(spec);
    const names = { faithful: 'Faithful', polished: 'Polished', template: 'Template' };
    evidence.push(
      { values: [] },
      { values: ['Chart formatting', 'Settings at export'], styles: [1, 1] },
      { values: ['Style', names[view.mode] + ' · ' + view.font] },
      {
        values: [
          'Value axis',
          view.scale
            ? 'Fixed · ' +
              view.scale[0] +
              ' to ' +
              view.scale[1] +
              ' · step ' +
              view.scale[2] +
              ' (stored units)'
            : 'Automatic',
        ],
      },
    );
    if (view.scale)
      evidence.push({
        values: ['Changing the range', 'Set bounds to Auto in Office before edits outside this range.'],
      });
    const trace = spec.scan?.traces;
    if (
      Array.isArray(trace) &&
      trace.length === spec.series.length &&
      trace.every((s) => Array.isArray(s) && s.length === spec.labels.length)
    ) {
      // Preserve measured values as a static, separate table. Only Data
      // drives the chart and subsequent Office edits never rewrite this log.
      evidence.push(
        { values: [] },
        {
          values: ['Original measurements', 'Before corrections · blank means unreadable'],
          styles: [1, 1],
        },
        { values: header, styles: header.map(() => 1) },
      );
      for (const [i, x] of spec.labels.entries()) {
        const row = trace.map((s) => (validNumber(s[i]?.measured) ? s[i].measured : null));
        const styles = [
          spec.dates ? 9 : 0,
          ...spec.series.map((s, j) =>
            row[j] === null ? 3 : s.format ? 4 + percentFormats.indexOf(s.format) : 0,
          ),
        ];
        evidence.push({ values: [spec.dates ? isoToSerial(x, spec.dates.system) : x, ...row], styles });
      }
    }
  }
  const evidencePart = sheet(
    evidence,
    spec.scan?.auto || spec.style
      ? width.map((w, i) => Math.max(w, i === 1 && spec.style ? 45 : 30))
      : width,
  );
  const strings = [...ss.keys()]
    .map(
      (s) =>
        `<si><t xml:space="preserve">${escapeXML(s.replace(/_x[0-9a-f]{4}_/gi, (m) => '_x005F_' + m.slice(1)))}</t></si>`,
    )
    .join('');
  return zip({
    '[Content_Types].xml': types({
      'xl/workbook.xml': 'spreadsheetml.sheet.main',
      'xl/styles.xml': 'spreadsheetml.styles',
      'xl/worksheets/sheet1.xml': 'spreadsheetml.worksheet',
      'xl/worksheets/sheet2.xml': 'spreadsheetml.worksheet',
      'xl/sharedStrings.xml': 'spreadsheetml.sharedStrings',
      'xl/worksheets/sheet3.xml': 'spreadsheetml.worksheet',
      'xl/drawings/drawing1.xml': 'drawing',
      'xl/charts/chart1.xml': 'drawingml.chart',
    }),
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml':
      XML +
      `<workbook xmlns="${S}" xmlns:r="${R}">${spec.dates ? `<workbookPr date1904="${spec.dates.system === 1904 ? 1 : 0}"/>` : ''}<bookViews><workbookView activeTab="0"/></bookViews>
      <sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Evidence" sheetId="2" r:id="rId2"/><sheet name="Chart" sheetId="3" r:id="rId5"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['worksheet', 'worksheets/sheet1.xml'],
      ['worksheet', 'worksheets/sheet2.xml'],
      ['styles', 'styles.xml'],
      ['sharedStrings', 'sharedStrings.xml'],
      ['worksheet', 'worksheets/sheet3.xml'],
    ),
    'xl/worksheets/sheet1.xml': dataPart,
    'xl/worksheets/sheet2.xml': evidencePart,
    'xl/sharedStrings.xml':
      XML + `<sst xmlns="${S}" count="${refs}" uniqueCount="${ss.size}">${strings}</sst>`,
    'xl/worksheets/sheet3.xml':
      XML +
      `<worksheet xmlns="${S}" xmlns:r="${R}"><sheetViews>
      <sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetData/><drawing r:id="rId1"/></worksheet>`,
    'xl/worksheets/_rels/sheet3.xml.rels': rels(['drawing', '../drawings/drawing1.xml']),
    'xl/drawings/drawing1.xml': excelDrawing(),
    'xl/drawings/_rels/drawing1.xml.rels': rels(['chart', '../charts/chart1.xml']),
    'xl/charts/chart1.xml': chartXML(spec, true),
    'xl/styles.xml': styles(
      spec.series.some((s) => s.format),
      spec.dates,
    ),
  });
}
