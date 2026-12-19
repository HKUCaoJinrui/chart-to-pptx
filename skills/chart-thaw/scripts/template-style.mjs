// Both clients reduce a trusted presentation to the same small style tree.
// This reader accepts colors, font settings and line/bar appearance only.
// There is no path for worksheet data, relationships, text runs or scale values.
import { normalizeAppearance, faceAllowed } from './appearance.mjs';
import { insist } from './model.mjs';

function themeInk(element, swatches) {
  if (!element) return;
  const c = element.t === 'solidFill' ? element : element.c?.find((q) => q.t === 'solidFill');
  const p = c?.c?.find((q) => ['srgbClr', 'schemeClr', 'sysClr'].includes(q.t));
  if (!p) return;
  let value;
  if (p.t === 'schemeClr') value = Object.hasOwn(swatches, p.val) ? swatches[p.val] : null;
  else value = '#' + (p.t === 'sysClr' ? p.lastClr : p.val);
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return;
  let rgb = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  for (const change of p.c || []) {
    if (!/^\d{1,6}$/.test(change.val)) continue;
    const x = Math.min(1, +change.val / 100000);
    if (change.t === 'tint') rgb = rgb.map((v) => 1 - (1 - v) * x);
    if (change.t === 'shade') rgb = rgb.map((v) => v * x);
    if (change.t === 'lumMod' || change.t === 'lumOff') {
      const l = (Math.max(...rgb) + Math.min(...rgb)) / 2;
      const v = change.t === 'lumMod' ? l * x : Math.min(1, l + x);
      const gain = l === 0 || l === 1 ? 0 : Math.min(v, 1 - v) / Math.min(l, 1 - l);
      rgb = rgb.map((q) => Math.max(0, Math.min(1, v + (q - l) * gain)));
    }
  }
  return (
    '#' +
    rgb
      .map((x) =>
        Math.round(255 * x)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  );
}

export function templateStyle(input) {
  const { theme, chart, reference } = input;
  const flat = (obj, key) => obj?.c?.find((x) => x.t === key);
  const find = (obj, path) => path.split('/').reduce(flat, obj);
  const primary = find(theme, 'themeElements/clrScheme');
  const fonts = find(theme, 'themeElements/fontScheme');
  const swatches = Object.create(null);
  for (const entry of primary?.c || []) {
    const name = entry.t;
    if (!/^(accent[1-6]|lt[12]|dk[12])$/.test(name)) continue;
    const color = themeInk({ ...entry, t: 'solidFill' }, swatches);
    if (color) swatches[name] = color;
  }
  for (const [id, target] of Object.entries({ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' })) {
    if (swatches[target]) swatches[id] = swatches[target];
  }
  const head = find(fonts, 'majorFont/latin')?.typeface;
  const body = find(fonts, 'minorFont/latin')?.typeface;
  const textFace = (f) => (f === '+mj-lt' ? head : f === '+mn-lt' ? body : f);
  const colors = Array.from({ length: 6 }, (_, i) => swatches['accent' + (i + 1)]).filter(Boolean);
  insist(colors.length >= 2, 'Choose a PowerPoint file with a readable color theme.');
  const style = {
    font: faceAllowed(body) ? body : 'Calibri',
    colors,
    reference: 'theme',
    kind: 'theme',
  };
  if (faceAllowed(head)) style.titleFont = head;
  if (swatches.tx1) style.text = swatches.tx1;
  function readFonts(root, role) {
    const p =
      find(root, 'txPr/p/pPr/defRPr') || find(root, 'tx/rich/p/r/rPr') || find(root, 'txPr/p/r/rPr');
    if (!p) return;
    const font = textFace(flat(p, 'latin')?.typeface);
    const fill = themeInk(p, swatches);
    if (faceAllowed(font)) style[role === 'title' ? 'titleFont' : 'font'] = font;
    if (fill) style[role ? role + 'Text' : 'text'] = fill;
    if (Number(p.sz) >= 500 && Number(p.sz) <= 6400)
      style[role ? role + 'Size' : 'size'] = Number(p.sz) / 100;
    if (!role || role === 'title') {
      if (['0', '1', 'true', 'false'].includes(p.b))
        style[role ? 'titleBold' : 'bold'] = p.b === '1' || p.b === 'true';
    }
  }
  if (chart) {
    const main = flat(chart, 'chart'),
      area = flat(main, 'plotArea');
    const layers = (area?.c || []).filter((item) => /Chart$/.test(item.t));
    insist(layers.length === 1, 'Use a single-type chart as the style reference.');
    const layer = layers[0];
    const kind =
      layer.t === 'lineChart'
        ? 'line'
        : layer.t === 'barChart'
          ? flat(layer, 'barDir')?.val === 'bar'
            ? 'bar'
            : 'column'
          : layer.t === 'scatterChart'
            ? 'scatter'
            : null;
    insist(kind, 'Choose a column, bar, line or scatter chart as the reference.');
    style.kind = kind;
    style.reference = reference;
    const legend = flat(main, 'legend');
    const bar = kind === 'bar',
      line = kind === 'line',
      scatter = kind === 'scatter';
    const axes = (area?.c || []).filter((n) => n.t === 'valAx');
    const vertical =
      (scatter && axes.find((a) => ['l', 'r'].includes(flat(a, 'axPos')?.val))) || axes.at(-1);
    const horizontal = scatter
      ? axes.find((a) => a !== vertical)
      : flat(area, 'catAx') || flat(area, 'dateAx');
    const between = flat(vertical, 'crossBetween')?.val;
    if (line && between) style.centered = between === 'between';
    const value = (q) => flat(layer, q)?.val;
    const gap = Number(value('gapWidth')),
      ov = Number(value('overlap'));
    if (Number.isInteger(gap) && gap >= 0 && gap <= 500) style.gap = gap;
    // A stacked reference must never collapse a cluster into a single bar.
    if (Number.isInteger(ov) && ov >= -100 && ov <= 70 && !/stacked/i.test(value('grouping') || ''))
      style.overlap = ov;
    const series = (layer.c || []).filter((s) => s.t === 'ser');
    function seriesPaint(s) {
      return themeInk(find(s, line ? 'spPr/ln' : scatter ? 'marker/spPr' : 'spPr'), swatches);
    }
    const explicit = series.map(seriesPaint).slice(0, 12);
    const ink = explicit.map((v, i) => v || colors[i % colors.length]);
    for (const c of colors) if (!ink.includes(c) && ink.length < 12) ink.push(c);
    if (ink.length) style.colors = ink;
    const first = series[0];
    const mark = find(first, 'marker/symbol')?.val;
    const markerSize = Number(find(first, 'marker/size')?.val);
    if (line || scatter) {
      if (
        ['none', 'circle', 'square', 'diamond', 'triangle', 'plus', 'x', 'star', 'dash'].includes(mark)
      )
        style.marker = mark;
      else if (!mark && line && value('marker') !== '1') style.marker = 'none';
      if (markerSize >= 2 && markerSize <= 72) style.markerSize = markerSize;
      const stroke = find(first, 'spPr/ln');
      if (stroke?.w >= 1270 && stroke.w <= 152400) style.stroke = Number((stroke.w / 12700).toFixed(2));
      const dash = flat(stroke, 'prstDash')?.val;
      if (['solid', 'dash', 'dot', 'dashDot', 'lgDash'].includes(dash)) style.dash = dash;
    }
    readFonts(chart, '');
    readFonts(legend, 'legend');
    readFonts(flat(layer, 'dLbls'), 'label');
    readFonts(flat(main, 'title'), 'title');
    readFonts(vertical, 'value');
    readFonts(horizontal, '');
    const loc = flat(legend, 'legendPos')?.val;
    style.legend = legend ? (['l', 'r', 't', 'b'].includes(loc) ? loc : 'r') : 'none';
    const grid = flat(vertical, 'majorGridlines');
    const rule = find(grid, 'spPr/ln');
    const tint = themeInk(rule, swatches);
    if (tint) style.gridColor = tint;
    if (rule?.w >= 635 && rule.w <= 76200) style.rule = Number((rule.w / 12700).toFixed(2));
    const dash = flat(rule, 'prstDash')?.val;
    style.grid =
      !grid || flat(rule, 'noFill')
        ? 'none'
        : dash === 'dot'
          ? 'dot'
          : dash && dash !== 'solid'
            ? 'dash'
            : 'solid';
    for (const [ax, key] of [
      [horizontal, 'category'],
      [vertical, 'axis'],
    ]) {
      if (!ax) continue;
      const ln = find(ax, 'spPr/ln');
      const color = themeInk(ln, swatches);
      if (color) style[key + 'Color'] = color;
      if (ln) style[key + 'Line'] = !flat(ln, 'noFill');
      style[key === 'axis' ? 'ticks' : 'categoryTicks'] = flat(ax, 'majorTickMark')?.val === 'out';
    }
    const label = flat(vertical, 'tickLblPos')?.val;
    const rev = find(horizontal, 'scaling/orientation')?.val === 'maxMin';
    if (label === 'high' || label === 'low') style.high = rev ? label === 'low' : label === 'high';
    else style.high = bar ? flat(vertical, 'axPos')?.val === 't' : flat(vertical, 'axPos')?.val === 'r';
    const angle = Number(find(horizontal, 'txPr/bodyPr')?.rot) / 60000;
    if (Math.abs(angle) <= 90) style.angle = angle;
    const color = themeInk(flat(chart, 'spPr'), swatches);
    const fill = themeInk(flat(area, 'spPr'), swatches);
    if (color) style.background = color;
    if (fill) style.plotColor = fill;
  }
  // Light axis text from a dark slide needs an opaque background when the
  // template is applied to a standalone chart on a white slide.
  if (
    style.text &&
    !style.background &&
    [1, 3, 5].every((i) => parseInt(style.text.slice(i, i + 2), 16) > 202)
  )
    style.background = swatches.dk1 || '#182437';
  return normalizeAppearance({ mode: 'template', template: style }).template;
}
