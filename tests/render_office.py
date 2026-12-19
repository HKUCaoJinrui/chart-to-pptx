"""Render trusted, self-contained local test outputs in Windows PowerPoint.
The caller supplies explicit files and a fresh output directory. No saved changes.
"""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import sleep

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "skills/chart-thaw/scripts"))
from package_io import read_package, xml, require, slide_names, NS  # noqa: E402
from replace import ordinary  # noqa: E402


def verify(slide):
    deck = read_package(slide)
    ordinary(deck)

    def safe(parts):
        for name, content in parts.items():
            if name.endswith(".rels"):
                require(
                    all(
                        n.get("TargetMode", "Internal") == "Internal"
                        for n in xml(content)
                    ),
                    "Use a self-contained test deck.",
                )
            if name.startswith("ppt/embeddings/"):
                require(name.endswith(".xlsx"), "Unexpected embedded file.")
                book = read_package(content)
                ordinary(book)
                safe(book)
            if name.lower().endswith(".bin"):
                require(
                    sha256(content).hexdigest()
                    == "d7768f87e07d29634782e448ece1cddd05a52b9499254222b1190bc8f6dc579e",
                    "Skip binary payloads.",
                )

    safe(deck)
    for page in slide_names(deck):
        require(not xml(deck[page]).findall(".//p:oleObj", NS), "Skip OLE objects.")
    return sha256(slide.read_bytes()).hexdigest()


def checked_value(fn):
    try:
        return round(float(fn()), 5)
    except Exception:
        return None


def examine(shape, details):
    result = {
        "left": shape.Left,
        "top": shape.Top,
        "width": shape.Width,
        "height": shape.Height,
    }
    if not details:
        return result
    chart = shape.Chart
    area = chart.PlotArea
    for attr in ("InsideLeft", "InsideTop", "InsideWidth", "InsideHeight"):
        result[attr] = checked_value(lambda: getattr(area, attr))
    for key, kind in [("category", 1), ("value", 2)]:
        try:
            axis = chart.Axes(kind)
            info = {}
            if key == "value":
                for attr in ["MinimumScale", "MaximumScale", "MajorUnit"]:
                    info[attr] = checked_value(lambda: getattr(axis, attr))
            info["pointSize"] = checked_value(lambda: axis.TickLabels.Font.Size)
            info["family"] = str(axis.TickLabels.Font.Name)
            result[key] = info
        except Exception:
            pass
    return result


def main():
    import win32com.client as com

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("files", type=Path, nargs="+")
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--detail", action="store_true")
    parser.add_argument(
        "--sizes",
        type=Path,
        help="Optional JSON mapping PPTX stems to [width, height].",
    )
    args = parser.parse_args()
    out = args.out.resolve()
    sources = [p.resolve() for p in args.files]
    require(
        len(set(p.stem.casefold() for p in sources)) == len(sources),
        "Choose distinct file names.",
    )
    require(
        all(p.suffix.lower() == ".pptx" for p in sources),
        "Use trusted test presentations only.",
    )
    original = {p: verify(p) for p in sources}
    sizes = json.loads(args.sizes.read_bytes()) if args.sizes else {}
    out.mkdir(exist_ok=False)
    app = com.Dispatch("PowerPoint.Application")
    results = {"office": str(app.Version) + " / " + str(app.Build), "slides": []}
    for num, src in enumerate(sources):
        deck = app.Presentations.Open(str(src), -1, 0, 0)
        try:
            w, h = deck.PageSetup.SlideWidth, deck.PageSetup.SlideHeight
            width, height = sizes.get(src.stem, (args.width, round(args.width * h / w)))
            require(0 < width <= 4400 and 0 < height <= 4400, "Use a smaller image.")
            for i in range(1, deck.Slides.Count + 1):
                slide = deck.Slides(i)
                image = out / (src.stem + "-" + str(i) + ".png")
                slide.Export(str(image), "PNG", width, height)
                charts = [
                    examine(shape, args.detail)
                    for shape in slide.Shapes
                    if shape.HasChart
                ]
                results["slides"].append(
                    dict(
                        file=src.name,
                        sha256=original[src],
                        slide=i,
                        points=[w, h],
                        pixels=[width, height],
                        charts=charts,
                        png=image.name,
                        digest=sha256(image.read_bytes()).hexdigest(),
                    )
                )
        finally:
            deck.Close()
        require(
            sha256(src.read_bytes()).hexdigest() == original[src], "Source changed."
        )
        if (num + 1) % 12 == 0:
            print("Rendered", num + 1, "files", flush=True)
            sleep(0.05)
    with (out / "renders.json").open("x", encoding="utf8") as f:
        json.dump(results, f, indent=2)
    print(
        "PowerPoint",
        results["office"],
        "slides",
        len(results["slides"]),
        "all inputs unchanged.",
    )


if __name__ == "__main__":
    main()
