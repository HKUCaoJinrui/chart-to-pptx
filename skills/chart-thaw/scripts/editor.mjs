// Ship the same editor in installed skills, custom local reviews and the public demo.
// Only trusted templates contribute executable text. Review data travels as base64.
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { createHash } from 'node:crypto';
import { fillPage } from './shell.mjs';

const read = (name) =>
  readFileSync(new URL(name, import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n')
    .trim();
const clean = (source) =>
  source
    .replace(/^import\s*\{[^}]+\}\s*from\s*['"][^'"\n]+['"];$/gm, '')
    .replace(/^export (?=(?:function|class|const) )/gm, '');

export function editor(payload = null) {
  const shared = [
    'model',
    'appearance',
    'template-style',
    'table-transfer',
    'zip',
    'ooxml',
    'chart',
    'workbook',
    'office',
    'scan',
    'reader-data',
    'number-data',
    'wide-data',
    'lettering',
    'word-boxes',
    'bar-layers',
    'auto-geometry',
    'angled',
    'auto-scale',
    'line-labels',
    'line-marks',
    'stroke-colors',
    'legend',
    'read-chart',
    'font-data',
    'font-read',
    'mark-style',
    'image-style',
    'shell',
    'snapshot',
    'cells',
    'report',
    'sample',
    'practice',
  ].map((n) => clean(read(n + '.mjs')));
  const shell = read('../assets/index.template.html').replace(
    '__CSS__',
    () =>
      read('../assets/style.css') +
      '\n' +
      read('../assets/dialogs.css') +
      '\n' +
      read('../assets/deck.css') +
      '\n' +
      read('../assets/next.css') +
      '\n' +
      read('../assets/appearance.css'),
  );
  const embedded = 'const pageTemplate = ' + JSON.stringify(shell).replaceAll('<', '\\u003c') + ';';
  const web = [
    embedded,
    ...[
      'draw',
      'style-preview',
      'style-controls',
      'theme-input',
      'app',
      'transfer',
      'calibrate',
      'review',
      'archive',
      'sheets',
      'inspect',
      'restore',
      'deck-ui',
      'practice-ui',
      'multipicture',
      'label-check',
      'panel',
      'events',
    ].map((n) => clean(read('../assets/' + n + '.mjs'))),
  ];
  const script = `'use strict';\n(()=>{\n${[...shared, ...web].join('\n\n')}\nstartApp();\n})();`;
  // Also check for syntax or name collisions introduced by combining the modules.
  new Script(script, { filename: 'editor.js' });
  const sha = createHash('sha256').update(script).digest('base64');
  const content = payload
    ? Buffer.from(
        JSON.stringify(payload.paper ? { paper: payload.paper } : { spec: payload.spec }),
        'utf8',
      ).toString('base64')
    : '';
  const media = payload?.image || '';
  return fillPage(shell, script, sha, content, media);
}
