"""Review several chart pictures. Rebuild selected objects in one new PPTX.
Prepare a local plan first. Review the numbers and labels before applying it.
"""

from __future__ import annotations

import argparse
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys

from audit import audit
from bridge import image_png, node
from package_io import (
    MB,
    read_package,
    pack,
    require,
    slide_at,
    slide_names,
    write_new,
    xml,
    NS,
    relpath,
)
from replace import inventory, ordinary, picture, swap, eligible


def digest(raw):
    return sha256(raw).hexdigest()


def prepare(
    parts,
    stamp,
    targets=None,
    windows_labels=None,
    style="faithful",
    template=None,
    reference=None,
):
    require(
        style in ("faithful", "polished", "template"),
        "Choose faithful, polished or template.",
    )
    require(
        style == "template" or not (template or reference),
        "Use --style template with a reference.",
    )
    if style == "template":
        from style_source import StyleSource, reference_file

        source = StyleSource(reference_file(template) if template else parts)
    if targets:
        require(len(set(targets)) == len(targets), "Choose each picture once.")
    rows = inventory(parts)
    pictures = [r for r in rows if r["kind"] == "picture"]
    skipped_nested = sum(
        len(xml(parts[path]).findall(".//p:grpSp//p:pic", NS))
        for path in slide_names(parts)
    )
    results = []
    cache = {}
    for item in pictures:
        number = item["slide"]
        ident = item["id"]
        key = f"{number}:{ident}"
        if targets and key not in targets:
            continue
        row = {
            "object": key,
            "slide": number,
            "id": ident,
            "pictureSHA256": item.get("sha256"),
        }
        results.append(row)
        if item.get("skip"):
            row.update(status="skipped", reason=item["skip"])
            continue
        _, name = picture(parts, slide_at(parts, number), ident)
        fingerprint = item["sha256"]
        if fingerprint not in cache:
            try:
                if len(cache) >= 100:
                    raise ValueError(
                        "Use --select to inspect more pictures in a second pass."
                    )
                raw = parts[name]
                png = image_png(raw)
                spec = json.loads(node("picture", png))
                if windows_labels:
                    from win_labels import add_names

                    add_names(spec, png, windows_labels)
                cache[fingerprint] = spec
            except (OSError, ValueError) as error:
                cache[fingerprint] = str(error)
        result = cache[fingerprint]
        if isinstance(result, str):
            row.update(status="manual", reason=result)
            continue
        spec = {
            **deepcopy(result),
            "title": f"Chart on slide {number}",
            "source": f"Slide {number}, picture {ident} · image estimates",
        }
        spec["style"]["mode"] = style
        if style == "template":
            spec["style"]["template"] = source.preset(
                spec["kind"], reference, 1 if template else number
            )
        row.update(status="review", titleOnSlide=False, draft=spec)
    if targets:
        require(
            {r["object"] for r in results} == set(targets),
            "One or more selections are not top-level pictures.",
        )
    return {
        "format": "chart-thaw/review-1",
        "deckSHA256": stamp,
        "slides": len(slide_names(parts)),
        "nativeChartsLeftAlone": len(rows) - len(pictures),
        "nestedPicturesLeftAlone": skipped_nested,
        "totalTopLevelPictures": len(pictures),
        "items": results,
    }


def revised(spec):
    require(isinstance(spec, dict), "A selected chart needs a draft.")
    scan = spec.get("scan", {})
    require(
        isinstance(scan, dict) and isinstance(scan.get("auto"), dict),
        "Keep the automatic scan in the reviewed draft.",
    )
    if "auto" in scan:
        for j, s in enumerate(spec["series"]):
            require(len(s["values"]) == len(s["origins"]), "Check each cell origin.")
            for i, v in enumerate(s["values"]):
                old = scan["traces"][j][i].get("measured")
                if v is None:
                    s["origins"][i] = "missing"
                elif s["origins"][i] == "missing" or (
                    s["origins"][i] == "estimate" and v != old
                ):
                    s["origins"][i] = "manual"
    return spec


