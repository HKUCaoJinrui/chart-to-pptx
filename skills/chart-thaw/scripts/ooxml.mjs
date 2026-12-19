export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
export const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
export const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const MIME = 'application/vnd.openxmlformats-officedocument.';
export const letter = (i) => String.fromCharCode(65 + i);

export function rels(...items) {
  return (
    XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(
        ([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="${R}/${kind}" Target="${target}"/>`
      )
      .join('') +
    '</Relationships>'
  );
}

export function types(parts, xlsx = false) {
  const defaults =
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>` +
    (xlsx ? `<Default Extension="xlsx" ContentType="${MIME}spreadsheetml.sheet"/>` : '');
  return (
    XML +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    defaults +
    Object.entries(parts)
      .map(([name, kind]) => `<Override PartName="/${name}" ContentType="${MIME}${kind}+xml"/>`)
      .join('') +
    '</Types>'
  );
}
