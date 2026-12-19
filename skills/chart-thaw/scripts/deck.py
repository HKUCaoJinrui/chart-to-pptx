#!/usr/bin/env python3
"""Inspect a PowerPoint deck, recover chart data, or replace a picture in a new copy."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
from xml.etree.ElementTree import ParseError
from xml.parsers.expat import ExpatError
from zipfile import BadZipFile
from zlib import error as CompressionError

from audit import audit
from package_io import pack, read_package, require, slide_at, write_new
from replace import inventory, picture, swap
from recover import book_state, recover, read_snapshot, ensure_single_owner
from package_io import existing_chart


def commands():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest="task", required=True)
    for key, helptext in [
        ("list", "List top-level pictures and charts in presentation order."),
        (
            "diagnose",
            "Compare saved chart values with static workbook cells, and report missing or linked data.",
        ),
        (
            "recover",
            "Read saved native chart values and optionally attach a new workbook in a separate deck.",
        ),
        (
            "extract",
            "Copy one PNG/JPEG picture, including anything cropped out on the slide.",
        ),
        (
            "check",
            "Compare native chart caches with their embedded workbook and optional JSON.",
        ),
        (
            "replace",
            "Insert a fresh ChartThaw chart into a copy of a trusted deck. Original media stays inside.",
        ),
    ]:
        cmd = cmds.add_parser(key, description=helptext, help=helptext)
        cmd.add_argument("deck", type=Path)
        if key not in ("list", "diagnose"):
            cmd.add_argument(
                "--slide",
                type=int,
                default=1 if key == "check" else None,
                required=key != "check",
            )
            cmd.add_argument(
                "--id", type=int, required=key != "check", help="Object ID from list."
            )
        if key in ("replace", "extract"):
            cmd.add_argument(
                "--out",
                required=True,
                type=Path,
                help="New file. Existing files are never overwritten.",
            )
        if key == "replace":
            cmd.add_argument(
                "--title-on-slide",
                action="store_true",
                help="Show the reviewed title above the plot inside the replacement chart.",
            )
            cmd.add_argument(
                "--chart",
                required=True,
                type=Path,
                help="New ChartThaw single-chart .pptx.",
            )
            cmd.add_argument(
                "--sha256",
                required=True,
                help="Exact existing picture SHA-256 from list.",
            )
        if key == "check":
            cmd.add_argument("--spec", type=Path, help="Also compare with source JSON.")
        if key == "diagnose":
            cmd.add_argument(
                "--xlsx",
                type=Path,
                help="New workbook listing top-level objects, differences and plotted data.",
            )
            cmd.add_argument(
                "--zh",
                action="store_true",
                help="Use Chinese headers in the report workbook.",
            )
        if key == "recover":
            cmd.add_argument(
                "--cells",
                action="store_true",
                help="Use referenced static cells from an existing embedded XLSX. Fail if unavailable.",
            )
            cmd.add_argument(
                "--out",
                type=Path,
                help="New PowerPoint copy. Replaces a missing or external workbook link with an embedded snapshot.",
            )
            cmd.add_argument(
                "--xlsx", type=Path, help="New workbook containing the plotted values."
            )
            cmd.add_argument(
                "--json", type=Path, help="New chart JSON for review or checking."
            )
    return parser


def diagnosis(parts, workbook=None, chinese=False):
    rows = inventory(parts)
    report = []
    points = 0
    if workbook:
        require(
            workbook.suffix.lower() == ".xlsx" and not workbook.exists(),
            "Choose a fresh .xlsx file.",
        )
        require(
            len(rows) <= 500,
            "Report limit is 500 top-level charts and pictures. Try diagnose without --xlsx.",
        )
    totals = {}
    for item in rows:
        details = {}
        status = "skipped" if item.get("skip") else "picture"
        if item["kind"] == "native chart":
            slide = item["slide"]
            object_id = item["id"]
            try:
                _, path = existing_chart(parts, slide, object_id)
                state = book_state(parts, path)
                item["workbook"] = state
                _, _, result, _ = read_snapshot(
                    parts, slide, int(object_id), include_report=bool(workbook)
                )
                if workbook:
                    details = result
                item["basis"] = result["basis"]
                item["chartTitle"] = result["spec"]["title"]
                item["seriesNames"] = [s["name"] for s in result["spec"]["series"]]
                item["chartType"] = result["spec"]["kind"]
                if result["spec"].get("dates"):
                    item["dates"] = result["spec"]["dates"]
                item["series"] = len(result["spec"]["series"])
                labels = result["spec"]["labels"]
                item["categories"] = len(labels)
                item["firstCategory"], item["lastCategory"] = labels[0], labels[-1]
                if state in ("linked", "missing"):
                    status = state
                    if not result["blocks"]:
                        try:
                            ensure_single_owner(parts, path, slide_at(parts, slide))
                        except ValueError as exc:
                            result["blocks"].append(str(exc))
                    if result["blocks"]:
                        item["repairLimitations"] = result["blocks"]
                elif result.get("differs"):
                    status = "disagreement"
                    item["changes"] = result["changes"]
                elif result.get("cellsChecked"):
                    status = "match"
                elif result["basis"] == "embedded workbook cells":
                    status = "cells only"
                else:
                    status = "unchecked"
            except (
                ValueError,
                KeyError,
                TypeError,
                AttributeError,
                ParseError,
            ) as error:
                status = "skipped"
                item["skip"] = str(error)
        item["status"] = status
        if workbook:
            report.append(
                {
                    "slide": item["slide"],
                    "id": item["id"],
                    "picture": item["kind"] == "picture",
                    "reason": item.get("skip"),
                    "state": item.get("workbook"),
                    **details,
                }
            )
            points += item.get("series", 0) * item.get("categories", 0)
            require(
                points <= 25000,
                "Report limit is 25,000 points. Try diagnose without --xlsx.",
            )
        totals[status] = totals.get(status, 0) + 1
    response = {
        "scope": "Top-level charts and pictures only. No external links opened. A match checks plotted values and labels, not accuracy or freshness.",
        "counts": totals,
        "objects": rows,
    }
    if workbook:
        from bridge import node

        data = node("report", {"rows": report, "chinese": chinese})
        write_new(workbook, data, (".xlsx",))
        response["report"] = {
            "path": str(workbook),
            "sha256": hashlib.sha256(data).hexdigest(),
        }
    return response


def run(a):
    require(a.deck.suffix.lower() == ".pptx", "Use a .pptx file.")
    parts = read_package(a.deck)
    if a.task == "diagnose":
        require(not a.zh or a.xlsx, "Use --zh with --xlsx.")
        return diagnosis(parts, a.xlsx, a.zh)
    if a.task == "list":
        rows = inventory(parts)
        for r in rows:
            if r["kind"] == "native chart":
                try:
                    _, path = existing_chart(parts, r["slide"], r["id"])
                    r["workbook"] = book_state(parts, path)
                except (ValueError, KeyError, ParseError) as error:
                    r["skip"] = str(error)
        return rows
    if a.task == "recover":
        return recover(parts, a)
    if a.task == "check":
        expected = None
        if a.spec:
            require(a.spec.stat().st_size <= 4 * 1024 * 1024, "Chart spec too large.")
            expected = json.loads(a.spec.read_text(encoding="utf-8-sig"))
            require(isinstance(expected, dict), "Expected a chart JSON object.")
        return audit(parts, a.slide, a.id, expected)
    if a.task == "extract":
        _, media = picture(parts, slide_at(parts, a.slide), a.id)
        payload = parts[media]
        extensions = (".png",) if media.lower().endswith(".png") else (".jpg", ".jpeg")
        write_new(a.out, payload, extensions)
        return {"path": str(a.out), "sha256": hashlib.sha256(payload).hexdigest()}
    result, report = swap(
        parts, read_package(a.chart), a.slide, a.id, a.sha256, a.title_on_slide
    )
    payload = pack(result)
    check = audit(read_package(payload), a.slide, a.id)
    require(
        check["workbookSHA256"] == report["workbookSHA256"],
        "Workbook changed during packing.",
    )
    write_new(a.out, payload, (".pptx",))
    return {
        **report,
        "path": str(a.out),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "notice": "The original media remains inside the copy. Inspect layout, notes and hidden content before sharing.",
    }


if __name__ == "__main__":
    try:
        print(json.dumps(run(commands().parse_args()), indent=2, ensure_ascii=True))
    except (
        OSError,
        RuntimeError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        IndexError,
        ZeroDivisionError,
        BadZipFile,
        ParseError,
        CompressionError,
        ExpatError,
        OverflowError,
        RecursionError,
    ) as error:
        print(f"ChartThaw: {error}", file=sys.stderr)
        sys.exit(1)
