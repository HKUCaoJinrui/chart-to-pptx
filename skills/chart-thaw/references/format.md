# Calibration and chart data

For automatic reading and paper figures, start with [reading and review](images.md). This page covers explicit pixel maps and the data format used by every workflow.

## A measurement map

For a two-series chart, supply a map like this. Coordinates are pixels of the original bitmap, with the origin at the top left.

```json
{
  "title": "Weekend trips by route",
  "axis": "Month",
  "unit": "Trips per day",
  "source": "Illustrative data · riverside bike counters",
  "kind": "column",
  "plot": [95, 106, 1145, 506],
  "range": [0, 100],
  "labels": ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
  "series": [
    {"name": "River trail", "color": "#2459DD"},
    {"name": "Canal path", "pick": [210, 470]}
  ],
  "decimals": 0
}
```

- `plot` contains left, top, right and bottom in that order. Use edges of the plot, excluding labels, axes text and the legend. `inspect` suggests a rectangle and colors. It does not read text. Two series can cross or share an edge, so verify their colors against the legend.
- `range` gives the small and large value at two ticks. By default these are opposite plot edges. For columns and lines that means bottom and top. For horizontal bars and dots it means left and right. A 20–80 scale needs `[20,80]`. Use the printed units throughout. For 25% enter 25 and set `unit` to "%" when ticks run from 0 to 100.
- If the labeled ticks are inside the plot, keep `plot` around **all** data. Add `scalePixels` with the two pixel positions in low-value, high-value order. For example, `"range": [20, 80], "scalePixels": [426, 186]` describes two labeled rows on the example PNG. Columns and lines use y positions measured down from the top. Bars and dot rows use x positions measured from the left. Leave at least eight pixels between the two positions. Use widely separated ticks for better precision.
- The two amber guides in the editor serve the same purpose. Drag them onto the labeled ticks and enter their values. The blue edges determine the area scanned. A suggested outer margin can be wrong. Compare both sets of guides to the image.
- `column` and `bar` expect straight, solid, unstacked bars in equal slots. Include the half-slot before the first and after the last category center. List categories left to right or top to bottom. Bars should touch zero or the visible baseline at the edge. A missing or ambiguous mark is a gap.
- `line` samples between the first and last x positions, including both ends. For specific positions supply `xPixels` as an increasing list, one per label. Output categories are evenly spaced. For numeric, irregular X data use a scatter table instead. Avoid inferring that a sampled point was a recorded observation.
- `dots` measures one isolated marker of each chosen color per horizontal row. Set the top and bottom at the outer category boundaries. This works for colored means in a strip plot. The output is a horizontal bar chart of those selected statistics. It does not capture other dots, uncertainty intervals or distributions.
- In each series supply a six-digit `color` or a `pick` inside a solid mark. Optional `tolerance` is a distance in RGB space from 0 to 115, default 44. Reduce it for close colors. Change it only after inspecting the overlay.
- `decimals` is optional, 0–8. Round to a useful display precision. `scan.unitsPerPixel` records the absolute value range divided by raster span. It describes scale, not an error bound. Noise, occlusion and a wrong tick can cause far bigger errors.
- CLI scanning accepts non-interlaced 8-bit PNG, up to 16 megapixels, 12,000 px per side and 32 MiB. The browser editor accepts JPEG and WebP too. Run `node scripts/thaw.mjs review --out editor.html` to create the editor from an installed skill. For a JPEG file use the editor or make a local PNG copy at its original dimensions.

## Mixed evidence

Build this JSON directly, with `node scripts/thaw.mjs build chart.json --out chart.pptx`.

```json
{
  "title": "Demand by month",
  "kind": "line",
  "axis": "Month",
  "unit": "Orders",
  "source": "Example · supplier report, panel B",
  "labels": ["Jan", "Feb", "Mar", "Apr", "May"],
  "series": [
    {
      "name": "North",
      "color": "#125BC1",
      "values": [24, 31, null, 46, 52],
      "origins": ["source", "label", "missing", "estimate", "manual"]
    }
  ]
}
```

