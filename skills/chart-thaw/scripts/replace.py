"""Replace a single ordinary PowerPoint picture without regenerating the presentation."""

from __future__ import annotations

import hashlib
import posixpath
from xml.dom import Node
from xml.sax.saxutils import quoteattr

from audit import audit, sheets
from package_io import (
    A,
    C,
    NS,
    P,
    R,
    REL,
    TYPES,
    dom,
    frame_id,
    read_package,
    relpath,
    require,
    slide_at,
    slide_names,
    target,
    xml,
)


def picture(parts, slide, object_id):
    doc = xml(parts[slide])
    hits = [
        s
        for s in doc.findall("p:cSld/p:spTree/p:pic", NS)
        if frame_id(s) == str(object_id)
    ]
    require(
        len(hits) == 1, "Choose one top-level picture by slide number and object ID."
    )
    pic = hits[0]
    blip = pic.find("p:blipFill/a:blip", NS)
    require(
        blip is not None and blip.get("{%s}link" % R) is None,
        "Linked or missing picture. Use a separate chart.",
    )
    rel_id = blip.get("{%s}embed" % R)
    media = target(parts, slide, rel_id, "image")
    require(
        media.lower().endswith((".png", ".jpg", ".jpeg")),
        "Only PNG or JPEG picture parts are supported.",
    )
    require(
        parts[media].startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")),
        "Invalid picture header.",
    )
    return pic, media


def eligible(doc, pic, object_id):
    require(
        len(
            [
                el
                for el in doc.findall(".//p:cNvPr", NS)
                if el.get("id") == str(object_id)
            ]
        )
        == 1,
        "Ambiguous shape ID.",
    )
    xfrm = pic.find("p:spPr/a:xfrm", NS)
    require(
        xfrm is not None
        and xfrm.find("a:off", NS) is not None
        and xfrm.find("a:ext", NS) is not None,
        "Inherited position. Make an ordinary picture first.",
    )
    for key in ("rot", "flipH", "flipV"):
        require(
            xfrm.get(key, "0") in ("0", "false"),
            "Rotated or flipped picture. Use a separate chart.",
        )
    require(
        all(
            pic.find(path, NS) is None
            for path in (
                ".//p:ph",
                ".//a:hlinkClick",
                ".//a:hlinkHover",
                ".//a:videoFile",
                ".//a:audioFile",
                ".//a:custGeom",
            )
        ),
        "Picture placeholder, action or custom shape.",
    )
    require(
        not any(
            el.tag.split("}")[-1]
            in {"svgBlip", "oleObj", "media", "tile", "wavAudioFile", "audioCd"}
            for el in pic.iter()
        ),
        "Vector fallback, tiled picture or multimedia. Use a separate chart.",
    )
    geom = pic.find("p:spPr/a:prstGeom", NS)
    require(
        geom is None or geom.get("prst") == "rect",
        "Masked picture. Use a rectangular picture or a separate chart.",
    )
    rect = pic.find("p:blipFill/a:srcRect", NS)
    require(
        rect is None or not any(int(v) for v in rect.attrib.values()),
        "Cropped picture. Use a visible crop as a separate image.",
    )
    require(
        not any(t.get("spid") == str(object_id) for t in doc.iter()),
        "Animated picture. Use a separate chart.",
    )
    return xfrm.find("a:off", NS), xfrm.find("a:ext", NS)


def inventory(parts):
    info = []
    for number, path in enumerate(slide_names(parts), 1):
        doc = xml(parts[path])
        for shape in doc.find("p:cSld/p:spTree", NS):
            object_id = frame_id(shape)
            if not object_id:
                continue
            record = {"slide": number, "id": object_id}
            if shape.tag == "{%s}pic" % P:
                record["kind"] = "picture"
                try:
                    pic, media = picture(parts, path, object_id)
                    _, extent = eligible(doc, pic, object_id)
                    record["sizePoints"] = [
                        round(int(extent.get(k)) / 12700, 1) for k in ("cx", "cy")
                    ]
                    record["sha256"] = hashlib.sha256(parts[media]).hexdigest()
                    record["format"] = posixpath.splitext(media)[1].lower()
                except (ValueError, AttributeError, KeyError) as exc:
                    record["skip"] = str(exc)
            elif shape.find("a:graphic/a:graphicData/c:chart", NS) is not None:
                record["kind"] = "native chart"
            else:
                continue
            info.append(record)
    return info


def serialize(document):
    return document.toxml(encoding="utf-8")


def new_element(parent, namespace, local, **attrs):
    prefix = parent.prefix
    qualified = f"{prefix}:{local}" if prefix else local
    child = parent.ownerDocument.createElementNS(namespace, qualified)
    for k, v in attrs.items():
        child.setAttribute(k, str(v))
    parent.appendChild(child)
    return child


