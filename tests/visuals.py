"""Independent chart images for the paired appearance check.

The generator sees synthetic ground truth. The reader gets one PNG and
a common typed heading only. See APPEARANCE.md for the rendering steps.
"""

import argparse
from hashlib import sha256
import io
import json
from pathlib import Path
import random

TITLE = "Daily visits"
FONTS = (
    "Arial",
    "Calibri",
    "Georgia",
    "Segoe UI",
    "Verdana",
    "Cambria",
    "Tahoma",
    "Times New Roman",
    "Trebuchet MS",
    "Consolas",
    # Include two faces outside the estimator's eleven-family vocabulary.
    "Palatino Linotype",
    "Courier New",
)
PAIRS = (
    ("3558B6", "DF6027"),
    ("137A79", "B44973"),
    ("36669F", "BC6134"),
    ("753DA1", "1A8478"),
    ("486DB1", "DC7140"),
    ("08815D", "CA4448"),
    ("186EAD", "B4562C"),
)
LABELS = (
    "Sun Mon Tue Wed Thu Fri Sat",
    "West East North South",
    "2020 2021 2022 2023 2024 2025",
    "Sep Oct Nov Dec Jan",
    "Oak Elm Pine Ash Birch",
    "A B C D E F G H",
)
AXES = (
    (120, 20),
    (80, 20),
    (100, 10),
    (250, 50),
    (60, 10),
    (200, 40),
    (100, 20),
    (150, 25),
)


def save(path, value):
    with path.open("x", encoding="utf8") as f:
        json.dump(value, f, indent=1, ensure_ascii=False)
        f.write("\n")


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def cases(engine, starts, sets, seed):
    # Each block exercises all three kinds with 1 and 2 series. Vary layout
    # independently of the random series values.
    for block in range(starts, starts + sets):
        for which, kind in enumerate(("column", "bar", "line")):
            for m in (1, 2):
                i = (block - starts) * 6 + which * 2 + m - 1
                j = block + which * 3 + (m - 1) * 5
                rng = random.Random(
                    seed
                    + block * 101
                    + which * 17
                    + m
                    + (0 if engine == "office" else 100000)
                )
                face = FONTS[j % len(FONTS)]
                if engine == "plot" and j % 3 == 0:
                    face = "DejaVu Sans"
                labels = LABELS[(block * 5 + which + m - 1) % len(LABELS)].split()
                colors = PAIRS[(j + block) % len(PAIRS)]
                pct = j % 4 == 2
                top, step = (100, 20) if pct else AXES[(j + 2 * which) % len(AXES)]
                divide = 100 if pct else 1
                series = [
                    dict(
                        name=("Bay", "Hill")[k],
                        color=colors[k],
                        values=[
                            rng.randint(round(top * 0.13), round(top * 0.89)) / divide
                            for _ in labels
                        ],
                    )
                    for k in range(m)
                ]
                yield dict(
                    id=engine + "-" + str(i + 1),
                    engine=engine,
                    kind=kind,
                    font=face,
                    size=(12, 15, 13, 14, 12, 16)[(block + 2 * m + which) % 6],
                    bold=(j % 5 == 2),
                    title=(j % 5 != 4),
                    ink=("1E2937", "202020", "141414", "384349")[j % 4],
                    legend="top" if j % 4 == 1 else "bottom",
                    groupGap=(95, 60, 155, 115, 75, 190, 135)[j % 7],
                    overlap=(0, -15, 0, -8)[(j + which) % 4],
                    markers=j % 3 != 0,
                    stroke=(1.5, 2, 2.5, 1.75)[j % 4],
                    pad=(0.12, 0.23, 0.35, 0.07)[(m + block) % 4],
                    grid=("B1B4B7", "CFCFCF", "CCCCCC", "ACB2BD", "B6BDC5")[j % 5],
                    labels=labels,
                    series=series,
                    pct=pct,
                    scale=[0, top / divide, step / divide],
                )


