# Check or restore a native PowerPoint chart

Use a trusted .pptx. Work on a new copy. No Office installation is needed for the scripts. Reading, comparing and rebuilding native data requires Node.js 20+ and Python 3.10+.

## Find the object

```sh
python scripts/deck.py diagnose deck.pptx
```

Slides are numbered from 1 in presentation order. IDs are local to each slide. `diagnose` is read-only. It shows the first 12 differences per chart, indexed from 1 in plotted order. Each difference includes the category, series name and workbook address when available. The displayed fallback title for an unnamed chart combines its slide number with series names. Verify it against the visible slide heading. The compact `list` command does not compare numbers.

| Finding | What to do |
| --- | --- |
| `match` | The chart values and labels agree with the referenced static cells. Freshness and the truth of the source still need judgment. |
| `disagreement` | Present both values and the affected point. Export both if useful. Keep the deck intact until the source of truth is clear. |
| `missing` | Offer the saved snapshot. For a requested repair, attach a new workbook in a copy. |
| `linked` | Link health is unknown. No link is opened. If replacing the link is intended, state that the copy will no longer update from the external workbook. |
| `cells only` | The plot did not contain usable saved points. Only the directly referenced workbook cells are available. |
| `unchecked` | The workbook could not be compared. Use the chart snapshot with that qualification. |
| `picture` | Check that the image is a chart and follow [picture replacement](decks.md). |
| `skipped` | Inspect the reason. Use the original table or supply a separate chart when a supported reconstruction is possible. |

`diagnose` lists top-level chart and picture objects. Grouped shapes, drawings made of individual lines or text, hidden content and newer special chart formats may not be listed. A clean report does not certify a deck.

## Compare a deck in one workbook

```sh
python scripts/deck.py diagnose deck.pptx --xlsx report.xlsx
```

Use a fresh filename. Add `--zh` for Chinese headings. In the browser, open the PPTX and choose **Excel report**. The export always covers the original deck, even if you filtered the list or tried an edit. Open the revised file to compare it again.

1. **Overview** lists the top-level objects by slide and ID, with an action for each. A picture has no plotted data to compare. Shared charts, grouped objects, hidden content and unsupported formats can limit coverage.
2. **Differences** gives the full set of differences for comparable fields. It includes changes to category and series names. Check the source cell and date with the owner before choosing a value.
3. **Values** lists points in plot order. Filter by slide and object. A change to a series or category flags all affected rows. Compare the names and both readings. A gray blank may indicate a missing observation or an unavailable source. Check the result column before interpreting the gap.

Up to 500 objects and 25,000 points. This file includes chart data and referenced cell addresses. No sheet formulas, unplotted workbook tabs, original pictures or external link targets are copied. Keep it private. The report does not modify the presentation or synchronize future changes.

## Get the numbers

```sh
python scripts/deck.py recover deck.pptx --slide 3 --id 4 --json plotted.json --xlsx plotted.xlsx
python scripts/deck.py recover deck.pptx --slide 3 --id 4 --cells --json cells.json --xlsx cells.xlsx
```

Use actual IDs. The first command prefers what the chart last plotted. It can fall back to static cells when there is no usable chart cache. Read `basis` in the result. The second requires an embedded XLSX and reads only supported direct references. It fails if those cells cannot be read. Use different output names. Both exports contain a fresh workbook of chart values with no original formulas, unplotted sheets or external links.

Values are compared as numbers, with relative tolerance `1e-13` to suppress floating-point noise. A nonzero observation still differs from zero. The check covers category labels, series names and plotted numbers. It does not compare visual formatting, calculate formulas or validate hidden data. Embedded checking accepts small ordinary XLSX files with direct, one-dimensional A1 references to static cells. Sheets with hidden rows, hidden columns or merges are skipped. Formula cells, named ranges and external references are never evaluated. If the embedded book is over 8 MiB, 24 MiB expanded, 32 sheets or 50,000 visible cells, use the chart values with a warning.

## Restore Edit Data in a copy

```sh
python scripts/deck.py recover deck.pptx --slide 1 --id 4 --out restored.pptx --json restored.json --xlsx restored.xlsx
python scripts/deck.py check restored.pptx --slide 1 --id 4 --spec restored.json
```

Use `--out` only for a missing workbook or for a link the user intends to detach. The new file keeps the slide XML, notes, images, chart frame and chart styling. It replaces the selected series ranges with local references and adds a workbook. External dependencies on other objects remain in the deck. Restoring the file does not redact it. Do not publish private inputs or outputs.

The check covers the PowerPoint and Excel ranges, chart point caches, workbook cells and evidence tags. It applies to a fresh ChartThaw export. Compare all slide and notes parts with the source before delivery when preservation matters. If possible, view the slide and test **Edit Data** on a disposable copy. Editing the exported XLSX later does not update the PowerPoint copy.

## Coverage

- Ordinary 2D columns, horizontal bars, lines and scatter plots sharing X values. Native column and bar stacks are supported. Percentage stacks require complete nonnegative values with a positive total in each category. The workbook keeps the actual underlying numbers.
- Up to 12 series and 500 categories. One label level only. Line breaks and tabs in chart labels become spaces. Missing points and `#N/A` stay blank. Other spreadsheet errors require a source check. Zero remains numeric.
- Whole-day date categories use the chart's 1900 or 1904 date system. JSON uses `YYYY-MM-DD`. Calendar axes need increasing dates. Fractions of a day and the fictitious 1900 leap day are refused. Percentage formats such as `0.0%` show fractions with a percent sign.
- Skip automatic repair for combinations, pivot or logarithmic charts, nested or shared parts, existing embedded workbooks, additional linked labels and signed or active packages. Start from the source table when intent or scale is unclear.

The offline editor also opens a .pptx. **Restore Edit Data** uses the saved values immediately. **Review values** allows changes first. **Save deck copy** updates the table in the selected chart, retaining the original slide titles and chart styling. **Single slide** builds a separate chart. Each download starts with the selected input. Reopen the latest copy to make further changes. Batch restoration includes eligible missing workbooks only.
