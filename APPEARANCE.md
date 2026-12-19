# How closely does the editable chart match?

[See the source picture](examples/office-lines.png) · [Open all three styles](examples/three-looks.pptx) · [Check the workbook](examples/match.xlsx) · [Choose an appearance](skills/chart-thaw/references/appearance.md)

The blue line in the example reads 61.8 for March. The source table gives **62**. The workbook keeps both values so you can check the measurement, and the chart plots 62.

[![Original and three PowerPoint renders of the same data.](media/appearances.png)](examples/three-looks.pptx)

## A paired comparison

For each screenshot, we export the same draft twice. Faithful uses the layout measured from the screenshot. Polished uses standard formatting and lets Office place the chart elements. Each slide contains one native chart, with the same aspect ratio as the screenshot. Neither slide contains a copy of the screenshot. We render both in desktop PowerPoint at the original pixel dimensions and compare where the marks fall.

- **Edge F1** is the primary measure. A pixel counts as ink if any RGB channel is below 231 or if the highest and lowest channels differ by at least 52. An ink pixel touching a non-ink pixel is an edge. Precision is the fraction of output edges that have a source edge within two pixels on each axis. Recall reverses that comparison. F1 is their harmonic mean. Blank space earns no points.
- **Colored area F1** measures overlap where the highest and lowest channels differ by at least 52. It equals twice the size of the intersection divided by the sum of the two mask sizes. Unlike the edge score, it gives no positional tolerance. A one-pixel shift can cost a thin line much of its score, even if all the text matches. Different hues can get the same score.
- The [scorer](tests/visual_scores.py) rounds each score to six decimals. We report the arithmetic mean for each mode, weighting every chart equally. A mode wins when it scores strictly higher on the same picture. If the reader returns no draft, the image has no visual score but still counts toward the total and fails both the numeric and naming checks.

A dense grid can lift the edge score even if a point is wrong. Labels, captions and font rendering also affect the scores. Check the actual values, legend names and typeface separately. We did not test which style people preferred.

## Public chart images

