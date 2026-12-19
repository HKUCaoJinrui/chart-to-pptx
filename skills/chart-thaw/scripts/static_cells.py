"""Optional bounded read of ordinary, visible static cells in an embedded XLSX."""

from __future__ import annotations
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile
from zlib import error as CompressionError
import re

from package_io import NS, S, MB, RID, read_package, require, target, xml
from replace import ordinary


def string_text(node):
    if node is None:
        return ""
    return "".join(
        n.text or "" for n in node.findall("s:t", NS) + node.findall("s:r/s:t", NS)
    )


def book_formats(book):
    formats = {
        "0": "General",
        "1": "0",
        "2": "0.00",
        "3": "#,##0",
        "4": "#,##0.00",
        "9": "0%",
        "10": "0.00%",
    }
    formats.update({str(i): "yyyy-mm-dd" for i in (14, 15, 16, 17)})
    if "xl/styles.xml" not in book:
        return ["General"]
    styles = xml(book["xl/styles.xml"])
    for e in styles.findall("s:numFmts/s:numFmt", NS):
        code = e.get("formatCode", "")
        if re.fullmatch(r"0(?:\.0{1,4})?%?", code):
            formats[e.get("numFmtId")] = code
        elif re.fullmatch(r"[ymd /.\-]+", code, re.I) and re.search(
            r"[dy]", code, re.I
        ):
            formats[e.get("numFmtId")] = "yyyy-mm-dd"
    return [
        formats.get(e.get("numFmtId", "0"))
        for e in styles.findall("s:cellXfs/s:xf", NS)
    ]


def cell_value(cell, formats, strings):
    value = cell.findtext("s:v", "", NS)
    typ = cell.get("t", "n")
    if cell.find("s:f", NS) is not None:
        return ["x"]
    if typ == "s":
        require(
            value.isdigit() and int(value) < len(strings),
            "Invalid Excel shared string.",
        )
        return ["s", strings[int(value)]]
    if typ == "inlineStr":
        return ["s", string_text(cell.find("s:is", NS))]
    if typ == "n":
        style = cell.get("s", "0")
        if style.isdigit() and int(style) < len(formats) and formats[int(style)]:
            return ["n", value, formats[int(style)]]
    return ["x"]


def static_tables(parts, path):
    try:
        rid = xml(parts[path]).find("c:externalData", NS).get(RID)
        bookpath = target(parts, path, rid, "package")
        require(
            bookpath.lower().endswith(".xlsx") and len(parts[bookpath]) <= 8 * MB,
            "Need an ordinary, small XLSX.",
        )
        book = read_package(parts[bookpath], limit_mb=24)
        ordinary(book)
        main = "xl/workbook.xml"
        doc = xml(book[main])
        props = doc.find("s:workbookPr", NS)
        system = (
            1904
            if props is not None and props.get("date1904", "0") in ("1", "true")
            else 1900
        )
        tabs = doc.findall("s:sheets/s:sheet", NS)
        require(1 <= len(tabs) <= 32, "Too many sheets.")
        strings = []
        if "xl/sharedStrings.xml" in book:
            strings = [
                string_text(e)
                for e in xml(book["xl/sharedStrings.xml"]).findall("s:si", NS)
            ]
        formats = book_formats(book)
        sheets = []
        total = 0
        for tab in tabs:
            if tab.get("state", "visible") != "visible":
                continue
            name = tab.attrib["name"]
            part = target(book, main, tab.get(RID), "worksheet")
            page = xml(book[part])
            if page.tag != "{" + S + "}worksheet":
                continue
            if any(
                n.get("hidden", "0") not in ("false", "0")
                for n in page.findall("s:cols/s:col", NS)
                + page.findall("s:sheetData/s:row", NS)
            ):
                continue
            if page.find("s:mergeCells", NS) is not None:
                continue
            info = []
            seen = set()
            for cell in page.findall("s:sheetData/s:row/s:c", NS):
                addr = cell.get("r", "")
                require(
                    re.fullmatch(r"[A-Z]{1,3}[1-9][0-9]{0,6}", addr)
                    and addr not in seen,
                    "Ambiguous Excel address.",
                )
                seen.add(addr)
                info.append([addr, *cell_value(cell, formats, strings)])
                total += 1
                require(total <= 50000, "Workbook too large for direct cell checking.")
            sheets.append(dict(name=name, rows=info, system=system))
        return sheets
    except (
        ValueError,
        KeyError,
        AttributeError,
        IndexError,
        TypeError,
        ParseError,
        BadZipFile,
        CompressionError,
        NotImplementedError,
    ):
        # An unreadable secondary source must not prevent access to a usable chart cache.
        return []
