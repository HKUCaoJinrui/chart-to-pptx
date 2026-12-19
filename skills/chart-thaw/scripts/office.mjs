import { normalize, caveat, counts, escapeXML, palette, insist } from './model.mjs';
import { workbook } from './workbook.mjs';
import { rels, types, XML, P, A, R, C } from './ooxml.mjs';
import { zip } from './zip.mjs';
import { chartXML, solid } from './chart.mjs';

const namespaces = `xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}"`;
const group = `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
  <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
const masterColors =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const normalMap = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
const blankShapes = `<p:spTree>${group}</p:spTree>`;
const emu = (pt) => Math.round(pt * 12700);
const frame = (x, y, w, h) =>
  `<a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/>`;
const measure = (s) =>
  [...s].reduce(
    (n, c) => n + (/[^\u0000-\u024F]/u.test(c) ? 1.04 : /[A-ZMW@%]/.test(c) ? 0.73 : 0.53),
    0,
  );

function theme() {
  const swatches = ['182437', 'FFFFFF', '425671', 'EFF4FA', ...palette.slice(0, 6), '0051C4', '754698'];
  const scheme = [
    'dk1',
    'lt1',
    'dk2',
    'lt2',
    'accent1',
    'accent2',
    'accent3',
    'accent4',
    'accent5',
    'accent6',
    'hlink',
    'folHlink',
  ]
    .map((key, i) => `<a:${key}><a:srgbClr val="${swatches[i].replace('#', '')}"/></a:${key}>`)
    .join('');
  const font = `<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Hans" typeface="Microsoft YaHei"/>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  return (
    XML +
    `<a:theme xmlns:a="${A}" name="Paper">
    <a:themeElements><a:clrScheme name="Ink">${scheme}</a:clrScheme>
    <a:fontScheme name="Text"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>
    <a:fmtScheme name="Simple"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst>
    <a:lnStyleLst>${[9525, 19050, 28575].map((w) => `<a:ln w="${w}">${fill}<a:prstDash val="solid"/></a:ln>`).join('')}</a:lnStyleLst>
    <a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>
    <a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements>
    <a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`
  );
}
function textShape(id, name, x, y, w, h, value, font, ink, bold = false, align = 'l') {
  const size = Math.round(
    100 * Math.max(Math.min(font, w / Math.max(1, measure(value))), Math.min(11, font)),
  );
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm>${frame(x, y, w, h)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      <a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>
    <p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr>
      <a:lstStyle/><a:p><a:pPr algn="${align}"/><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}">
      ${solid(ink)}<a:latin typeface="Calibri"/><a:ea typeface="Microsoft YaHei"/></a:rPr>
      <a:t>${escapeXML(value)}</a:t></a:r><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
}
function comparison(spec, bitmap, chart) {
  // The image and chart are independent Office objects. Always fit the whole image.
  const { width, height, bytes } = bitmap;
  insist(
    bytes instanceof Uint8Array &&
      bytes.length <= 32 * 1024 * 1024 &&
      width > 0 &&
      height > 0 &&
      spec.scan?.width === width &&
      spec.scan?.height === height,
    'Use the original screenshot up to 32 MiB.',
  );
  const scale = Math.min(413 / width, 241 / height);
  const w = width * scale,
    h = height * scale;
  const pose = frame(244 - w / 2, 287 - h / 2, w, h);
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="9" name="Source screenshot" descr="${escapeXML(spec.title)}"/>
    <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
    <p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
    <p:spPr><a:xfrm>${pose}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
    </p:spPr></p:pic>`;
  const rule = (id, left, ink) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rule ${id}"/>
    <p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${frame(left, 101, 413, 2)}</a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${solid(ink)}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
  return `${rule(10, 38, 'A9B8CA')}${rule(11, 509, '1357DA')}
    ${textShape(7, 'Original', 38, 111, 414, 33, 'Original screenshot', 19, '435876', true)}
    ${textShape(8, 'Rebuilt', 509, 111, 414, 33, 'Editable chart', 19, '1357DA', true)}
    ${pic}${chart}
    ${textShape(12, 'Picture cue', 38, 435, 413, 35, 'The picture stays fixed when the values change.', 13, '526175')}
    ${textShape(13, 'Chart cue', 509, 435, 413, 35, 'Right-click the chart and choose Edit Data.', 13, '1357DA', true)}`;
}

// The comparison uses two independent Office objects of equal size in
// Faithful mode. A chart-only slide has no bitmap, overlay or background art.
function exportBox(spec, bitmap, options) {
  const picture = spec.style?.image;
  const only = options.canvas === 'image';
  insist(
    !only || (!bitmap && picture),
    'Chart-only export needs an image reading without a comparison slide.',
  );
  if (only) {
    const ratio = picture.width / picture.height;
    insist(
      ratio >= 0.1 && ratio <= 10,
      'The image is too tall or wide for a chart-only slide. Use a standard slide.',
    );
    const w = Math.min(960, 720 * ratio),
      h = w / ratio;
    return { x: 0, y: 0, width: w, height: h, sourceTitle: true, only: true };
  }
  if (picture && spec.style.mode === 'faithful') {
    const s = Math.min((bitmap ? 413 : 882) / picture.width, (bitmap ? 241 : 376) / picture.height);
    const w = s * picture.width,
      h = s * picture.height;
    if (w >= 115 && h >= 75)
      return {
        x: (bitmap ? 715 : 480) - w / 2,
        y: (bitmap ? 287 : 288) - h / 2,
        width: w,
        height: h,
        sourceTitle: !!bitmap,
      };
  }
  return bitmap
    ? { x: 501, y: 160, width: 428, height: 257 }
    : { x: 39, y: 100, width: 882, height: 376 };
}
function slide(spec, bitmap, box) {
  const note = caveat(spec);
  const width = note ? 572 : 866;
  const flags = counts(spec);
  const label = spec.unit ? spec.axis + '  /  ' + spec.unit : spec.axis;
  const alt = escapeXML(
    [spec.title, label, spec.series.map((s) => s.name).join(', '), note, spec.source]
      .filter(Boolean)
      .join('. '),
  );
  const desc = `<p:cNvPr id="4" name="${escapeXML(spec.title)}" descr="${alt}"/>`;
  const position = frame(box.x, box.y, box.width, box.height);
  const chart = `<p:graphicFrame><p:nvGraphicFramePr>${desc}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
      <p:xfrm>${position}</p:xfrm>
      <a:graphic><a:graphicData uri="${C}"><c:chart r:id="rId2"/></a:graphicData></a:graphic>
    </p:graphicFrame>`;
  if (box.only)
    return (
      XML +
      `<p:sld ${namespaces} xmlns:c="${C}"><p:cSld>
    <p:bg><p:bgPr>${solid('FFFFFF')}<a:effectLst/></p:bgPr></p:bg>
    <p:spTree>${group}${chart}</p:spTree></p:cSld>${normalMap}</p:sld>`
    );
  return (
    XML +
    `<p:sld ${namespaces} xmlns:c="${C}"><p:cSld>
    <p:bg><p:bgPr>${solid('FFFFFF')}<a:effectLst/></p:bgPr></p:bg>
    <p:spTree>${group}
    ${textShape(2, 'Measure', 46, 16, 868, 22, label, 13, '1257BD', true)}
    ${textShape(3, 'Title', 45, 38, 870, 54, spec.title, 31, '162638', true)}
    ${bitmap ? comparison(spec, bitmap, chart) : chart}
    ${textShape(5, 'Source', 46, 482, width, 47, spec.source, 11.5, '526175')}
    ${note ? textShape(6, 'Data quality', 625, 482, 289, 47, note, 12, flags.estimate || flags.missing ? '9C4900' : '526175', true, 'r') : ''}
    </p:spTree></p:cSld>${normalMap}</p:sld>`
  );
}

export function presentation(raw, bitmap = null, options = {}) {
  return zip(presentationParts(raw, bitmap, options));
}

export function presentationParts(raw, bitmap = null, options = {}) {
  const spec = normalize(raw);
  const box = exportBox(spec, bitmap, options);
  const chartBox = options.target || box;
  const dims = box.only
    ? `cx="${emu(box.width)}" cy="${emu(box.height)}"`
    : 'cx="12192000" cy="6858000"';
  const layout = `<p:sldLayout ${namespaces} type="blank" preserve="1"><p:cSld name="Blank">${blankShapes}</p:cSld>${normalMap}</p:sldLayout>`;
  const master = `<p:sldMaster ${namespaces}><p:cSld name="Paper">${blankShapes}</p:cSld>${masterColors}
    <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
    <p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`;
  const main = `<p:presentation ${namespaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
    <p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>
    <p:sldSz ${dims}/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  let contentTypes = types(
    {
      'ppt/presentation.xml': 'presentationml.presentation.main',
      'ppt/slides/slide1.xml': 'presentationml.slide',
      'ppt/slideLayouts/slideLayout1.xml': 'presentationml.slideLayout',
      'ppt/slideMasters/slideMaster1.xml': 'presentationml.slideMaster',
      'ppt/theme/theme1.xml': 'theme',
      'ppt/charts/chart1.xml': 'drawingml.chart',
    },
    true,
  );
  if (bitmap)
    contentTypes = contentTypes.replace(
      '</Types>',
      '<Default Extension="png" ContentType="image/png"/></Types>',
    );
  return {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rels(['officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': XML + main,
    'ppt/_rels/presentation.xml.rels': rels(
      ['slideMaster', 'slideMasters/slideMaster1.xml'],
      ['slide', 'slides/slide1.xml'],
    ),
    'ppt/slideMasters/slideMaster1.xml': XML + master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels(
      ['slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['theme', '../theme/theme1.xml'],
    ),
    'ppt/slideLayouts/slideLayout1.xml': XML + layout,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([
      'slideMaster',
      '../slideMasters/slideMaster1.xml',
    ]),
    'ppt/theme/theme1.xml': theme(),
    'ppt/slides/slide1.xml': slide(spec, bitmap, box),
    'ppt/slides/_rels/slide1.xml.rels': rels(
      ['slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['chart', '../charts/chart1.xml'],
      ...(bitmap ? [['image', '../media/original.png']] : []),
    ),
    ...(bitmap ? { 'ppt/media/original.png': bitmap.bytes } : {}),
    'ppt/charts/chart1.xml': chartXML(spec, false, chartBox),
    'ppt/charts/_rels/chart1.xml.rels': rels(['package', '../embeddings/Data.xlsx']),
    'ppt/embeddings/Data.xlsx': workbook(spec),
  };
}
