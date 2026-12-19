"""Compare both native PowerPoint renders against public chart PNGs.

Use the output of roundtrip.py --paired-dir and render_office.py. This
script does not read reference data values, series names or bounding boxes.
"""

import argparse
from pathlib import Path
import re
import json
from hashlib import sha256
from visual_scores import digest, load, compare, masks, stats


def main(args):
    pairs = load(args.pairs / "pairs.json")
    frames = load(args.pairs / "frames.json")
    record = load(args.renders / "renders.json")
    summary = load(args.report)
    assert summary["split"] in ("val", "test")
    png = args.root / summary["split"] / "png"
    rendered = {(s["file"], s["slide"]): s for s in record["slides"]}
    assert len(rendered) == len(record["slides"]) == 2 * len(pairs["rows"])
    assert len(set(c["digest"] for c in pairs["rows"])) == len(pairs["rows"])
    assert set(frames) == set(pairs["hashes"]) == set(c["file"] for c in pairs["rows"])
    for k, sig in pairs["hashes"].items():
        assert re.fullmatch(r"set[0-9]+", k)
        assert digest(args.pairs / (k + ".pptx")) == sig
    scores = []
    chain = sha256()
    for i, q in enumerate(pairs["rows"], 1):
        k, n = q["file"], q["slide"]
        assert re.fullmatch(r"[a-zA-Z0-9_() '\-]+", q["id"])
        source = png / (q["id"] + ".png")
        assert digest(source) == q["digest"]
        truth = masks(source)
        row = dict(id=q["id"], group=q["group"], status="draft")
        chain.update(q["digest"].encode())
        for j, mode in enumerate(("faithful", "polished")):
            s = rendered.pop((k + ".pptx", n + j))
            path = args.renders / (k + "-" + str(n + j) + ".png")
            assert s["sha256"] == pairs["hashes"][k] and len(s["charts"]) == 1
            assert (
                s["pixels"] == frames[k]
                and s["png"] == path.name
                and s["digest"] == digest(path)
            )
            chain.update(s["digest"].encode())
            row[mode] = compare(truth, masks(path))
        scores.append(row)
        if i % 100 == 0:
            print("Measured", i, "pairs", flush=True)
    assert not rendered

    def tally(rows):
        # The five reference-only checks are reported by other tests.
        result = stats(rows)
        return {k: result[k] for k in ("returned", "edge", "color") if k in result}

    counts = {"all": tally(scores)}
    for group, g in summary["groups"].items():
        subset = [q for q in scores if q["group"] == group]
        assert len(subset) == g["checked"]
        counts[group] = tally(subset)
    assert sum(v["returned"] for k, v in counts.items() if k != "all") == len(scores)
    result = dict(
        split=summary["split"],
        limit=summary["limit"],
        office=record["office"],
        roundtrip=summary["sha256"],
        pngChain=chain.hexdigest(),
        counts=counts,
        rows=[[s["id"], *s["faithful"], *s["polished"]] for s in scores],
    )
    with args.out.open("x", encoding="utf8") as f:
        f.write(
            json.dumps(result, separators=(",", ":")).replace('],["', '],\n["') + "\n"
        )
    print(json.dumps(counts["all"], indent=1))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "pairs", "report", "renders", "out"):
        parser.add_argument("--" + flag, required=True, type=Path)
    main(parser.parse_args())