def office(args):
    import pptx
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import (
        XL_CHART_TYPE as Type,
        XL_LEGEND_POSITION as Legend,
        XL_MARKER_STYLE as Marker,
    )

    dest = args.root / "source"
    dest.mkdir(parents=True)
    records = list(cases("office", args.start, args.sets, args.seed))
    deck = Presentation()
    deck.slide_width = Inches(10)
    deck.slide_height = Inches(5.625)
    rgb = RGBColor.from_string
    for c in records:
        kind = c["kind"]

        def font(q, title=False):
            q.name = c["font"]
            q.bold = c["bold"] or title
            q.size = Pt(c["size"] + (4 if title else 0))
            q.color.rgb = rgb(c["ink"])

        page = deck.slides.add_slide(deck.slide_layouts[6])
        data = CategoryChartData(number_format="0%" if c["pct"] else "0")
        data.categories = c["labels"]
        for row in c["series"]:
            data.add_series(row["name"], row["values"])
        t = dict(
            column=Type.COLUMN_CLUSTERED,
            bar=Type.BAR_CLUSTERED,
            line=Type.LINE_MARKERS if c["markers"] else Type.LINE,
        )[kind]
        pad = Inches(c["pad"])
        chart = page.shapes.add_chart(
            t, pad, pad, deck.slide_width - 2 * pad, deck.slide_height - 2 * pad, data
        ).chart
        chart.has_title = c["title"]
        if chart.has_title:
            tf = chart.chart_title.text_frame
            tf.text = TITLE
            font(tf.paragraphs[0].runs[0].font, True)
        chart.has_legend = len(c["series"]) == 2
        if chart.has_legend:
            chart.legend.position = (
                Legend.TOP if c["legend"] == "top" else Legend.BOTTOM
            )
            chart.legend.include_in_layout = False
            font(chart.legend.font)
        a = chart.value_axis
        a.has_major_gridlines = True
        a.major_gridlines.format.line.width = Pt(0.7)
        a.major_gridlines.format.line.color.rgb = rgb(c["grid"])
        a.minimum_scale, a.maximum_scale, a.major_unit = c["scale"]
        a.tick_labels.number_format = "0%" if c["pct"] else "0"
        font(a.tick_labels.font)
        font(chart.category_axis.tick_labels.font)
        if kind == "bar":
            chart.category_axis.reverse_order = True
        if kind != "line":
            plot = chart.plots[0]
            plot.vary_by_categories = False
            plot.gap_width = c["groupGap"]
            plot.overlap = c["overlap"]
        for s, row in zip(chart.series, c["series"]):
            color = rgb(row["color"])
            if kind == "line":
                s.format.line.width = Pt(c["stroke"])
                s.format.line.color.rgb = color
                if c["markers"]:
                    s.marker.style = Marker.CIRCLE
                    s.marker.size = 8
                    s.marker.format.fill.solid()
                    s.marker.format.fill.fore_color.rgb = color
                    s.marker.format.line.color.rgb = color
            else:
                s.format.fill.solid()
                s.format.fill.fore_color.rgb = color
    src = dest / "office.pptx"
    deck.save(src)
    save(
        args.root / "office.json",
        dict(pptx=pptx.__version__, sha256=digest(src), cases=records),
    )


def plot(args):
    import matplotlib as mpl

    mpl.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import PercentFormatter
    from matplotlib.font_manager import findfont, FontProperties
    from PIL import Image

    dest = args.root / "plot"
    dest.mkdir(parents=True)
    records = list(cases("plot", args.start, args.sets, args.seed))
    for i, c in enumerate(records):
        face = c["font"]
        findfont(FontProperties(family=face), fallback_to_default=False)
        text = "#" + c["ink"]
        mpl.rcParams.update(
            {
                "font.family": face,
                "font.size": c["size"],
                "font.weight": "bold" if c["bold"] else "normal",
                "axes.edgecolor": text,
                "xtick.color": text,
                "ytick.color": text,
                "text.color": text,
                "axes.titlecolor": text,
                "axes.titleweight": "bold",
            }
        )
        kind = c["kind"]
        bar = kind == "bar"
        fig, ax = plt.subplots(
            figsize=(10, 5.625), dpi=(96, 128, 160, 144)[(i + args.start) % 4]
        )
        labels = c["labels"]
        count = len(c["series"])
        locs = list(range(len(labels)))
        width = 1 / (c["groupGap"] / 100 + count)
        for k, row in enumerate(c["series"]):
            config = dict(label=row["name"], color="#" + row["color"])
            if kind == "line":
                ax.plot(
                    locs,
                    row["values"],
                    marker="o" if c["markers"] else None,
                    lw=c["stroke"],
                    **config,
                )
            else:
                xs = [v + width * (k - (count - 1) / 2) for v in locs]
                (ax.barh if bar else ax.bar)(xs, row["values"], width, **config)
        (ax.set_yticks if bar else ax.set_xticks)(locs, labels)
        if bar:
            ax.invert_yaxis()
        axis = ax.xaxis if bar else ax.yaxis
        _, hi, step = c["scale"]
        axis.set_ticks([n * step for n in range(round(hi / step) + 1)])
        (ax.set_xlim if bar else ax.set_ylim)(0, hi)
        if c["pct"]:
            axis.set_major_formatter(PercentFormatter(1, decimals=0))
        ax.set_axisbelow(True)
        axis.grid(color="#" + c["grid"], ls="--" if i % 3 else "-", lw=0.8)
        ax.spines[["top", "right"]].set_visible(False)
        if c["title"]:
            ax.set_title(TITLE, loc="left" if i % 4 < 2 else "center", pad=12)
        top = count == 2 and c["legend"] == "top"
        fig.subplots_adjust(
            left=0.135 if bar else 0.10,
            right=0.946,
            top=0.76 if top else 0.855,
            bottom=0.232 if count == 2 and not top else 0.14,
        )
        if count == 2:
            fig.legend(
                loc="upper center" if top else "lower center", ncol=2, frameon=False
            )
        buf = io.BytesIO()
        fig.savefig(buf, format="png", facecolor="white")
        plt.close(fig)
        buf.seek(0)
        f = dest / (c["id"] + ".png")
        with Image.open(buf) as im:
            im.convert("RGB").save(f)
        c["digest"] = digest(f)
    save(args.root / "plot.json", dict(matplotlib=mpl.__version__, cases=records))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", choices=["office", "plot"])
    parser.add_argument("root", type=Path)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--sets", type=int, required=True)
    parser.add_argument("--start", type=int, default=0)
    args = parser.parse_args()
    if not 1 <= args.sets <= 30:
        parser.error("Use 1–30 sets of six charts.")
    {"office": office, "plot": plot}[args.job](args)
