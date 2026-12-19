"""Small, bounded readers for the Office parts ChartThaw needs. No extraction to disk."""

from __future__ import annotations

import io
import posixpath
import re
import zipfile
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET
from xml.dom import minidom

P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
C = "http://schemas.openxmlformats.org/drawingml/2006/chart"
S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL = "http://schemas.openxmlformats.org/package/2006/relationships"
TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
NS = {"p": P, "a": A, "c": C, "s": S, "r": R}
RID = "{%s}id" % R
MB = 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_part(name):
    require(
        name
        and not name.startswith(("/", "\\"))
        and "\\" not in name
        and ":" not in name
        and all(x not in (".", "..", "") for x in name.split("/")),
        "Unsafe or noncanonical Office part name.",
    )


def xml_bytes(data):
    require(0 < len(data) <= 16 * MB, "XML part outside supported size.")
    require(
        b"\0" not in data
        and b"<!DOCTYPE" not in data.upper()
        and b"<!ENTITY" not in data.upper(),
        "Use ordinary UTF-8 Office XML without document types.",
    )
    data.decode("utf-8-sig")
    return data


def xml(data):
    return ET.fromstring(xml_bytes(data))


def dom(data):
    return minidom.parseString(xml_bytes(data))


def read_package(src, *, limit_mb=200):
    if isinstance(src, (str, Path)):
        require(
            Path(src).is_file() and Path(src).stat().st_size <= 120 * MB,
            "Expected an Office file up to 120 MiB.",
        )
    else:
        src = io.BytesIO(src)
    with zipfile.ZipFile(src) as archive:
        infos = archive.infolist()
        require(
            len(infos) <= 4000 and sum(p.file_size for p in infos) <= limit_mb * MB,
            f"Too many parts or over {limit_mb} MiB unpacked.",
        )
        table = {}
        folded = set()
        for item in infos:
            if item.is_dir():
                continue
            name = item.filename
            check_part(name)
            require(
                name.casefold() not in folded and not (item.flag_bits & 1),
                "Duplicate or protected Office part.",
            )
            require(
                item.file_size <= 60 * MB and item.compress_type in (0, 8),
                "Unsupported or oversized ZIP member.",
            )
            folded.add(name.casefold())
            table[name] = archive.read(item)
    require("[Content_Types].xml" in table, "Not an Office document.")
    return table


def pack(parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, data in parts.items():
            info = zipfile.ZipInfo(path)
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    return out.getvalue()


def write_new(path, data, suffix):
    require(
        path is not None and Path(path).suffix.lower() in suffix,
        "Use an output ending in " + " or ".join(suffix),
    )
    with Path(path).open("xb") as out:
        out.write(data)


def relpath(part):
    folder, file = posixpath.split(part)
    return posixpath.join(folder, "_rels", file + ".rels")


def target(parts, part, rid, kind):
    entries = xml(parts[relpath(part)])
    matches = [e for e in entries if e.get("Id") == rid]
    require(rid and len(matches) == 1, f"Missing or duplicate {kind} relationship.")
    item = matches[0]
    require(
        item.get("Type") == R + "/" + kind
        and item.get("TargetMode", "Internal") == "Internal",
        f"Only embedded {kind} parts are supported.",
    )
    raw = unquote(item.attrib["Target"])
    require(not re.search(r"[:\\?#\0]", raw), "Unexpected relationship path.")
    name = posixpath.normpath(posixpath.join(posixpath.dirname(part), raw)).lstrip("/")
    check_part(name)
    require(name in parts, f"Missing {kind} part.")
    return name


def slide_names(parts):
    doc = xml(parts["ppt/presentation.xml"])
    ids = doc.findall("p:sldIdLst/p:sldId", NS)
    require(ids, "No slides in this presentation.")
    return [target(parts, "ppt/presentation.xml", s.get(RID), "slide") for s in ids]


def slide_at(parts, number):
    names = slide_names(parts)
    require(1 <= number <= len(names), f"Choose slide 1–{len(names)}.")
    return names[number - 1]


def frame_id(node):
    p = node.find("./*/p:cNvPr", NS)
    return p.get("id") if p is not None else None


def existing_chart(parts, number=1, object_id=None):
    slide = slide_at(parts, number)
    root = xml(parts[slide])
    matches = []
    for frame in root.findall("./p:cSld/p:spTree/p:graphicFrame", NS):
        c = frame.find("a:graphic/a:graphicData/c:chart", NS)
        if c is not None and (object_id is None or frame_id(frame) == str(object_id)):
            matches.append((frame, target(parts, slide, c.get(RID), "chart")))
    require(
        len(matches) == 1,
        "Select one top-level chart with --slide and, if needed, --id.",
    )
    shape_id = frame_id(matches[0][0])
    require(
        shape_id
        and sum(e.get("id") == shape_id for e in root.findall(".//p:cNvPr", NS)) == 1,
        "Ambiguous chart object ID.",
    )
    return matches[0]
