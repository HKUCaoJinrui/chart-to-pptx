"""Read a chart's saved values. Never resolve or open a linked workbook."""

from __future__ import annotations

from base64 import b64decode
import hashlib
import json
import os
from pathlib import Path
import posixpath
import subprocess
from urllib.parse import unquote
from xml.dom import Node

from audit import audit
from static_cells import static_tables
from package_io import (
    A,
    C,
    R,
    RID,
    REL,
    TYPES,
    NS,
    dom,
    existing_chart,
    pack,
    read_package,
    relpath,
    require,
    slide_at,
    slide_names,
    target,
    xml,
)
from replace import new_element, ordinary, serialize, single_child


def tree_view(root, local=False):
    # Pass only display values and possible local ranges. No external file
    # references or arbitrary document attributes are needed by the parser.
    counter = 0

    def visit(node, depth=0):
        nonlocal counter
        counter += 1
        require(depth <= 96 and counter <= 85000, "Chart is too large to read.")
        uri, sep, tag = node.tag.partition("}")
        prefix = {"{" + C: "c", "{" + A: "a"}.get(uri, "other")
        data = {"t": prefix + ":" + (tag if sep else uri)}
        if node.get("val") is not None:
            data["a"] = node.get("val")
        if node.get("idx") is not None:
            data["i"] = node.get("idx")
        if data["t"] in {"a:t", "c:v", "c:formatCode"}:
            data["v"] = node.text or ""
        if (
            local
            and data["t"] == "c:f"
            and node.text
            and len(node.text) <= 140
            and not any(x in node.text for x in "[]/\\?()*")
        ):
            data["v"] = node.text
        if len(node):
            data["c"] = [visit(n, depth + 1) for n in node]
        return data

    return visit(root)


def book_state(parts, path):
    chart = xml(parts[path])
    links = chart.findall("c:externalData", NS)
    if len(links) > 1:
        return "ambiguous"
    ident = links[0].get(RID) if links else None
    if not ident or relpath(path) not in parts:
        return "missing"
    entries = [node for node in xml(parts[relpath(path)]) if node.get("Id") == ident]
    if not entries:
        return "missing"
    if len(entries) != 1 or entries[0].get("Type") not in (
        R + "/package",
        R + "/oleObject",
    ):
        return "ambiguous"
    if entries[0].get("TargetMode") == "External":
        return "linked"
    if entries[0].get("Type") != R + "/package":
        return "ambiguous"
    raw = unquote(entries[0].get("Target", ""))
    if raw and not any(c in raw for c in ":\\?#"):
        name = posixpath.normpath(posixpath.join(posixpath.dirname(path), raw)).lstrip(
            "/"
        )
        if (
            name.startswith("ppt/embeddings/")
            and name.lower().endswith(".xlsx")
            and name not in parts
        ):
            return "missing"
    try:
        target(parts, path, ident, "package")
    except (KeyError, ValueError):
        return "ambiguous"
    return "embedded"


def read_snapshot(parts, slide, object_id, prefer_cells=False, include_report=False):
    frame, path = existing_chart(parts, slide, object_id)
    nv = frame.find("p:nvGraphicFramePr/p:cNvPr", NS)
    state = book_state(parts, path)
    tables = static_tables(parts, path) if state == "embedded" else None
    if (
        tables
        and len(json.dumps(tables, ensure_ascii=False).encode()) > 6 * 1024 * 1024
    ):
        tables = []
    raw = json.dumps(
        {
            "tree": tree_view(xml(parts[path]), bool(tables)),
            "tables": tables,
            "preferCells": prefer_cells,
            "includeReport": include_report,
            "meta": {
                "slide": slide,
                "id": object_id,
                "title": nv.get("name", "") if nv is not None else "",
            },
        },
        ensure_ascii=False,
    ).encode()
    require(len(raw) <= 12 * 1024 * 1024, "Chart exceeds the snapshot limit.")
    try:
        result = subprocess.run(
            ["node", str(Path(__file__).with_name("snapshot-cli.mjs"))],
            input=raw,
            capture_output=True,
            timeout=40,
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired) as error:
        raise ValueError(
            "Reading saved values requires Node.js 20+ on PATH."
        ) from error
    require(
        result.returncode == 0, result.stderr.decode("utf8", "replace").strip()[:400]
    )
    data = json.loads(result.stdout)
    donor = read_package(b64decode(data.pop("donor"), validate=True))
    audit(donor, expected=data["spec"])
    return path, state, data, donor