def single_child(parent, namespace, tag):
    hits = [
        e
        for e in parent.childNodes
        if e.nodeType == Node.ELEMENT_NODE
        and e.namespaceURI == namespace
        and e.localName == tag
    ]
    require(len(hits) == 1, f"Expected a single {tag} element.")
    return hits[0]


def chart_title(chart_bytes, note, heading="", source_title=""):
    # Keep estimate / gap disclosures inside the chart when moving it without its slide footer.
    if not note and not heading:
        return chart_bytes
    d = dom(chart_bytes)
    chart = single_child(d.documentElement, C, "chart")
    auto = single_child(chart, C, "autoTitleDeleted")
    old = chart.getElementsByTagNameNS(C, "title")
    if old:
        # A chart-only export can carry its native heading inside the frame.
        # Only accept the single literal title recorded by this workbook.
        require(
            len(old) == 1 and old[0].parentNode is chart and source_title,
            "Use the unmodified single-chart output.",
        )
        source = single_child(single_child(old[0], C, "tx"), C, "rich")
        words = source.getElementsByTagNameNS(A, "t")
        require(
            len(words) == 1
            and not old[0].getElementsByTagNameNS(C, "f")
            and "".join(
                x.data for x in words[0].childNodes if x.nodeType == Node.TEXT_NODE
            )
            == source_title,
            "Unexpected title in the donor chart.",
        )
        chart.removeChild(old[0])
    auto.setAttribute("val", "0")
    title = dom(
        (
            f'<c:title xmlns:c="{C}" xmlns:a="{A}"><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p>'
            '<a:r><a:rPr sz="1100"><a:solidFill><a:srgbClr val="964E00"/></a:solidFill></a:rPr><a:t/>'
            '</a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>'
        ).encode()
    )
    paragraph = title.getElementsByTagNameNS(A, "p")[0]
    if heading:
        lead = paragraph.cloneNode(True)
        style = lead.getElementsByTagNameNS(A, "rPr")[0]
        style.setAttribute("sz", "1500")
        style.setAttribute("b", "1")
        lead.getElementsByTagNameNS(A, "srgbClr")[0].setAttribute("val", "183759")
        lead.getElementsByTagNameNS(A, "t")[0].appendChild(
            title.createTextNode(heading)
        )
        paragraph.parentNode.insertBefore(lead, paragraph)
    if note:
        paragraph.getElementsByTagNameNS(A, "t")[0].appendChild(
            title.createTextNode(note)
        )
    else:
        paragraph.parentNode.removeChild(paragraph)
    chart.insertBefore(d.importNode(title.documentElement, True), auto)
    return serialize(d)


def ordinary(parts):
    blocked = ("vbaproject", "activex/", "_xmlsignatures/", "macrosheets/", "oleobject")
    require(
        not any(any(x in key.lower() for x in blocked) for key in parts),
        "Skip signed, macro-enabled or active-content packages. Export a separate chart.",
    )
    types = parts["[Content_Types].xml"].lower()
    require(
        not any(
            x in types for x in (b"macroenabled", b"vba", b"activex", b"oleobject")
        ),
        "Unexpected active content in the package.",
    )


