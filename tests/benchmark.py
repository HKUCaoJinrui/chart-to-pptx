"""Reproducible, calibrated tests on separately rendered Matplotlib charts.

Optional dependencies for this benchmark only: matplotlib, pillow, numpy.
Run python tests/benchmark.py --seed 1701 --runs 10. The renderer supplies plot geometry,
the known tick range, series colors and labels. No OCR or automatic crop is scored.
"""

from __future__ import annotations

import argparse
import io
import json
import statistics
import subprocess
import tempfile
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import numpy as np
from matplotlib.figure import Figure
from matplotlib.backends.backend_agg import FigureCanvasAgg
from PIL import Image

HERE = Path(__file__).resolve().parent
KINDS = ("column", "bar", "line", "dots")
COLORS = ["#1964C7", "#CB561B"]


def render(kind, size, variant, rng):
    n = 8
    horizontal = kind in ("bar", "dots")
    bounds = (-50, 50) if variant % 2 else (0, 100)
    width, height = size, int(size * 0.6)
    fig = Figure(figsize=(width / 100, height / 100), dpi=100)
    FigureCanvasAgg(fig)
    ax = fig.add_axes([0.12, 0.16, 0.83, 0.75])
    ax.tick_params(labelsize=7)
    ax.set_axisbelow(True)
    ax.grid(axis="x" if horizontal else "y", color="#DBE0E6")
    for edge in ax.spines.values():
        edge.set_visible(False)
    seq = np.arange(n)
    count = 2 if variant >= 2 and kind != "dots" else 1
    expected = []
    for j in range(count):
        marks = rng.integers(bounds[0] + 6, bounds[1] - 6, size=n).astype(float)
        marks[np.abs(marks) < 6] = 7
        if variant in (1, 2):
            marks[2 + 2 * j] = np.nan
        expected.append([float(x) if np.isfinite(x) else None for x in marks])
        mid = seq + (j - (count - 1) / 2) * 0.34
        color = COLORS[j]
        if kind == "column":
            ax.bar(mid, marks, width=0.27 if count == 2 else 0.53, color=color)
        if kind == "bar":
            ax.barh(mid, marks, height=0.27 if count == 2 else 0.53, color=color)
        if kind == "line":
            ax.plot(
                seq, marks, color=color, lw=2, marker="o", markersize=5, clip_on=False
            )
        if kind == "dots":
            ax.scatter(
                marks,
                seq,
                c=color,
                marker="D" if variant % 2 else "o",
                s=54,
                linewidths=0,
                zorder=4,
            )
            ax.scatter(
                rng.uniform(*bounds, n), seq + 0.15, color="#BAC3CF", s=11, zorder=2
            )
    if horizontal:
        ax.set_xlim(*bounds)
        ax.set_ylim(n - 0.5, -0.5)
    else:
        ax.set_xlim((0, n - 1) if kind == "line" else (-0.5, n - 0.5))
        ax.set_ylim(*bounds)
    fig.canvas.draw()
    left, bot, right, top = ax.get_window_extent().extents
    config = dict(
        title="Fixture",
        axis="Sample",
        unit="Units",
        source="Synthetic",
        kind=kind,
        labels=[str(i + 1) for i in range(n)],
        plot=[round(left), round(height - top), round(right), round(height - bot)],
        range=list(bounds),
        decimals=3,
        series=[dict(name="S" + str(j), color=COLORS[j]) for j in range(count)],
    )
    return fig, config, expected


def measure(fig, path, cfg, fmt):
    if fmt == "png":
        fig.savefig(path, format="png")
    else:
        # Encode and decode the same plot at JPEG quality 70, then pass decoded
        # pixels to the shared scanner, as a browser would.
        buffer = io.BytesIO()
        fig.savefig(buffer, format="jpeg", pil_kwargs={"quality": 70})
        with Image.open(buffer) as im:
            path.write_bytes(im.convert("RGBA").tobytes())
            cfg["width"], cfg["height"] = im.size
    p = subprocess.run(
        ["node", str(HERE / "measure.mjs"), str(path)],
        input=json.dumps(cfg),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(p.stdout)


def summarize(records):
    abs_error = [e for item in records for e in item["errors"]]
    return {
        "charts": len(records),
        "expectedMarks": sum(r["expected"] for r in records),
        "measuredMarks": len(abs_error),
        "truthGaps": sum(r["gaps"] for r in records),
        "filledGaps": sum(r["false"] for r in records),
        "meanAbsError": round(statistics.mean(abs_error), 4) if abs_error else None,
        "maxAbsError": round(max(abs_error), 4) if abs_error else None,
        "overOneUnit": sum(x > 1 for x in abs_error),
        "missedCharts": sum(r["failed"] for r in records),
    }


def run_seed(seed):
    rng = np.random.default_rng(seed)
    reports = []
    with tempfile.TemporaryDirectory() as tmpdir:
        for kind in KINDS:
            for size in (480, 800, 1200):
                for variant in range(4):
                    fig, cfg, expected = render(kind, size, variant, rng)
                    for fmt in ("png", "jpeg70"):
                        dest = Path(tmpdir) / (
                            "figure.png" if fmt == "png" else "image.rgba"
                        )
                        response = measure(fig, dest, dict(cfg), fmt)
                        truth = [v for row in expected for v in row]
                        got = [v for row in response.get("series", []) for v in row]
                        failed = not got
                        if failed:
                            got = [None] * len(truth)
                        assert len(got) == len(truth)
                        gap = sum(x is None for x in truth)
                        reports.append(
                            dict(
                                kind=kind,
                                codec=fmt,
                                size=size,
                                variant=variant,
                                expected=len(truth) - gap,
                                gaps=gap,
                                failed=int(failed),
                                false=sum(
                                    v is None and y is not None
                                    for v, y in zip(truth, got)
                                ),
                                errors=[
                                    abs(v - y)
                                    for v, y in zip(truth, got)
                                    if v is not None and y is not None
                                ],
                            )
                        )
                    fig.clear()
    return reports


def benchmark(seed, runs):
    if not 1 <= runs <= 100:
        raise ValueError("Choose one to 100 runs.")
    reports = []
    seed_stats = {}
    for n in range(seed, seed + runs):
        block = run_seed(n)
        reports.extend(block)
        seed_stats[n] = summarize(block)
        print(f"Completed {n}", flush=True)
    return {
        "firstSeed": seed,
        "runs": runs,
        "renderer": "Matplotlib " + matplotlib.__version__,
        "rangeWidth": 100,
        "total": summarize(reports),
        "seeds": seed_stats,
        "groups": {
            f"{k}-{fmt}": summarize(
                [r for r in reports if r["kind"] == k and r["codec"] == fmt]
            )
            for k in KINDS
            for fmt in ("png", "jpeg70")
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=1701)
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    results = benchmark(args.seed, args.runs)
    text = json.dumps(results, indent=2)
    print(text)
    if args.out:
        with args.out.open("x", encoding="utf-8") as file:
            file.write(text + "\n")