def apply_plan(parts, stamp, plan, keys, all_reviewed):
    require(
        plan.get("format") == "chart-thaw/review-1" and plan.get("deckSHA256") == stamp,
        "Review belongs to a different deck. Prepare it again.",
    )
    available = {r["object"]: r for r in plan["items"]}
    require(len(available) == len(plan["items"]), "Duplicate picture ID in plan.")
    if all_reviewed:
        keys = [k for k, r in available.items() if r.get("status") == "review"]
    require(
        keys
        and len(set(keys)) == len(keys) <= 100
        and all(k in available for k in keys),
        "Select 1–100 different picture IDs from this review.",
    )
    reviewed = {}
    current = parts
    expected_changes = {"[Content_Types].xml"}
    for key in keys:
        row = available[key]
        slide = int(row["slide"])
        ident = str(row["id"])
        require(
            f"{slide}:{ident}" == key and row.get("status") == "review",
            "Select only pictures marked for review.",
        )
        path = slide_at(parts, slide)
        pic, media = picture(parts, path, ident)
        require(
            row["pictureSHA256"] == digest(parts[media]),
            "Picture changed. Inspect the deck again.",
        )
        spec = revised(row.get("draft"))
        if spec.get("scan", {}).get("auto"):
            require(
                spec["scan"].get("sha256") == digest(image_png(parts[media])),
                "Wrong scan for selected picture.",
            )
        _, extent = eligible(xml(parts[path]), pic, ident)
        w, h = [int(extent.get(k)) / 12700 for k in ("cx", "cy")]
        donor = read_package(
            node(
                "fitted",
                {
                    "spec": spec,
                    "width": w,
                    "height": h,
                    "caption": 36 if row.get("titleOnSlide") else 18,
                },
            )
        )
        current, _ = swap(
            current,
            donor,
            slide,
            ident,
            row["pictureSHA256"],
            row.get("titleOnSlide", False),
        )
        expected_changes.update([path, relpath(path)])
        reviewed[key] = (slide, ident, spec)
    packed = pack(current)
    require(len(packed) <= 120 * MB, "Deck copy exceeds 120 MiB. Select fewer charts.")
    final = read_package(packed)
    changed = {p for p in parts if final.get(p) != parts[p]}
    require(
        changed == expected_changes and len(final) == len(parts) + 3 * len(keys),
        "Unexpected change to a neighboring part.",
    )
    checks = {
        key: audit(final, slide, ident, spec)
        for key, (slide, ident, spec) in reviewed.items()
    }
    return packed, {
        "updated": checks,
        "unchangedOriginalParts": len(parts) - len(changed),
        "changedOriginalParts": sorted(changed),
        "sha256": digest(packed),
        "notice": "The copy retains original images, notes and other links. Inspect before sharing.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="task", required=True)
    for action in ["prepare", "apply"]:
        p = sub.add_parser(action)
        p.add_argument("deck", type=Path)
        p.add_argument("--out", required=True, type=Path)
        if action == "apply":
            p.add_argument("--plan", required=True, type=Path)
            g = p.add_mutually_exclusive_group(required=True)
            g.add_argument(
                "--all-reviewed",
                action="store_true",
                help="Apply all drafts after reviewing the plan.",
            )
            g.add_argument("--select", nargs="+", metavar="SLIDE:ID")
        else:
            p.add_argument("--select", nargs="+", metavar="SLIDE:ID")
            p.add_argument(
                "--style",
                choices=["faithful", "polished", "template"],
                default="faithful",
            )
            p.add_argument(
                "--template",
                type=Path,
                help="Use a separate reference PPTX instead of this deck.",
            )
            p.add_argument(
                "--reference", help="Choose one top-level chart SLIDE:ID, or theme."
            )
            p.add_argument(
                "--windows-labels",
                help="Optional installed Windows OCR language, for category names only.",
            )
    args = parser.parse_args()
    require(
        args.deck.suffix.lower() == ".pptx" and args.deck.stat().st_size <= 120 * MB,
        "Use a .pptx up to 120 MiB.",
    )
    require(not args.out.exists(), "Choose a fresh output name.")
    raw = args.deck.read_bytes()
    stamp = digest(raw)
    parts = read_package(raw)
    ordinary(parts)
    if args.task == "prepare":
        plan = prepare(
            parts,
            stamp,
            args.select,
            args.windows_labels,
            args.style,
            args.template,
            args.reference,
        )
        data = json.dumps(plan, ensure_ascii=False, indent=2, allow_nan=False).encode(
            "utf8"
        )
        require(len(data) <= 20 * MB, "Use --select to make a smaller plan.")
        write_new(args.out, data, (".json",))
        report = {
            "counts": dict(Counter(p["status"] for p in plan["items"])),
            "review": [r["object"] for r in plan["items"] if r["status"] == "review"],
            "nativeChartsLeftAlone": plan["nativeChartsLeftAlone"],
            "nestedPicturesLeftAlone": plan["nestedPicturesLeftAlone"],
            "next": "Compare draft values, names, units and category counts with the original. Edit the plan as needed.",
        }
    else:
        require(args.plan.stat().st_size <= 20 * MB, "Review file exceeds 20 MiB.")
        plan = json.loads(args.plan.read_text("utf-8-sig"))
        data, report = apply_plan(parts, stamp, plan, args.select, args.all_reviewed)
        write_new(args.out, data, (".pptx",))
    print(json.dumps({"path": str(args.out), **report}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ChartThaw:", str(exc), file=sys.stderr)
        sys.exit(1)