We reused the 1,008 eligible [ChartQA images and categories](BENCHMARK.md#automatic-reading) from the earlier reading test. The reader returned 901 drafts and left 107 images for manual review. We rendered both styles for every draft, including the 28 that failed the numeric check. We kept the default heading and supplied no chart text.

| Source | Eligible | Returned | Edge F1, Faithful / Polished | Color F1, Faithful / Polished |
| --- | ---: | ---: | ---: | ---: |
| Single series, one color | 661 | 642 | 0.732 / 0.121 | 0.974 / 0.443 |
| Single series, varied colors | 73 | 60 | 0.522 / 0.108 | 0.952 / 0.485 |
| Grouped bars and columns | 106 | 95 | 0.715 / 0.121 | 0.960 / 0.220 |
| Stacked bars and columns | 82 | 31 | 0.577 / 0.110 | 0.910 / 0.319 |
| Single line | 86 | 73 | 0.578 / 0.066 | 0.807 / 0.013 |
| **All** | **1,008** | **901** | **0.698 / 0.116** | **0.955 / 0.384** |

Faithful scored higher on both measures in all 901 pairs. Polished deliberately changes the layout, so this result applies to matching the screenshot. If you plan to redesign the chart, Polished may suit that job better.

The [paired scores](tests/public-appearance-results.json) list the image ID, Faithful edge and color scores, then Polished edge and color scores. The `group` summary combines grouped and stacked charts. The [reading records](tests/group-results.json) identify stacks.

Check for gaps even when the shapes line up. In [`two_col_41019`](tests/accent-results.json), nine of ten values were exact and one cell was blank. The colored area still scored 0.995. In [`two_col_103324`](tests/single-results.json), all eleven numbers were exact, but the reader got one category name wrong without flagging it. Of the 28 drafts that failed the numeric check, 21 scored at least 0.90 for colored area in Faithful.

## Fresh PowerPoint and Matplotlib examples

After development, we used the [generator](tests/visuals.py) to draw 120 charts on light backgrounds with fictional data. PowerPoint produced 12 blocks of six charts each and Matplotlib produced eight blocks. Each block includes bar, column and line charts with one and two series. We varied fonts, sizes, markers, colors, tick scales, margins, legends and percentage formats. The layouts repeat, and both renderers and chart types were familiar from development.

The [reader](tests/visuals.mjs) saw only the PNG. We gave each draft the heading “Daily visits”. The detected layout determines whether that heading appears in the chart-only export. We withheld the source table, font name and slide deck until scoring, and made no corrections to numbers, labels or styles. We recorded the code and scoring rules locally before generating the charts.

| Source | Inputs | Returned | All values | Also all names | Edge F1, Faithful / Polished | Color F1, Faithful / Polished |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| PowerPoint | 72 | 60 | 59 | 53 | 0.972 / 0.094 | 0.947 / 0.365 |
| Matplotlib | 48 | 40 | 40 | 30 | 0.800 / 0.079 | 0.941 / 0.305 |
| **All** | **120** | **100** | **99** | **83** | **0.903 / 0.088** | **0.945 / 0.341** |

Faithful scored higher on both measures in all 100 pairs. The other 20 of 120 inputs needed manual review before the reader could produce a chart. [Full results, including refusals](tests/appearance-results.json)

A numeric pass requires the correct chart type, category and series counts, and units. We match series by color and require each value to fall within 1% of the full source scale. The name check also requires every normalized category label and, for two-series charts, every legend name to match. Keep these counts separate from the [public numerical test](BENCHMARK.md#automatic-reading), which uses different rules and a different denominator.

**Errors you can inspect**

- In `office-72`, two markers nearly touch. The first green point is 37%, but the reader measured 35.9%. That error put the chart outside tolerance.
- In `plot-31`, the reader mistook short ticks for letters and read “West” as “I West”. The numbers passed.
- In `plot-22`, the reader inferred a scale from 0 to 160 in steps of 40. One value exceeded 160, so the export extended the axis to 200. The source scale ran from 0 to 200. We scored the initial estimate as a miss, even though the export ended up with the right limits. Across the set, 99 of the 100 initial scales matched.
- The reader identified the font family on 73 of 100 drafts, or 73 of 82 when we count only fonts from the eleven supported families. We deliberately used Palatino Linotype or Courier New for the remaining 18. A strong vote can still pick the wrong font. Check the result and use `--font` if you know the family.

## Which image should I use?

Use the source table or native chart if you have it. For a screenshot, start with a fresh PNG about **1,280 pixels wide**. Keep the entire plot, ticks and legend visible. Enlarging a thumbnail cannot recover lost detail.

We exported the same 72 PowerPoint charts at three widths in two formats. Each row counts all 72 charts. “Also names” requires every value to pass and all category and applicable legend names to match. “Scale” and “Family” score the inferred ticks and typeface separately. An image without a draft fails every check.

| Direct export | Drafts | All values | Also names | Scale | Family |
| --- | ---: | ---: | ---: | ---: | ---: |
| 640 px · PNG | 58 | 48 | 35 | 58 | 37 |
| 640 px · JPEG | 49 | 42 | 25 | 49 | 29 |
| 1280 px · PNG | 60 | 59 | 53 | 60 | 48 |
| 1280 px · JPEG | 59 | 58 | 52 | 59 | 48 |
| 1920 px · PNG | 60 | 58 | 49 | 59 | 48 |
| 1920 px · JPEG | 59 | 57 | 46 | 58 | 47 |

Among the 72 charts, 21 passed the value and name checks as 1,280 px PNGs after failing at 640 px. Three went the other way. Going from 1,280 to 1,920 px helped three charts and hurt seven. The best width in this set was 1,280 px. These 432 exports repeat the same designs, so other charts may need a different width.

We used PowerPoint’s PNG and JPEG exports without manual corrections. The [test program](tests/quality.py) runs the same reader used for pictures in a deck. It decodes JPEGs with Pillow. Browsers and messaging apps may compress or decode images differently. Every 1,280 px PNG had the same SHA-256 as its counterpart in the original appearance test. [Scores for each export](tests/quality-results.json)

## What transfers

Faithful estimates the plot area, line or bar geometry, colors, gridlines, value-axis ticks and typeface. PowerPoint handles the final text and layout. A line chart can put the end points at the plot edges or center each point in its category. For other margins, ChartThaw can fit the plot to the source spacing. An edit can extend the value range. Moving a legend or enlarging labels can switch the plot back to automatic layout. See the [appearance guide](skills/chart-thaw/references/appearance.md) for the controls.

Supply the heading text yourself. ChartThaw does not recreate axis titles, logos, callouts or source credits as separate text boxes. Check decorative backgrounds, rotated labels, unusual fonts and overlapping points, especially on small images. Value labels can still collide, and Excel can place them differently from PowerPoint. Use the original table for exact values.

The typeface estimator in [font-read.mjs](skills/chart-thaw/scripts/font-read.mjs) combines votes from repeated text labels. The eleven supported families are Arial, Calibri, Cambria, Segoe UI, Times New Roman, Tahoma, Georgia, Verdana, Trebuchet MS, Consolas and DejaVu Sans. The [training recipe](tools/train_fonts.py) uses locally installed fonts. At the selected epoch, the family matched on 4,628 of 5,632 validation crops. Both family and weight matched on 4,581. These development results cover individual text crops. The repository excludes font files and training images.

## Reproduction

Run `node tools/verify-appearance.mjs` to check the stored scores, pair membership, wins, losses and denominators offline. `node tools/verify.mjs` also checks the example deck and workbook. To render the images again, use fresh output paths on Windows with desktop PowerPoint and the fonts listed above. Open only the local test decks you generated.

We used PowerPoint 16.0 build 20625, Node.js 24.14.0, Python 3.13.5 for scoring, python-pptx 1.0.2 for generation, pywin32, Matplotlib 3.10.3, Pillow 12.2.0 and NumPy 2.3.5. Different builds or fonts can change the rendered pixels.

**Generated charts (PowerShell)**

```powershell
python -B tests/visuals.py office appearance-test --sets 12 --seed 628521
python -B tests/visuals.py plot appearance-test --sets 8 --seed 628521
python -B tests/render_office.py appearance-test/office --width 1280 appearance-test/source/office.pptx
node tests/visuals.mjs appearance-test
$charts = @(Get-ChildItem -File -Filter '*.pptx' -LiteralPath appearance-test/rebuilt | Sort-Object Name | Select-Object -ExpandProperty FullName)
python -B tests/render_office.py appearance-test/renders --sizes appearance-test/rebuilt/frames.json @charts
python -B tests/visual_scores.py appearance-test --out generated-scores.json
```

**Image quality (PowerShell)**

Use the `appearance-test/source/office.pptx` and `appearance-test/office.json` files from the previous step and a new output folder. The first command opens only the generated presentation in PowerPoint. The second scores its exports locally using Node.js, Python, Pillow and NumPy.

```powershell
python -B tests/quality.py export appearance-test quality-exports
python -B tests/quality.py score appearance-test quality-exports --jobs 3 --out export-scores.json
```

**Public charts (PowerShell)**

Use the pinned test split in [the data instructions](BENCHMARK.md#reproduce-the-automatic-tests). The [pair builder](tests/paired.mjs) groups slides by dimensions and puts the two versions of each chart on adjacent slides with independent workbooks. The [public scorer](tests/public_scores.py) checks the hashes of the input PNGs, source presentations and rendered slides.

```powershell
python -B tests/roundtrip.py --root local-chartqa --split test --paired-dir public-pairs --out exports.json
$files = @(Get-ChildItem -File -Filter '*.pptx' -LiteralPath public-pairs | Sort-Object Name | Select-Object -ExpandProperty FullName)
python -B tests/render_office.py public-renders --sizes public-pairs/frames.json @files
python -B tests/public_scores.py --root local-chartqa --pairs public-pairs --renders public-renders --report exports.json --out public-scores.json
```

For the [comparison image in this guide](media/appearances.png), render `examples/three-looks.pptx` at 1200 pixels wide with the same helper. Set `CHART_MEDIA_OUT` to a fresh directory and run `node tools/lookbook.cjs renders` with Playwright and Chrome available. The script uses the original PNG and all three unmodified Office renders.
