import { presentationParts } from './office.mjs';
import { rels } from './ooxml.mjs';
import { zip } from './zip.mjs';

// Two photographs of charts and a third, already editable slide.
export function twoPictures(routes, access) {
  const raw = {
    title: 'Monthly site visits',
    axis: 'Month',
    unit: 'Visits',
    kind: 'line',
    source: '03   /   Already editable. Try Edit Data on this slide before or after the conversion.',
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    series: [{ name: 'Visits', values: [77, 71, 88, 84, 69, 82], origin: 'source' }],
  };
  const parts = presentationParts(raw);
  const slide = 'ppt/slides/slide',
    rel = 'ppt/slides/_rels/slide';
  parts[slide + '3.xml'] = parts[slide + '1.xml'];
  parts[rel + '3.xml.rels'] = parts[rel + '1.xml.rels'];
  const titles = ['Weekend trips by route', 'Share of trips with step-free access'];
  for (const [index, png] of [routes, access].entries()) {
    const n = index + 1,
      name = 'chart-picture-' + n + '.png',
      title = titles[index];
    const frame = `<p:pic><p:nvPicPr><p:cNvPr id="4" name="${title}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm><a:off x="1727200" y="1397000"/><a:ext cx="8737600" cy="4441672"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    parts[slide + n + '.xml'] = presentationParts({
      ...raw,
      title,
      axis: index ? 'Mode' : 'Month',
      unit: index ? 'Share of trips' : 'Trips per day',
      source: `0${n}   /   Fictional route survey. Check the labels and values in the chart.`,
    })[slide + '1.xml'].replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/, frame);
    parts['ppt/media/' + name] = png;
    parts[rel + n + '.xml.rels'] = rels(
      ['slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['image', '../media/' + name]
    );
  }
  parts['ppt/presentation.xml'] = parts['ppt/presentation.xml'].replace(
    '</p:sldIdLst>',
    '<p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst>'
  );
  parts['ppt/_rels/presentation.xml.rels'] = rels(
    ['slideMaster', 'slideMasters/slideMaster1.xml'],
    ...[1, 2, 3].map((i) => ['slide', 'slides/slide' + i + '.xml'])
  );
  parts['[Content_Types].xml'] = parts['[Content_Types].xml'].replace(
    '</Types>',
    '<Default Extension="png" ContentType="image/png"/>' +
      [2, 3]
        .map(
          (i) =>
            `<Override PartName="/ppt/slides/slide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
        )
        .join('') +
      '</Types>'
  );
  return zip(parts);
}