def direct(parent, ns, local):
    return [
        e
        for e in parent.childNodes
        if e.nodeType == Node.ELEMENT_NODE
        and e.namespaceURI == ns
        and e.localName == local
    ]


def replace_series(doc, donor, rid):
    source = doc.documentElement
    old = list(source.getElementsByTagNameNS(C, "ser"))
    fresh = list(donor.getElementsByTagNameNS(C, "ser"))
    require(len(old) == len(fresh) > 0, "Chart series count changed.")
    for current, generated in zip(old, fresh):
        for tag in ("tx", "cat", "val", "xVal", "yVal"):
            entries = direct(generated, C, tag)
            if not entries:
                continue
            new = doc.importNode(entries[0], True)
            new.setAttribute("xmlns:c", C)
            was = direct(current, C, tag)
            if was:
                prior = was[0].getElementsByTagNameNS(C, "formatCode")
                new_format = new.getElementsByTagNameNS(C, "formatCode")
                if prior and new_format:
                    replacement = new_format[0]
                    for item in list(replacement.childNodes):
                        replacement.removeChild(item)
                    replacement.appendChild(
                        doc.createTextNode(
                            "".join(
                                item.data
                                for item in prior[0].childNodes
                                if item.nodeType
                                in (Node.TEXT_NODE, Node.CDATA_SECTION_NODE)
                            )
                        )
                    )
                current.replaceChild(new, was[0])
            else:
                require(tag == "tx", "Missing chart range.")
                current.insertBefore(new, single_child(current, C, "order").nextSibling)
    for ref in direct(source, C, "externalData"):
        source.removeChild(ref)
    binding = doc.createElementNS(C, "c:externalData")
    binding.setAttribute("xmlns:c", C)
    binding.setAttribute("xmlns:r", R)
    binding.setAttributeNS(R, "r:id", rid)
    new_element(binding, C, "autoUpdate", val="0")
    after = next(
        (
            n
            for n in source.childNodes
            if n.nodeType == Node.ELEMENT_NODE
            and n.namespaceURI == C
            and n.localName in ("printSettings", "userShapes", "extLst")
        ),
        None,
    )
    source.insertBefore(binding, after)
    return serialize(doc)


def ensure_single_owner(parts, chart_part, selected):
    owners = []
    for slide in slide_names(parts):
        for q in xml(parts[slide]).findall(".//c:chart", NS):
            if target(parts, slide, q.get(RID), "chart") == chart_part:
                owners.append(slide)
    require(
        owners == [selected], "This chart part is shared. Export the values separately."
    )


