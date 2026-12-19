// A small searchable PDF with a vector chart. Uses the built-in Helvetica
// face and WinAnsi text, including accents that the screenshot reader lacks.
import { readFileSync, writeFileSync } from 'node:fs';
const bytes = (s) => Buffer.from(s, 'latin1');
const ink = '0.13 0.19 0.27 rg\n';
const text = (x, y, pt, word) => ink + `BT /R ${pt} Tf ${x} ${y} Td (${word}) Tj ET\n`;
let page = text(32, 333, 19, 'Weekday trips by city');
page += text(32, 312, 10, 'Share made by public transport');
for (let j = 0; j < 6; j++) {
  const x = 132 + 80 * j;
  page += `0.86 0.89 0.94 rg ${x} 63 0.8 228 re f\n`;
  page += text(x - (j === 0 ? 7 : j === 5 ? 13 : 10), 44, 11, String(j * 20) + '%');
}
for (const [j, [city, x, value]] of [
  ['Montréal', 75, 84],
  ['São Paulo', 66, 72],
  ['Genève', 80, 57],
  ['Zürich', 87, 49],
  ['Kraków', 80, 34],
].entries()) {
  const y = 267 - j * 45;
  page += text(x, y - 4, 11, city);
  page += `0.14 0.33 0.79 rg 132 ${y - 13} ${value * 4} 26 re f\n`;
  page += text(139 + value * 4, y - 4, 11, value + '%');
}
page += text(32, 13, 8, 'Fictional example for testing text selection.');
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 366] /Resources << /Font << /R 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  `<< /Length ${bytes(page).length} >>\nstream\n${page}endstream`,
];
let data = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
const positions = ['0000000000 65535 f '];
for (const [i, obj] of objects.entries()) {
  positions.push(String(bytes(data).length).padStart(10, '0') + ' 00000 n ');
  data += `${i + 1} 0 obj\n${obj}\nendobj\n`;
}
data += `xref\n0 ${positions.length}\n${positions.join('\n')}\ntrailer\n<< /Size ${positions.length} /Root 1 0 R >>\nstartxref\n${bytes(data).length}\n%%EOF\n`;
const target = new URL('../examples/cities.pdf', import.meta.url);
if (process.argv.includes('--check')) {
  if (!bytes(data).equals(readFileSync(target))) throw Error('Refresh the vector example.');
  console.log('Vector example is current.');
} else writeFileSync(target, bytes(data));
