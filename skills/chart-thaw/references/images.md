# Read a screenshot or a paper figure

Work with one visible chart. Preserve the title or make it explicit in your output. Match the caption to the correct figure, confirm the units, and keep only the requested panel. Use a source table when one exists.

## Image input

The default for a readable line, column or bar image is **Faithful**. Match the picture's proportions with `--canvas image` when building a single editable object. The reader estimates the position of the heading. Type its text yourself. The [appearance guide](appearance.md) covers fonts, legend position, value-axis ticks, manual settings and using another deck as a reference.

```sh
node scripts/thaw.mjs auto plot.png --title "Trips by month" --source "Route survey, fig. 2" --out draft.json --overlay check.svg
node scripts/thaw.mjs review draft.json --image plot.png --out local.html
```

The command reads non-interlaced 8-bit PNG. Use a crop at least 90 × 70 pixels, at most 6 megapixels, and at most 32 MiB. For a JPEG or WebP, open the editor or save a lossless PNG copy for analysis. The editor accepts images up to 16 megapixels for cropping or manual calibration.

If the source can be exported again, try a PNG about 1,280 pixels wide for a single chart. This was a useful starting point in our PowerPoint tests. Keep the original size if the source is already clear. If a small image is all you have, check each label and thin mark against the original. Enlarging the picture or saving a JPEG as PNG cannot restore lost detail. Do not invent a value to close a gap.

**Review the original even when the command succeeds.** The overlay and attached HTML include the entire PNG. Keep them local. Omit `--image` to prepare a table review. For a slide that compares the original with a native chart, use `node scripts/thaw.mjs build draft.json --compare plot.png --out compare.pptx`. The PNG must match the original measurement hash.

1. Confirm axis direction, zero position, min and max ticks, thousands separators, any multiplier and the unit. Compare `scan.auto.anchors` against the printed scale. The anchor pairs are printed values and pixel positions. A scale derived from printed numbers alone has `basis: "labels"`.
2. Match the series count and colors with the visible legend. Check the first and last categories, every gap, every sign and the two extremes. Look for missing or extra bars. Clipping and faint colors can break a series. Confirm every requested value with the image. A partial series can still look plausible. **Check blank** or **Next blank** takes you to an empty cell in the editor. Keep a genuine gap empty. Enter zero only when the source supports it.
3. **Check labels** in the editor presents image crops next to the recognized names. Type corrections or paste one row or column from a spreadsheet. `weakLabels` contains zero-based suggestions for review. It can miss errors. Non-Latin text, punctuation, diagonal names, multi-line labels and years often need edits. Use `#1`, `Series 1` and similar fallbacks only while reviewing.
4. Correct the numbers in `series[].values`. Confirm each `origins` entry. Use `label` only after visually checking a printed value, `manual` for a requested edit, and `missing` for a gap. Keep `scan.traces` and the original hash intact. In a percentage series, `0.125` with format `0.0%` means 12.5%. The editor displays 12.5%. Never multiply the stored fractions again.
5. For a single series with different bar fills, `pointColors` can hold one hex color per category. A stacked estimate uses `stacked: true`. Each value measures an individual segment. Verify every segment and the total without rescaling the values. Use a table for uncertain stacks. A line is sampled at the detected x ticks, which can be between observations. Keep the difference explicit.

Automatic recovery is best for solid bars with evenly spaced categories, a linear scale, a light background and clear text. Some simple grouped and positive stacked bars and lines work. Avoid relying on automatic readings for log scales, cropped bars, dual axes, dense curves, error bars, 3D effects or small segments hidden by text.

## Correct several cells at once

Use **Excel & more → Copy for Excel** to copy a tab-separated table. Each row has one category followed by one value per series. The browser writes only when asked. If clipboard access is unavailable, copy the selected text. A system clipboard can be shared with other apps or devices. For private data or exact labels, use the XLSX. Spreadsheets may reformat dates, leading zeros and long numbers. Formula-like text is prefixed with an apostrophe.

Return the complete table with **Paste corrections**. Keep all names and the row order. For a smaller block, click its first destination cell and paste only the numbers. Check the preview before applying. If your range has one series per row, switch rows and columns. Include every percentage sign, omit thousands separators, and check which empty cells will erase an old value. Changed numbers are marked manual. The editor keeps the original measurements for review. Evidence records the origin of each value at export. One **Undo** restores the previous range.

## PDF input

The optional Python helper uses `pypdfium2` and `Pillow`. Install them into a project environment only if needed. If these packages are unavailable, paste a screenshot into the editor instead. No PDF is uploaded.

```sh
python scripts/paper.py article.pdf --list-images
python scripts/paper.py article.pdf --page 9 --image 1 --dpi 300 --out picker.html
```

