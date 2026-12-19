// Reuse only the shipped template. Never serialize open dialogs, pasted text or edit history.
export function fillPage(template, code, digest, content, image) {
  for (const data of [content, image]) {
    if (!/^[A-Za-z0-9+/=]*$/.test(data)) throw new Error('Invalid embedded data.');
  }
  if (!/^[A-Za-z0-9+/]{43}=$/.test(digest)) throw new Error('Missing editor signature.');
  if (/<\/script/i.test(code)) throw new Error('Unexpected closing tag.');
  // The code carries a pristine template for subsequent saves. Insert it last.
  return (
    template
      .replace('__HASH__', () => digest)
      .replace('__REVIEW__', () => content)
      .replace('__BITMAP__', () => image)
      .replace('__SCRIPT__', () => code) + '\n'
  );
}
