"""Measure first-pass suggestions separately from calibrated chart measurement.

Renderer truth stays in Python. Node sees the image and only the axis direction.
"""

from __future__ import annotations
import argparse
import json
import tempfile
from pathlib import Path
import benchmark as fixture
import numpy as np

PALETTES = [
    ("#126FC7", "#DC6C26"),
    ("#087673", "#BA446C"),
    ("#7547BC", "#38833C"),
    ("#1B4F92", "#B57A16"),
]


def similar(a, b):
    return (
        sum((int(a[i : i + 2], 16) - int(b[i : i + 2], 16)) ** 2 for i in (1, 3, 5))
        <= 44**2
    )


def one_seed(folder, seed):
    rng = np.random.default_rng(seed)
    rows = []
    for kind in fixture.KINDS:
        horizontal = kind in ("bar", "dots")
        for size in (528, 732, 1040):
            for variant in range(4):
                palette = PALETTES[int(rng.integers(0, len(PALETTES)))]
                old = fixture.COLORS
                try:
                    fixture.COLORS = palette
                    fig, cfg, _ = fixture.render(kind, size, variant, rng)
                finally:
                    fixture.COLORS = old
                ax = fig.axes[0]
                left, bottom = rng.uniform(0.09, 0.19, 2)
                right, top = rng.uniform(0.86, 0.97, 2)
                ax.set_position([left, bottom, right - left, top - bottom])
                fig.canvas.draw()
                x0, y0, x1, y1 = ax.get_window_extent().extents
                height = fig.canvas.get_width_height()[1]
                bounds = [round(x0), round(height - y1), round(x1), round(height - y0)]
                expected = [s["color"] for s in cfg["series"]]
                for fmt in ("png", "jpeg70"):
                    config = dict(guidesOnly=True, horizontal=horizontal)
                    target = folder / ("chart.png" if fmt == "png" else "chart.rgba")
                    result = fixture.measure(fig, target, config, fmt)
                    picked = result["picks"]
                    difference = max(abs(v - u) for v, u in zip(bounds, result["plot"]))
                    # One or two unique swatches. Order has no bearing on name assignment.
                    colors = len(expected) == len(picked) and any(
                        all(similar(a, b) for a, b in zip(expected, order))
                        for order in (picked, picked[::-1])
                    )
                    rows.append(
                        dict(kind=kind, codec=fmt, delta=difference, colors=colors)
                    )
                fig.clear()
    return rows


def report(rows):
    return dict(
        images=len(rows),
        rectangleWithin2px=sum(r["delta"] <= 2 for r in rows),
        initialColorsMatch=sum(r["colors"] for r in rows),
        both=sum(r["colors"] and r["delta"] <= 2 for r in rows),
        largestEdgeError=max(r["delta"] for r in rows),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=2011)
    parser.add_argument("--runs", type=int, default=4)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if not 1 <= args.runs <= 100:
        raise ValueError("Use one to 100 runs.")
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for n in range(args.seed, args.seed + args.runs):
            rows.extend(one_seed(Path(tmp), n))
            print(f"Completed {n}", flush=True)
    result = dict(
        firstSeed=args.seed,
        runs=args.runs,
        renderer="Matplotlib " + fixture.matplotlib.__version__,
        total=report(rows),
        groups={
            fmt: report([r for r in rows if r["codec"] == fmt])
            for fmt in ("png", "jpeg70")
        },
        types={
            kind: report([r for r in rows if r["kind"] == kind])
            for kind in fixture.KINDS
        },
    )
    text = json.dumps(result, indent=2)
    print(text)
    if args.out:
        with args.out.open("x", encoding="utf8") as output:
            output.write(text + "\n")


if __name__ == "__main__":
    main()
