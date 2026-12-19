# How well does ChartThaw read a chart?

Of 661 public single-color bar and column charts, the reader got every value within tolerance on **632**. On **512** it also got every category name right. Compare the draft with the picture before using it. An export can preserve a reading exactly, including any mistakes.

[Automatic reading](#automatic-reading) · [Bar extraction comparison](#bar-extraction-comparison) · [PowerPoint screenshots](#powerpoint-screenshots) · [Screenshot appearance](APPEARANCE.md) · [Reproduce](#reproduce-the-automatic-tests) · [Recovering chart data](#recovering-chart-data) · [Native editing](#native-editing)

## Automatic reading

We tested the [reader](skills/chart-thaw/scripts/read-chart.mjs) using only PNG pixels. It had to infer the plot area, axis scale, chart type, label spellings and series colors without the source table. We used [ChartQA](https://github.com/vis-nlp/ChartQA) validation images during development and reserved the [pinned public test split](https://huggingface.co/datasets/ahmed-masry/ChartQA/tree/af8b6f5c08c95085271561c2a3f9d15f2b5a9031) for this run. These local tests measure data extraction on selected panels. The [original benchmark](https://aclanthology.org/2022.findings-acl.177/) measures question answering and uses a different score.

| Test subset | Eligible | No draft | All numbers | All numbers and categories |
| --- | ---: | ---: | ---: | ---: |
| [Single series, one color](tests/single-results.json) | 661 | 19 | 632 | 512 |
| [Single series, varied colors](tests/accent-results.json) | 73 | 13 | 51 | 40 |
| [Grouped bars and columns](tests/group-results.json) | 106 | 11 | 93 | 54 |
| [Stacked bars and columns](tests/group-results.json) | 82 | 51 | 27 | 15 |
| [Single line](tests/line-results.json) | 86 | 13 | 70 | 65 |
| **All eligible** | **1,008** | **107** | **873** | **686** |

The denominator is every eligible image in the row. A chart fails if the reader returns no draft, gets the structure wrong, misses a mark or reads even one value outside tolerance.

The tolerance is 1% of the largest absolute reference value on the chart. For stacks, the largest individual segment sets it. This leaves room for substantial relative error on small marks. If the largest value is 500, a reading of 13 for a true 10 passes.

Before comparing category names, we apply Unicode NFKC normalization, convert to lowercase, trim whitespace and collapse repeated spaces. We exclude series names, titles and formatting from this score. In the single-color row, 412 charts matched every category character for character, including case, with every numeric error below one billionth of the chart maximum.

Of the 639 single-color charts with the right structure and category count, 6,289 of 6,641 category names matched. The editor flagged 743 names, catching 242 of 352 mismatches. The remaining **110 incorrect names had no warning**. Check short names and dates even when the editor shows no warning. On 568 of all 661 simple charts, every value passed and at most one category needed correction.

Of the 661 single-color charts, 29 failed the numeric test. The reader returned no draft for 19, miscounted categories on three and missed at least one value on seven. See `two_col_100878` and `two_col_23439` for examples of missing values.

Across all five groups, 873 of 1,008 charts passed the numeric check and 686 also passed the name check. These totals depend on the mix of charts. Stacks and bars with varied colors had lower pass rates than single-color bars.

### Which images qualified?

- The test split contains 1,509 sets of images, annotations and tables. We count each PNG digest once. Validation ID `3861` and test ID `3854` have identical image bytes, so we excluded the test copy. The result files contain identifiers, image hashes and scores. The source images stay in the dataset.
- [Single-series bars](tests/real.mjs) need 3 to 24 categories with distinct annotated positions and finite nonnegative values. At least one value must be positive. We compare bars in visual order and take color groups from the annotations. The table must contain every annotated value with the same number of occurrences. A table with two values swapped can still pass that check.
- [Multiple series](tests/groups.mjs) require 2 to 8 distinct series colors, the same category order across series, and a consistent order of bars or positive segments. We treat marks within two pixels of the same category coordinate as a stack. A match requires the correct grouping and series order, with each color within 52 RGB units of its reference.
- [Lines](tests/lines.mjs) need one series with 3 to 50 distinct categories, one strictly increasing sequence of x positions and a matching two-column table. Of 211 line images, 86 met these conditions. Samples at visible ticks cannot tell you the shape of the line between ticks.
- [Reference parsing](tests/corpus.mjs) accepts ordinary decimals and percentages. We rescale a table in percentage points only when the annotations consistently use % and the full vectors agree. We used [pie charts](tests/line-results.json) as a negative control. The reader returned a draft on 0 of 78.

Repeated styles, annotation errors and the selection of cleaner images can affect these scores. They do not predict a success rate for arbitrary slides, small screenshots, financial tables or papers.

The largest disagreement involved a reference error in the stacked chart `multi_col_100815`. The dark segment of the middle bar measured 12.8%. Its annotation says 21%, but the CSV for the visible legend entry says 13%. The annotation assigned another series’ name to the dark color.

After scoring, we [checked the legend swatches](tools/legend-check.mjs) on all 188 multi-series panels. On 179, we could match distinct named entries to unique swatch colors. In 15 of those panels, the annotation assigned at least one name to a different color. All 15 were stacks. One was among the six multi-series drafts that failed the numeric check. This inspection reads colors inside annotated legend boxes and relies on the supplied label text. We kept the original scores and exclusions. [Reference check results](tests/reference-results.json)

To repeat the inspection with a local copy of the dataset, run `node tools/legend-check.mjs --root local-chartqa --out reference.json`. The script identifies images from the group results and compares swatches with annotated colors. A swatch needs at least nine interior pixels, with over 60% falling within 20 RGB units of one color.

## Bar extraction comparison

To isolate the effect of the bar detector, the [comparison harness](tests/real.mjs) runs the original [WebPlotDigitizer bar extraction component](https://github.com/automeris-io/WebPlotDigitizer/blob/6dae47e0855ef4b6f2782f995f30ae63742c412e/javascript/core/curve_detection/barExtraction.js) on the one-color set. The component receives ChartThaw’s estimates of orientation, scale and plot area. Its foreground mask includes pixels within 42 RGB units of the inferred fills. It gets no reference coordinates. If ChartThaw cannot supply a compatible single series, the component has no input for that chart.

| Reading | Correct count and structure | All values within tolerance, out of 661 | All values on the 321 mutually aligned charts |
| --- | ---: | ---: | ---: |
| Bar component, default 30 px | 321 | 312 | 312 |
| Bar component, 55% of inferred category spacing | 609 | 609 | 321 |
| ChartThaw, measurements alone | 639 | 611 | 321 |
| ChartThaw, including checked printed numbers | 639 | 632 | 321 |

Both settings keep the component’s value tolerance at 10 px. We use the same numeric scoring rule for all four rows. The ChartThaw rows share one initial detection. The measurement row uses bar ends for values, though the scale can still depend on recognized text. The last row lets a printed number replace a measurement when the two agree within the reader’s tolerance. The last column includes only charts where every method returned the correct count.

[WebPlotDigitizer](https://automeris.io/docs/digitize/) also supports interactive calibration, other masks and manual corrections. We tested a single component using inputs that ChartThaw chose automatically. This comparison cannot rank the two products.

ChartThaw passed 25 charts the spacing-adjusted component missed, and missed two that the component passed. With bar measurements alone, the difference was two charts overall, 611 versus 609. Checking printed labels added 21 complete numeric readings. On the 321 charts where all methods agreed on the count, both the adjusted component and ChartThaw passed all 321 numeric checks.

## Does the data survive export?

The [export check](tests/roundtrip.py) rereads the images for all 901 returned drafts across the five groups, including drafts with known errors. It builds a PPTX and a standalone XLSX for each. A separate Python implementation opens the ZIP and XML parts and compares the PowerPoint and Excel chart references, saved values, worksheet cells and evidence against the draft. It also checks that the embedded and standalone workbooks match byte for byte.

All 901 drafts passed the export checks across 10,337 data positions, including 18 blanks. [Export counts and combined digest](tests/roundtrip-results.json)

The unstyled exports reproduced the earlier combined SHA-256. Adding the measured styles left the data intact in every draft. The [appearance comparison](APPEARANCE.md#public-chart-images) measures how closely the slides match the pictures. The [desktop tests](#native-editing) cover the smaller set we opened and edited in Microsoft Office.

## PowerPoint screenshots

The [PowerPoint test](tests/office_images.py) creates native charts with fictional data, exports each slide as a PNG in desktop PowerPoint and gives the reader only the pixels. We used four seeds to generate 64 new images with different colors, font sizes and slide widths from 960 to 1,440 pixels. The templates came from development, and some category names repeat. The [example bars](examples/office-bars.png) and [example lines](examples/office-lines.png) come from earlier development slides.

| Screenshot | Images | All numbers | Also categories | Also legends where present |
| --- | ---: | ---: | ---: | ---: |
| Horizontal bars | 16 | 16 | 16 | 16 |
| Columns | 16 | 16 | 16 | 16 |
| Lines | 24 | 22 | 22 | 22 |
| Stacks | 8 | 8 | 8 | 8 |
| **All** | 64 | 62 | 62 | 62 |

A chart must match the type, grouping, category count, number format and series count. We pair series by fill or stroke color. Each value must fall within one unit on the fixed scale from 0 to 100, or within one percentage point on a scale from 0 to 100%. For multi-series charts, the last column also checks legend names. [Method](tests/office-images.mjs) · [Results](tests/office-results.json)

### Two line charts to try

These PowerPoint exports show the two failures in the 64-image test. We kept their original scores after manual review.

| [Two lines meet on Tuesday](examples/crossing.png) | [A thin line starts inside the plot](examples/thin.png) |
| --- | --- |
| ![Two series share the same Tuesday point.](examples/crossing.png) | ![Five category centers sit half a slot inside both edges.](examples/thin.png) |
| Slide 46. Both series reach 82% on Tuesday. The blue estimate was 80.9%. It missed the one-point tolerance. Check the source before separating overlapping values. | Slide 59. The reader declined a draft. Using the outer edges as the first and last sample positions also missed both endpoints. The labels mark the category centers. |

To trace slide 59 by hand, open [thin.png](examples/thin.png) in the editor and choose **Lines → Centered in each category**. Set the scale limits to 0 and 100. Enter `East, West, North, South, Central`, keep just the blue series and use one decimal place. The dashed guides should meet the line directly above each name. Click **Trace & review**.

| | East | West | North | South | Central |
| --- | ---: | ---: | ---: | ---: | ---: |
| Source table | 57 | 71 | 68 | 31 | 54 |
| Calibrated estimates | 56.8 | 70.9 | 67.7 | 30.8 | 53.9 |

The [manual map](examples/thin-ticks.json) records the selected color, plot edges and five horizontal positions. You can use it to reproduce the estimates.

```sh
node skills/chart-thaw/scripts/thaw.mjs scan examples/thin.png --map examples/thin-ticks.json --out thin.json --overlay thin.svg
node skills/chart-thaw/scripts/thaw.mjs build thin.json --out thin.pptx
python -B skills/chart-thaw/scripts/deck.py check thin.pptx --spec thin.json
```

### Different renderer, missing observations and compression

The [Matplotlib test](tests/automatic.py) renders 144 column, bar and line plots in both PNG and quality-70 JPEG. Without calibration, the reader must recover each observation to within one unit and leave intentional gaps empty. We score numeric category names separately.

| Type | PNG numbers and gaps | JPEG numbers and gaps | Both encodings, including categories |
| --- | ---: | ---: | ---: |
| Columns | 48 / 48 | 46 / 48 | 94 / 96 |
| Bars | 48 / 48 | 47 / 48 | 95 / 96 |
| Lines | 44 / 48 | 43 / 48 | 87 / 96 |

The 288 images with matching structure included 216 intentional gaps. The reader filled 0 of those 216 positions. In total, 276 of 288 images passed the numeric, gap and category checks. We also tested the fallback on 96 dot plots. The reader returned 0 drafts for those plots. [Full counts](tests/automatic-results.json)

### One published figure

We manually cropped the right panel of Figure 4 on PDF page 9 of [Masry et al., ChartQA (2022)](https://aclanthology.org/2022.findings-acl.177/). The reader identified both years and all six printed percentages. It flagged all three category names, two of which had capitalization errors. The draft marks all six numbers as estimates. We used this example during development, and it may overlap the source collection.

With Pillow and pypdfium2 installed, save the [authors’ paper](https://aclanthology.org/2022.findings-acl.177.pdf) locally as `chartqa-paper.pdf` and run these commands from the repository root.

```sh
python -B skills/chart-thaw/scripts/paper.py chartqa-paper.pdf --page 9 --dpi 450 --box .33 .083 .487 .167 --source "Masry et al., ChartQA (2022), Fig. 4 right" --out figure4.json --png figure4.png
node skills/chart-thaw/scripts/thaw.mjs review figure4.json --image figure4.png --out figure4.html
```

Open `figure4.html`. Check that the blue series reads 63%, 26% and 1%, and the dark series reads 48%, 22% and 9%. Use **Check labels** for the category names. This recipe assumes the original page layout.

[![The reviewed chart in PowerPoint shows three pairs of columns and a reference to the source figure.](media/paper.png)](examples/figure4.pptx)

For the [reviewed slide](examples/figure4.pptx), we confirmed the six printed values and shortened the category labels. The [reading record](examples/figure4.json) keeps the crop, source digest, bar endpoints and initial estimates. Some response options may be absent from the source plot, so do not rescale these columns to total 100%. The slide uses a new layout and omits the original image.

```sh
node tools/build-figure.mjs --from figure4.json --check
python -B skills/chart-thaw/scripts/deck.py check examples/figure4.pptx --spec examples/figure4.json
```

The first command compares the printed values, series and measurement record with the example. PDF renderers can produce different pixels. Inspect the comparison if the crop or glyph positions differ.

### Chinese names

The [optional label test](tests/windows_names.py) uses repeated layouts to draw 16 small charts with 80 horizontal Chinese category names. The portable Latin reader matched 0 names. Windows OCR with `zh-Hans-CN` installed matched 79. Extracting selectable PDF text matched 80. These development examples cover one Windows machine. Recognition depends on the installed languages and application support. Compare the names side by side or paste a checked list. [Counts](tests/name-results.json) · [Options](skills/chart-thaw/references/images.md)

## Reproduce the automatic tests

From the repository root, run `node tools/verify-results.mjs` to check saved counts, the excluded duplicate, image identifiers and manifests offline. To rerun extraction, use fresh output paths. Download the dataset and optional comparison code separately. The repository includes neither.

1. Check the [dataset’s terms and provenance](https://github.com/vis-nlp/ChartQA). The helper reads byte ranges from the pinned archive and checks the ZIP directory, CRCs and split digest. Pass `--archive path/to/archive.zip` to use a local copy.
2. For the comparison, save the [unmodified comparison source](https://raw.githubusercontent.com/automeris-io/WebPlotDigitizer/6dae47e0855ef4b6f2782f995f30ae63742c412e/javascript/core/curve_detection/barExtraction.js) as `barExtraction.js`. The script checks its SHA-256 after normalizing line endings to LF and trimming whitespace. Omit `--wpd` and its argument to skip the comparison.
3. Use Node.js 20+ and Python 3.10+. We ran the tests with Node 24.14.0 and Python 3.13.5. For development images, use `val` and write the results to separate files.

```sh
python -B tools/chartqa.py local-chartqa --split test
python -B tools/chartqa.py local-chartqa --split test --check
node tests/real.mjs --root local-chartqa --split test --wpd barExtraction.js --out single.json
node tests/real.mjs --root local-chartqa --split test --accent --out accent.json
node tests/groups.mjs --root local-chartqa --split test --out groups.json
node tests/lines.mjs --root local-chartqa --split test --out lines.json
python -B tests/roundtrip.py --root local-chartqa --files single.json accent.json groups.json lines.json --out exports.json
```

For the optional rendering checks, we used Matplotlib 3.10.3, Pillow 12.2.0 and NumPy 2.3.5 to draw the synthetic charts. Rendering slides requires Windows, desktop PowerPoint and pywin32. We created the deck with python-pptx 1.0.2. The Chinese examples also need pypdfium2 and the local fonts and language support listed in the script. Versions, antialiasing and available fonts can change the results.

```sh
python -B tests/automatic.py --seed 5721 --runs 4 --out synthetic.json
python -B tests/office_images.py create office-check --seed 16855 --runs 4
python -B tests/office_images.py render office-check
node tests/office-images.mjs --root office-check --out screenshots.json
python -B tests/windows_names.py names-a
python -B tests/windows_names.py names-b --extra
```

### How the offline text reader was made

The editor reads text locally with small quantized convolutional and bidirectional recurrent networks. One reader specializes in numbers. Two others, trained with different fonts and punctuation, compare difficult names. A disagreement lowers the confidence score. They can also agree on an incorrect name.

We trained the networks on rendered text with known strings. We excluded all ChartQA images, table values, questions and answers from training. We used the development split to choose a model and refine the image processing and synthetic text generator.

[Sample generator](tools/type_samples.py) · [Training code](tools/train_type.py) · [Local recognition](skills/chart-thaw/scripts/lettering.mjs)

To reproduce the training setup, replace `FONT_DIRECTORY` with your font folder. We combined Matplotlib’s DejaVu fonts with local Windows faces, using 19 fonts for the first two runs and 29 for the wider text reader. The repository excludes font files and training images.

Each block contains 640 examples. We reserved the last 1,920 examples of each run to select weights. We counted correct full strings and gave numeric strings more weight. Training requires NumPy, Pillow, Matplotlib and PyTorch. We used PyTorch 2.10.0.dev20251124+cu128 with batch size 192, running the first two jobs on CUDA and the third on CPU. Hardware, library versions and fonts can change the fitted weights.

```sh
python -B tools/type_samples.py numbers --numeric --fonts FONT_DIRECTORY --chunks 300
python -B tools/train_type.py numbers local-numbers.mjs --numeric --epochs 12
python -B tools/type_samples.py letters --fonts FONT_DIRECTORY --chunks 390
python -B tools/train_type.py letters local-letters.mjs --epochs 12
python -B tools/type_samples.py wide --wide --fonts FONT_DIRECTORY --chunks 560
python -B tools/train_type.py wide local-wide.mjs --wide --device cpu --epochs 13
```

The [installed skill](skills/chart-thaw/) and [single-file editor](index.html) include the weights. You can use either without training the readers.

## Recovering chart data

The [practice deck](examples/try-me.pptx) has a chart with no workbook, a chart picture and a chart whose saved value differs from Excel. Before opening it in Office, run `python skills/chart-thaw/scripts/deck.py diagnose examples/try-me.pptx`.

| Example | Expected result |
| --- | --- |
| Slide 1 | Eleven saved numbers and one blank. February is a real zero. The repaired copy embeds the same bytes as the separate XLSX. |
| Slide 2 | Twelve estimates. The browser replaces one picture in a copy and keeps its original media part. |
| Slide 3 | March shows 84 in the chart and 48 at `Data!B4`. Resolve the discrepancy before using either dataset. |

The [recovery suite](tests/test_recovery.py) covers missing targets, external links, conflicting series, shared chart parts, multiline labels, stacked columns and bars, percentage cells and date systems. It also tests when to refuse formulas, hidden rows and existing output files. The comparison of referenced static values uses a relative tolerance of `1e-13`. Zero and a nonzero number always differ.

The [browser deck checks](tests/decks.cjs) run the same workflows in the editor. They compare an Excel download byte for byte with the CLI export, check the downloaded decks and confirm the page sent no HTTP requests. Batch repair leaves external workbook links untouched. The practice file contains no such links.

The [sample Excel report](examples/deck-report.xlsx) lists both conflicting values beside the slide number and cell address. It downloads separately. The browser tests pause a file switch to check that the editor cannot export the previous deck’s report while loading a new file. They also cover cancelling a pending read and opening a malformed file.

## Calibrated image measurement

The [benchmark](tests/benchmark.py) renders 480 synthetic plots with Matplotlib and saves each in PNG and quality-70 JPEG with the same underlying data. The scanner receives the plot rectangle, tick range, series colors and category labels. We withhold the values.

Each chart spans 100 units, from 0 to 100 or from −50 to 50. We measure absolute error in chart units. Missing marks reduce coverage and stay out of the mean error calculation.

| Chart | Encoding | Measured / expected | Mean error | Largest error |
| --- | --- | ---: | ---: | ---: |
| Columns | PNG | 1,350 / 1,350 | 0.083 | 0.259 |
| Columns | JPEG | 1,350 / 1,350 | 0.187 | 0.722 |
| Horizontal bars | PNG | 1,350 / 1,350 | 0.054 | 0.216 |
| Horizontal bars | JPEG | 1,350 / 1,350 | 0.137 | 0.714 |
| Lines | PNG | 1,342 / 1,350 | 0.165 | 1.861 |
| Lines | JPEG | 1,332 / 1,350 | 0.171 | 1.287 |
| One dot per row | PNG | 900 / 900 | 0.067 | 0.216 |
| One dot per row | JPEG | 900 / 900 | 0.069 | 0.267 |
| **All images** | **Both** | **9,874 / 9,900** | **0.121** | **1.861** |

The scanner kept all 660 intentional gaps empty. Ten measured points missed by more than one unit. Line charts accounted for all 26 missed marks and all ten larger errors. Check close or overlapping lines carefully.

[Full results by seed and input type](tests/benchmark-results.json) · [Measurement code](skills/chart-thaw/scripts/scan.mjs)

### Limits

The test supplies calibration and uses distinct colors, linear axes, evenly spaced categories and light backgrounds. It avoids values close to zero. It leaves OCR, automatic plot suggestions and user color choices untested. Errors on other images can be much larger, especially with short bars, hidden lines or a second scale.

For each chart type, size and seed, the benchmark renders four variants. The image widths are 480, 800 and 1,200 pixels. Dot plots include other markers in a different color. The CLI decodes PNGs. For JPEGs, the test passes decoded RGBA pixels to the same scanner the browser uses. The scorer rounds numeric values to three decimal places.

### Reproduce

Use Node.js 20+ and Python 3.10+ with Matplotlib, NumPy and Pillow for this optional test. We used Matplotlib 3.10.3 and seeds 1701 through 1710. Renderer and codec versions can shift pixel edges slightly.

```sh
python tests/benchmark.py --seed 1701 --runs 10 --out local-results.json
```

## Plot guides before calibration

The editor suggests a plot rectangle and up to two series colors. The [guide test](tests/guides.py) supplies only the pixels and axis direction. We test each plot once as a PNG and once as a quality-70 JPEG.

| Split | All edges within 2 px | Initial colors matched | Largest error |
| --- | ---: | ---: | ---: |
| [Development](tests/guide-results.json) · 192 underlying plots | 384 / 384 | 384 / 384 | 2 px |
| [Fresh PNGs](tests/guide-fresh.json) | 383 / 384 | 384 / 384 | 23 px |
| [Fresh JPEGs](tests/guide-fresh.json) | 383 / 384 | 384 / 384 | 23 px |

On compressed horizontal bars, a tick touching a text label sometimes looked like a long gridline. We changed the detector to check for recurring ticks and consistent spacing. We then compared both versions on eight new seeds, 4127 through 4134. The count within two pixels rose from 754 to 766 of 768 images. The largest error fell from 117 to 23 pixels.

The two remaining misses came from both encodings of the same line chart. Both splits use the same light-background renderer. These scores apply to the initial suggestions, before anyone checks tick positions or enters the scale. Confirm the blue box and adjust the amber tick guides if necessary. Even a small error at the edge of the plot can clip a mark.

A color match requires the right number of swatches and a Euclidean RGB distance of at most 44 from each expected color, in either order. The test uses four distinct color pairs, one or two series and varied margins.

```sh
python -B tests/guides.py --seed 2011 --runs 4 --out local-guides.json
python -B tests/guides.py --seed 4127 --runs 8 --out fresh-guides.json
```

## Native editing

All **28 edits** persisted after saving and reopening in PowerPoint and Excel for Windows. In each trial, we changed one Data cell, checked the Excel chart and waited for the new value to appear in PowerPoint before saving and reopening a copy.

The tests cover [all three styles](examples/three-looks.pptx), a chart-sized slide, two styles in the same deck, a [paper figure](examples/figure4.pptx), a calibrated line, a multicolored series, a stack and a four-slide library fixture. Some trials used separate copies of the same deck.

The saved workbooks contained 267 plotted positions across the 28 trials. Only the requested Data cell changed in each workbook. All Evidence values stayed intact. Office preserved the chart fonts, font sizes, legend visibility, data label settings and fixed bounds.

In 27 trials, the edited slide looked identical down to the pixel after reopening. On the remaining slide, 767 of 1,166,400 pixels changed within a two-pixel strip along one bar’s edge. The bar kept its value and interior color.

We checked 87 Office Open XML packages from examples and browser and workflow tests, including repeat exports and 73 embedded workbooks. The library template had 93 existing findings, all unchanged after editing. We also validated 200 generated test presentations and 61 presentations containing the 1,802 public comparison slides with one workbook per chart. The validator reported no new findings.

### Earlier compatibility checks

For a separate test, we made a two-slide deck in desktop PowerPoint with a three-series chart and a speaker note. We removed the workbook from one copy and simulated an external link in another. Both the browser and CLI restored the values. Before editing, the first slide matched the original render pixel for pixel at 1440 × 810. PowerPoint and Excel both kept the change from 14.125 to 31.125 after saving and reopening. This test used one deck with the same fonts and rendering environment throughout.

Other desktop checks covered regular and 100% stacked charts, a percentage change from 12.5% to 25.0%, and dates including February 29, 2024 in both Excel calendars. The dates matched after reopening.

On an independent four-slide deck, the installed skill recovered 13 waiting-time values and one blank. It preserved all four slides and their notes and flagged a separate discrepancy of 86 versus 68 without changing either value. The rebuilt file passed the desktop edit test and retained the source template’s existing schema findings.

In PowerPoint and Excel for Windows, version 16.0 build 20625, we changed the first data cell from 32 to 49 in a column, bar, line and scatter chart. Both applications displayed the new value, and PowerPoint kept it after saving and reopening.

To repeat the [downloadable sample](examples/rides.pptx) test, choose **Chart Design → Edit Data** and change 29 to 46. The [comparison](media/powerpoint.png) shows both desktop PowerPoint renders. The [standalone workbook](examples/rides.xlsx) matches the embedded workbook at export.

The [comparison slide](examples/compare.pptx) pairs a PNG on the left with an editable chart on the right. The same edit changed only the first column on the right. The left half of both 1,440 × 810 PowerPoint renders matched pixel for pixel.

In another test, we gave the installed skill a three-slide presentation with a chart image on slide 2 and withheld the source values. All ten recovered integers matched the source after rounding. The other slides and speaker notes remained byte-identical. The updated file passed the desktop editing check and kept the template’s existing validation warnings.

These results apply to our Windows installation. Other Office versions, platforms and slide applications may position charts and labels differently.

## Run the checks

From the repository root, run the [verification suite](tools/verify.mjs) with Node.js and Python. It checks saved benchmark counts, slide and workbook contents, example builds, links, the editor, recovery rules and provenance. It runs offline using existing weights. Tests that need optional PDF or image packages skip those checks when the packages are unavailable.

```sh
node tools/verify.mjs
```

For a browser run, install Playwright and a supported browser in your development environment. The optional PDF path needs Pillow and pypdfium2. The checks create their own examples. The clipboard tests simulate copying without changing the system clipboard.

```sh
node tests/styles.cjs
node tests/browser.cjs
node tests/decks.cjs
node tests/reading.cjs
node tests/transfer.cjs
```

The default browser is Chrome. Set `BROWSER_CHANNEL=msedge` for Edge or `BROWSER_CHANNEL=chromium` for Playwright’s Chromium. Set `CHECK_PDF=1` to include the optional PDF checks.

We tested Chrome and Edge on Windows with network access blocked in the pages. The tests cover both languages, narrow screens, label review, corrections from Excel, saved reviews with and without images, and native exports. To keep the downloads and screenshots, set `CHART_TEST_OUTPUT` to the absolute path of a new directory. Use a separate folder for each browser.

After changing the editor or its shared modules, rebuild `index.html` with `node tools/build-site.mjs`. The [screenshot edit](tools/record.cjs), [two-picture workflow](tools/record-batch.cjs), [workbook comparison](tools/record-check.cjs) and [preview](tools/social.cjs) tools also use Sharp. Keep practice files and their desktop renders together when refreshing a demonstration.

