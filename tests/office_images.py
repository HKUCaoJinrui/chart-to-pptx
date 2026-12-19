"""Optional native Office screenshot benchmark. Use fictional charts only.

create needs python-pptx. render needs Windows, PowerPoint and pywin32.
Run on fresh directories. The reader never opens the source presentation.
"""

import argparse
from hashlib import sha256
from pathlib import Path
import json
import random
import zipfile
import xml.etree.ElementTree as ET


def digest(p):
    return sha256(p.read_bytes()).hexdigest()


def make(args):
    import pptx
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE as Type, XL_LEGEND_POSITION as Legend
    from pptx.enum.chart import XL_LABEL_POSITION as Position, XL_MARKER_STYLE

    names = [
        ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
        [str(y) for y in range(2016, 2024)],
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        ["East", "West", "North", "South", "Central"],
    ]
    types = dict(column=Type.COLUMN_CLUSTERED, bar=Type.BAR_CLUSTERED, line=Type.LINE)
    colors = [
        ["#4472C4", "#ED7D31"],
        ["#166B73", "#AA4477"],
        ["#225AC7", "#BA5A1B"],
        ["#216C50", "#6C4ACA"],
    ]
    cases = []
    prs = Presentation()
    prs.slide_width = Inches(10)
    prs.slide_height = Inches(5.625)
    for k in range(args.runs):
        labels = names[k % len(names)]
        rng = random.Random(args.seed + k)
        for kind in ["column", "bar", "line"]:
            variants = ["plain", "shares", "group", "group-shares"]
            if kind == "line":
                variants += ["markers", "group-markers"]
            else:
                variants += ["stack"]
            for variant in variants:
                stacked = variant == "stack"
                markers = "markers" in variant
                pct = "shares" in variant
                count = 2 if "group" in variant or stacked else 1
                ratio = 100 if pct else 1
                multiple = count == 2
                sample = CategoryChartData(number_format="0%" if pct else "0")
                sample.categories = labels
                truth = []
                for j in range(count):
                    row = [
                        rng.randint(12, 44 if stacked else 91) / ratio for _ in labels
                    ]
                    name = ["Market", "Harbor"][j]
                    sample.add_series(name, row)
                    truth.append(
                        dict(
                            name=name,
                            color=colors[k % len(colors)][j] if multiple else None,
                            values=row,
                        )
                    )
                slide = prs.slides.add_slide(prs.slide_layouts[6])
                code = types[kind]
                if stacked:
                    code = Type.BAR_STACKED if kind == "bar" else Type.COLUMN_STACKED
                if markers:
                    code = Type.LINE_MARKERS
                shape = slide.shapes.add_chart(
                    code, Inches(0.25), Inches(0.18), Inches(9.5), Inches(5.18), sample
                )
                chart = shape.chart
                chart.has_title = True
                chart.chart_title.text_frame.text = (
                    "Weekend arrivals" if not pct else "Share of trips"
                )
                chart.has_legend = multiple
                if multiple:
                    chart.legend.position = Legend.BOTTOM
                    chart.legend.include_in_layout = False
                chart.value_axis.has_major_gridlines = True
                chart.value_axis.minimum_scale = 0
                chart.value_axis.maximum_scale = 100 / ratio
                chart.value_axis.major_unit = 20 / ratio
                chart.value_axis.tick_labels.number_format = "0%" if pct else "0"
                if kind == "bar":
                    chart.category_axis.reverse_order = True
                if k % 4:
                    chart.category_axis.tick_labels.font.size = Pt(
                        [14, 12, 15, 13][k % 4]
                    )
                    chart.value_axis.tick_labels.font.size = Pt([14, 12, 15, 13][k % 4])
                plot = chart.plots[0]
                if kind != "line":
                    plot.gap_width = [140, 90, 110, 165][k % 4]
                    plot.vary_by_categories = False
                    if stacked:
                        plot.overlap = 100
                    if pct:
                        plot.has_data_labels = True
                        plot.data_labels.number_format = "0%"
                        plot.data_labels.position = Position.OUTSIDE_END
                        plot.data_labels.show_value = True
                        plot.data_labels.font.size = Pt(11)
                for s, ref in zip(chart.series, truth):
                    if markers:
                        s.marker.style = XL_MARKER_STYLE.CIRCLE
                        s.marker.size = 7
                    if ref["color"]:
                        rgb = RGBColor.from_string(ref["color"][1:])
                        if kind == "line":
                            s.format.line.color.rgb = rgb
                            if markers:
                                s.marker.format.fill.solid()
                                s.marker.format.fill.fore_color.rgb = rgb
                                s.marker.format.line.color.rgb = rgb
                        else:
                            s.format.fill.solid()
                            s.format.fill.fore_color.rgb = rgb
                cases.append(
                    dict(
                        slide=len(cases) + 1,
                        width=[1200, 960, 1440, 1088][k % 4],
                        seed=args.seed + k,
                        kind=kind,
                        variant=variant,
                        percent=pct,
                        stacked=stacked,
                        labels=labels,
                        series=truth,
                    )
                )
    args.root.mkdir(parents=True, exist_ok=False)
    src = args.root / "fictional.pptx"
    prs.save(src)
    with (args.root / "targets.json").open("x", encoding="utf8") as f:
        json.dump(
            dict(pptx=pptx.__version__, sha256=digest(src), cases=cases), f, indent=1
        )
    print("Created", len(cases), "fictional Office charts.")


