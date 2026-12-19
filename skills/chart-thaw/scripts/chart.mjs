import { escapeXML, normalize, caveat, isoToSerial } from './model.mjs';
import { chartAppearance } from './appearance.mjs';
import { XML, A, C, R, letter } from './ooxml.mjs';

export const solid = (hex) => `<a:solidFill><a:srgbClr val="${hex.replace('#', '')}"/></a:solidFill>`;
const val = (name, n) => `<c:${name} val="${n}"/>`;
const noLine = '<a:ln><a:noFill/></a:ln>';
const paint = (hex, width) => `<a:ln w="${width}" cap="rnd">${solid(hex)}<a:round/></a:ln>`;
const axisText = (size) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}">${solid('47566B')}<a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
const ref = (col, n) => `Data!$${col}$2:$${col}$${n + 1}`;

function cache(type, formula, values, format = 'General') {
  const points = values
    .map((v, j) => (v === null ? '' : `<c:pt idx="${j}"><c:v>${escapeXML(v)}</c:v></c:pt>`))
    .join('');
  const numFmt = type === 'num' ? `<c:formatCode>${format}</c:formatCode>` : '';
  return `<c:${type}Ref><c:f>${formula}</c:f><c:${type}Cache>${numFmt}${val('ptCount', values.length)}${points}</c:${type}Cache></c:${type}Ref>`;
}
function inkLine(color, pt, pattern = 'solid') {
  const dash = pattern === 'solid' ? '' : `<a:prstDash val="${pattern}"/>`;
  return `<a:ln w="${Math.max(1, Math.round(pt * 12700))}" cap="rnd">${solid(color)}${dash}<a:round/></a:ln>`;
}
function faceRun(font, size, ink, bold) {
  return `<a:defRPr sz="${Math.round(size * 100)}" b="${bold ? 1 : 0}">${solid(ink)}<a:latin typeface="${escapeXML(font)}"/></a:defRPr>`;
}
function lookText(l, role) {
  const { font, bold } = l;
  const angle = role === 'category' ? l.angle : 0;
  const size = role === 'category' ? l.size : l[role + 'Size'];
  const ink = role === 'category' ? l.text : l[role + 'Text'];
  const rot = angle ? ` rot="${Math.round(angle * 60000)}"` : '';
  return `<c:txPr><a:bodyPr${rot}/><a:lstStyle/><a:p><a:pPr>${faceRun(font, size, ink, bold)}</a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
}
function tickFormat(l, base) {
  if (!l.scale || base === 'yyyy-mm-dd') return base;
  const prefix = l.unit.startsWith('$') ? '"$"' : '';
  const suffix = l.unit.replace('$', '');
  const number = l.comma ? '#,##0' : '0';
  const decimals = l.digits ? '.' + '0'.repeat(l.digits) : '';
  return prefix + number + decimals + (suffix === '%' ? '%' : suffix ? '"' + suffix + '"' : '');
}
function rangeXML(l) {
  return l.scale ? val('max', l.scale[1]) + val('min', l.scale[0]) : '';
}
function lookLayout(plot) {
  if (!plot) return '<c:layout/>';
  const [l, t, r, b] = plot;
  const n = (x) => Number(x.toFixed(7));
  return `<c:layout><c:manualLayout>${val('layoutTarget', 'inner')}${val('xMode', 'edge')}${val('yMode', 'edge')}${val('wMode', 'factor')}${val('hMode', 'factor')}${val('x', n(l))}${val('y', n(t))}${val('w', n(r - l))}${val('h', n(b - t))}</c:manualLayout></c:layout>`;
}
function lookHeading(spec, l, box) {
  const image = spec.style.image;
  if (!box.sourceTitle || !image || !l.hasTitle) return '';
  const pos = l.titleAlign;
  let layout = '<c:layout/>';
  if (image.titleCenter && l.mode === 'faithful' && l.plot) {
    const fraction = Math.min(0.42, l.titleSize / box.height);
    const y = Number(Math.max(0, image.titleCenter - fraction * 0.64).toFixed(6));
    const left = pos === 'left' ? image.inset?.[0] || 0.02 : 0.02;
    const right = pos === 'right' ? image.inset?.[1] || 0.02 : 0.02;
    const width = Number((1 - left - right).toFixed(6));
    layout = `<c:layout><c:manualLayout>${val('xMode', pos === 'left' ? 'edge' : 'factor')}${val('yMode', 'edge')}${val('x', pos === 'left' ? Math.max(0, left - 4 / box.width) : 0)}${val('y', y)}${pos === 'left' ? val('w', width) : ''}</c:manualLayout></c:layout>`;
  }
  const align = { left: 'l', right: 'r', center: 'ctr' }[pos];
  return `<c:title><c:tx><c:rich><a:bodyPr lIns="0" rIns="0" tIns="0" bIns="0" wrap="none"/><a:lstStyle/><a:p><a:pPr algn="${align}"/><a:r><a:rPr sz="${Math.round(l.titleSize * 100)}" b="${l.titleBold ? 1 : 0}">${solid(l.titleText)}<a:latin typeface="${escapeXML(l.titleFont)}"/></a:rPr><a:t>${escapeXML(spec.title)}</a:t></a:r></a:p></c:rich></c:tx>${layout}<c:overlay val="0"/></c:title>`;
}

// Office defaults to putting every line label above its marker. Put a
// lower neighbor below and a close middle label to the side. Keep each
// label tied to its original series/point. Do not move or connect any data.
export function pointLabelPlan(spec, look) {
  if (!spec.showValues || !['line', 'scatter'].includes(spec.kind)) return null;
  const values = spec.series.flatMap((s) => s.values).filter(Number.isFinite);
  const [lo, hi] = look?.scale || [Math.min(0, ...values), Math.max(0, ...values)];
  const span = hi - lo || 1;
  const out = spec.series.map((s) => s.values.map(() => null));
  const groups = new Map();
  for (const [j, series] of spec.series.entries()) {
    for (const [i, v] of series.values.entries()) {
      if (v === null) continue;
      const key = spec.kind === 'scatter' ? spec.labels[i] : i;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ i, j, v });
    }
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.v - b.v);
    for (const [k, { i, j, v }] of group.entries()) {
      const lower = k > 0 && v - group[k - 1].v < span * 0.16;
      const upper = k + 1 < group.length && group[k + 1].v - v < span * 0.16;
      const side = i === 0 ? 'r' : i === spec.labels.length - 1 ? 'l' : k % 2 ? 'r' : 'l';
      const nearTop = look?.scale && hi - v < span * 0.055;
      const nearBottom = v - lo < span * 0.055;
      const atAxis =
        spec.kind === 'line' && !look?.centered && i === (look?.high ? spec.labels.length - 1 : 0);
      const room =
        (!k || v - group[k - 1].v > span * 0.09) &&
        (k === group.length - 1 || group[k + 1].v - v > span * 0.09);
      const wide = look?.unit === '%' || Math.abs(v) >= 1000;
      out[j][i] =
        atAxis && room && wide
          ? side
          : lower && upper
            ? side
            : upper
              ? nearBottom
                ? side
                : 'b'
              : lower
                ? nearTop
                  ? side
                  : 't'
                : nearTop || (v < 0 && !nearBottom)
                  ? 'b'
                  : 't';
    }
  }
  return out;
}
export function pointLabelSize(spec, look) {
  if (look?.mode !== 'faithful' || spec.style?.image?.labelSize || spec.style?.override?.labelSize)
    return look?.labelSize || 11;
  return Math.max(5, Math.min(look.labelSize, look.valueSize * 0.72));
}
function nativePointLabels(positions, look, spec) {
  if (!positions) return '';
  if (look) look = { ...look, labelSize: pointLabelSize(spec, look) };
  const show =
    val('showLegendKey', 0) +
    val('showVal', 1) +
    val('showCatName', 0) +
    val('showSerName', 0) +
    val('showPercent', 0) +
    val('showBubbleSize', 0);
  const children = positions
    .map((pos, j) =>
      pos && pos !== 't' ? `<c:dLbl>${val('idx', j)}${val('dLblPos', pos)}${show}</c:dLbl>` : '',
    )
    .join('');
  const background = look?.plotColor || look?.background || '#FFFFFF';
  const fill = `<c:spPr><a:solidFill><a:srgbClr val="${background.slice(1)}"><a:alpha val="86000"/></a:srgbClr></a:solidFill>${noLine}</c:spPr>`;
  return `<c:dLbls>${children}${fill}${look ? lookText(look, 'label') : axisText(1100)}${val('dLblPos', 't')}${show}</c:dLbls>`;
}

function seriesXML(spec, s, i, look, positions) {
  const { kind, labels } = spec;
  const xy = kind === 'scatter';
  const line = kind === 'line';
  const col = letter(i + 1);
  const name = cache('str', `Data!$${col}$1`, [s.name]);
  const x = spec.dates
    ? cache(
        'num',
        ref('A', labels.length),
        labels.map((v) => isoToSerial(v, spec.dates.system)),
        'yyyy-mm-dd',
      )
    : cache(xy ? 'num' : 'str', ref('A', labels.length), labels);
  const y = cache('num', ref(col, labels.length), s.values, s.format);
  const style = line
    ? look
      ? inkLine(s.color, look.stroke, look.dash)
      : paint(s.color, 33528)
    : xy
      ? noLine
      : solid(s.color) + noLine;
  const mark =
    look && (line || xy)
      ? look.marker === 'none'
        ? '<c:marker><c:symbol val="none"/></c:marker>'
        : `<c:marker>${val('symbol', look.marker)}${val('size', look.markerSize)}<c:spPr>${solid(s.color)}${inkLine(look.mode === 'faithful' ? s.color : '#FFFFFF', look.mode === 'faithful' ? 0.2 : 0.8)}</c:spPr></c:marker>`
      : line || xy
        ? `<c:marker>${val('symbol', line && labels.length > 32 ? 'none' : 'circle')}${val('size', xy ? 7 : 6)}
    <c:spPr>${solid(s.color)}${paint('FFFFFF', 11430)}</c:spPr></c:marker>`
        : '';
  const individual =
    line || xy || !s.pointColors
      ? ''
      : s.pointColors
          .map((hex, i) => `<c:dPt>${val('idx', i)}<c:spPr>${solid(hex)}${noLine}</c:spPr></c:dPt>`)
          .join('');
  const data = xy
    ? `<c:xVal>${x}</c:xVal><c:yVal>${y}</c:yVal>`
    : `<c:cat>${x}</c:cat><c:val>${y}</c:val>`;
  return `<c:ser>${val('idx', i)}${val('order', i)}<c:tx>${name}</c:tx><c:spPr>${style}</c:spPr>
    ${line || xy ? '' : val('invertIfNegative', 0)}${mark}${individual}${nativePointLabels(positions, look, spec)}${data}${line || xy ? val('smooth', 0) : ''}</c:ser>`;
}

function axis({
  id,
  cross,
  value = false,
  pos,
  reverse = false,
  grid = false,
  size = 1250,
  between = 'between',
  format = 'General',
  dates = null,
  look = null,
}) {
  const calendar = dates?.scale === 'calendar';
  const key = value ? 'valAx' : calendar ? 'dateAx' : 'catAx';
  const primary = value && grid;
  const numberScale = primary && look;
  // Bars reverse their category axis so that the first category is at the
  // top. PowerPoint interprets "high" and "low" in that reversed order.
  const high = numberScale && (pos === 'b' || pos === 't' ? !look.high : look.high);
  const gridlines =
    look && grid
      ? look.grid === 'none'
        ? ''
        : '<c:majorGridlines><c:spPr>' +
          inkLine(look.gridColor, look.rule, look.grid) +
          '</c:spPr></c:majorGridlines>'
      : grid
        ? `<c:majorGridlines><c:spPr>${paint('DFE5EC', 8255)}</c:spPr></c:majorGridlines>`
        : '';
  const number =
    value || dates
      ? `<c:numFmt formatCode="${dates ? 'yyyy-mm-dd' : escapeXML(numberScale ? tickFormat(look, format) : format)}" sourceLinked="0"/>`
      : '';
  const baseline = look ? (primary ? look.axisLine : look.categoryLine) : false;
  const axisInk = look
    ? baseline
      ? inkLine(primary ? look.axisColor : look.categoryColor, Math.max(0.28, look.rule))
      : noLine
    : value
      ? noLine
      : paint('C4CDD8', 10160);
  const text = look ? lookText(look, primary ? 'value' : 'category') : axisText(size);
  const step = numberScale && look.scale ? val('majorUnit', look.scale[2]) : '';
  return `<c:${key}>${val('axId', id)}
    <c:scaling>${val('orientation', reverse ? 'maxMin' : 'minMax')}${numberScale ? rangeXML(look) : ''}</c:scaling>${val('delete', 0)}${val('axPos', pos)}
    ${gridlines}${number}${val('majorTickMark', look && (primary ? look.ticks : look.categoryTicks) ? 'out' : 'none')}${val('minorTickMark', 'none')}${val('tickLblPos', high ? 'high' : 'low')}
    <c:spPr>${axisInk}</c:spPr>${text}
    ${val('crossAx', cross)}${val('crosses', high ? 'max' : 'autoZero')}
    ${
      value
        ? val('crossBetween', between) + step
        : calendar
          ? val('auto', 0) + val('lblOffset', 100) + val('baseTimeUnit', 'days')
          : val('auto', dates ? 0 : 1) + val('lblAlgn', 'ctr') + val('lblOffset', 100)
    }
    </c:${key}>`;
}

export function chartXML(raw, forExcel = false, box = {}) {
  const spec = normalize(raw);
  const look = spec.style
    ? chartAppearance(spec, forExcel ? { width: 655, height: 371, excel: true } : box)
    : null;
  const { kind, labels } = spec;
  const series = look?.series ?? spec.series;
  const horizontal = kind === 'bar',
    xy = kind === 'scatter',
    line = kind === 'line';
  const positions = pointLabelPlan(spec, look);
  const ser = series.map((s, i) => seriesXML(spec, s, i, look, positions?.[i])).join('');
  const ids = val('axId', 101) + val('axId', 102);
  let plot;
  if (xy)
    plot = `<c:scatterChart>${val('scatterStyle', 'marker')}${val('varyColors', 0)}${ser}${ids}</c:scatterChart>`;
  else if (line)
    plot = `<c:lineChart>${val('grouping', 'standard')}${val('varyColors', 0)}${ser}${val('marker', look?.marker === 'none' ? 0 : 1)}${val('smooth', 0)}${ids}</c:lineChart>`;
  else {
    const dataLabels = spec.showValues
      ? `<c:dLbls>
      ${look ? lookText(look, 'label') : axisText(1100)}${val('dLblPos', 'outEnd')}${val('showLegendKey', 0)}${val('showVal', 1)}
      ${val('showCatName', 0)}${val('showSerName', 0)}${val('showPercent', 0)}${val('showBubbleSize', 0)}
    </c:dLbls>`
      : '';
    plot = `<c:barChart>${val('barDir', horizontal ? 'bar' : 'col')}${val('grouping', spec.stacked === 'percent' ? 'percentStacked' : spec.stacked ? 'stacked' : 'clustered')}${val('varyColors', 0)}${ser}${dataLabels}${val('gapWidth', look?.gap ?? 65)}${val('overlap', look?.overlap ?? (spec.stacked ? 100 : -12))}${ids}</c:barChart>`;
  }
  const category = axis({
    id: 101,
    look,
    cross: 102,
    value: xy,
    dates: spec.dates,
    pos: horizontal ? 'l' : 'b',
    reverse: horizontal,
    size: labels.length > 14 ? 1050 : 1300,
  });
  const magnitude = axis({
    id: 102,
    look,
    cross: 101,
    value: true,
    format:
      spec.stacked === 'percent'
        ? '0%'
        : series.every((s) => s.format)
          ? series.map((s) => s.format).sort((a, b) => b.length - a.length)[0]
          : 'General',
    pos: horizontal ? (look?.high ? 't' : 'b') : look?.high ? 'r' : 'l',
    grid: true,
    between: line && !look?.centered ? 'midCat' : 'between',
  });
  const legendLayout =
    look?.legendAt && box.height
      ? `<c:layout><c:manualLayout>${val('xMode', 'factor')}${val('yMode', 'edge')}${val('x', 0)}${val('y', Number(Math.max(0, look.legendAt - (look.legendSize * 0.55 + 3) / box.height).toFixed(6)))}</c:manualLayout></c:layout>`
      : '<c:layout/>';
  const legend = (look ? look.legend === 'none' : spec.showLegend === false)
    ? ''
    : `<c:legend>${val('legendPos', look?.legend || 'b')}${legendLayout}${val('overlay', 0)}${look ? lookText(look, 'legend') : axisText(1350)}</c:legend>`;
  const label = escapeXML([spec.title, spec.unit, caveat(spec)].filter(Boolean).join(' · '));
  const heading = forExcel
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r>
      <a:rPr sz="1500" b="1">${solid('183759')}</a:rPr><a:t>${label}</a:t></a:r>
    </a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    : look
      ? lookHeading(spec, look, box)
      : '';
  const link = forExcel ? '' : '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>';
  return (
    XML +
    `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}">
    <c:date1904 val="${spec.dates?.system === 1904 ? 1 : 0}"/><c:lang val="en-US"/><c:roundedCorners val="0"/>
    <c:chart>${heading}${val('autoTitleDeleted', heading ? 0 : 1)}<c:plotArea>${lookLayout(look?.plot)}${plot}${category}${magnitude}
    <c:spPr>${look?.plotColor ? solid(look.plotColor) : '<a:noFill/>'}${noLine}</c:spPr></c:plotArea>${legend}
    ${val('plotVisOnly', 1)}${val('dispBlanksAs', 'gap')}${val('showDLblsOverMax', 0)}</c:chart>
    <c:spPr>${look?.background ? solid(look.background) : '<a:noFill/>'}${noLine}</c:spPr>${look ? lookText({ ...look, angle: 0 }, 'category') : axisText(1300)}
    ${link}</c:chartSpace>`
  );
}
