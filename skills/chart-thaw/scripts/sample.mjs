// Three fictional slides. The last has a deliberate one-cell discrepancy.
// The web demo and the checked-in file use the same generator.
import { presentationParts } from './office.mjs';
import { rels } from './ooxml.mjs';
import { zip } from './zip.mjs';

export function rescueDeck(png) {
  const raw = {
    kind: 'line',
    title: 'Weekday bike rentals',
    axis: 'Month',
    unit: 'Rentals per day',
    source:
      'Practice deck   /   01     The workbook is missing. Look for the zero in February and the gap in April.',
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    series: [
      { name: 'Museum', values: [18.5, 0, 30.75, null, 42, 56], origin: 'source' },
      { name: 'Ferry', values: [34, 48.25, 35, 62.5, 71, 67], origin: 'source' },
    ],
  };
  const p = presentationParts(raw);
  delete p['ppt/embeddings/Data.xlsx'];
  delete p['ppt/charts/_rels/chart1.xml.rels'];
  p['ppt/charts/chart1.xml'] = p['ppt/charts/chart1.xml'].replace(
    /<c:externalData[\s\S]*?<\/c:externalData>/,
    ''
  );
  const page = presentationParts({
    ...raw,
    title: 'Weekend trips by route',
    unit: 'Trips per day',
    source:
      'Practice deck   /   02     This chart is a picture. Recover the bars and check the estimates.',
    series: [{ name: 'River trail', values: [29, 45, 38, 65, 59, 89], origin: 'source' }],
  })['ppt/slides/slide1.xml'];
  p['ppt/slides/slide2.xml'] = page.replace(
    /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/,
    `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Weekend trips by route" descr="Six months of illustrative counts for two routes."/>
    <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
    <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
    <p:spPr><a:xfrm><a:off x="1727200" y="1397000"/><a:ext cx="8737600" cy="4441672"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
  p['ppt/media/original.png'] = png;
  p['ppt/presentation.xml'] = p['ppt/presentation.xml'].replace(
    '</p:sldIdLst>',
    '<p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst>'
  );
  p['ppt/_rels/presentation.xml.rels'] = rels(
    ['slideMaster', 'slideMasters/slideMaster1.xml'],
    ['slide', 'slides/slide1.xml'],
    ['slide', 'slides/slide2.xml'],
    ['slide', 'slides/slide3.xml']
  );
  p['ppt/slides/_rels/slide2.xml.rels'] = rels(
    ['slideLayout', '../slideLayouts/slideLayout1.xml'],
    ['image', '../media/original.png']
  );
  p['[Content_Types].xml'] = p['[Content_Types].xml'].replace(
    '</Types>',
    '<Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>'
  );
  const report = {
    ...raw,
    kind: 'column',
    title: 'Dock inspections',
    unit: 'Checks per month',
    source:
      'Practice deck   /   03     One plotted value differs from the workbook. Check the two sources before using either.',
    series: [{ name: 'Completed', values: [24, 32, 48, 40, 57, 49], origin: 'source' }],
  };
  const fresh = presentationParts(report);
  p['ppt/slides/slide3.xml'] = fresh['ppt/slides/slide1.xml'];
  p['ppt/slides/_rels/slide3.xml.rels'] = rels(
    ['slideLayout', '../slideLayouts/slideLayout1.xml'],
    ['chart', '../charts/chart2.xml']
  );
  p['ppt/charts/chart2.xml'] = fresh['ppt/charts/chart1.xml'].replace('<c:v>48</c:v>', '<c:v>84</c:v>');
  p['ppt/charts/_rels/chart2.xml.rels'] = fresh['ppt/charts/_rels/chart1.xml.rels'];
  p['ppt/embeddings/Data.xlsx'] = fresh['ppt/embeddings/Data.xlsx'];
  p['[Content_Types].xml'] = p['[Content_Types].xml'].replace(
    '</Types>',
    '<Override PartName="/ppt/slides/slide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
      '<Override PartName="/ppt/charts/chart2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>'
  );
  return zip(p);
}
