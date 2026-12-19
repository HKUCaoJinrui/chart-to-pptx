// A reproducible, fictional two-figure PDF for offline workflow tests.
// Authors the page from the example PNG pixels and built-in PDF fonts.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { decodePNG } from '../skills/chart-thaw/scripts/png.mjs';

const bytes = (value) => Buffer.from(value, 'latin1');
function stream(meta, data) {
  return Buffer.concat([
    bytes(`<< ${meta} /Length ${data.length} >>\nstream\n`),
    data,
    bytes('\nendstream'),
  ]);
}
function raster(name) {
  const { width, height, data } = decodePNG(
    readFileSync(new URL('../examples/' + name, import.meta.url))
  );
  const payload = Buffer.alloc(width * height * 3);
  for (let i = 0; i < payload.length / 3; i++)
    for (let c = 0; c < 3; c++) payload[3 * i + c] = data[4 * i + c];
  return stream(
    `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
    deflateSync(payload, { level: 9 })
  );
}
const page = bytes(`0.10 0.16 0.27 rg
BT /B 10 Tf 60 752 Td (TRANSPORT STUDIES    /    METHODS EXAMPLE) Tj ET
BT /B 24 Tf 60 712 Td (Two charts, one page) Tj ET
q 480 0 0 244 60 436 cm /ChartA Do Q
BT /B 10 Tf 60 411 Td (Figure 1. Six months of weekend trips on two routes.) Tj ET
0.75 0.79 0.86 RG 60 384 m 540 384 l S
q 480 0 0 244 60 104 cm /ChartB Do Q
BT /B 10 Tf 60 86 Td (Figure 2. Trips with step-free access as a share of all trips by mode.) Tj ET
0.36 0.42 0.53 rg
BT /R 10 Tf 60 43 Td (Fictional data for the ChartThaw examples.) Tj ET
BT /R 10 Tf 529 43 Td (01) Tj ET`);
const items = [
  bytes('<< /Type /Catalog /Pages 2 0 R >>'),
  bytes('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
  bytes(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /R 4 0 R /B 5 0 R >> /XObject << /ChartA 6 0 R /ChartB 7 0 R >> >> /Contents 8 0 R >>'
  ),
  bytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  bytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'),
  raster('rides.png'),
  raster('access.png'),
  stream('', page),
];
const parts = [bytes('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')],
  offsets = ['0000000000 65535 f '];
let offset = parts[0].length;
for (const [i, data] of items.entries()) {
  offsets.push(String(offset).padStart(10, '0') + ' 00000 n ');
  const obj = Buffer.concat([bytes(i + 1 + ' 0 obj\n'), data, bytes('\nendobj\n')]);
  parts.push(obj);
  offset += obj.length;
}
parts.push(
  bytes(
    `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`
  )
);
const file = new URL('../examples/figures.pdf', import.meta.url),
  pdf = Buffer.concat(parts);
if (process.argv.includes('--check')) {
  if (!pdf.equals(readFileSync(file))) throw Error('Rebuild the two-figure paper example.');
  console.log('PDF example matches both chart images.');
} else writeFileSync(file, pdf);
