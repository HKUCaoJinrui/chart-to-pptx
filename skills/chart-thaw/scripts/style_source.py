"""Read a PowerPoint theme or a native chart's visual settings, without its data."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys

from bridge import node
from package_io import (
    A,
    C,
    R,
    RID,
    NS,
    frame_id,
    read_package,
    relpath,
    require,
    slide_names,
    target,
    write_new,
    xml,
    MB,
)
from replace import ordinary

SKIP = {
    "strRef",
    "numRef",
    "numLit",
    "strLit",
    "f",
    "v",
    "t",
    "externalData",
    "extLst",
    "dPt",
    "multiLvlStrRef",
    "numCache",
    "strCache",
    "pt",
    "dataTable",
    "userShapes",
    "txBody",
    "fmtScheme",
    "objectDefaults",
    "extraClrSchemeLst",
    "font",
    "sp3d",
    "pictureOptions",
    "blipFill",
    "gradFill",
    "layout",
    "min",
    "max",
    "majorUnit",
    "minorUnit",
    "formatCode",
    "dLbl",
}
ATTRS = ("val", "typeface", "sz", "b", "w", "lastClr", "rot")


def reduced(root):
    count = 0

    def visit(part, level):
        nonlocal count
        count += 1
        require(count <= 12000 and level <= 60, "Style tree is too large.")
        ns, _, tag = part.tag.rpartition("}")
        if ns not in {"{" + A, "{" + C} or tag in SKIP:
            return None
        data = {"t": tag}
        for key in ATTRS:
            v = part.get(key)
            if v and len(v) <= 70:
                data[key] = v
        children = [record for item in part if (record := visit(item, level + 1))]
        if children:
            data["c"] = children
        return data

    return visit(root, 0)


def one_link(parts, path, kind):
    refs = xml(parts[relpath(path)])
    ids = [r.get("Id") for r in refs if r.get("Type") == R + "/" + kind]
    require(len(ids) == 1, "Could not identify the slide's " + kind + ".")
    return target(parts, path, ids[0], kind)


def reference_file(path):
    require(
        path.suffix.lower() == ".pptx"
        and path.is_file()
        and path.stat().st_size <= 120 * MB,
        "Use a local PPTX template up to 120 MiB.",
    )
    return read_package(path)


class StyleSource:
    def __init__(self, parts):
        self.parts = parts
        ordinary(parts)
        self.slides = slide_names(parts)
        require(len(self.slides) <= 300, "Use a template with at most 300 slides.")
        self.charts = []
        self.themes = {}
        self.used = {}
        for num, path in enumerate(self.slides, 1):
            doc = xml(parts[path])
            frames = doc.findall("p:cSld/p:spTree/p:graphicFrame", NS)
            for shape in frames:
                ref = shape.find("a:graphic/a:graphicData/c:chart", NS)
                if ref is None:
                    continue
                ident = frame_id(shape)
                if not ident or not re.fullmatch(r"[1-9][0-9]{0,9}", ident):
                    continue
                if (
                    sum(
                        1 for x in doc.findall(".//p:cNvPr", NS) if x.get("id") == ident
                    )
                    != 1
                ):
                    continue
                try:
                    linked = target(parts, path, ref.get(RID), "chart")
                    root = xml(parts[linked])
                except (KeyError, ValueError):
                    continue
                plot = root.find("c:chart/c:plotArea", NS)
                if plot is None:
                    continue
                types = [
                    el
                    for el in plot
                    if el.tag.startswith("{" + C + "}") and el.tag.endswith("Chart")
                ]
                if len(types) != 1:
                    continue
                chart = types[0]
                kind = None
                if chart.tag == "{" + C + "}barChart":
                    orientation = chart.find("c:barDir", NS)
                    kind = (
                        "bar"
                        if orientation is not None and orientation.get("val") == "bar"
                        else "column"
                    )
                if chart.tag == "{" + C + "}lineChart":
                    kind = "line"
                if chart.tag == "{" + C + "}scatterChart":
                    kind = "scatter"
                if kind:
                    self.charts.append((num, f"{num}:{ident}", kind, linked))
                    require(len(self.charts) <= 500, "Use a smaller template.")

    def theme(self, page):
        path = self.slides[page - 1]
        try:
            for kind in ("slideLayout", "slideMaster", "theme"):
                path = one_link(self.parts, path, kind)
        except (ValueError, KeyError):
            names = [
                k for k in self.parts if re.fullmatch("ppt/theme/theme[0-9]+[.]xml", k)
            ]
            require(
                len(names) == 1, "Could not resolve the theme for the requested slide."
            )
            path = names[0]
        if path not in self.themes:
            self.themes[path] = reduced(xml(self.parts[path]))
        return self.themes[path]

    def tree(self, kind, ref=None, page=1):
        require(1 <= page <= len(self.slides), "Check the reference slide number.")
        if ref == "theme":
            return {"reference": "theme", "theme": self.theme(page)}
        if ref:
            choices = [q for q in self.charts if q[1] == ref]
            require(
                len(choices) == 1,
                "Choose a unique top-level native chart using SLIDE:ID, or theme.",
            )
        else:
            choices = sorted(
                (q for q in self.charts if q[2] == kind),
                key=lambda q: (abs(q[0] - page), q[0]),
            )
        if not choices:
            return {"reference": "theme", "theme": self.theme(page)}
        n, key, _, path = choices[0]
        return {
            "theme": self.theme(n),
            "reference": key,
            "chart": reduced(xml(self.parts[path])),
        }

    def preset(self, kind, ref=None, page=1):
        data = self.tree(kind, ref, page)
        key = (data["reference"], page if data["reference"] == "theme" else 0)
        if key not in self.used:
            self.used[key] = json.loads(node("reference", data))
        return self.used[key]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("file", type=Path)
    p.add_argument(
        "--kind", choices=["bar", "column", "line", "scatter"], default="column"
    )
    p.add_argument("--reference", help="Use a particular SLIDE:ID or only the theme.")
    p.add_argument("--page", type=int, default=1)
    dest = p.add_mutually_exclusive_group()
    dest.add_argument("--out", type=Path)
    dest.add_argument("--tree", action="store_true", help=argparse.SUPPRESS)
    args = p.parse_args()
    ref = StyleSource(reference_file(args.file))
    out = (ref.tree if args.tree else ref.preset)(args.kind, args.reference, args.page)
    data = json.dumps(out, ensure_ascii=True, indent=2) + "\n"
    if args.out:
        write_new(args.out, data.encode("utf-8"), (".json",))
        print("Visual style saved. Reference", out["reference"])
    else:
        print(data, end="")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("Template:", str(e), file=sys.stderr)
        sys.exit(1)