def swap(parts, donor, number, object_id, expected_hash, title_on_slide=False):
    require(isinstance(title_on_slide, bool), "Use true or false for titleOnSlide.")
    ordinary(parts)
    ordinary(donor)
    result = audit(donor)
    src_chart = result["chart"]
    xlsx = donor[result["workbook"]]
    book = read_package(xlsx)
    ordinary(book)
    require(
        src_chart == "ppt/charts/chart1.xml"
        and result["workbook"] == "ppt/embeddings/Data.xlsx",
        "Give --chart a fresh one-slide ChartThaw export.",
    )
    for key, data_bytes in book.items():
        if key.endswith(".rels"):
            require(
                all(
                    e.get("TargetMode", "Internal") == "Internal"
                    for e in xml(data_bytes)
                ),
                "The workbook must be self-contained.",
            )
    path = slide_at(parts, number)
    root = xml(parts[path])
    pic, media = picture(parts, path, object_id)
    require(
        hashlib.sha256(parts[media]).hexdigest() == expected_hash,
        "Picture hash mismatch. Recheck the slide and object ID with list.",
    )
    off, ext = eligible(root, pic, object_id)
    x, y, w, h = (
        int(off.get("x")),
        int(off.get("y")),
        int(ext.get("cx")),
        int(ext.get("cy")),
    )
    require(w > 0 and h > 0, "Picture has no visible area.")
    # Allocate by actual package membership, not chart count. Keep all original media
    # because a master, background or other slide can still refer to the same bytes.
    taken = {n.lower() for n in parts}
    taken.update(
        el.get("PartName", "").lstrip("/").lower()
        for el in xml(parts["[Content_Types].xml"])
        if el.tag == "{" + TYPES + "}Override"
    )
    for i in range(1, 5000):
        chart = f"ppt/charts/chart{i}.xml"
        data = f"ppt/embeddings/ChartData{i}.xlsx"
        if not taken.intersection(
            {chart.lower(), relpath(chart).lower(), data.lower()}
        ):
            break
    else:
        raise ValueError("No free chart part name.")
    rel_doc = dom(parts[relpath(path)])
    links = rel_doc.documentElement
    ids = {
        e.getAttribute("Id") for e in links.getElementsByTagNameNS(REL, "Relationship")
    }
    rid = next(f"rId{j}" for j in range(1, len(ids) + 2) if f"rId{j}" not in ids)
    new_element(
        links,
        REL,
        "Relationship",
        Id=rid,
        Type=R + "/chart",
        Target=posixpath.relpath(chart, posixpath.dirname(path)),
    )
    types = dom(parts["[Content_Types].xml"])
    mime = "application/vnd.openxmlformats-officedocument."
    for name, content_type in (
        (chart, "drawingml.chart+xml"),
        (data, "spreadsheetml.sheet"),
    ):
        new_element(
            types.documentElement,
            TYPES,
            "Override",
            PartName="/" + name,
            ContentType=mime + content_type,
        )

    sheet = dom(parts[path])
    tree = single_child(single_child(sheet.documentElement, P, "cSld"), P, "spTree")
    matches = [
        e
        for e in tree.getElementsByTagNameNS(P, "pic")
        if e.parentNode is tree
        and single_child(single_child(e, P, "nvPicPr"), P, "cNvPr").getAttribute("id")
        == str(object_id)
    ]
    require(len(matches) == 1, "Ambiguous picture selection.")
    _, evidence = sheets(book)
    n = result["rows"]
    label = evidence[f"B{n + 3}"]
    unit = evidence[f"B{n + 5}"]
    source = evidence[f"B{n + 4}"]
    notes = []
    if unit != "Unspecified":
        notes.append(unit)
    if result["counts"].get("estimate"):
        notes.append("Includes image estimates")
    if result["counts"].get("cache"):
        notes.append("Saved chart values")
    if result["counts"].get("cell"):
        notes.append("Embedded workbook cells")
    if result["counts"].get("manual"):
        notes.append("Includes manual edits")
    if result["counts"].get("missing"):
        notes.append("Missing values left blank")
    warning = " · ".join(notes)
    alt = ". ".join(v for v in (label, warning, source) if v)
    markup = (
        f'<p:graphicFrame xmlns:p="{P}" xmlns:a="{A}" xmlns:c="{C}" xmlns:r="{R}">'
        f'<p:nvGraphicFramePr><p:cNvPr id="{int(object_id)}" name={quoteattr(label)} descr={quoteattr(alt)}/>'
        f'<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="{x}" y="{y}"/>'
        f'<a:ext cx="{w}" cy="{h}"/></p:xfrm><a:graphic><a:graphicData uri="{C}">'
        f'<c:chart r:id="{rid}"/></a:graphicData></a:graphic></p:graphicFrame>'
    )
    frame = dom(markup.encode("utf-8")).documentElement
    tree.replaceChild(sheet.importNode(frame, True), matches[0])

    fresh = dict(parts)
    fresh.update(
        {
            "[Content_Types].xml": serialize(types),
            path: serialize(sheet),
            relpath(path): serialize(rel_doc),
            chart: chart_title(
                donor[src_chart], warning, label if title_on_slide else "", label
            ),
            data: xlsx,
            relpath(chart): (
                f'<Relationships xmlns="{REL}"><Relationship Id="rId1" Type="{R}/package" '
                f'Target="../embeddings/ChartData{i}.xlsx"/></Relationships>'
            ).encode(),
        }
    )
    status = audit(fresh, number, object_id)
    require(
        status["workbookSHA256"] == result["workbookSHA256"],
        "Inserted workbook differs from donor.",
    )
    changed = sorted(k for k in parts if parts[k] != fresh[k])
    require(
        set(changed) == {path, relpath(path), "[Content_Types].xml"},
        "Unexpected collateral change.",
    )
    status.update(
        {
            "changed": changed,
            "added": sorted(set(fresh) - set(parts)),
            "retainedMedia": True,
            "unchangedParts": len(parts) - len(changed),
        }
    )
    return fresh, status
