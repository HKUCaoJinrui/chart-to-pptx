# Keep the look of a chart

Start with the user's file. Compare the original and the new chart at the same size. A correct-looking line can still have the wrong scale, unit or legend. Verify those first. Use the original table whenever it is available.

## Pick an output

| Request | Choice | What travels with the chart |
| --- | --- | --- |
| “I want to paste this back into my slide.” | `build --canvas image` | One native chart on a slide with the picture's aspect ratio. No screenshot. The source and estimate note are in alt text and the workbook. |
| “Make a slide with the source and any caveats visible.” | `build` | A standard 16∶9 slide with an independent title and footer. |
| “Show me how close it is.” | `build --compare plot.png` | Original PNG and editable chart side by side. The recipient receives the original pixels. |
| “Replace the picture right here.” | `batch.py prepare` and `apply` | One deck copy with the chosen frames replaced. The original media remains in the package. |
| “I need the data for Excel.” | Add `--xlsx values.xlsx` to `build` | The same workbook embedded in the new chart. Edit the Data sheet. The two copies are independent. |

An image-shaped slide needs a saved picture reading. It works for all three styles. The allowed width-to-height ratio is 0.1–10. A chart from a table alone uses a standard slide. Do not combine `--compare` with `--canvas image`.

## Match a screenshot

Run these commands in the installed skill directory. Supply real titles and source descriptions. Use fresh paths.

```sh
node scripts/thaw.mjs auto plot.png --title "Weekend arrivals" --source "Station survey" --out draft.json --overlay points.svg
node scripts/thaw.mjs review draft.json --image plot.png --out review.html
```

1. Confirm the **heading text** visually. The estimator looks for heading position, size and color. Text comes from the supplied title. A filename is often a poor heading.
2. Check the values, label spellings and colors. Compare the first and last points, each axis direction and whether zero is visible. Inspect ambiguous points and any gaps. If the unit is percent, 56% is stored as `0.56`.
3. Correct the JSON directly, or choose **Excel & more → Chart data** in the review and use that new JSON. The local page never edits an existing file. Keep `scan` and the original evidence intact. Use `source` for a known table value, `label` for a number verified on the image, `manual` for a requested change and `missing` together with `null` for unknown values.
4. Use the reviewed path below. With the same checked inputs, a style change leaves the measured rows and series intact.

```sh
node scripts/thaw.mjs build checked.json --canvas image --style faithful --out editable.pptx --xlsx values.xlsx --json exported.json
python scripts/deck.py check editable.pptx --spec exported.json
node scripts/thaw.mjs build checked.json --compare plot.png --out comparison.pptx
```

Faithful is the default for bar, column and line pictures. It uses the plot rectangle, available tick positions, mark widths, spacing, line thickness, marker presence, legend location, color and type estimates. A calibrated scatter plot uses Polished initially. Unmeasured data starts in Polished. Reading a legacy draft again with its matching PNG can recover appearance information.

## Change one thing

| Flag on `thaw.mjs` | Effect |
| --- | --- |
| `--font "Segoe UI"` | Select a known family. Ensure it is installed where the file will be viewed. Font files are never embedded. |
| `--scale auto` | Let Office set the vertical or horizontal value axis. Use this before substantial future changes in Office. |
| `--scale source` | Return to the inferred ticks when a Faithful reading has a usable scale. |
| `--scale 0,100,20` | Set lower bound, upper bound and major step. Use `0,1,0.2` for 0% to 100% in 20-point steps. In the editor the percent controls use displayed percentages. |
| `--heading show` or `--heading hide` | Include or hide the typed title in a chart-only export. `--heading auto` restores the estimate. For a deck picture, set `titleOnSlide` in the plan instead. |
| `--style polished` | Use automatic layout, standard type and automatic bounds. Retain the source series colors. |
| `--style template --template design.pptx` | Read a local presentation's native chart or theme for formatting. |

If an edit is outside the requested limits, ChartThaw grows the bounds in whole steps or uses Automatic for a very large change. It reports this in the export summary. A later Excel edit cannot trigger ChartThaw. Switch the axis bounds to Auto in Office before exceeding a fixed range. Do not let an axis hide a changed value.

In the offline editor, open the controls beside **Faithful**, **Polished** or **Template**. Compare the original with the preview. Change the font, heading, gridlines, gap, overlap, line markers, point placement, ticks or series colors. **Chart options** also controls data labels. The preview is approximate. Save a copy and check it in Office. Changing styles starts from that style's defaults. To keep hand-tuned settings, save the JSON before switching. The original scan is retained.

## Use a PowerPoint reference

```sh
python scripts/deck.py list design.pptx
node scripts/thaw.mjs build checked.json --style template --template design.pptx --reference 3:4 --canvas image --out branded.pptx --json branded.json
python scripts/deck.py check branded.pptx --spec branded.json
```

Use actual slide and shape IDs. The downloadable `three-looks.pptx` example has a green and copper line chart at `3:4`. Reference a single native bar, column, line or scatter chart. `theme` uses just the theme. With no explicit reference, the skill tries the closest top-level chart of the same kind, then the theme. For an external file it searches from slide 1. For multiple masters, specify a chart on the intended slide.

The reference can supply fonts, colors, backgrounds, legend position, grid and mark styles. It supplies no source data, sheet links, text, numeric limits or formulas. Individual series can differ in ways a shared line or marker setting cannot represent. Theme effects, gradients, decorative backgrounds, chart combinations and custom objects need a visual check. A matching chart kind is preferable. A different kind supplies only compatible settings.

For reuse without bringing the presentation along, save a small style preset. It contains design settings and a reference ID. Check whether the palette and font names themselves are appropriate to share.

```sh
python scripts/style_source.py design.pptx --kind line --reference 3:4 --out design.json
node scripts/thaw.mjs build checked.json --template design.json --out next.pptx
```

## Match several pictures

```sh
python scripts/batch.py prepare original.pptx --style template --out plan.json
python scripts/batch.py apply original.pptx --plan plan.json --select 1:4 2:4 --out copy.pptx
```

Review the plan between those commands. Add `--template design.pptx` to prepare if the reference is in another file. Use `--reference theme` for a palette and fonts only. The default without `--style` is Faithful. In one plan, switch a picture's `draft.style.mode` to `faithful` or `polished` without changing `draft.scan`. Template needs a valid `draft.style.template`. Remove obsolete manual overrides before changing modes by hand. Use `titleOnSlide` only when the picture contained the heading and no separate text box already shows it.

## What to verify

- Right-click the chart and confirm **Edit Data** is available. Match the source and check a real cell in a separate test copy when possible.
- Verify every series, percentage, printed value, zero, gap and unit. **Evidence** records origins at export. A styled scan with matching traces includes a separate table of original measurements. This snapshot stays fixed after a later edit in Office. A review saved without the source omits scan traces.
- Compare the scale and placement at the final size. A smaller frame, moving a legend or increasing the font can make Office reflow the chart. A revised value axis, extra title or disclosure can move the plot. PowerPoint and Excel can lay out text differently.
- The input should contain one readable linear plot. Cropping can remove axes. Free-form line shapes, ambiguous overlaps, mixed scales, small text, dark backgrounds and stacked segments require review. There is no promise of a pixel-identical copy. If exact typography or data cannot be confirmed, say which detail needs checking.
- For the file structure, see [the chart format](format.md). For deck privacy and verification, see [the deck guide](decks.md).
