"""Check native series formulas, caches and values against the workbook, including gaps."""

from __future__ import annotations

import hashlib
import math
import re
from collections import Counter
from datetime import date

from package_io import NS, RID, existing_chart, read_package, require, target, xml

TAGS = {
    "Source data": "source",
    "Printed label": "label",
    "Pixel estimate": "estimate",
    "Manual edit": "manual",
    "Missing": "missing",
    "Saved chart value": "cache",
    "Embedded workbook cell": "cell",
}


def equal(left, right):
    if isinstance(left, (float, int)) and isinstance(right, (float, int)):
        return math.isclose(left, right, abs_tol=0.0, rel_tol=1e-13)
    return left == right


def cells(doc, strings):
    values = {}
    for cell in doc.findall("s:sheetData/s:row/s:c", NS):
        addr = cell.attrib["r"]
        require(
            addr not in values and cell.find("s:f", NS) is None,
            "Expected unique cells without formulas.",
        )
        t = cell.get("t", "n")
        raw = cell.findtext("s:v", None, NS)
        if t == "s" and raw is not None:
            idx = int(raw)
            require(0 <= idx < len(strings), f"Invalid shared string in {addr}.")
            v = strings[idx]
        elif t == "inlineStr":
            v = "".join(e.text or "" for e in cell.findall(".//s:t", NS))
        elif raw is None:
            v = None
        else:
            require(t == "n", f"Unknown Excel cell type at {addr}.")
            v = float(raw)
            require(math.isfinite(v), f"Non-finite value at {addr}.")
        values[addr] = v
    return values


def sheets(book):
    root = "xl/workbook.xml"
    strings = []
    if "xl/sharedStrings.xml" in book:
        strings = [
            re.sub(
                r"_x005[Ff]_(?=x[\da-fA-F]{4}_)",
                "_",
                "".join(t.text or "" for t in si.findall(".//s:t", NS)),
            )
            for si in xml(book["xl/sharedStrings.xml"]).findall("s:si", NS)
        ]
    names = {}
    for sheet in xml(book[root]).findall("s:sheets/s:sheet", NS):
        key = sheet.attrib["name"]
        require(key not in names, "Duplicate sheets in embedded workbook.")
        name = target(book, root, sheet.attrib[RID], "worksheet")
        names[key] = cells(xml(book[name]), strings)
    require(
        "Data" in names and "Evidence" in names,
        "Expected Data and Evidence sheets from ChartThaw.",
    )
    return names["Data"], names["Evidence"]


def read_cache(ser, key, typ, col, count=None, header=False):
    ref = ser.find(f"c:{key}/c:{typ}Ref", NS)
    require(ref is not None, f"Missing {key} range.")
    formula = ref.findtext("c:f", "", NS).replace("'Data'!", "Data!")
    cache = ref.find(f"c:{typ}Cache", NS)
    require(cache is not None, f"Missing cache for {formula}.")
    amount = int(cache.find("c:ptCount", NS).attrib["val"])
    require(
        1 <= amount <= 500 and count in (None, amount),
        "Invalid or inconsistent series length.",
    )
    needed = f"Data!${col}$1" if header else f"Data!${col}$2:${col}${amount + 1}"
    require(
        formula == needed, f"Wrong data reference. Expected {needed}, found {formula}."
    )
    seen = set()
    result = [None] * amount
    for pt in cache.findall("c:pt", NS):
        i = int(pt.attrib["idx"])
        require(
            i not in seen and 0 <= i < amount, "Duplicate or out-of-range chart point."
        )
        seen.add(i)
        value = pt.findtext("c:v", None, NS)
        result[i] = float(value) if typ == "num" else value
    return result


def excel_plot(book):
    main = "xl/workbook.xml"
    tabs = [
        e
        for e in xml(book[main]).findall("s:sheets/s:sheet", NS)
        if e.attrib["name"] == "Chart"
    ]
    require(len(tabs) == 1, "Expected a Chart preview worksheet.")
    sheet = target(book, main, tabs[0].get(RID), "worksheet")
    drawing = xml(book[sheet]).find("s:drawing", NS)
    require(drawing is not None, "Missing Excel drawing.")
    path = target(book, sheet, drawing.get(RID), "drawing")
    chart = xml(book[path]).findall(".//c:chart", NS)
    require(len(chart) == 1, "Expected one chart in Excel.")
    doc = xml(book[target(book, path, chart[0].get(RID), "chart")])
    require(
        doc.find("c:externalData", NS) is None, "Excel preview must use local cells."
    )
    return doc.find("c:chart/c:plotArea", NS)


def chart_series(plot):
    types = [
        (kind, plot.find(f"c:{kind}Chart", NS)) for kind in ("bar", "line", "scatter")
    ]
    choices = [(k, e) for k, e in types if e is not None]
    require(len(choices) == 1, "Use one of the chart types produced by ChartThaw.")
    kind, chart = choices[0]
    if kind == "bar" and chart.find("c:barDir", NS).get("val") == "col":
        kind = "column"
    series = chart.findall("c:ser", NS)
    require(1 <= len(series) <= 12, "Expected 1–12 native series.")
    group = chart.find("c:grouping", NS)
    return kind, series, group.get("val") if group is not None else None


