// Local verification. No package manager, downloads, Office or network access.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const bin = process.execPath;
const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
function run(command, ...args) {
  const r = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(args.join(' ') + ' did not pass.');
}
const hash = (data) => createHash('sha256').update(data).digest('base64');
const page = readFileSync(resolve(root, 'index.html'), 'utf8').replaceAll('\r\n', '\n');
const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1);
assert.ok(page.includes("script-src 'sha256-" + hash(scripts[0][1]) + "'"));
assert.ok(page.includes("connect-src 'none'"));
assert.ok(!/<script [^>]*src=|<iframe\b|<object\b/i.test(page));
for (const doc of [
  'README.md',
  'README.zh-CN.md',
  'BENCHMARK.md',
  'APPEARANCE.md',
  'skills/chart-thaw/SKILL.md',
  ...readdirSync(resolve(root, 'skills/chart-thaw/references')).map(
    (p) => 'skills/chart-thaw/references/' + p,
  ),
]) {
  const file = resolve(root, doc);
  const input = readFileSync(file, 'utf8');
  for (const [, href] of input.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(href)) continue;
    const [name, anchor] = href.split('#');
    const path = name ? resolve(dirname(file), name) : file;
    const context = doc + ' links to ' + href;
    assert.ok(!relative(root, path).startsWith('..') && existsSync(path), context);
    if (anchor && path.endsWith('.md')) {
      // Our in-page links all use plain, unique headings.
      const headings = readFileSync(path, 'utf8').matchAll(/^#{1,6} +(.+)$/gm);
      const slugs = Array.from(headings, ([, title]) =>
        title
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '')
          .replace(/ /g, '-'),
      );
      assert.ok(slugs.includes(decodeURIComponent(anchor)), context);
    }
  }
}
console.log('OK · local document links and editor content policy');
run(bin, 'tools/verify-results.mjs');
run(bin, 'tools/verify-appearance.mjs');
for (const tool of [
  'build-site',
  'build-example',
  'build-paper',
  'build-vector',
  'build-line',
  'build-figure',
])
  run(bin, 'tools/' + tool + '.mjs', '--check');
run(
  bin,
  '--test',
  'tests/model.test.mjs',
  'tests/automatic.test.mjs',
  'tests/transfer.test.mjs',
  'tests/style.test.mjs',
  'tests/label-placement.test.mjs',
);
run(py, '-B', '-X', 'utf8', 'tools/build-reviewed.py', '--check');
run(py, '-B', '-X', 'utf8', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py');
