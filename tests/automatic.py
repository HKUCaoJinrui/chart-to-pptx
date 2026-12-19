"""Measure automatic chart reading on another renderer. See BENCHMARK.md."""

import argparse
import io
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from collections import Counter
from PIL import Image
import numpy as np
from benchmark import render, KINDS, COLORS


def distance(a, b):
    return (
        sum((int(a[i : i + 2], 16) - int(b[i : i + 2], 16)) ** 2 for i in (1, 3, 5))
        ** 0.5
    )


def evaluate(result, kind, targets):
    row = Counter(images=1)
    if kind == "dots":
        row["unexpected" if result else "manual"] = 1
        return row
    row["expected"] = sum(v is not None for series in targets for v in series)
    row["gaps"] = sum(v is None for series in targets for v in series)
    if not result:
        row["manual"] = 1
        return row
    rows = result["series"]
    if (
        result["kind"] != kind
        or len(result["labels"]) != len(targets[0])
        or len(rows) != len(targets)
    ):
        row["structure"] = 1
        return row
    remainder = list(rows)
    aligned = []
    for color in COLORS[: len(targets)]:
        selected = min(remainder, key=lambda q: distance(q["color"], color))
        if distance(selected["color"], color) > 52:
            row["color"] = 1
            return row
        aligned.append(selected)
        remainder.remove(selected)
    row["aligned"] = 1
    exact_labels = result["labels"] == [str(i) for i in range(len(targets[0]))]
    row["labels"] = int(exact_labels)
    for truth, source in zip(targets, aligned):
        for actual, value in zip(truth, source["values"]):
            if actual is None:
                row["gapKept" if value is None else "falseMark"] += 1
            elif value is None:
                row["missing"] += 1
            else:
                row["read"] += 1
                row["withinOne"] += int(abs(value - actual) <= 1)
                row["overFive"] += int(abs(value - actual) > 5)
    if row["withinOne"] == row["expected"] and row["gapKept"] == row["gaps"]:
        row["allNumbers"] = 1
        row["complete"] = int(exact_labels)
    return row


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--seed", type=int, default=5721)
    p.add_argument("--runs", type=int, default=4)
    args = p.parse_args()
    totals = {}
    with TemporaryDirectory() as root:
        for seed in range(args.seed, args.seed + args.runs):
            rng = np.random.default_rng(seed)
            inputs = []
            refs = []
            for kind in KINDS:
                for size in (480, 800, 1200):
                    for variant in range(4):
                        fig, _, target = render(kind, size, variant, rng)
                        width, height = fig.canvas.get_width_height()
                        stem = f"{len(inputs)}-{seed}"
                        fig.savefig(Path(root) / (stem + ".png"))
                        data = io.BytesIO()
                        fig.savefig(data, format="jpeg", pil_kwargs=dict(quality=70))
                        with Image.open(data) as im:
                            (Path(root) / (stem + ".rgba")).write_bytes(
                                im.convert("RGBA").tobytes()
                            )
                        for ext in ["png", "rgba"]:
                            inputs.append(
                                dict(name=stem + "." + ext, width=width, height=height)
                            )
                            refs.append((kind, target, ext))
            out = json.loads(
                subprocess.check_output(
                    ["node", str(Path(__file__).with_name("automatic-set.mjs")), root],
                    input=json.dumps(inputs).encode(),
                )
            )
            assert len(out) == len(refs)
            for result, (kind, target, ext) in zip(out, refs):
                score = evaluate(result, kind, target)
                for key in [
                    kind + "-" + ext,
                    "control" if kind == "dots" else "charts",
                ]:
                    totals.setdefault(key, Counter()).update(score)
            print(seed, dict(totals["charts"]), flush=True)
    with args.out.open("x", encoding="utf8") as f:
        json.dump(dict(seed=args.seed, runs=args.runs, byType=totals), f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
