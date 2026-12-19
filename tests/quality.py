"""Compare six direct PowerPoint exports of each trusted local chart.
No annotations, fonts or dimensions go to the reader. See APPEARANCE.md.
"""

from argparse import ArgumentParser
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from PIL import Image
from visual_scores import load, attributes
from render_office import verify
from bridge import image_png, node
from package_io import require

CONDITIONS = [(width, fmt) for width in (640, 1280, 1920) for fmt in ("PNG", "JPG")]
METRICS = ("numbers", "named", "scale", "font")


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def rendering(src, label, dest):
    import win32com.client as com

    checksum = verify(src)
    require(
        label["sha256"] == checksum,
        "Use the generated Office chart deck and its own labels.",
    )
    dest.mkdir(exist_ok=False)
    app = com.Dispatch("PowerPoint.Application")
    info = dict(
        office=str(app.Version) + " / " + str(app.Build), source=checksum, slides=[]
    )
    deck = app.Presentations.Open(str(src.resolve()), -1, 0, 0)
    try:
        count = deck.Slides.Count
        require(count == len(label["cases"]), "Unexpected number of slides.")
        for i in range(1, count + 1):
            slide = deck.Slides(i)
            for width, fmt in CONDITIONS:
                height = round(
                    width * deck.PageSetup.SlideHeight / deck.PageSetup.SlideWidth
                )
                require(
                    0 < height <= 2400 and width * height <= 6000000,
                    "Check the source dimensions.",
                )
                path = dest / f"{i}-{width}.{fmt.lower()}"
                slide.Export(str(path.resolve()), fmt, width, height)
                with Image.open(path) as image:
                    require(
                        image.size == (width, height)
                        and image.format == ("PNG" if fmt == "PNG" else "JPEG"),
                        "Check the Office export.",
                    )
                info["slides"].append([i, width, fmt, digest(path)])
            if i % 12 == 0:
                print("Exported", i, "of", count, flush=True)
    finally:
        deck.Close()
    require(digest(src) == checksum, "Source changed.")
    save(dest / "exports.json", info)


def save(dest, obj):
    with dest.open("x", encoding="utf8", newline="\n") as f:
        json.dump(obj, f, separators=(",", ":"), allow_nan=False)
        f.write("\n")


def measure(src, label, dest, out, jobs):
    require(not out.exists(), "Use a new output file.")
    info = load(dest / "exports.json")
    require(digest(src) == label["sha256"] == info["source"], "Deck changed.")
    cases = label["cases"]
    keys = [(i, w, f) for i in range(1, len(cases) + 1) for w, f in CONDITIONS]
    require(
        [tuple(row[:3]) for row in info["slides"]] == keys,
        "Missing or repeated export.",
    )

    def read(row):
        i, width, fmt, sha = row
        path = dest / f"{i}-{width}.{fmt.lower()}"
        data = path.read_bytes()
        require(sha256(data).hexdigest() == sha, "Changed export.")
        png = image_png(data)
        result = [f"office-{i}", width, fmt, sha]
        try:
            draft = json.loads(node("picture", png))
        except ValueError as e:
            if not re.search(
                r"Could not verify|has no observations|larger image|6 megapixels",
                str(e),
            ):
                raise
            return [*result, "manual"]
        require(
            draft["scan"]["sha256"] == sha256(png).hexdigest(),
            "Reader used different pixels.",
        )
        require(draft["style"]["mode"] == "faithful", "Style changed.")
        case = cases[i - 1]
        require(case["id"] == result[0], "Case order changed.")
        attr = attributes(case, draft)
        return [*result, "draft", *[bool(attr[k]) for k in METRICS]]

    rows = []
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        for r in pool.map(read, info["slides"]):
            rows.append(r)
            if len(rows) % 36 == 0:
                print("Read", len(rows), "of", len(keys), flush=True)
    counts = {}
    for width, fmt in CONDITIONS:
        sub = [row for row in rows if row[1:3] == [width, fmt]]
        seen = Counter(row[4] for row in sub)
        summary = dict(inputs=len(sub), returned=seen["draft"], manual=seen["manual"])
        for k, metric in enumerate(METRICS, 5):
            summary[metric] = sum(r[k] for r in sub if r[4] == "draft")
        counts[f"{width}-{fmt}"] = summary
    save(
        out,
        dict(
            office=info["office"],
            source=info["source"],
            columns=["id", "width", "format", "sha256", "status", *METRICS],
            counts=counts,
            rows=rows,
        ),
    )
    print(json.dumps(counts, indent=2))


def main(argv):
    p = ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["export", "score"])
    p.add_argument(
        "root",
        type=Path,
        help="Generated test folder with office.json and source/office.pptx",
    )
    p.add_argument(
        "directory", type=Path, help="Direct exports. Use a new folder for export."
    )
    p.add_argument("--out", type=Path, help="New scores file")
    p.add_argument("--jobs", type=int, choices=[1, 2, 3, 4], default=1)
    args = p.parse_args(argv)
    src = args.root / "source/office.pptx"
    label = load(args.root / "office.json")
    if args.action == "export":
        rendering(src, label, args.directory)
    else:
        if not args.out:
            p.error("Use --out for the scores file.")
        measure(src, label, args.directory, args.out, args.jobs)


if __name__ == "__main__":
    main(sys.argv[1:])