def audit(parts, slide=1, object_id=None, expected=None):
    _, path = existing_chart(parts, slide, object_id)
    doc = xml(parts[path])
    link = doc.find("c:externalData", NS)
    require(link is not None, "The chart has no embedded data reference.")
    xlsx = target(parts, path, link.get(RID), "package")
    book = read_package(parts[xlsx])
    data, origins = sheets(book)
    book_props = xml(book["xl/workbook.xml"]).find("s:workbookPr", NS)
    book1904 = book_props is not None and book_props.get("date1904", "0") in {
        "1",
        "true",
    }
    chart_props = doc.find("c:date1904", NS)
    chart1904 = chart_props is not None and chart_props.get("val", "1") in {"1", "true"}
    require(book1904 == chart1904, "Excel and PowerPoint calendars disagree.")

    def baseline(value):
        if not expected.get("dates"):
            return value
        require(
            expected["dates"].get("system") == (1904 if book1904 else 1900),
            "Calendar system mismatch.",
        )
        day = date.fromisoformat(value)
        base = (
            date(1904, 1, 1)
            if book1904
            else date(1899, 12, 31)
            if day < date(1900, 3, 1)
            else date(1899, 12, 30)
        )
        return (day - base).days

    kind, series, grouping = chart_series(doc.find("c:chart/c:plotArea", NS))
    xl_kind, xl_series, xl_grouping = chart_series(excel_plot(book))
    if kind in ("column", "bar"):
        stacks = {"stacked": True, "percentStacked": "percent"}
        require(
            stacks.get(grouping, False) == stacks.get(xl_grouping, False),
            "Excel grouping differs from PowerPoint.",
        )
        if expected is not None:
            require(
                expected.get("stacked", False) == stacks.get(grouping, False),
                "Unexpected column or bar grouping.",
            )
    require(
        kind == xl_kind and len(series) == len(xl_series),
        "Excel preview chart differs from PowerPoint.",
    )
    if expected is not None:
        require(
            kind == expected["kind"] and len(series) == len(expected["series"]),
            "Unexpected chart type or series count.",
        )
        require(
            data.get("A1")
            == expected.get("axis", "X" if kind == "scatter" else "Category"),
            "X header mismatch.",
        )
    totals = Counter()
    rows = None
    summary = []
    for j, ser in enumerate(series):
        col = chr(66 + j)
        name = read_cache(ser, "tx", "str", col, count=1, header=True)[0]
        require(
            name and data.get(col + "1") == name == origins.get(col + "1"),
            f"Series name mismatch in column {col}.",
        )
        xy = kind == "scatter"
        dates = not xy and ser.find("c:cat/c:numRef", NS) is not None
        if expected is not None:
            require(
                dates == bool(expected.get("dates")), "Unexpected date category type."
            )
        label_type = "num" if xy or dates else "str"
        labels = read_cache(ser, "xVal" if xy else "cat", label_type, "A", rows)
        rows = len(labels)
        values = read_cache(ser, "yVal" if xy else "val", "num", col, rows)
        other = xl_series[j]
        xl_name = read_cache(other, "tx", "str", col, count=1, header=True)[0]
        xl_labels = read_cache(other, "xVal" if xy else "cat", label_type, "A", rows)
        xl_values = read_cache(other, "yVal" if xy else "val", "num", col, rows)
        require(
            xl_name == name
            and all(equal(a, b) for a, b in zip(labels, xl_labels))
            and all(equal(a, b) for a, b in zip(values, xl_values)),
            f"Excel preview mismatch in {col}.",
        )
        if expected is not None:
            exp = expected["series"][j]
            require(
                len(expected["labels"]) == rows
                and len(exp["values"]) == rows
                and exp["name"] == name,
                f"Source series mismatch in {col}.",
            )
        for i, (x, y) in enumerate(zip(labels, values)):
            key = f"{col}{i + 2}"
            a = f"A{i + 2}"
            require(
                x is not None and equal(x, data.get(a)) and equal(x, origins.get(a)),
                f"Category mismatch at {a}.",
            )
            require(
                equal(y, data.get(key)), f"Chart cache differs from Excel at {key}."
            )
            tag = TAGS.get(origins.get(key))
            require(
                tag and ((y is None) == (tag == "missing")),
                f"Bad evidence or missing point at {key}.",
            )
            totals[tag] += 1
            if expected is not None:
                tag0 = (
                    exp["origins"][i]
                    if "origins" in exp
                    else (
                        "missing"
                        if exp["values"][i] is None
                        else exp.get("origin", expected.get("origin"))
                    )
                )
                scan = expected.get("scan") or {}
                if (
                    tag0 == "estimate"
                    and scan.get("auto")
                    and isinstance(scan.get("traces"), list)
                ):
                    traces = scan["traces"]
                    if j < len(traces) and i < len(traces[j]):
                        original = traces[j][i].get("measured")
                        if (
                            isinstance(original, (int, float))
                            and original != exp["values"][i]
                        ):
                            tag0 = "manual"
                require(
                    equal(x, baseline(expected["labels"][i]))
                    and equal(y, exp["values"][i])
                    and tag0 == tag,
                    f"Chart differs from the supplied JSON at {key}.",
                )
        summary.append(name)
    if expected is not None:
        require(
            origins.get(f"B{rows + 3}") == expected["title"]
            and origins.get(f"B{rows + 4}") == expected["source"]
            and origins.get(f"B{rows + 5}") == (expected.get("unit") or "Unspecified"),
            "Source note, title or unit mismatch.",
        )
    return {
        "kind": kind,
        "series": summary,
        "rows": rows,
        "counts": dict(totals),
        "chart": path,
        "workbook": xlsx,
        "workbookSHA256": hashlib.sha256(parts[xlsx]).hexdigest(),
        "checked": "PowerPoint and Excel references, caches, Data and Evidence"
        + (" against supplied JSON" if expected is not None else ""),
    }