def repair(parts, path, slide, object_id, state, info, donor):
    ordinary(parts)
    require(
        state in ("missing", "linked"),
        "Keep the existing workbook. Export a separate copy of the saved values with --xlsx.",
    )
    require(not info["blocks"], " ".join(info["blocks"]))
    selected = slide_at(parts, slide)
    ensure_single_owner(parts, path, selected)
    require(
        posixpath.dirname(path) == "ppt/charts", "Use a standard PowerPoint chart part."
    )
    chart = dom(parts[path])
    rel = relpath(path)
    relationships = dom(parts.get(rel, f'<Relationships xmlns="{REL}"/>'.encode()))
    links = relationships.documentElement
    old = direct(chart.documentElement, C, "externalData")
    old_id = old[0].getAttributeNS(R, "id") if old else ""
    ids = set()
    for ref in direct(links, REL, "Relationship"):
        rid = ref.getAttribute("Id")
        require(rid and rid not in ids, "Ambiguous chart relationship.")
        ids.add(rid)
        if rid == old_id:
            require(
                ref.getAttribute("Type") in (R + "/package", R + "/oleObject"),
                "Unknown workbook link.",
            )
            links.removeChild(ref)
        else:
            require(
                ref.getAttribute("TargetMode") != "External"
                and ref.getAttribute("Type") not in (R + "/package", R + "/oleObject"),
                "This chart has another workbook or an external dependency. Export the values separately.",
            )
    rid = next(
        "rId" + str(i) for i in range(1, len(ids) + 2) if "rId" + str(i) not in ids
    )
    types = dom(parts["[Content_Types].xml"])
    taken = {s.casefold() for s in parts}
    taken.update(
        e.getAttribute("PartName").lstrip("/").casefold()
        for e in direct(types.documentElement, TYPES, "Override")
    )
    book = next(
        f"ppt/embeddings/Recovered{i}.xlsx"
        for i in range(1, len(taken) + 2)
        if f"ppt/embeddings/recovered{i}.xlsx" not in taken
    )
    new_element(
        links,
        REL,
        "Relationship",
        Id=rid,
        Type=R + "/package",
        Target="../embeddings/" + posixpath.basename(book),
    )
    new_element(
        types.documentElement,
        TYPES,
        "Override",
        PartName="/" + book,
        ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    result = dict(parts)
    result[book] = donor["ppt/embeddings/Data.xlsx"]
    result[rel] = serialize(relationships)
    result["[Content_Types].xml"] = serialize(types)
    result[path] = replace_series(chart, dom(donor["ppt/charts/chart1.xml"]), rid)
    audit(result, slide, object_id, info["spec"])
    changed = sorted(n for n, b in parts.items() if b != result[n])
    require(
        set(changed) <= {path, rel, "[Content_Types].xml"}, "Unexpected slide change."
    )
    raw = pack(result)
    audit(read_package(raw), slide, object_id, info["spec"])
    return raw, dict(
        changed=changed,
        added=sorted(set(result) - set(parts)),
        allSlideXMLUnchanged=True,
    )


def recover(parts, args):
    require(
        any((args.out, args.xlsx, args.json)),
        "Choose --out, --xlsx or --json for recovery.",
    )
    path, state, data, donor = read_snapshot(parts, args.slide, args.id, args.cells)
    report = {
        "slide": args.slide,
        "id": args.id,
        "basis": data["basis"],
        "cellsChecked": data.get("cellsChecked", False) or data.get("differs", False),
        "discrepancy": data.get("differs", False),
        "notice": "The plotted snapshot may be stale. Exports omit original formulas and unplotted cells.",
        "hints": data["hints"],
        "repairLimitations": data["blocks"],
        "files": [],
    }
    report.update(audit(donor, expected=data["spec"]))
    if "changes" in data:
        report["changes"] = data["changes"]
        report["alternative"] = (
            "Use --cells for the embedded values."
            if not args.cells
            else "Omit --cells for the last plotted values."
        )
    report["inputWorkbook"] = state
    report.pop("workbook", None)
    report.pop("chart", None)
    report["checked"] = "Rebuilt export only. " + report["checked"]
    jobs = []
    if args.out:
        payload, scope = repair(parts, path, args.slide, args.id, state, data, donor)
        jobs.append((args.out, payload, ".pptx"))
        report.update(scope)
    if args.xlsx:
        jobs.append((args.xlsx, donor["ppt/embeddings/Data.xlsx"], ".xlsx"))
    if args.json:
        jobs.append(
            (
                args.json,
                (json.dumps(data["spec"], ensure_ascii=False, indent=2) + "\n").encode(
                    "utf8"
                ),
                ".json",
            )
        )
    for dest, _, suffix in jobs:
        require(
            dest.suffix.lower() == suffix
            and dest.parent.is_dir()
            and not os.path.lexists(dest),
            f"Choose a fresh {suffix} path in an existing directory.",
        )
    for dest, payload, _ in jobs:
        with dest.open("xb") as handle:
            handle.write(payload)
        report["files"].append(
            dict(
                path=str(dest),
                sha256=hashlib.sha256(payload).hexdigest(),
                bytes=len(payload),
            )
        )
    return report