The inventory lists larger embedded image placements on unrotated pages. It can miss small, deeply nested or vector figures. Page and image numbers start at one. Image numbers restart on each page. Check actual placement. The picker embeds pixels of the entire rendered region. Open it locally, draw a box around one plot with its ticks and labels, then choose **Read selection**. For a vector plot, omit `--image` to render the page. For a large page, lower the DPI or select a smaller box.

For a known figure location, the box uses fractions of the visible page, ordered left, top, right, bottom from the top left. The following example is the right panel of Figure 4 in the [ChartQA paper](https://aclanthology.org/2022.findings-acl.177.pdf). Use a local copy of that paper and confirm the page and version before using these coordinates.

```sh
python scripts/paper.py article.pdf --page 9 --dpi 450 --box .33 .083 .487 .167 --title "Figure 4, right panel" --source "Masry et al., ChartQA (2022), fig. 4" --out figure.json --png panel.png
node scripts/thaw.mjs review figure.json --image panel.png --out check.html
```

Check the two legend years and the capitalization of all categories. The colored bars have six printed percentages. The PDF command stores the page, region, DPI, source PDF digest and rendered image size in `scan.paper`. A second crop in the picker adds pixel coordinates relative to that rendered image. Keep an appropriate citation. The reader does not determine reuse rights.

Use `--out panel.png` by itself to render pixels for visual inspection or manual measurement. PDF files up to 120 MiB, 72–600 DPI, at most 16 megapixels per rendered region. For documents longer than 300 pages choose a page when listing placements.

### Keep selectable category names

On a trusted PDF, add `--text-labels` when saving JSON. This can recover names such as Montréal or 上海 without having to type them. Try the option on a full vector chart or with `--box`. The helper looks for a single run of dark, horizontal, filled text near each detected name, on an unrotated page. It uses the rendered crop to reject empty regions. Check the result against the image. A PDF's text encoding can disagree with the visible glyphs.

```sh
python scripts/paper.py article.pdf --page 3 --box .08 .11 .92 .49 --text-labels --out draft.json --png crop.png
node scripts/thaw.mjs review draft.json --image crop.png --out names.html
```

Only matched category names are copied. `scan.paper.textLabelIndices` records their zero-based positions at import. The Evidence sheet reports how many were matched. The scale, numeric estimates and series names still come from pixels. On scans or screenshots, correct the names by hand or paste a column. Use a current pypdfium2 with text object support. If you want to exclude any text layer, for example on a redacted document, omit the option and inspect the rendered image before sharing. Rendering excludes annotations and form controls.

## Read names with Windows

The optional Windows helper takes a second look at horizontal category names. It uses Pillow, Windows PowerShell 5.1 and an installed [Windows OCR language](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine). No language is downloaded. Microsoft [limits official desktop support](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr) to apps with package identity. This command is experimental and can be unavailable even on Windows. If it fails or scripts are restricted, keep the current settings and use **Check labels** in the editor.

```sh
python scripts/win_labels.py --list
python scripts/win_labels.py plot.png --language zh-Hans-CN --out names.json
node scripts/thaw.mjs review names.json --image plot.png --out names.html
```

Use an exact language tag from the first command. The second command needs an automatically readable PNG chart. The helper combines category crops into strips in memory. It keeps replacements only when two of three sizes agree. Repeated mistakes are possible. Unresolved names keep the first reading, which may be meaningless for Chinese. Check all names. `scan.windows.labelIndices` lists the positions replaced at import, starting at zero. Numbers, units and series are unchanged. For a slide deck or a PDF scan the same switch works on a picture selection or JSON reading.

```sh
python scripts/batch.py prepare deck.pptx --select 2:6 --windows-labels zh-Hans-CN --out plan.json
python scripts/paper.py scan.pdf --page 1 --windows-labels zh-Hans-CN --out draft.json --png crop.png
```

Use `--text-labels` first on selectable PDF text. Choose only one method for a given reading. The browser never launches the Windows helper.

## If the reading fails

Do not guess the scale. Check the rendered pixels and the guide returned by `inspect`. Follow [the manual map](format.md) for simple bars, lines or isolated horizontal dot rows.

```sh
node scripts/thaw.mjs inspect plot.png
node scripts/thaw.mjs scan plot.png --map ticks.json --out draft.json --overlay check.svg
```

For horizontal bars or dot rows, give `inspect` the matching `--kind bar` or `--kind dots`. Check the two tick labels yourself. When the visible plot extends beyond the labeled ticks, specify `scalePixels` inside the wider plotting rectangle.

For a line, check where the first and last observations fall. In the editor, choose **Centered in each category** when the plot leaves half a category on either side. Match the dashed guides to the labels. Otherwise place the blue edges on the first and last observations or keep detected positions. In a command-line map, use `xPixels` to give one horizontal pixel position per label. Inspect a crossing against the original table whenever possible.

After review, return to [the build and verification steps](../SKILL.md).
