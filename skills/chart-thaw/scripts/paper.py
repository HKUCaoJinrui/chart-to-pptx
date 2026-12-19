"""Crop a figure from a local PDF, or create a standalone visual picker.
Requires pypdfium2 and Pillow. Rendered pixels stay local.
"""

from __future__ import annotations

import argparse
import base64
from hashlib import sha256
import io
import json
import math
from pathlib import Path
import sys

from bridge import node
from package_io import require, MB, write_new


def figure_boxes(raw, pagenum):
    """Image placement hints. Always render the visible page crop."""
    try:
        import pypdfium2 as pdfium
    except ImportError as error:
        raise ValueError("Install pypdfium2 or use a screenshot.") from error
    results = []
    with pdfium.PdfDocument(raw) as doc:
        require(
            pagenum is None or 1 <= pagenum <= len(doc), "Page number out of range."
        )
        require(
            pagenum is not None or len(doc) <= 300,
            "Choose a page for documents longer than 300 pages.",
        )
        for n in [pagenum] if pagenum is not None else range(1, len(doc) + 1):
            page = doc[n - 1]
            try:
                if page.get_rotation() != 0:
                    continue
                x0, y0, x1, y1 = page.get_bbox()
                width, height = x1 - x0, y1 - y0
                count = 0
                for image in page.get_objects(
                    filter=[pdfium.raw.FPDF_PAGEOBJ_IMAGE], max_depth=5
                ):
                    bounds = image.get_bounds()
                    parent = getattr(image, "container", None)
                    if image.level and not parent:
                        continue
                    while parent:
                        bounds = parent.get_matrix().on_rect(*bounds)
                        parent = getattr(parent, "container", None)
                    left, bottom, right, top = bounds
                    region = [
                        max(0, (left - x0) / width),
                        max(0, (y1 - top) / height),
                        min(1, (right - x0) / width),
                        min(1, (y1 - bottom) / height),
                    ]
                    if region[2] - region[0] < 0.07 or region[3] - region[1] < 0.04:
                        continue
                    count += 1
                    results.append(
                        dict(page=n, image=count, box=[round(z, 7) for z in region])
                    )
                    require(len(results) <= 2000, "Too many images. Specify one page.")
            finally:
                page.close()
    return results