`cache` marks a value retained by PowerPoint and `cell` a value read directly from an embedded sheet. `source` means supplied data, `label` a transcribed number, `estimate` a measurement from pixels, `manual` an unverified manual change and `missing` a blank. A numeric change from an automatic reading becomes `manual` unless a more specific origin is supplied. Use a single `origin` on a series or the top-level object for uniform evidence. Use `origins` for one tag per value. Use JSON `null` for a gap. Keep a real zero numeric. Keep raw scan coordinates and measured values intact if you later fix a label. The Evidence sheet is a snapshot at export and does not update after an Office edit.

Use `column`, `bar`, `line` or `scatter` for the output. All series share labels. Scatter labels must be numbers. Use up to 12 series for tables and native charts, or 8 for image measurement. All paths allow up to 500 rows, with at least one nonblank observation per series. Titles allow 96 characters and source notes 150. Long labels and dense plots need a render check.

## Native chart fields

For columns and bars, `"stacked": true` stacks the original amounts. `"stacked": "percent"` divides by each category total in the plot and retains raw amounts in Excel. A series format such as `"format": "0.0%"` displays 0.125 as 12.5%. Supported formats have zero to four decimal places. `"dates": {"system": 1900, "scale": "calendar"}` represents ordered ISO dates. The other system is 1904. The `category` date scale uses equally spaced categories. Only include these fields when verified. See [native chart recovery](recovery.md).

Use `"showValues": true` for labels on unstacked columns, bars, line points or scatter points. Check dense labels after rendering. `"showLegend": false` hides a legend unless a manual location overrides it. Individual bar colors can be supplied as a `pointColors` array of six-digit hex colors in the series. Small bar charts can retain a printed value layout when every mark has a matching number. Edited values stay attached to the chart.

## Appearance

Preserve the `style.image` measurements from the scan. Choose `style.mode` from `faithful`, `polished` or `template`. For a template, export the profile from `style_source.py` or let the command-line options populate `style.template`. Do not put a data table or reference filename in the style. To rebuild a measured slide with a different font and dynamic axis, use `--font "Arial" --scale auto`. See [appearance settings](appearance.md) for the controls and limits.

A manual `style.override` can contain `font`, `size` in points, `grid` (`solid`, `dash`, `dot` or `none`), `legend` (`t`, `b`, `l`, `r` or `none`), `marker`, `centered` for a line, `stroke`, `gap`, `overlap` and a `colors` array. Each color uses six hexadecimal digits. Set `scale` to `"auto"` or an array of minimum, maximum and major step in stored units. Fixed limits can clip later Office edits. When a value has already changed in the draft, the writer checks bounds before exporting.

The original measurements are a static record. Both calibrated and automatic estimates that differ from their recorded measurements become manual edits unless you supply a more specific source. An offline review without an attached image omits scan traces.

## Tables and exports

CSV and TSV files must be UTF-8 with a header row. Use decimal points with no thousands separators. For a table of percentages, include a percent sign on every filled data value, including zero. Store 12.5% as 0.125 in JSON and the workbook. Mixing percentages and plain values in a pasted table is ambiguous. The `--unit` label alone never rescales a number. Blank cells are gaps. Use `--kind`, `--title` and `--source` when building a table. `--origin` defaults to `source` for tables.

- `--json out.json` saves normalized data that can be checked, edited and rebuilt.
- `--xlsx out.xlsx` writes a separate copy of the embedded workbook, with Data, Evidence and an editable Chart tab. Editing one copy will not update the other.
- `--csv review.csv` adds origin columns and protects formula-like text. This is a review export. Use JSON for a round trip.
- Keep source notes short. Avoid private file paths, access tokens or any name that should not travel with the exported slide.