def render(args):
    import win32com.client as com

    root = args.root.resolve()
    src = root / "fictional.pptx"
    doc = json.loads((root / "targets.json").read_bytes())
    if digest(src) != doc["sha256"]:
        raise ValueError("Run create in a new directory first.")
    with zipfile.ZipFile(src) as z:
        for entry in z.namelist():
            # python-pptx 1.0.2 includes one print-settings record in
            # its default blank presentation. Keep the exception narrow.
            if entry.lower().endswith(".bin"):
                if (
                    entry != "ppt/printerSettings/printerSettings1.bin"
                    or sha256(z.read(entry)).hexdigest()
                    != "d7768f87e07d29634782e448ece1cddd05a52b9499254222b1190bc8f6dc579e"
                ):
                    raise ValueError(
                        "Unexpected binary part. Use the unmodified python-pptx 1.0.2 template."
                    )
            if entry.endswith(".rels") and any(
                e.get("TargetMode") == "External" for e in ET.fromstring(z.read(entry))
            ):
                raise ValueError("Unexpected external relationship.")
    out = root / "pixels"
    out.mkdir(exist_ok=False)
    app = com.Dispatch("PowerPoint.Application")
    info = dict(powerpoint=str(app.Version), build=str(app.Build), hashes=[])
    deck = app.Presentations.Open(str(src), -1, 0, 0)
    try:
        assert deck.Slides.Count == len(doc["cases"])
        for k, r in enumerate(doc["cases"], 1):
            assert r["slide"] == k and 480 <= r["width"] <= 1920
            width = r["width"]
            png = out / f"{k}.png"
            deck.Slides(k).Export(str(png), "PNG", width, round(width * 9 / 16))
            info["hashes"].append(digest(png))
    finally:
        deck.Close()
    assert digest(src) == doc["sha256"]
    with (root / "render.json").open("x", encoding="utf8") as f:
        json.dump(info, f, indent=1)
    print(
        "Rendered",
        len(info["hashes"]),
        "PowerPoint slides.",
        info["powerpoint"],
        info["build"],
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["create", "render"])
    p.add_argument("root", type=Path)
    p.add_argument("--seed", type=int, default=16855)
    p.add_argument("--runs", type=int, choices=range(1, 5), default=4)
    args = p.parse_args()
    (make if args.action == "create" else render)(args)
