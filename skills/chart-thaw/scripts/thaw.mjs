#!/usr/bin/env node
import { closeSync, openSync, fstatSync, readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chartAppearance, switchStyle } from './appearance.mjs';
import { templateStyle } from './template-style.mjs';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { counts, fromTable, normalize, tableCSV, insist } from './model.mjs';
import { presentation } from './office.mjs';
import { workbook } from './workbook.mjs';
import { editor } from './editor.mjs';
import { decodePNG } from './png.mjs';
import { suggest, overlay } from './scan.mjs';
import { styledRead, styledScan } from './image-style.mjs';

const usage = `ChartThaw · editable PowerPoint charts
  node thaw.mjs auto image.png --out draft.json [--title name] [--source citation] [--overlay check.svg]
  node thaw.mjs inspect image.png [--kind bar|dots]
  node thaw.mjs scan image.png --map ticks.json --out scan.json [--overlay check.svg]
  node thaw.mjs review [chart.json] [--image original.png] --out review.html
  node thaw.mjs build chart.json --out chart.pptx [--xlsx data.xlsx] [--csv audit.csv]
  node thaw.mjs build scan.json --compare original.png --out comparison.pptx
  node thaw.mjs build table.csv --title "Daily rides" --source "Bike counter" --out chart.pptx
       [--kind column|bar|line|scatter] [--unit trips] [--origin source|label|estimate]
       [--json chart.json] [--xlsx data.xlsx] [--csv audit.csv]

For auto, scan, review with data, or build:
  --style faithful|polished|template   Images default to faithful, tables to polished.
  --template design.pptx [--reference 3:4|theme]  Copy visual settings only.
  --font "Arial"  --scale auto|source|0,100,20   Use fractional bounds for percentages.
  build --canvas image   Match image proportions with one native chart, no screenshot.
  --heading auto|show|hide   Use the typed title on a chart-only slide. Check its text.
No file is overwritten. Auto returns estimates for review, including OCR readings.
JSON gives each observation an origin. Manual PNG scans need axis
values, category labels and colors from the image. Inspect only suggests geometry.
The optional overlay and comparison slide include the entire original image.
See references/format.md.
`;
function load(path, limit) {
  const fd = openSync(path, 'r');
  try {
    const info = fstatSync(fd);
    insist(info.isFile() && info.size <= limit * 1024 * 1024, `Use a regular file up to ${limit} MiB.`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
const readText = (path) => new TextDecoder('utf-8', { fatal: true }).decode(load(path, 4));
const json = (data) => JSON.stringify(data, null, 2) + '\n';
const sha = (data) => createHash('sha256').update(data).digest('hex');

function writeAll(entries) {
  const jobs = entries.filter(([path]) => path !== undefined);
  const names = new Set();
  for (const [path, , extension] of jobs) {
    insist(path && path.toLowerCase().endsWith(extension), `Choose a path ending in ${extension}.`);
    const dest = resolve(path);
    const name = process.platform === 'win32' ? dest.toLowerCase() : dest;
    insist(
      !names.has(name) && !lstatSync(dest, { throwIfNoEntry: false }),
      `Output already exists or is repeated: ${path}. Choose a fresh path.`,
    );
    names.add(name);
  }
  const files = [];
  for (const [path, data] of jobs) {
    writeFileSync(path, data, { flag: 'wx' });
    files.push({ path, bytes: Buffer.byteLength(data), sha256: sha(data) });
  }
  return files;
}

function originalPNG(path, spec) {
  const bytes = load(path, 32);
  insist(
    spec?.scan?.sha256 === sha(bytes),
    'Choose the same PNG used for the original CLI scan. The hash must match.',
  );
  const im = decodePNG(bytes);
  insist(
    im.width === spec.scan.width && im.height === spec.scan.height,
    'Scan dimensions differ from the image.',
  );
  return { im, bytes };
}

const lookOptions = ['style', 'template', 'reference', 'font', 'scale', 'heading'];
function chooseLook(spec, opts) {
  let selected = spec;
  const mode = opts.style ?? (opts.template ? 'template' : (spec.style?.mode ?? 'polished'));
  insist(!opts.reference || opts.template, 'Provide --template with --reference.');
  insist(!opts.template || mode === 'template', 'A presentation style needs --style template.');
  let ref;
  if (opts.template !== undefined) {
    if (/\.json$/i.test(opts.template)) {
      insist(!opts.reference, 'An exported JSON style already has a reference.');
      ref = JSON.parse(readText(opts.template));
    } else {
      insist(/\.pptx$/i.test(opts.template), 'Choose a .pptx file or a JSON file from style_source.py.');
      const helper = fileURLToPath(new URL('./style_source.py', import.meta.url));
      const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
      const args = ['-B', '-X', 'utf8', helper, resolve(opts.template), '--tree', '--kind', spec.kind];
      if (opts.reference) args.push('--reference', opts.reference);
      const output = spawnSync(python, args, {
        maxBuffer: 2 * 1024 * 1024,
        timeout: 30000,
        encoding: 'utf8',
      });
      insist(
        !output.error && output.status === 0,
        output.stderr?.trim().slice(0, 260) || 'Use Python 3.10+ with a local reference PPTX.',
      );
      ref = templateStyle(JSON.parse(output.stdout));
    }
  }
  if (opts.style !== undefined || ref) selected = switchStyle(selected, mode, ref);
  if (opts.scale !== undefined || opts.font !== undefined || opts.heading !== undefined) {
    const changes = { ...(selected.style?.override || {}) };
    if (opts.heading !== undefined) {
      insist(
        spec.style?.image && ['auto', 'show', 'hide'].includes(opts.heading),
        'Use --heading auto, show or hide with an image reading.',
      );
      if (opts.heading === 'auto') delete changes.hasTitle;
      else changes.hasTitle = opts.heading === 'show';
    }
    if (opts.font !== undefined) changes.font = opts.font;
    if (opts.scale === 'auto') changes.scale = 'auto';
    else if (opts.scale === 'source') {
      insist(
        mode === 'faithful' && selected.style?.image?.scale,
        'Use a calibrated image with known ticks in Faithful mode.',
      );
      delete changes.scale;
    } else if (opts.scale !== undefined) {
      const items = opts.scale.split(',');
      insist(
        items.length === 3 && items.every((x) => x.trim() !== ''),
        'Use --scale auto, source or low,high,step. Percentages are fractions.',
      );
      changes.scale = items.map(Number);
    }
    selected = switchStyle(selected, mode, null, changes);
  }
  return normalize(selected);
}
function describeLook(spec, canvas) {
  const look = chartAppearance(spec);
  const locked = look.scale;
  return {
    mode: look.mode,
    font: look.font,
    reference: spec.style?.mode === 'template' ? spec.style.template.reference : undefined,
    scale: locked ?? 'automatic',
    expanded: look.expanded,
    ...(locked
      ? {
          scaleNote:
            'Limits are fixed in Office. For later edits outside this range, set the axis bounds to Auto.',
        }
      : {}),
    ...(spec.style?.image
      ? {
          checkTitle: 'Check the supplied title text. Only the position is estimated.',
          fontEvidence: look.mode === 'faithful' ? spec.style.image.fontConfidence : undefined,
        }
      : {}),
    ...(canvas === 'image'
      ? {
          visibleTitle: look.hasTitle,
          notes: 'Chart-only slide. Provenance is in the alt text and workbook.',
        }
      : {}),
  };
}
function run() {
  if (!process.argv[2] || ['-h', '--help', 'help'].includes(process.argv[2])) {
    console.log(usage);
    return;
  }
  const [mode, ...args] = process.argv.slice(2);
  const permitted = {
    review: ['out', 'image', ...lookOptions],
    auto: ['out', 'overlay', 'title', 'source', ...lookOptions],
    inspect: ['kind'],
    scan: ['map', 'out', 'overlay', ...lookOptions],
    build: [
      'out',
      'csv',
      'xlsx',
      'json',
      'kind',
      'origin',
      'unit',
      'title',
      'source',
      'compare',
      'canvas',
      ...lookOptions,
    ],
  }[mode];
  insist(Array.isArray(permitted), usage);
  const options = Object.fromEntries(permitted.map((k) => [k, { type: 'string' }]));
  options.help = { type: 'boolean', short: 'h' };
  const { values: opts, positionals } = parseArgs({
    args,
    options,
    allowPositionals: true,
    strict: true,
  });
  if (opts.help) {
    console.log(usage);
    return;
  }
  if (mode === 'review') {
    insist(positionals.length <= 1 && opts.out, 'Use review [chart.json] --out review.html');
    let spec = positionals.length ? normalize(JSON.parse(readText(positionals[0]))) : null;
    insist(spec || !lookOptions.some((k) => k in opts), 'Provide chart data before choosing a style.');
    let image = '';
    if (opts.image) {
      const { im, bytes } = originalPNG(opts.image, spec);
      const rec = spec.scan;
      const guide = {
        ...spec,
        kind: rec.method,
        labels: spec.labels.map(String),
        plot: rec.plot,
        range: rec.range,
        scalePixels: rec.scalePixels,
        decimals: rec.decimals,
        tolerance: rec.tolerance,
        series: spec.series.map((s, i) => ({ name: s.name, color: rec.colors[i] })),
        xPixels: rec.xPixels,
      };
      const measured = rec.auto ? styledRead(im) : styledScan(im, guide);
      spec.style = { ...measured.style, ...spec.style, image: measured.style.image };
      insist(
        measured.series.length === spec.series.length && measured.labels.length === spec.labels.length,
        'The source and review no longer have matching dimensions.',
      );
      spec.scan = { ...measured.scan, sha256: sha(bytes) };
      // Bind only the typed PDF metadata to the matching PNG. Never copy a path or an arbitrary field.
      if (rec.paper) {
        const { page, box, dpi, renderedSize, pdfSHA256 } = rec.paper;
        insist(
          Number.isSafeInteger(page) &&
            page > 0 &&
            Number.isInteger(dpi) &&
            dpi >= 72 &&
            dpi <= 600 &&
            typeof pdfSHA256 === 'string' &&
            /^[0-9a-f]{64}$/.test(pdfSHA256) &&
            Array.isArray(box) &&
            box.length === 4 &&
            box.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
            box[0] < box[2] &&
            box[1] < box[3] &&
            Array.isArray(renderedSize) &&
            renderedSize.length === 2 &&
            renderedSize[0] === im.width &&
            renderedSize[1] === im.height,
          'Invalid PDF page or region metadata.',
        );
        spec.scan.paper = {
          page,
          box,
          boxUnits: 'fractions, left top right bottom from top left',
          dpi,
          renderedSize,
          pdfSHA256,
        };
        if (
          Array.isArray(rec.paper.textLabelIndices) &&
          rec.paper.textLabelIndices.length <= spec.labels.length &&
          rec.paper.textLabelIndices.every(
            (i) => Number.isInteger(i) && i >= 0 && i < spec.labels.length,
          )
        )
          spec.scan.paper.textLabelIndices = rec.paper.textLabelIndices;
      }
      if (rec.windows && measured.scan.auto) {
        const { language, labelIndices } = rec.windows;
        insist(
          typeof language === 'string' &&
            /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(language) &&
            Array.isArray(labelIndices) &&
            labelIndices.length <= spec.labels.length &&
            labelIndices.every((i) => Number.isInteger(i) && i >= 0 && i < spec.labels.length) &&
            new Set(labelIndices).size === labelIndices.length,
          'Invalid second-pass reading metadata.',
        );
        spec.scan.windows = { language, labelIndices };
        spec.scan.auto.weakLabels = spec.labels.map((_, i) => i);
      }
      image = bytes.toString('base64');
    }
    if (spec) spec = chooseLook(spec, opts);
    const files = writeAll([[opts.out, editor(spec ? { spec, image } : null), '.html']]);
    return {
      files,
      includesSourceImage: !!image,
      description: spec ? 'Offline chart review' : 'Offline editor with sample data',
    };
  }
  insist(positionals.length === 1, usage);
  const input = positionals[0];
  if (mode !== 'build') {
    const bytes = load(input, 32);
    const image = decodePNG(bytes);
    insist(image.width >= 24 && image.height >= 24, 'Use a larger image.');
    if (mode === 'inspect') {
      insist(
        !opts.kind || ['column', 'bar', 'line', 'dots'].includes(opts.kind),
        'Inspect accepts column, bar, line or dots.',
      );
      return {
        ...suggest(image, ['bar', 'dots'].includes(opts.kind)),
        note: 'Verify plot edges and colors. If scalePixels is present, enter the values at those two ticks. Otherwise use the edges.',
      };
    }
    insist(
      opts.out && (mode === 'auto' || opts.map),
      mode === 'auto' ? 'Specify --out estimates.json.' : 'Specify --map ticks.json --out scan.json.',
    );
    const spec = chooseLook(
      mode === 'auto' ? styledRead(image, opts) : styledScan(image, JSON.parse(readText(opts.map))),
      opts,
    );
    spec.scan.sha256 = sha(bytes);
    const files = writeAll([
      [opts.out, json(spec), '.json'],
      [
        opts.overlay,
        opts.overlay ? overlay(spec, `data:image/png;base64,${bytes.toString('base64')}`) : '',
        '.svg',
      ],
    ]);
    return {
      files,
      counts: counts(spec),
      unitsPerPixel: spec.scan.unitsPerPixel,
      style: describeLook(spec),
      ...(spec.scan.auto ? { auto: spec.scan.auto, labels: spec.labels } : {}),
      series: spec.series.map((s) => ({ name: s.name, values: s.values })),
      note: 'Check every series against the image before building. Unmatched cells stay blank.',
    };
  }
  insist(opts.out, 'Specify --out chart.pptx.');
  const text = readText(input);
  const fromJSON = /\.json$/i.test(input);
  insist(fromJSON || /\.(?:c|t)sv$/i.test(input), 'Build accepts .json, .csv or .tsv.');
  if (fromJSON)
    insist(
      !['source', 'origin', 'title', 'kind', 'unit'].some((k) => k in opts),
      'Edit title, origin, source, kind and unit in the JSON directly.',
    );
  const spec = chooseLook(fromJSON ? normalize(JSON.parse(text)) : fromTable(text, opts), opts);
  insist(
    opts.canvas === undefined || ['slide', 'image'].includes(opts.canvas),
    'Choose --canvas image or slide.',
  );
  let bitmap = null;
  if (opts.compare !== undefined) {
    const { im, bytes } = originalPNG(opts.compare, spec);
    bitmap = { width: im.width, height: im.height, bytes };
  }
  const files = writeAll([
    [opts.out, presentation(spec, bitmap, { canvas: opts.canvas }), '.pptx'],
    [opts.xlsx, opts.xlsx ? workbook(spec) : '', '.xlsx'],
    [opts.csv, opts.csv ? tableCSV(spec) : '', '.csv'],
    [opts.json, opts.json ? json(spec) : '', '.json'],
  ]);
  return {
    files,
    kind: spec.kind,
    includesSourceImage: !!bitmap,
    style: describeLook(spec, opts.canvas),
    series: spec.series.length,
    rows: spec.labels.length,
    counts: counts(spec),
  };
}
try {
  const result = run();
  if (result) console.log(json(result).trimEnd());
} catch (error) {
  console.error('ChartThaw: ' + error.message);
  process.exitCode = 1;
}
