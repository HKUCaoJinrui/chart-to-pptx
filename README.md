# ChartThaw

Turn a chart screenshot into a PowerPoint chart you can edit. Each chart has its own Excel workbook.

[**Try it in your browser**](https://hkucaojinrui.github.io/chart-to-pptx/) · [Download the March example (.pptx)](examples/edited.pptx) · [Install the skill](#use-the-agent-skill) · [Test results](BENCHMARK.md) · [简体中文](README.zh-CN.md)

In the [original slides](examples/two-pictures.pptx), March should be 72, but the chart is a picture. Open the editor and click **Try 38 → 72**. The blue column moves. The screenshot stays on the left so you can check the change.

[![March changes from 38 to 72. Only the blue March column moves.](media/edit.gif)](examples/edited.pptx)

## Try it in PowerPoint

1. Open [the edited deck](examples/edited.pptx). The first two slides now have native charts. Slide 3 was already editable.
2. Right-click the chart on slide 1 and choose **Edit Data**. The download starts at 72. Put 38 back into `Data!B4`.
3. On slide 2, change Ferry from 56% to 77%. Wait for PowerPoint to update before closing Excel. Save the presentation, then reopen it.

| Before the edit | Reopened in PowerPoint |
| --- | --- |
| ![Ferry reads 56% on slide 2.](media/access-before.png) | ![Ferry reads 77% after saving and reopening.](media/access-after.png) |

Both images came from desktop PowerPoint. The only edit on this slide was in `Data!B4`.

## Keep the look or match your deck

[![The original line chart and three PowerPoint renders. Faithful keeps the original spacing. Polished uses automatic axes. Template uses Georgia with green and copper lines.](media/appearances.png)](examples/three-looks.pptx)

[Original screenshot](examples/office-lines.png) · [Single chart](examples/match.pptx) · [All three styles](examples/three-looks.pptx) · [Excel workbook](examples/match.xlsx) · [How close is the match?](APPEARANCE.md)

| Style | When to use it |
| --- | --- |
| Faithful | You want to put a chart back where the screenshot was. Check the font and enter the heading. |
| Polished | You expect the data to change. PowerPoint sets the spacing and axis limits. |
| Template | Your deck already has a chart you like. Use its fonts, colors and line or bar styles with your own data. Slide 3 of the sample is a reference you can try. |

For a chart you can paste into another slide, choose **Excel & more → Chart only**. The slide takes the shape of the screenshot. The chart is one editable object, with the source and a note about estimates in its alt text and workbook. Set the value axis to **Automatic** before editing beyond a fixed range.

The workbook's **Data** sheet drives the chart. **Chart** contains a second editable chart in Excel. **Evidence** records how you got each number at export. In the [line example](examples/match.xlsx), the pixel reading for March was 61.8. The original table said 62. The workbook keeps both numbers and plots 62.

## Use your own file

[Open the editor](https://hkucaojinrui.github.io/chart-to-pptx/) or save [index.html](index.html) with GitHub's **Download raw file** button and open it offline. You don't need an account or Office to make the chart.

| What you have | Where to start |
| --- | --- |
| A screenshot | Paste or drop in a PNG, JPEG or WebP. Compare each mark with the original. **Check labels** puts the original names next to the readings. You can paste a column of corrections from Excel. |
| Several pictures in a deck | Open the PPTX and choose **Read pictures**. Check the drafts and select **Include in copy** for each picture you want to replace. |
| A figure in a paper | Paste the page and choose **Crop figure**. Include the ticks and legend. For a local PDF, you can also [pick the figure by page](#read-a-pdf-figure). |
| The source table | Choose **Paste table** and include the header row. Leave gaps blank. Give every percentage a percent sign, including `0%`. |

If you prefer editing in a spreadsheet, choose **Excel & more → Copy for Excel**. Paste the result back with **Paste corrections** to review the changes. To replace a few cells, click the first one and paste the smaller range. **Undo** reverses the whole paste.

When you can export the picture again, try a PNG about 1,280 pixels wide. Keep the ticks and legend. In a [test of 72 charts](APPEARANCE.md#which-image-should-i-use), 53 passed both the number and name checks at that width, compared with 35 at 640 pixels.

Amber cells are estimates. Check the units and scale before reviewing the values. Enter any number you can read on the picture and choose **Printed label**. **Check blank** or **Next blank** takes you to an empty cell. A missing bar might be zero or missing data. Use the original table when you need exact values.

<details>
<summary>Watch two chart pictures become editable in one copy</summary>

![Reviewing two pictures, editing March and selecting both pictures for one PowerPoint download.](media/deck.gif)

If the heading is part of the picture, type it above the table and check **Show title on slide**. Leave it off if the slide already has a heading.

Each chart takes its picture's place. Other slides, text and notes stay put. If you edit a selected picture again, recheck it before saving. You can reopen the copy to continue.

</details>

## When the chart is already native

Slide 3 of [the practice deck](examples/try-me.pptx) shows 84 for March. Its embedded workbook says 48 in `Data!B4`. Try [opening that example](https://hkucaojinrui.github.io/chart-to-pptx/#check) before you resave it in Office, which may refresh the chart. Choose **Review 1 chart with differences** to compare both versions.

![Switching between 84 in the chart and 48 in the workbook, on the same scale.](media/check.gif)

For a whole presentation, choose **Excel report**. Open [the sample report](examples/deck-report.xlsx) and look under **Differences** for slide 3. Filter **Values** by slide to compare other cells. The report covers the original deck even if you filtered the list on screen. It skips pictures and never opens external files.

If the workbook is missing, **Restore a chart** can rebuild it in a copy from the values saved in PowerPoint. Slide 1 of the practice file has both a zero and a blank. If the chart links to another workbook, choose **Embed in copy** only when you want to break that link in the copy.

Matching static cells don't tell you how recent the data is. A chart can't recover formulas, revision history or cells it never plotted.

## Use the agent skill

Run this from your project directory.

```sh
npx skills add HKUCaoJinrui/chart-to-pptx --skill chart-thaw
```

From a downloaded copy of this repository, use `npx skills add . --skill chart-thaw`. You can also copy [skills/chart-thaw](skills/chart-thaw) into `.agents/skills/` for Codex or `.claude/skills/` for Claude Code.

You'll need Node.js 20+ and Python 3.10+. PNG conversion, Office export and workbook checks use the standard libraries. Reading JPEGs from a deck requires Pillow.

> Use $chart-thaw to turn the chart pictures in this deck into editable PowerPoint charts. Change March to 72. Leave the logos, notes and existing charts alone. Save one copy and tell me which numbers need checking.

For a single screenshot, specify whether to keep its proportions and colors or match a reference such as slide 3 of `design.pptx`. Ask for an Excel copy if you need one. For a figure in a paper, give the page and panel, mention any percentage scale and ask for a source citation.

### Read a PDF figure

Open the [editable slide](examples/figure4.pptx) and compare it with the right panel of [Figure 4 in ChartQA](https://aclanthology.org/2022.findings-acl.177.pdf#page=9). The six percentages are printed on the original bars. We checked them, shortened the response labels and kept the measurements in the workbook. [Repeat the crop and check](BENCHMARK.md#one-published-figure).

Install `pypdfium2` and `Pillow` in your Python environment. Try this with [the fictional two-figure paper](examples/figures.pdf).

```sh
python -m pip install pypdfium2 Pillow
python skills/chart-thaw/scripts/paper.py examples/figures.pdf --list-images
python skills/chart-thaw/scripts/paper.py examples/figures.pdf --page 1 --image 2 --out picker.html
```

Open `picker.html` and choose **Read selection**. The Ferry bar should read **56%**. Drag to select one plot if there are several. The picker includes pixels for the entire rendered region. [PDF cropping, citations and limitations](skills/chart-thaw/references/images.md)

If you can select the city names in a PDF, try `--text-labels` on [this vector chart](examples/cities.pdf). It can keep names like **Montréal** and **São Paulo** intact. The numbers still come from the picture.

```sh
python skills/chart-thaw/scripts/paper.py examples/cities.pdf --page 1 --text-labels --out cities.json --png cities.png
node skills/chart-thaw/scripts/thaw.mjs review cities.json --image cities.png --out cities.html
```

For a Chinese screenshot, paste a column of names in **Check labels** or try the [optional Windows label reader](skills/chart-thaw/references/images.md#read-names-with-windows). In [16 example charts](BENCHMARK.md#chinese-names), the built-in reader matched 0 of 80 Chinese names. The Windows helper matched 79 and selectable PDF text matched 80. Check each name against the original.

<details>
<summary><strong>Run the screenshot and deck workflows in a terminal</strong></summary>

Use fresh output paths. Open the review file and check the values before building.

```sh
node skills/chart-thaw/scripts/thaw.mjs auto examples/rides.png --title "Weekend trips by route" --source "Fictional example" --out draft.json --overlay check.svg
node skills/chart-thaw/scripts/thaw.mjs review draft.json --image examples/rides.png --out review.html
node skills/chart-thaw/scripts/thaw.mjs build draft.json --canvas image --out chart.pptx --xlsx chart.xlsx
python skills/chart-thaw/scripts/deck.py check chart.pptx --spec draft.json
```

If you change a value in the review page, export **Chart data** and build from the corrected JSON. Use `--style polished` for a different layout, or `--style template --template examples/three-looks.pptx --reference 3:4` for the sample design. [All appearance options](skills/chart-thaw/references/appearance.md)

For a deck, first check the object IDs. Inspect `plan.json` against the original, edit any incorrect names or numbers and select the verified IDs.

```sh
python skills/chart-thaw/scripts/deck.py diagnose examples/two-pictures.pptx
python skills/chart-thaw/scripts/deck.py diagnose examples/try-me.pptx --xlsx report.xlsx
python skills/chart-thaw/scripts/batch.py prepare examples/two-pictures.pptx --out plan.json
python skills/chart-thaw/scripts/batch.py apply examples/two-pictures.pptx --plan plan.json --select 1:4 2:4 --out copy.pptx
```

[Calibrate by hand](skills/chart-thaw/references/format.md) · [Replace one or more pictures](skills/chart-thaw/references/decks.md) · [Recover a workbook](skills/chart-thaw/references/recovery.md) · [Compare an image with a chart on one slide](examples/compare.pptx)

</details>

## What to check

Of 1,008 public chart images, 901 produced a draft. In every pair of exports, Faithful came closer to the original than Polished on both visual measures. [One example](APPEARANCE.md#public-chart-images) scored 0.995 for colored area and still missed a number.

In our [test of 661 single-color bar charts](BENCHMARK.md#automatic-reading), **632** had every value within 1% of the largest value in the chart. **512** also had every category name right after normalizing case and spacing. Stacks were much harder. Only **15 of 82** passed both checks.

In [this PowerPoint screenshot](examples/office-lines.png), the blue line reaches about 62 in March. ChartThaw read **61.8**. The original table said **62**. Open the [side-by-side slide](examples/line-check.pptx) and choose **Edit Data** on the right. `Evidence!B4` identifies the one confirmed number. The other eleven are estimates. [Try a chart with the scale at the top](examples/office-bars.png).

[![A slide rendered in PowerPoint with the original two lines on the left and an editable line chart on the right. March was checked against the source.](media/line-check.png)](examples/line-check.pptx)

Simple bars on a light background work best. Grouped bars, positive stacks and some lines can be read when their marks are distinct. Lines are samples at visible ticks. Multiple axes, log scales, overlaps, faint strokes and dense labels need manual review. Use the editor for a calibrated measurement or paste a verified table. You can enter labels in any language. The automatic reader is designed for Latin letters and numbers.

Try [two line charts the reader missed](BENCHMARK.md#two-line-charts-to-try) and recover one with **Centered in each category**. We tested the native charts in desktop PowerPoint and Excel for Windows. Other apps and fonts can change the layout.

## Privacy

The editor processes your files in your browser without uploading them. [GitHub Pages logs visits](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages), including IP addresses. You can use the downloaded editor offline.

A deck copy can retain original pictures, notes and links, including old values. The attached review, overlay and comparison slide include the supplied image. Use fictional files in issue reports. Your browser extensions, installer and chosen agent may have their own data policies.

[MIT license](LICENSE)
