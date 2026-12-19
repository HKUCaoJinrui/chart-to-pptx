# Replace chart pictures in a PowerPoint copy

## Several pictures, one file

Pictures start in **Faithful**. For the visual style of the current deck, add `--style template` to `prepare`. To use a particular chart, add `--reference 3:4` with its actual slide and shape IDs. Add `--template other.pptx` for an external design. **Polished** uses automatic layout. You can [mix modes](appearance.md#match-several-pictures) in a single plan.

Run `deck.py diagnose` first. For picture IDs from that report, use the installed skill directory as the command base.

```sh
python scripts/batch.py prepare input.pptx --out plan.json
python scripts/batch.py apply input.pptx --plan plan.json --select 1:4 2:4 --out copy.pptx
```

Between these steps inspect the eligible images or rendered slides and compare each draft with the visible plot. If the scope only includes certain pictures, add `--select 1:4 2:4` to `prepare` as well. A key gives the one-based slide position, then the shape ID on that slide. Multiple selected pictures on one slide get separate charts and separate workbooks even if they reuse one PNG.

- `review` is a candidate for checking. Compare scale, units, legend order, labels, values and totals with the original as in [image review](images.md). Correct `draft.title`, `draft.source`, labels, series names, units and numbers as appropriate. Leave the measurements, object keys and hashes intact. Do not trust the default title or a guessed series name.
- When the heading belongs to the picture, enter it in `draft.title` and set `titleOnSlide` to `true` alongside `draft`. This adds a visible title inside that chart. Leave it off when the slide already has a heading. Check the result for overlap.
- `manual` means the reader could not produce a reliable draft. Keep noncharts such as logos. For an actual chart, use the manual method below when feasible.
- `skipped` means replacement may lose information. Leave that picture untouched. Nested pictures are not targets. Do not silently replace a picture with a different crop.
- Use `--all-reviewed` only after checking **every** candidate and confirming that each is in scope. It applies all items with status `review`. Prefer a specific list. Select up to 100 distinct pictures per copy. Work on unmodified ordinary PPTX files up to 120 MiB. Review plans have a 20 MiB limit. Re-prepare if the source changes.
- Check each replacement with `python scripts/deck.py check copy.pptx --slide 1 --id 4` using the actual slide and shape ID. The apply report lists changed original parts. Compare the slides and notes, and confirm that any remaining pictures or native charts are intentional. The original media remains inside a copy.

If a job needs automatic and manual replacements, apply the checked drafts to a new intermediate copy first. Then run `list` on that copy and use it as the input for any manual replacements. Keep the final user-facing result in one PPTX.

## Replace one picture from a table or manual scan

Use a trusted, ordinary .pptx file and one ungrouped PNG/JPEG chart picture. Always create a new copy. The script keeps the original media parts, including shared images. It is not a redaction or sanitization tool. A supplied deck can contain comments, hidden slides, external links and embedded files.

```sh
python scripts/deck.py list deck.pptx
python scripts/deck.py extract deck.pptx --slide 2 --id 7 --out picture.png
```

Slide numbers follow presentation order, starting at 1. The ID is local to the slide. Choose the target using the image, position in the deck and user request. Match the file extension returned by `list`. An extraction returns the entire embedded image, including cropped areas. Do not extract hidden areas if the user only wants to work from the visible slide. Instead request a visible crop or work from a render of that slide.

For an eligible picture, first build and verify a fresh one-chart file as in [the skill](../SKILL.md). Use the raw output before saving it in PowerPoint, which can rename parts. Copy the full hash from `list`. This guards against unintentionally replacing a different picture.

```sh
python scripts/deck.py replace deck.pptx --slide 2 --id 7 --sha256 PICTURE_HASH --chart chart.pptx --out edited.pptx
python scripts/deck.py check edited.pptx --slide 2 --id 7 --spec measured.json
```

The new chart inherits the picture’s box, object ID and stacking position. Its workbook, colors, units and estimate notice travel with it. Add `--title-on-slide` to `replace` to include the chart title. The donor slide’s separate source footer stays behind. If the picture itself contained a source, check the existing slide for that information and restore it visibly where the user wants it. Inspect dense labels, backgrounds and surrounding annotations. The original media remains in the copied package. Share only after review.

Skip masked, cropped, flipped, rotated, animated, grouped, linked or placeholder pictures, video, macro-enabled and signed presentations. Some unsupported objects do not appear in `list`. For an uncertain target, keep the deck untouched and deliver a separate editable slide. `check` is for ChartThaw charts with Data and Evidence sheets. It does not certify other charts or the whole document.

