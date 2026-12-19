"""Score paired slide renders. No pairing or eligibility is selected by eye."""

from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
from statistics import fmean, median
import unicodedata
from PIL import Image
import numpy as np


def load(file):
    return json.loads(file.read_bytes())


def digest(file):
    return sha256(file.read_bytes()).hexdigest()


def spread(mask, radius=2):
    # Chebyshev tolerance. Two 1-D passes, with no wraparound at the edges.
    result = mask
    for axis in (0, 1):
        p = np.swapaxes(result, axis, 0)
        out = p.copy()
        for d in range(1, radius + 1):
            out[:-d] |= p[d:]
            out[d:] |= p[:-d]
        result = np.swapaxes(out, axis, 0)
    return result


def masks(file):
    with Image.open(file) as im:
        rgb = np.asarray(im.convert("RGB"))
    light = rgb.max(2)
    dark = rgb.min(2)
    colored = light - dark >= 52
    foreground = (dark < 231) | colored
    edge = foreground & spread(~foreground, 1)
    return (edge, spread(edge), colored)


def compare(original, rebuilt):
    a, near_a, c = original
    b, near_b, d = rebuilt
    assert a.shape == b.shape
    p = np.count_nonzero(b & near_a) / max(1, np.count_nonzero(b))
    r = np.count_nonzero(a & near_b) / max(1, np.count_nonzero(a))
    edge = 2 * p * r / (p + r) if p + r else 0
    marks = (
        2 * np.count_nonzero(c & d) / max(1, np.count_nonzero(c) + np.count_nonzero(d))
    )
    return [round(float(x), 6) for x in (edge, marks)]


def names(s):
    return " ".join(unicodedata.normalize("NFKC", str(s)).lower().split())


def similar(a, b):
    return (
        sum(
            (int(a[i : i + 2], 16) - int(b[j : j + 2], 16)) ** 2
            for i, j in zip((0, 2, 4), (1, 3, 5))
        )
        <= 52**2
    )


def attributes(c, draft):
    measured = draft["style"]["image"]
    font = measured.get("font")
    ticks = measured.get("scale", [])
    correct_ticks = len(ticks) == 3 and all(
        abs(x - y) < 1e-7 for x, y in zip(ticks, c["scale"])
    )
    rows = draft["series"].copy()
    aligned = (
        c["kind"] == draft["kind"]
        and len(draft["labels"]) == len(c["labels"])
        and len(rows) == len(c["series"])
        and not draft.get("stacked")
    )
    n = aligned
    labels = all(names(a) == names(b) for a, b in zip(draft["labels"], c["labels"]))
    keys = True
    if aligned:
        for s in c["series"]:
            i = next(
                (i for i, r in enumerate(rows) if similar(s["color"], r["color"])), None
            )
            if i is None:
                n = False
                break
            row = rows.pop(i)
            n = (
                n
                and (bool(row.get("format")) == c["pct"])
                and all(
                    v is not None and abs(u - v) <= 0.01 * c["scale"][1] + 1e-12
                    for u, v in zip(s["values"], row["values"])
                )
            )
            if len(c["series"]) > 1:
                keys = keys and names(row["name"]) == names(s["name"])
    return dict(
        font=font == c["font"],
        fontVote=font,
        confidence=measured.get("fontConfidence", "unknown"),
        scale=correct_ticks,
        title=bool(measured.get("hasTitle")) == c["title"],
        numbers=n,
        named=n and labels and keys,
    )


def stats(rows):
    pairs = [r for r in rows if r["status"] == "draft"]
    result = {
        "total": len(rows),
        "returned": len(pairs),
        "manual": len(rows) - len(pairs),
    }
    for k in ("numbers", "named", "font", "scale", "title"):
        result[k] = sum(r.get(k, False) for r in pairs)
    if not pairs:
        return result
    for j, metric in enumerate(("edge", "color")):
        f = [r["faithful"][j] for r in pairs]
        p = [r["polished"][j] for r in pairs]
        delta = [x - y for x, y in zip(f, p)]
        result[metric] = dict(
            faithful=round(fmean(f), 6),
            polished=round(fmean(p), 6),
            medianGain=round(median(delta), 6),
            wins=sum(d > 0 for d in delta),
            ties=sum(d == 0 for d in delta),
            losses=sum(d < 0 for d in delta),
        )
    return result


def main(args):
    root = args.root
    runs = root / args.run
    source = load(root / "office.json")
    original = load(root / "office/renders.json")
    plots = load(root / "plot.json")
    rebuilt = load(root / args.renders / "renders.json")
    rows = load(runs / "readings.json")
    assert original["office"] == rebuilt["office"]
    assert source["sha256"] == digest(root / "source/office.pptx")
    assert len(source["cases"]) == len(original["slides"])
    for i, (item, slide) in enumerate(zip(source["cases"], original["slides"]), 1):
        assert (
            slide["slide"] == i
            and slide["file"] == "office.pptx"
            and slide["sha256"] == source["sha256"]
        )
        assert slide["png"] == item["id"] + ".png"
        item["digest"] = slide["digest"]
    expected = source["cases"] + plots["cases"]
    by_id = {q["id"]: q for q in rows}
    assert (
        len(by_id)
        == len(rows)
        == len(expected)
        == len(set(q["digest"] for q in expected))
    )
    rebuilding = {r["file"]: r for r in rebuilt["slides"]}
    assert len(rebuilding) == len(rebuilt["slides"])
    results = []
    for item in expected:
        k = item["id"]
        row = by_id[k]
        assert row["status"] in ("draft", "manual")
        path = root / item["engine"] / (k + ".png")
        assert digest(path) == row["sha256"] == item["digest"]
        result = dict(
            id=k,
            kind=item["kind"],
            family=item["font"],
            png=row["sha256"],
            status=row["status"],
        )
        if row["status"] == "draft":
            result.update(attributes(item, row["draft"]))
            truth = masks(path)
            for mode in ("faithful", "polished"):
                stem = k + "-" + mode
                ref = rebuilding.pop(stem + ".pptx")
                rendered = root / args.renders / (stem + "-1.png")
                assert (
                    ref["slide"] == 1
                    and len(ref["charts"]) == 1
                    and ref["png"] == rendered.name
                )
                assert digest(runs / ref["file"]) == row[mode] == ref["sha256"]
                assert digest(rendered) == ref["digest"]
                result[mode] = compare(truth, masks(rendered))
        results.append(result)
    assert not rebuilding
    counts = dict(all=stats(results))
    for engine in ("office", "plot"):
        counts[engine] = stats([r for r in results if r["id"].startswith(engine + "-")])
    for kind in ("line", "column", "bar"):
        counts[kind] = stats([r for r in results if r["kind"] == kind])
    output = dict(
        pptx=source["pptx"],
        matplotlib=plots["matplotlib"],
        office=rebuilt["office"],
        metrics=[
            "foreground edge F1 at two pixels",
            "saturated area F1 at zero pixels",
        ],
        counts=counts,
        rows=results,
    )
    with args.out.open("x", encoding="utf8") as f:
        json.dump(output, f, indent=1)
        f.write("\n")
    for k in ("all", "office", "plot"):
        print(k, counts[k])


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--run", default="rebuilt")
    parser.add_argument("--renders", default="renders")
    parser.add_argument("--out", type=Path, required=True)
    main(parser.parse_args())