def crop_page(raw, page_number, box, dpi):
    try:
        import pypdfium2 as pdfium
        import PIL.Image  # noqa: F401 - required by bitmap.to_pil()
    except ImportError as error:
        raise ValueError(
            "PDF input needs pypdfium2 and Pillow. You can also paste a page screenshot into the offline editor."
        ) from error
    x_left, t, r, b = box
    require(
        0 <= x_left < r <= 1 and 0 <= t < b <= 1,
        "Give --box left top right bottom as fractions of the visible page, each from 0 to 1.",
    )
    require(72 <= dpi <= 600, "Use a DPI value between 72 and 600.")
    with pdfium.PdfDocument(raw) as doc:
        require(
            1 <= page_number <= len(doc),
            f"Choose one of the {len(doc)} pages, starting with page 1.",
        )
        page = doc[page_number - 1]
        try:
            pw, ph = page.get_size()
            factor = dpi / 72
            require(0 < pw <= 18000 and 0 < ph <= 18000, "Unsupported page dimensions.")
            width = math.ceil(pw * (r - x_left) * factor)
            height = math.ceil(ph * (b - t) * factor)
            require(
                min(width, height) >= 24
                and max(width, height) <= 11990
                and (width + 2) * (height + 2) <= 16_000_000,
                "Choose a smaller area or a different resolution. The editor accepts up to 16 megapixels.",
            )
            clip = (x_left * pw, (1 - b) * ph, (1 - r) * pw, t * ph)
            bitmap = page.render(
                scale=factor, crop=clip, may_draw_forms=False, draw_annots=False
            )
            try:
                pic = bitmap.to_pil().convert("RGB")
                data = io.BytesIO()
                pic.save(data, "PNG")
                png = data.getvalue()
                size = list(pic.size)
            finally:
                bitmap.close()
        finally:
            page.close()
    require(len(png) <= 32 * MB, "Use a smaller crop or lower DPI.")
    info = {
        "page": page_number,
        "box": list(box),
        "boxUnits": "fractions, left top right bottom from top left",
        "dpi": dpi,
        "renderedSize": size,
        "pdfSHA256": sha256(raw).hexdigest(),
    }
    return png, info


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("pdf", type=Path)
    p.add_argument("--page", type=int, help="One-based page number.")
    pick = p.add_mutually_exclusive_group()
    pick.add_argument(
        "--list-images",
        action="store_true",
        help="List placements of larger images in a PDF or a page.",
    )
    pick.add_argument(
        "--image",
        type=int,
        help="Render a placement from --list-images, numbered within its page.",
    )
    pick.add_argument(
        "--box",
        type=float,
        nargs=4,
        metavar=("LEFT", "TOP", "RIGHT", "BOTTOM"),
        help="Fractions between zero and one, from the top left.",
    )
    names = p.add_mutually_exclusive_group()
    names.add_argument(
        "--text-labels",
        action="store_true",
        help="Use matching selectable PDF category names in JSON. Review them against the image.",
    )
    names.add_argument(
        "--windows-labels",
        help="Optional local Windows OCR language for category names in JSON.",
    )
    p.add_argument("--dpi", default=180, type=int)
    p.add_argument("--title", default="Selected figure")
    p.add_argument(
        "--source", help="Citation or figure label. The page number is added."
    )
    p.add_argument(
        "--out",
        type=Path,
        help="Create a .html picker, .png image or .json automatic reading.",
    )
    p.add_argument(
        "--png",
        type=Path,
        help="Optional matching PNG alongside an automatic .json reading.",
    )
    args = p.parse_args()
    require(
        args.pdf.is_file()
        and args.pdf.suffix.lower() == ".pdf"
        and args.pdf.stat().st_size <= 120 * MB,
        "Use a local PDF up to 120 MiB.",
    )
    raw = args.pdf.read_bytes()
    if args.list_images:
        require(
            not args.out
            and not args.png
            and not args.text_labels
            and not args.windows_labels,
            "List mode only prints a JSON inventory.",
        )
        print(
            json.dumps(
                dict(
                    images=figure_boxes(raw, args.page),
                    notice="Image placements only. Vector figures, small images, deeply nested images and rotated pages may be absent. Check the page before selecting.",
                ),
                indent=2,
            )
        )
        return
    require(
        args.page is not None and args.out is not None,
        "Specify --page and --out, or use --list-images.",
    )
    if args.image is not None:
        areas = figure_boxes(raw, args.page)
        require(
            1 <= args.image <= len(areas),
            "No such placement. Try --list-images, render the page, or use --box.",
        )
        args.box = areas[args.image - 1]["box"]
    ext = args.out.suffix.lower()
    require(ext in (".json", ".png", ".html"), "Choose a fresh HTML, PNG or JSON path.")
    require(
        not (args.text_labels or args.windows_labels) or ext == ".json",
        "Use label options with JSON output only.",
    )
    require(not args.out.exists(), "Output exists. Choose a fresh name.")
    require(
        args.png is None
        or (
            ext == ".json"
            and args.png.suffix.lower() == ".png"
            and not args.png.exists()
            and args.png.parent.is_dir()
        ),
        "Use --png with JSON and a new .png filename.",
    )
    require(
        1 <= len(args.title.strip()) <= 96 and all(ord(c) >= 32 for c in args.title),
        "Use a title of 1–96 characters.",
    )
    citation = (args.source or "PDF figure").strip() + f", p. {args.page}"
    require(
        len(citation) <= 150 and all(ord(c) >= 32 for c in citation),
        "Shorten the source to one line including the page.",
    )
    png, info = crop_page(raw, args.page, args.box or (0, 0, 1, 1), args.dpi)
    result = {
        "path": str(args.out),
        "page": args.page,
        "renderedSize": info["renderedSize"],
        "box": info["box"],
    }
    if ext == ".html":
        data = node(
            "paper",
            {
                "paper": {"name": args.title, "citation": citation, "pdf": info},
                "image": base64.b64encode(png).decode("ascii"),
            },
        )
        result["notice"] = (
            "The picker embeds the entire rendered region. Keep it private. Saved chart reviews omit original pixels by default."
        )
    elif ext == ".json":
        spec = json.loads(node("picture", png))
        spec.update(title=args.title, source=citation)
        if args.text_labels:
            from pdf_names import category_text

            meta = spec["scan"]["auto"]
            matches = (
                {}
                if meta.get("angle")
                else category_text(raw, info, png, meta.get("labelBoxes"))
            )
            for i, label in matches.items():
                spec["labels"][i] = label
            info["textLabelIndices"] = sorted(matches)
            result["pdfTextLabels"] = len(matches)
        if args.windows_labels:
            from win_labels import add_names

            result["windowsLabels"] = add_names(spec, png, args.windows_labels)
        spec["scan"]["paper"] = info
        data = json.dumps(spec, ensure_ascii=False, indent=2).encode("utf-8")
        result.update(
            labels=spec["labels"],
            series=[x["values"] for x in spec["series"]],
            notice="These are estimates. Check panel, axes, units, categories and labels before use.",
        )
        if args.png:
            write_new(args.png, png, (".png",))
    else:
        data = png
    write_new(args.out, data, (ext,))
    result["sha256"] = sha256(data).hexdigest()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ChartThaw:", str(exc), file=sys.stderr)
        sys.exit(1)
